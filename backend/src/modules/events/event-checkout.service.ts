import { randomUUID } from "crypto";

import type { Prisma } from "@prisma/client";
import type { Request } from "express";

import { prisma } from "../../config/db";
import { logger } from "../../config/logger";
import { getRedisConnection } from "../../config/redisConnection";
import { schedulePaymentTimeout } from "../../jobs/paymentTimeoutJob";
import { requireDigitalOfferPrice } from "../../utils/digital-checkout-offer";
import { sellerStateCode } from "../../utils/gst";
import { reportingNetSalesInrPaiseFromOrder } from "../../utils/money";
import { generateOrderNumber, isOrderNumberUniqueViolation } from "../../utils/orderNumber";
import { createOrderAttributionInTx } from "../attribution/persist";
import { resolveCartContext } from "../cart/cart.service";
import type { CreateCheckoutResult } from "../checkout/checkout.service";
import { afterVenueBooking } from "../orders/afterVenueBooking";
import { createPayPalOrder } from "../payments/paypal";
import { createOrder as createRazorpayOrder, getRazorpayKeyId } from "../payments/razorpay";
import { createStripeCheckoutSession } from "../payments/stripe.checkout";
import { zoneFromCountry } from "../shipping/shippingRates.service";

import type { EventCheckoutBody } from "./event-checkout.schema";
import { EVENT_CHECKOUT_LINE1, newGuestEmail } from "./event-guest";
import { prepareEventCheckoutVariant } from "./events.service";
import { PAY_AT_VENUE_MAX_PEOPLE, checkPayAtVenue, venuePriceInPaise } from "./pay-at-venue";

/** Shorter than the 15 minute payment window, so a cached order is always still payable. */
const IDEMPOTENCY_TTL_SEC = 10 * 60;
const DAY_MS = 24 * 60 * 60 * 1000;

function refuse(message: string, code: string, statusCode = 400): Error {
  return Object.assign(new Error(message), { statusCode, code });
}

async function loadOpenEvent(slug: string) {
  const event = await prisma.event.findFirst({
    where: { slug, status: "PUBLISHED" },
    select: { id: true, startDate: true, endDate: true, extra: true }
  });
  if (!event) throw refuse("This event could not be found.", "EVENT_NOT_FOUND", 404);
  // Same rule as the event page: open until the end, or for a day after the start.
  const closes = event.endDate ?? new Date(event.startDate.getTime() + DAY_MS);
  if (closes < new Date()) throw refuse("Registration for this event has closed.", "EVENT_CLOSED");

  const prepared = await prepareEventCheckoutVariant(slug);
  const offer = prepared
    ? await prisma.digitalCheckoutOffer.findUnique({ where: { id: prepared.digitalOfferId } })
    : null;
  if (!offer) throw refuse("Online registration is not available for this event.", "CHECKOUT_UNAVAILABLE");
  return { event, offer };
}

/** Whether these people may pay at the venue, and what they would pay there. */
export async function eventCheckoutOptions(slug: string, people: number) {
  const { event, offer } = await loadOpenEvent(slug);
  const reason = await checkPayAtVenue(prisma, [{ quantity: people, digitalOffer: offer }]);
  return {
    venueAllowed: !reason,
    venueReason: reason,
    venueMaxPeople: PAY_AT_VENUE_MAX_PEOPLE,
    venueUnitInPaise: venuePriceInPaise(event.extra) ?? offer.saleInPaise
  };
}

type Cached = { fingerprint: string; result: CreateCheckoutResult & { email: string } };

/** Register for one event without the cart, an address or an account. */
export async function createEventCheckout(
  req: Request,
  body: EventCheckoutBody
): Promise<CreateCheckoutResult & { email: string }> {
  const header = req.headers["idempotency-key"];
  const idempotencyKey = typeof header === "string" ? header.trim().slice(0, 100) : "";
  const redis = idempotencyKey ? getRedisConnection() : null;
  const cacheKey = `event-checkout:idem:${idempotencyKey}`;
  const fingerprint = [body.event, body.people, body.name, body.phone, body.country, body.paymentMethod].join("|");
  if (redis) {
    const raw = await redis.get(cacheKey);
    const cached = raw ? (JSON.parse(raw) as Cached) : null;
    if (cached?.fingerprint === fingerprint) return cached.result;
  }

  const { event, offer } = await loadOpenEvent(body.event);
  const atVenue = body.paymentMethod === "venue";
  const zone = zoneFromCountry(body.country);
  const lines = [{ quantity: body.people, digitalOffer: offer }];

  const unit = (atVenue && zone === "IN" ? venuePriceInPaise(event.extra) : null) ?? requireDigitalOfferPrice(offer, zone);
  const total = unit * body.people;
  const currency = zone === "IN" ? "INR" : "USD";

  const { userId } = await resolveCartContext(req, "read");
  const account = userId
    ? await prisma.user.findFirst({ where: { id: userId, deletedAt: null }, select: { email: true } })
    : null;
  const email = account?.email.trim().toLowerCase() || newGuestEmail();
  const uaHeader = req.headers["user-agent"];
  const userAgent = typeof uaHeader === "string" ? uaHeader : null;

  const provider = atVenue
    ? ("COD" as const)
    : body.paymentMethod === "razorpay"
      ? ("RAZORPAY" as const)
      : body.paymentMethod === "stripe"
        ? ("STRIPE" as const)
        : ("PAYPAL" as const);

  const address = {
    fullName: body.name,
    phone: body.phone,
    line1: EVENT_CHECKOUT_LINE1,
    line2: null,
    city: "",
    // GST on event entry follows where the event is held, not where the guest lives.
    state: zone === "IN" ? sellerStateCode() : "",
    postalCode: "",
    country: body.country
  };

  const place = async (orderNumber: string) => {
    const orderId = randomUUID();
    const rzp =
      provider === "RAZORPAY"
        ? await createRazorpayOrder({
            amountInMinorUnits: total,
            currency,
            receipt: orderNumber.replace(/[^a-zA-Z0-9]/g, "").slice(0, 40),
            notes: { order_id: orderId, order_number: orderNumber },
            idempotencyKey: `${orderId}:${Date.now()}`
          })
        : null;

    const payment = await prisma.$transaction(async (tx) => {
      if (atVenue) {
        // Queue bookings for the same event so two cannot take the last places.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${event.id}))`;
        const full = await checkPayAtVenue(tx, lines);
        if (full) throw refuse(full, "PAY_AT_VENUE_NOT_ALLOWED");
      }
      const now = new Date();
      await tx.order.create({
        data: {
          id: orderId,
          orderNumber,
          customerId: userId,
          email,
          phone: body.phone,
          // Booked but unpaid at the venue: no invoice until staff mark the money as collected.
          status: atVenue ? "PAID" : "PENDING_PAYMENT",
          paymentStatus: "PENDING",
          placedAt: atVenue ? now : null,
          subtotalInPaise: total,
          grandTotalInPaise: total,
          currency,
          shippingZone: zone,
          reportingTotalInInrPaise: reportingNetSalesInrPaiseFromOrder(currency, total, 0, 0),
          items: {
            create: {
              digitalOfferId: offer.id,
              skuSnapshot: offer.sku,
              nameSnapshot: offer.title,
              qtyOrdered: body.people,
              warehouseFulfillmentQty: 0,
              dropShipFulfillmentQty: 0,
              unitPriceInPaise: unit,
              lineTotalInPaise: total
            }
          },
          addresses: { create: [{ ...address, type: "SHIPPING" }, { ...address, type: "BILLING" }] },
          statusHistory: {
            create: {
              fromStatus: null,
              toStatus: atVenue ? "PAID" : "PENDING_PAYMENT",
              reason: atVenue ? "Booked — pay at venue" : "Event registration — awaiting payment"
            }
          }
        }
      });
      await createOrderAttributionInTx(tx, orderId, body.attribution, userAgent);
      return tx.payment.create({
        data: {
          orderId,
          provider,
          providerOrderId: rzp?.id ?? null,
          amountInPaise: total,
          currency,
          status: "PENDING",
          rawPayload: {
            ...(atVenue ? { payAtVenue: true, placedAt: now.toISOString() } : { createdAt: now.toISOString() })
          } as Prisma.InputJsonValue
        }
      });
    });
    return { orderId, orderNumber, payment, rzpOrderId: rzp?.id };
  };

  let placed: Awaited<ReturnType<typeof place>> | undefined;
  for (let attempt = 0; !placed; attempt++) {
    try {
      placed = await place(await generateOrderNumber());
    } catch (err) {
      if (!isOrderNumberUniqueViolation(err) || attempt >= 2) throw err;
      await new Promise((r) => setTimeout(r, 50 + Math.random() * 100));
    }
  }

  const { orderId, orderNumber, payment } = placed;
  const base = {
    orderId,
    orderNumber,
    email,
    amountInPaise: total,
    currency,
    paymentMethod: body.paymentMethod,
    paymentProvider: provider,
    paymentId: payment.id
  };
  const session = { paymentId: payment.id, orderId, orderNumber, email, amountMinor: total, currency };

  let result: CreateCheckoutResult & { email: string };
  if (atVenue) {
    await afterVenueBooking(orderId);
    result = { ...base, codConfirmed: true };
  } else {
    // Before the gateway call, so an order whose gateway fails still expires.
    await schedulePaymentTimeout(orderId);
    if (provider === "RAZORPAY") {
      result = { ...base, razorpayKeyId: getRazorpayKeyId(), rzpOrderId: placed.rzpOrderId };
    } else if (provider === "STRIPE") {
      const stripe = await createStripeCheckoutSession({ ...session, shippingAddress: { ...address, email } });
      result = { ...base, stripeCheckoutUrl: stripe.url };
    } else {
      const paypal = await createPayPalOrder(session);
      result = { ...base, paypalApprovalUrl: paypal.approvalUrl };
    }
  }

  logger.info("event_checkout_created", { orderId, orderNumber, paymentMethod: body.paymentMethod, people: body.people });
  if (redis) {
    await redis.set(cacheKey, JSON.stringify({ fingerprint, result } satisfies Cached), "EX", IDEMPOTENCY_TTL_SEC);
  }
  return result;
}
