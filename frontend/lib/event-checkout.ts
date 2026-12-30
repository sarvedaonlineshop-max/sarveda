import { getApiBase } from "./api";
import { getAttributionCheckoutPayload } from "./attribution";
import { buildHeaders } from "./cart-api";
import { CheckoutApiError, type CreateOrderResponse } from "./checkout-api";

export const EVENT_CHECKOUT_MAX_PEOPLE = 20;
const GUEST_KEY = "sarveda_event_guest_v1";

export type EventPaymentMethod = "razorpay" | "stripe" | "paypal" | "venue";
export type EventGuest = { name: string; phone: string; country: string };
export type EventCheckoutOptions = {
  venueAllowed: boolean;
  venueReason: string | null;
  venueMaxPeople: number;
  venueUnitInPaise: number;
};
export type EventCheckoutResult = CreateOrderResponse & { email: string };

export function eventCheckoutHref(slug: string, people = 1): string {
  return `/event-checkout?${new URLSearchParams({ event: slug, people: String(people) }).toString()}`;
}

export function clampPeople(value: unknown): number {
  const n = Math.floor(Number(value));
  return Number.isFinite(n) ? Math.min(EVENT_CHECKOUT_MAX_PEOPLE, Math.max(1, n)) : 1;
}

/** Digits of the national number, forgiving a pasted country code or leading zero. */
export function nationalDigits(raw: string, dial: string): string {
  let digits = raw.replace(/\D/g, "");
  const code = dial.replace(/\D/g, "");
  if (raw.trim().startsWith("+") && digits.startsWith(code)) digits = digits.slice(code.length);
  if (dial === "+91") {
    if (digits.length === 12 && digits.startsWith("91")) digits = digits.slice(2);
    if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1);
    return digits.slice(0, 10);
  }
  return digits.slice(0, 14);
}

export function guestErrors(guest: EventGuest): { name?: string; phone?: string } {
  const errors: { name?: string; phone?: string } = {};
  if (guest.name.trim().length < 2) errors.name = "Please enter your name.";
  if (guest.country === "IN" ? !/^[6-9]\d{9}$/.test(guest.phone) : !/^\d{6,14}$/.test(guest.phone)) {
    errors.phone = guest.country === "IN" ? "Please enter a 10-digit mobile number." : "Please enter a valid mobile number.";
  }
  return errors;
}

export function loadEventGuest(): Partial<EventGuest> | null {
  try {
    return JSON.parse(window.localStorage.getItem(GUEST_KEY) ?? "null") as Partial<EventGuest> | null;
  } catch {
    return null;
  }
}

export function saveEventGuest(guest: EventGuest): void {
  try {
    window.localStorage.setItem(GUEST_KEY, JSON.stringify(guest));
  } catch {
    /* Private browsing: the guest simply types it again next time. */
  }
}

type ApiJson<T> = { success?: boolean; data?: T; error?: string; code?: string } | null;

export async function fetchEventCheckoutOptions(slug: string, people: number): Promise<EventCheckoutOptions | null> {
  const res = await fetch(`${getApiBase()}/api/events/${encodeURIComponent(slug)}/checkout-options?people=${people}`, {
    cache: "no-store"
  });
  const json = (await res.json().catch(() => null)) as ApiJson<EventCheckoutOptions>;
  return res.ok && json?.data ? json.data : null;
}

export async function createEventOrder(
  body: { event: string; people: number; name: string; phone: string; country: string; paymentMethod: EventPaymentMethod },
  idempotencyKey: string
): Promise<EventCheckoutResult> {
  let attribution: ReturnType<typeof getAttributionCheckoutPayload> = null;
  try {
    attribution = getAttributionCheckoutPayload();
  } catch {
    /* Marketing details must never block a booking. */
  }
  const res = await fetch(`${getApiBase()}/api/checkout/event`, {
    method: "POST",
    credentials: "include",
    headers: { ...buildHeaders(true), "Idempotency-Key": idempotencyKey },
    body: JSON.stringify({ ...body, ...(attribution ? { attribution } : {}) })
  });
  const json = (await res.json().catch(() => null)) as ApiJson<EventCheckoutResult>;
  if (!res.ok || !json?.success || !json.data) {
    const message =
      json?.code === "VALIDATION_ERROR" ? "Please check your name and mobile number." : json?.error;
    throw new CheckoutApiError(message || "We could not start your booking. Please try again.", json?.code ?? "CHECKOUT_ERROR", res.status);
  }
  return json.data;
}
