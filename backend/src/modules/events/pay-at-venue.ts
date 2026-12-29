import type { Prisma } from "@prisma/client";

/** Most people one unpaid pay-at-venue booking may cover. */
export const PAY_AT_VENUE_MAX_PEOPLE = 10;
/** Most pay-at-venue places per event. Online payment is never limited by this. */
export const PAY_AT_VENUE_SEAT_LIMIT = 200;

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

/** Rupee price per person when paid at the venue, or null to charge the normal price. */
export function venuePriceInPaise(extra: unknown): number | null {
  const price = asRecord(extra).payAtVenuePriceInPaise;
  return typeof price === "number" && Number.isInteger(price) && price > 0 ? price : null;
}

export function eventAllowsPayAtVenue(extra: unknown): boolean {
  return asRecord(extra).allowPayAtVenue === true;
}

/** Pay-at-venue reuses the COD provider and is told apart by this payload flag. */
export function isPayAtVenuePayment(payment: { rawPayload?: unknown }): boolean {
  return asRecord(payment.rawPayload).payAtVenue === true;
}

/** Booked but money not yet collected: no invoice, and not revenue. */
export function isUnpaidVenueOrder(order: {
  paymentStatus: string;
  payments?: Array<{ rawPayload?: unknown }> | null;
}): boolean {
  return order.paymentStatus !== "CAPTURED" && (order.payments ?? []).some(isPayAtVenuePayment);
}

export function unpaidVenueOrderWhere(): Prisma.OrderWhereInput {
  return {
    paymentStatus: "PENDING",
    payments: { some: { rawPayload: { path: ["payAtVenue"], equals: true } } }
  };
}

export type PayAtVenueLine = {
  quantity: number;
  digitalOffer?: { kind: string; eventId: string | null } | null;
};

export type PayAtVenueEvent = { id: string; extra: unknown; startDate: Date; endDate: Date | null };

/** Why this cart cannot be paid at the venue, or null when it can. */
export function payAtVenueBlocker(
  lines: PayAtVenueLine[],
  events: PayAtVenueEvent[],
  booked: Record<string, number> = {},
  now = new Date()
): string | null {
  if (!lines.length) return "Your cart is empty.";
  let people = 0;
  for (const line of lines) {
    const offer = line.digitalOffer;
    const event = offer?.kind === "EVENT" ? events.find((e) => e.id === offer.eventId) : undefined;
    if (!event || !eventAllowsPayAtVenue(event.extra)) {
      return "Pay at venue is not available for this order.";
    }
    const closes = event.endDate ?? new Date(event.startDate.getTime() + 6 * 60 * 60 * 1000);
    if (closes < now) return "Registration for this event has closed.";
    const left = PAY_AT_VENUE_SEAT_LIMIT - (booked[event.id] ?? 0);
    if (line.quantity > left) {
      return left > 0
        ? `Only ${left} pay at venue ${left === 1 ? "place is" : "places are"} left. Please reduce the number or pay online.`
        : "Pay at venue places are full. Please pay online to register.";
    }
    people += line.quantity;
  }
  if (people > PAY_AT_VENUE_MAX_PEOPLE) {
    return `Pay at venue covers up to ${PAY_AT_VENUE_MAX_PEOPLE} people per booking. Please pay online for a larger group.`;
  }
  return null;
}

/** Why this cart cannot be paid at the venue, reading the events and places already taken. */
export async function checkPayAtVenue(
  db: Prisma.TransactionClient,
  lines: PayAtVenueLine[]
): Promise<string | null> {
  const ids = lines.flatMap((l) => (l.digitalOffer?.eventId ? [l.digitalOffer.eventId] : []));
  const events = await db.event.findMany({
    where: { id: { in: ids } },
    select: { id: true, extra: true, startDate: true, endDate: true }
  });
  const booked: Record<string, number> = {};
  for (const event of events) {
    const taken = await db.orderItem.aggregate({
      _sum: { qtyOrdered: true },
      where: {
        digitalOffer: { eventId: event.id },
        order: {
          deletedAt: null,
          status: { notIn: ["CANCELLED", "REFUNDED"] },
          payments: { some: { rawPayload: { path: ["payAtVenue"], equals: true } } }
        }
      }
    });
    booked[event.id] = taken._sum.qtyOrdered ?? 0;
  }
  return payAtVenueBlocker(lines, events, booked);
}

/** Venue price per event id, for the events that set one. */
export async function venuePrices(
  db: Prisma.TransactionClient,
  lines: PayAtVenueLine[]
): Promise<Map<string, number>> {
  const ids = lines.flatMap((l) => (l.digitalOffer?.eventId ? [l.digitalOffer.eventId] : []));
  const events = await db.event.findMany({ where: { id: { in: ids } }, select: { id: true, extra: true } });
  return new Map(
    events.flatMap((e) => {
      const price = venuePriceInPaise(e.extra);
      return price ? [[e.id, price] as const] : [];
    })
  );
}
