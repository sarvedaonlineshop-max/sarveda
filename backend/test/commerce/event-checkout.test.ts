import { getCommerceMocks } from "./setup-mocks";
import { randomUUID } from "crypto";
import type { Request, Response } from "express";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const mail = vi.hoisted(() => ({ send: vi.fn().mockResolvedValue({}) }));
vi.mock("nodemailer", () => {
  const createTransport = () => ({ sendMail: mail.send });
  return { default: { createTransport }, createTransport };
});
vi.mock("../../src/modules/notifications/whatsapp", () => ({ notifyOrderWhatsApp: vi.fn() }));

import { buildInvoiceInputFromOrder, loadOrderForInvoice } from "../../src/modules/invoices/invoice.service";
import { clearCartForOrder } from "../../src/modules/cart/cart.service";
import { eventCheckoutSchema } from "../../src/modules/events/event-checkout.schema";
import { createEventCheckout, eventCheckoutOptions } from "../../src/modules/events/event-checkout.service";
import { isGuestEmail } from "../../src/modules/events/event-guest";
import { sendMail } from "../../src/modules/notifications/email";
import { getByOrderNumber } from "../../src/modules/orders/orders.controller";
import { verifyRazorpay } from "../../src/modules/payments/payments.controller";
import * as razorpay from "../../src/modules/payments/razorpay";
import { createTestProductWithInventory, prisma } from "../helpers/commerce";

const mocks = getCommerceMocks();
let slug: string;
let eventId: string;

function request(extra: Partial<Request> = {}): Request {
  return { headers: {}, query: {}, params: {}, body: {}, cookies: {}, ...extra } as unknown as Request;
}
const booking = (over: Record<string, unknown> = {}) =>
  eventCheckoutSchema.parse({
    event: slug, people: 2, name: "Asha Rao", phone: "+91 98765 43210", country: "in", paymentMethod: "razorpay", ...over
  });
const load = (id: string) =>
  prisma.order.findUniqueOrThrow({
    where: { id },
    include: { items: true, addresses: true, payments: true, customer: true, bookings: true }
  });

beforeEach(async () => {
  vi.stubEnv("RAZORPAY_KEY_ID", "rzp_test_key");
  slug = `test-event-${randomUUID().slice(0, 8)}`;
  const event = await prisma.event.create({
    data: {
      slug, title: "Test Gathering", status: "PUBLISHED", startDate: new Date(Date.now() + 86_400_000),
      priceInPaise: 50_000, priceUsdCents: 600, enrollmentMode: "BOTH",
      extra: { allowPayAtVenue: true, payAtVenuePriceInPaise: 55_000 }
    }
  });
  eventId = event.id;
  mail.send.mockClear();
  mocks.createStripeCheckoutSession.mockClear();
});
afterAll(() => prisma.$disconnect());

describe("event checkout input", () => {
  it("needs only a name and mobile number", () => {
    expect(booking()).toMatchObject({ name: "Asha Rao", phone: "+919876543210", country: "IN" });
  });
  it.each([
    [{ name: " " }], [{ phone: "+9112345" }], [{ phone: "9876543210" }], [{ people: 0 }], [{ people: 21 }],
    [{ paymentMethod: "stripe" }], [{ paymentMethod: "cod" }], [{ country: "US", phone: "+12025550123" }]
  ])("refuses %j", (over) => {
    expect(() => booking(over)).toThrow();
  });
});

describe("event checkout orders", () => {
  it("creates an unpaid order at the online price, with GST for the event's state", async () => {
    const result = await createEventCheckout(request(), booking());
    expect(result).toMatchObject({ amountInPaise: 100_000, currency: "INR", paymentProvider: "RAZORPAY" });
    expect(result.rzpOrderId).toBeTruthy();
    expect(isGuestEmail(result.email)).toBe(true);
    const order = await load(result.orderId);
    expect(order).toMatchObject({ status: "PENDING_PAYMENT", phone: "+919876543210", customerId: null });
    expect(order.items[0]).toMatchObject({ qtyOrdered: 2, unitPriceInPaise: 50_000 });
    const invoice = buildInvoiceInputFromOrder((await loadOrderForInvoice(result.orderId))!);
    expect(invoice).toMatchObject({ interState: false, isGstApplicable: true, buyerEmail: "+919876543210" });
  });

  it("charges dollars outside India", async () => {
    const result = await createEventCheckout(
      request(), booking({ country: "US", phone: "+12025550123", paymentMethod: "stripe" })
    );
    expect(result).toMatchObject({ amountInPaise: 1200, currency: "USD" });
    expect(result.stripeCheckoutUrl).toBeTruthy();
  });

  it("books at the venue price, once per guest order, without emailing a stand-in address", async () => {
    const a = await createEventCheckout(request(), booking({ paymentMethod: "venue" }));
    const b = await createEventCheckout(request(), booking({ paymentMethod: "venue", name: "Second Guest" }));
    const [first, second] = [await load(a.orderId), await load(b.orderId)];
    expect(first).toMatchObject({ status: "PAID", paymentStatus: "PENDING", grandTotalInPaise: 110_000 });
    expect(first.customer).toMatchObject({ name: "Asha Rao", phone: null });
    expect(first.bookings).toHaveLength(1);
    expect(second.bookings).toHaveLength(1);
    await sendMail(a.email, "x", "<p>x</p>");
    expect(mail.send).not.toHaveBeenCalled();
  });

  it("refuses venue booking for large groups and closed events", async () => {
    await expect(createEventCheckout(request(), booking({ paymentMethod: "venue", people: 11 }))).rejects.toMatchObject({
      code: "PAY_AT_VENUE_NOT_ALLOWED"
    });
    expect(await eventCheckoutOptions(slug, 11)).toMatchObject({ venueAllowed: false });
    expect(await eventCheckoutOptions(slug, 2)).toMatchObject({ venueAllowed: true, venueUnitInPaise: 55_000 });
    await prisma.event.update({ where: { id: eventId }, data: { startDate: new Date(Date.now() - 2 * 86_400_000) } });
    await expect(createEventCheckout(request(), booking())).rejects.toMatchObject({ code: "EVENT_CLOSED" });
  });

  it("marks a paid registration, shows it publicly, and leaves shop items in the cart", async () => {
    const user = await prisma.user.create({ data: { email: `u-${randomUUID()}@example.com`, name: "Shopper" } });
    const bundle = await createTestProductWithInventory({ onHand: 5, reserved: 0 });
    const cart = await prisma.cart.create({
      data: { userId: user.id, items: { create: { variantId: bundle.variantId, quantity: 1 } } }
    });
    const req = request({ authUser: { id: user.id, email: user.email, role: "CUSTOMER" } } as Partial<Request>);
    const result = await createEventCheckout(req, booking());
    expect(result.email).toBe(user.email);

    vi.spyOn(razorpay, "verifyPayment").mockReturnValue(undefined as never);
    const json = vi.fn();
    const res = { json, status: () => ({ json }) } as unknown as Response;
    const next = vi.fn();
    await verifyRazorpay(
      { ...req, body: { razorpay_order_id: result.rzpOrderId, razorpay_payment_id: `pay_${randomUUID()}`, razorpay_signature: "s" } } as Request,
      res, next
    );
    expect(next).not.toHaveBeenCalled();
    const paid = await load(result.orderId);
    expect(paid).toMatchObject({ status: "PAID", paymentStatus: "CAPTURED" });
    expect(paid.bookings).toHaveLength(1);
    await clearCartForOrder(result.orderId);
    expect(await prisma.cartItem.count({ where: { cartId: cart.id } })).toBe(1);

    await getByOrderNumber(
      request({ params: { orderNumber: result.orderNumber }, query: { email: result.email } } as Partial<Request>), res, next
    );
    expect(json.mock.lastCall?.[0].data.order).toMatchObject({
      eventCheckout: true, guestEmail: false, registration: { slug, people: 2 }
    });
  });
});
