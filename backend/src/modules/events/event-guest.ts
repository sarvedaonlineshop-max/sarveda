import { randomBytes } from "crypto";

/**
 * Event checkout asks only for a name and mobile number. Orders still need an email
 * (it doubles as the private key to the order page), so guests get a random stand-in
 * on the reserved ".invalid" domain, which can never belong to a real person.
 */
const GUEST_EMAIL_DOMAIN = "guest.sarveda.invalid";

/** Stands in for the street address on event orders and marks them as event checkouts. */
export const EVENT_CHECKOUT_LINE1 = "Event registration (no address)";

export function newGuestEmail(): string {
  return `event-${randomBytes(12).toString("hex")}@${GUEST_EMAIL_DOMAIN}`;
}

export function isGuestEmail(email: string | null | undefined): boolean {
  return (email ?? "").trim().toLowerCase().endsWith(`@${GUEST_EMAIL_DOMAIN}`);
}

/** True for orders placed through the event checkout, which never touches the cart. */
export function isEventCheckoutOrder(order: {
  addresses: Array<{ type: string; line1: string }>;
}): boolean {
  return order.addresses.some((a) => a.type === "SHIPPING" && a.line1 === EVENT_CHECKOUT_LINE1);
}
