import type { Prisma } from "@prisma/client";

/** Most people one unpaid pay-at-venue booking may cover. */
export const PAY_AT_VENUE_MAX_PEOPLE = 10;

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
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
    people += line.quantity;
  }
  if (people > PAY_AT_VENUE_MAX_PEOPLE) {
    return `Pay at venue covers up to ${PAY_AT_VENUE_MAX_PEOPLE} people per booking. Please pay online for a larger group.`;
  }
  return null;
}
