import { randomUUID } from "crypto";

import type { Request } from "express";

import { isEventCheckoutOrder } from "../events/event-guest";
import { prisma } from "../../config/db";
import { clearAbandonedCartEmailDedup } from "../../jobs/abandonedNotificationJob";
import {
  assertFulfillmentAllowed,
  customerMaxLineQty,
  getVariantFulfillmentAvailability,
  isCustomerSellable,
  variantFulfillmentInputFromVariant
} from "../inventory/variant-fulfillment-availability";
import { unitMinorForZone } from "../../utils/variantPricing";
import { isDigitalLine, isDigitalOnlyCart } from "../../utils/digitalCart";
import {
  assertDigitalOfferPurchasable,
  DIGITAL_PRICE_UNAVAILABLE_MESSAGE,
  priceForDigitalOffer
} from "../../utils/digital-checkout-offer";
import { couponUserMessage, resolveCartCouponDiscount } from "../coupons/coupon.service";
import { currencyForZone, zoneFromCountry } from "../shipping/shippingRates.service";
import { rekeyGuestJourney, syncCartPresence } from "../shopper/shopper-journey";

const CART_HEADER = "x-sarveda-cart-session";
/** Event tickets can cover more than one person. Courses stay at one seat. */
export const EVENT_SEAT_MAX = 20;

function digitalSeatLimit(kind: string | null | undefined): number {
  return kind === "EVENT" ? EVENT_SEAT_MAX : 1;
}

function digitalSeatQuantity(kind: string | null | undefined, quantity: number): number {
  const limit = digitalSeatLimit(kind);
  if (!Number.isFinite(quantity) || quantity < 1) return 1;
  return Math.min(limit, Math.floor(quantity));
}

/** Reset abandoned-cart email flag when shopper changes the cart. */
async function markCartMutated(cartId: string): Promise<void> {
  await clearAbandonedCartEmailDedup(cartId);
  await prisma.cart.update({
    where: { id: cartId },
    data: { abandonedEmailSentAt: null }
  });
  await syncCartPresence(cartId);
}

export type CartContext = {
  cartId: string;
  sessionId: string | null;
  /** New session id to return to client (first request only) */
  newSessionId?: string;
};

function normalizeSessionHeader(req: Request): string | undefined {
  const h = req.headers[CART_HEADER] ?? req.headers[CART_HEADER.toLowerCase() as keyof typeof req.headers];
  if (typeof h === "string" && h.length > 0 && h.length < 200) {
    return h.trim();
  }
  return undefined;
}

export type ResolveMode = "read" | "write";

/** One-time merge of guest session cart into the logged-in user's cart (login / explicit merge only). */
export async function mergeGuestCartIntoUser(
  userCartId: string,
  guestSessionId: string
): Promise<void> {
  const guestCart = await prisma.cart.findUnique({
    where: { sessionId: guestSessionId },
    include: { items: true }
  });
  if (!guestCart || guestCart.id === userCartId || guestCart.items.length === 0) {
    return;
  }

  for (const item of guestCart.items) {
    if (item.digitalOfferId) {
      const offer = await prisma.digitalCheckoutOffer.findUnique({
        where: { id: item.digitalOfferId }
      });
      if (!offer || offer.saleInPaise <= 0) continue;
      const quantity = digitalSeatQuantity(offer.kind, item.quantity);
      await prisma.cartItem.upsert({
        where: {
          cartId_digitalOfferId: { cartId: userCartId, digitalOfferId: item.digitalOfferId }
        },
        create: {
          cartId: userCartId,
          digitalOfferId: item.digitalOfferId,
          variantId: null,
          quantity
        },
        update: { quantity }
      });
      continue;
    }

    if (!item.variantId) continue;

    const variant = await prisma.productVariant.findUnique({
      where: { id: item.variantId },
      include: { inventory: true }
    });

    const input = variant ? variantFulfillmentInputFromVariant(variant) : null;
    if (!input || !isCustomerSellable(input)) continue;

    const existing = await prisma.cartItem.findUnique({
      where: {
        cartId_variantId: { cartId: userCartId, variantId: item.variantId }
      },
      select: { quantity: true }
    });

    const rawMerged = (existing?.quantity ?? 0) + item.quantity;
    const allocation = getVariantFulfillmentAvailability(input, rawMerged);
    const mergedQty = allocation.sellable ? allocation.requestedQty : 0;

    if (mergedQty < 1) continue;

    await prisma.cartItem.upsert({
      where: {
        cartId_variantId: { cartId: userCartId, variantId: item.variantId }
      },
      create: {
        cartId: userCartId,
        variantId: item.variantId,
        quantity: mergedQty
      },
      update: {
        quantity: mergedQty
      }
    });
  }

  await prisma.cartItem.deleteMany({ where: { cartId: guestCart.id } });
  await prisma.cart.update({
    where: { id: guestCart.id },
    data: { couponCode: null }
  });
  await prisma.cart.delete({ where: { id: guestCart.id } });
  const userCart = await prisma.cart.findUnique({
    where: { id: userCartId },
    select: { userId: true }
  });
  if (userCart?.userId) await rekeyGuestJourney(userCart.userId, guestSessionId);
  await markCartMutated(userCartId);
}

export async function resolveCartContext(
  req: Request,
  mode: ResolveMode = "write"
): Promise<{
  cartId: string | null;
  sessionId: string | null;
  newSessionId?: string;
  userId: string | null;
}> {
  const userId = req.authUser?.id ?? null;
  const headerSession = normalizeSessionHeader(req);

  if (userId) {
    let cart = await prisma.cart.findUnique({
      where: { userId },
      select: { id: true, sessionId: true }
    });

    if (!cart) {
      cart = await prisma.cart.create({
        data: { userId },
        select: { id: true, sessionId: true }
      });
    }

    // Guest session header is ignored here — merge only via POST /api/cart/merge-session on login.

    return { cartId: cart.id, sessionId: cart.sessionId, userId };
  }

  if (mode === "read" && !headerSession) {
    return { cartId: null, sessionId: null, userId: null };
  }

  if (!headerSession && mode === "write") {
    const sessionId = randomUUID();
    const cart = await prisma.cart.create({
      data: { sessionId },
      select: { id: true }
    });
    return { cartId: cart.id, sessionId, newSessionId: sessionId, userId: null };
  }

  const sessionId = headerSession!;
  let cart = await prisma.cart.findUnique({
    where: { sessionId },
    select: { id: true }
  });

  if (!cart) {
    if (mode === "read") {
      return { cartId: null, sessionId, userId: null };
    }
    cart = await prisma.cart.create({
      data: { sessionId },
      select: { id: true }
    });
  }

  return { cartId: cart.id, sessionId, userId: null };
}

function variantLabel(
  rows: Array<{
    attributeValue?: { value: string; attribute?: { name: string } | null } | null;
  }>
): string | null {
  if (!rows.length) return null;
  const parts = rows
    .map((row) => {
      const value = row.attributeValue?.value;
      const name = row.attributeValue?.attribute?.name;
      if (!value) return null;
      return name ? `${name}: ${value}` : value;
    })
    .filter(Boolean);
  return parts.length ? parts.join(" · ") : null;
}

export async function getCartPayload(
  cartId: string | null,
  shippingCountry?: string,
  opts?: { userId?: string | null; email?: string | null }
) {
  const zone = zoneFromCountry(shippingCountry ?? "IN");
  const currency = currencyForZone(zone);

  if (!cartId) {
    return {
      items: [],
      subtotalInPaise: 0,
      itemCount: 0,
      currency,
      discountInPaise: 0,
      totalInPaise: 0,
      coupon: null as null | {
        code: string;
        type: string;
        value: number;
        discountInPaise: number;
      },
      couponRejected: null as null | { code: string; message: string },
      isDigitalOnly: false,
      pricingMessage: null as string | null
    };
  }

  const cart = await prisma.cart.findUnique({
    where: { id: cartId },
    include: {
      items: {
        orderBy: { id: "asc" },
        include: {
          variant: {
            include: {
              productRel: {
                include: {
                  images: { where: { isPrimary: true }, take: 1 }
                }
              },
              attributeValues: {
                include: {
                  attributeValue: { include: { attribute: true } }
                }
              },
              inventory: true
            }
          },
          digitalOffer: {
            include: {
              course: { select: { slug: true } },
              event: { select: { slug: true } }
            }
          }
        }
      }
    }
  });

  if (!cart) {
    return {
      items: [],
      subtotalInPaise: 0,
      itemCount: 0,
      currency,
      discountInPaise: 0,
      totalInPaise: 0,
      coupon: null,
      isDigitalOnly: false,
      pricingMessage: null
    };
  }

  type ItemOut = {
    id: string;
    variantId: string | null;
    digitalOfferId: string | null;
    productSlug: string;
    productName: string;
    quantity: number;
    unitPriceInPaise: number;
    variantLabel: string | null;
    primaryImageUrl: string | null;
    maxQuantity: number | null;
    dropShipEnabled: boolean;
    warehouseAvailable: number | null;
    isDigital: boolean;
    priceUnavailable?: boolean;
  };

  const items: ItemOut[] = [];
  let subtotalInPaise = 0;
  let itemCount = 0;
  let pricingMessage: string | null = null;

  for (const row of cart.items) {
    if (row.digitalOfferId && row.digitalOffer) {
      const offer = row.digitalOffer;
      const price = priceForDigitalOffer(offer, zone);
      const slug = offer.course?.slug ?? offer.event?.slug ?? offer.sku;
      itemCount += row.quantity;
      if (price == null) {
        pricingMessage = DIGITAL_PRICE_UNAVAILABLE_MESSAGE;
        items.push({
          id: row.id,
          variantId: null,
          digitalOfferId: offer.id,
          productSlug: slug,
          productName: offer.title,
          quantity: row.quantity,
          unitPriceInPaise: 0,
          variantLabel: offer.kind === "COURSE" ? "Course" : "Event",
          primaryImageUrl: offer.imageUrl,
          maxQuantity: digitalSeatLimit(offer.kind),
          dropShipEnabled: false,
          warehouseAvailable: null,
          isDigital: true,
          priceUnavailable: true
        });
        continue;
      }
      const line = price * row.quantity;
      subtotalInPaise += line;
      items.push({
        id: row.id,
        variantId: null,
        digitalOfferId: offer.id,
        productSlug: slug,
        productName: offer.title,
        quantity: row.quantity,
        unitPriceInPaise: price,
        variantLabel: offer.kind === "COURSE" ? "Course" : "Event",
        primaryImageUrl: offer.imageUrl,
        maxQuantity: digitalSeatLimit(offer.kind),
        dropShipEnabled: false,
        warehouseAvailable: null,
        isDigital: true
      });
      continue;
    }

    const v = row.variant;
    const p = v?.productRel;
    if (!v || !p) continue;

    const img = p.images[0]?.url ?? null;
    const price = unitMinorForZone(v, zone);
    const line = price * row.quantity;
    subtotalInPaise += line;
    itemCount += row.quantity;

    const inv = v.inventory;
    const fulfillmentInput = variantFulfillmentInputFromVariant(v);
    const maxQty = customerMaxLineQty(fulfillmentInput);
    const warehouseAvailable = inv ? Math.max(0, inv.onHand - inv.reserved) : null;

    items.push({
      id: row.id,
      variantId: v.id,
      digitalOfferId: null,
      productSlug: p.slug,
      productName: p.name,
      quantity: row.quantity,
      unitPriceInPaise: price,
      variantLabel: variantLabel(v.attributeValues) ?? "Standard",
      primaryImageUrl: img,
      maxQuantity: v.dropShipEnabled ? null : maxQty,
      dropShipEnabled: v.dropShipEnabled,
      warehouseAvailable,
      isDigital: isDigitalLine(v)
    });
  }

  const isDigitalOnly = isDigitalOnlyCart(
    cart.items.map((row) => ({
      variantId: row.variantId,
      digitalOfferId: row.digitalOfferId,
      variant: row.variant,
      digitalOffer: row.digitalOffer
    }))
  );
  const hasDigital = items.some((item) => item.digitalOfferId);
  if (!pricingMessage && !isDigitalOnly && zone === "GB" && hasDigital) {
    pricingMessage =
      "This course is billed in dollars and cannot be checked out with UK products. Remove one and pay for the course on its own.";
    for (const item of items) {
      if (!item.digitalOfferId || item.priceUnavailable) continue;
      subtotalInPaise -= item.unitPriceInPaise * item.quantity;
      item.unitPriceInPaise = 0;
      item.priceUnavailable = true;
    }
  }

  let discountInPaise = 0;
  let coupon: {
    code: string;
    type: string;
    value: number;
    discountInPaise: number;
  } | null = null;
  let couponRejected: { code: string; message: string } | null = null;

  if (cart.couponCode) {
    if (!opts?.userId) {
      couponRejected = {
        code: cart.couponCode,
        message: "Sign in to your Sarveda account to use coupon codes."
      };
      await prisma.cart.update({
        where: { id: cartId },
        data: { couponCode: null }
      });
    } else {
      try {
        const resolved = await resolveCartCouponDiscount(subtotalInPaise, cart.couponCode, {
          userId: opts.userId
        });
        discountInPaise = resolved.discountInPaise;
        coupon = resolved.coupon;
      } catch (err) {
        couponRejected = {
          code: cart.couponCode,
          message: couponUserMessage(err, "This coupon is not valid for your cart.")
        };
        await prisma.cart.update({
          where: { id: cartId },
          data: { couponCode: null }
        });
      }
    }
  }

  const totalInPaise = Math.max(0, subtotalInPaise - discountInPaise);
  const pricedCurrency = isDigitalOnly && zone !== "IN" ? "USD" : currency;

  return {
    items,
    subtotalInPaise,
    itemCount,
    currency: pricedCurrency,
    discountInPaise,
    totalInPaise,
    coupon,
    couponRejected,
    isDigitalOnly,
    pricingMessage
  };
}

export async function addCartItem(
  cartId: string,
  input: { variantId?: string; digitalOfferId?: string; quantity: number }
): Promise<void> {
  const quantity = input.quantity;

  if (input.digitalOfferId) {
    const offer = await prisma.digitalCheckoutOffer.findUnique({
      where: { id: input.digitalOfferId }
    });
    if (!offer) {
      const e = new Error("Digital offer not found") as Error & {
        statusCode: number;
        code: string;
      };
      e.statusCode = 404;
      e.code = "NOT_FOUND";
      throw e;
    }
    assertDigitalOfferPurchasable(offer);

    const existing = await prisma.cartItem.findUnique({
      where: {
        cartId_digitalOfferId: { cartId, digitalOfferId: offer.id }
      }
    });
    const seatQty = digitalSeatQuantity(offer.kind, quantity);
    if (offer.kind !== "EVENT" && quantity > 1) {
      const e = new Error("Digital items are limited to quantity 1") as Error & {
        statusCode: number;
        code: string;
      };
      e.statusCode = 400;
      e.code = "DIGITAL_QTY";
      throw e;
    }
    if (offer.kind === "EVENT" && quantity > seatQty) {
      const e = new Error(`Event seats are limited to ${seatQty}`) as Error & {
        statusCode: number;
        code: string;
      };
      e.statusCode = 400;
      e.code = "DIGITAL_QTY";
      throw e;
    }

    // Register / Pay again should continue to checkout when the seat is already in the cart.
    // Event seats can still be changed to the count chosen on the event page.
    if (offer.kind !== "EVENT" && (existing?.quantity ?? 0) >= 1) {
      return;
    }

    await prisma.cartItem.upsert({
      where: {
        cartId_digitalOfferId: { cartId, digitalOfferId: offer.id }
      },
      create: { cartId, digitalOfferId: offer.id, quantity: seatQty, variantId: null },
      update: { quantity: seatQty }
    });
    await markCartMutated(cartId);
    return;
  }

  const variantId = input.variantId!;
  const variant = await prisma.productVariant.findFirst({
    where: {
      id: variantId,
      status: "ACTIVE",
      productRel: { deletedAt: null, status: "ACTIVE" }
    },
    include: { inventory: true }
  });

  if (!variant) {
    const e = new Error("Variant not found or unavailable") as Error & {
      statusCode: number;
      code: string;
    };
    e.statusCode = 400;
    e.code = "INVALID_VARIANT";
    throw e;
  }

  const fulfillmentInput = variantFulfillmentInputFromVariant(variant);
  if (!isCustomerSellable(fulfillmentInput)) {
    const e = new Error("Out of stock") as Error & { statusCode: number; code: string };
    e.statusCode = 400;
    e.code = "OUT_OF_STOCK";
    throw e;
  }

  const existing = await prisma.cartItem.findUnique({
    where: {
      cartId_variantId: { cartId, variantId }
    }
  });

  const nextQty = (existing?.quantity ?? 0) + quantity;
  assertFulfillmentAllowed(fulfillmentInput, nextQty);

  await prisma.cartItem.upsert({
    where: {
      cartId_variantId: { cartId, variantId }
    },
    create: { cartId, variantId, quantity: nextQty },
    update: { quantity: nextQty }
  });
  await markCartMutated(cartId);
}

/** Set exact line quantity (create or replace) — used for reorder-from-cancelled. */
export async function setCartItemQuantity(
  cartId: string,
  variantId: string,
  quantity: number
): Promise<void> {
  if (quantity < 1) {
    await prisma.cartItem.deleteMany({ where: { cartId, variantId } });
    await markCartMutated(cartId);
    return;
  }

  const variant = await prisma.productVariant.findFirst({
    where: {
      id: variantId,
      status: "ACTIVE",
      productRel: { deletedAt: null, status: "ACTIVE" }
    },
    include: { inventory: true }
  });

  if (!variant) {
    const e = new Error("Variant not found or unavailable") as Error & {
      statusCode: number;
      code: string;
    };
    e.statusCode = 400;
    e.code = "INVALID_VARIANT";
    throw e;
  }

  const fulfillmentInput = variantFulfillmentInputFromVariant(variant);
  assertFulfillmentAllowed(fulfillmentInput, quantity);

  await prisma.cartItem.upsert({
    where: { cartId_variantId: { cartId, variantId } },
    create: { cartId, variantId, quantity },
    update: { quantity }
  });
  await markCartMutated(cartId);
}

export async function updateCartItemQuantity(
  cartId: string,
  input: { variantId?: string; digitalOfferId?: string; quantity: number }
): Promise<void> {
  const { quantity } = input;

  if (input.digitalOfferId) {
    if (quantity < 1) {
      await prisma.cartItem.deleteMany({
        where: { cartId, digitalOfferId: input.digitalOfferId }
      });
      await markCartMutated(cartId);
      return;
    }
    const row = await prisma.cartItem.findUnique({
      where: {
        cartId_digitalOfferId: { cartId, digitalOfferId: input.digitalOfferId }
      },
      include: { digitalOffer: { select: { kind: true } } }
    });
    if (!row) {
      const e = new Error("Cart line not found") as Error & { statusCode: number; code: string };
      e.statusCode = 404;
      e.code = "NOT_FOUND";
      throw e;
    }
    const kind = row.digitalOffer?.kind ?? "COURSE";
    const seatQty = digitalSeatQuantity(kind, quantity);
    if (kind !== "EVENT" && quantity > 1) {
      const e = new Error("Digital items are limited to quantity 1") as Error & {
        statusCode: number;
        code: string;
      };
      e.statusCode = 400;
      e.code = "DIGITAL_QTY";
      throw e;
    }
    if (kind === "EVENT" && quantity > seatQty) {
      const e = new Error(`Event seats are limited to ${seatQty}`) as Error & {
        statusCode: number;
        code: string;
      };
      e.statusCode = 400;
      e.code = "DIGITAL_QTY";
      throw e;
    }
    await prisma.cartItem.update({
      where: {
        cartId_digitalOfferId: { cartId, digitalOfferId: input.digitalOfferId }
      },
      data: { quantity: seatQty }
    });
    await markCartMutated(cartId);
    return;
  }

  const variantId = input.variantId!;
  if (quantity < 1) {
    await prisma.cartItem.deleteMany({
      where: { cartId, variantId }
    });
    await markCartMutated(cartId);
    return;
  }

  const row = await prisma.cartItem.findUnique({
    where: {
      cartId_variantId: { cartId, variantId }
    },
    include: {
      variant: { include: { inventory: true } }
    }
  });

  if (!row?.variant) {
    const e = new Error("Cart line not found") as Error & { statusCode: number; code: string };
    e.statusCode = 404;
    e.code = "NOT_FOUND";
    throw e;
  }

  const fulfillmentInput = variantFulfillmentInputFromVariant(row.variant);
  assertFulfillmentAllowed(fulfillmentInput, quantity);

  await prisma.cartItem.update({
    where: {
      cartId_variantId: { cartId, variantId }
    },
    data: { quantity }
  });
  await markCartMutated(cartId);
}

export async function removeCartItem(
  cartId: string,
  input: { variantId?: string; digitalOfferId?: string }
): Promise<void> {
  if (input.digitalOfferId) {
    await prisma.cartItem.deleteMany({
      where: { cartId, digitalOfferId: input.digitalOfferId }
    });
  } else if (input.variantId) {
    await prisma.cartItem.deleteMany({
      where: { cartId, variantId: input.variantId }
    });
  }
  await markCartMutated(cartId);
}

/** Empty the shopper cart after a successful payment (guest session or logged-in cart). */
export async function clearCartForRequest(req: Request): Promise<void> {
  const { cartId } = await resolveCartContext(req, "read");
  if (!cartId) return;
  await prisma.cartItem.deleteMany({ where: { cartId } });
  await prisma.cart.update({
    where: { id: cartId },
    data: { couponCode: null, abandonedEmailSentAt: null }
  });
}

/** Clear persisted cart for the customer who placed this order (logged-in shoppers). */
export async function clearCartForOrder(orderId: string): Promise<void> {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: { customerId: true, addresses: { select: { type: true, line1: true } } }
  });
  // Event registrations never came from the cart, so shop items in it must stay.
  if (!order?.customerId || isEventCheckoutOrder(order)) return;
  const cart = await prisma.cart.findUnique({ where: { userId: order.customerId } });
  if (!cart) return;
  await prisma.cartItem.deleteMany({ where: { cartId: cart.id } });
  await prisma.cart.update({
    where: { id: cart.id },
    data: { couponCode: null, abandonedEmailSentAt: null }
  });
}

/** Clear the visitor's cart after a gateway payment, unless it was an event registration. */
export async function clearCartAfterGatewayPayment(
  req: Request,
  where: { orderNumber: string } | { id: string }
): Promise<{ eventCheckout: boolean }> {
  const order = await prisma.order.findUnique({
    where,
    select: { addresses: { select: { type: true, line1: true } } }
  });
  const eventCheckout = order ? isEventCheckoutOrder(order) : false;
  if (!eventCheckout) await clearCartForRequest(req);
  return { eventCheckout };
}
