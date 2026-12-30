"use client";

import { CalendarDays, Check, Clock, Lock, MapPin, Minus, Plus, Ticket, Wallet } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";

import { PaymentConfirmOverlay } from "@/components/checkout/PaymentConfirmOverlay";
import { usePricingZone } from "@/hooks/usePricingZone";
import { trackInitiateCheckout } from "@/lib/analytics";
import { fetchMe } from "@/lib/auth-client";
import { whatsAppSiteUrl } from "@/lib/enquiry";
import { fetchPublicOrder, pollUntilPaidOrTerminal, verifyRazorpayPayment } from "@/lib/checkout-api";
import { COUNTRIES, countryByCode } from "@/lib/countries";
import {
  EVENT_CHECKOUT_MAX_PEOPLE,
  createEventOrder,
  fetchEventCheckoutOptions,
  guestErrors,
  loadEventGuest,
  nationalDigits,
  saveEventGuest,
  type EventCheckoutOptions,
  type EventCheckoutResult,
  type EventPaymentMethod
} from "@/lib/event-checkout";
import { eventPublicHref } from "@/lib/event-public-path";
import { eventLayoutOf, royalContentOf } from "@/lib/event-royal";
import type { EventDetail } from "@/lib/event-types";
import { loadRazorpayScript } from "@/lib/load-razorpay";
import { resolveMediaUrl } from "@/lib/media-cdn";
import { formatMinorFromPaise } from "@/lib/money";
import { playPaymentSuccessChime, unlockPaymentSuccessAudio } from "@/lib/payment-success-chime";

import styles from "./EventCheckout.module.css";

const NOT_PAID =
  "The payment was not completed. Your details are still here, so you can try again. If money left your account, please do not pay again and message us on WhatsApp.";

const inIndia = (value: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", ...options }).format(new Date(value));

function Fact({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <li className="flex items-start gap-3">
      <span className="mt-0.5 shrink-0 text-[#ffd98a]">{icon}</span>
      <span className="min-w-0">{children}</span>
    </li>
  );
}

function Choice({
  checked,
  disabled,
  title,
  detail,
  price,
  badge,
  onSelect
}: {
  checked: boolean;
  disabled?: boolean;
  title: string;
  detail: string;
  price: string;
  badge?: string | null;
  onSelect: () => void;
}) {
  return (
    <label
      className={`flex items-center gap-3 rounded-2xl border-2 px-4 py-3.5 transition-colors focus-within:ring-2 focus-within:ring-brand-gold/50 ${
        disabled
          ? "cursor-not-allowed border-brand-cream-dark bg-brand-cream/50 opacity-70"
          : checked
            ? "cursor-pointer border-brand-gold bg-[#fff8e6]"
            : "cursor-pointer border-brand-cream-dark bg-white hover:border-brand-gold-mid"
      }`}
    >
      <input type="radio" name="payment" className="sr-only" checked={checked} disabled={disabled} onChange={onSelect} />
      <span
        aria-hidden
        className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${checked ? "border-brand-gold bg-brand-gold text-white" : "border-brand-muted-lt"}`}
      >
        {checked ? <Check className="h-3 w-3" strokeWidth={4} /> : null}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[15px] font-semibold text-brand-ink">
          {title}
          {badge ? (
            <span className="rounded-full bg-[#e4f1e8] px-2 py-0.5 text-xs font-semibold text-[#14543a]">{badge}</span>
          ) : null}
        </span>
        <span className="mt-0.5 block text-sm leading-snug text-brand-muted">{detail}</span>
      </span>
      <span className="shrink-0 text-base font-bold tabular-nums text-brand-ink">{price}</span>
    </label>
  );
}

const inputClass = (bad: boolean) =>
  `min-h-[52px] w-full scroll-mt-36 rounded-xl border bg-white px-4 text-base text-brand-ink placeholder:text-brand-muted-lt focus:outline-none focus:ring-2 ${
    bad ? "border-red-500 focus:ring-red-200" : "border-[#d9ccb5] focus:border-brand-gold focus:ring-brand-gold/25"
  }`;

/** Books one event with only a name and mobile number. Never reads or changes the cart. */
export function EventCheckout({ event, initialPeople }: { event: EventDetail; initialPeople: number }) {
  const router = useRouter();
  const zone = usePricingZone();
  const content = royalContentOf(event.extra);
  const royal = eventLayoutOf(event.extra) === "ROYAL";
  const poster = resolveMediaUrl(content.heroImageUrl || event.imageUrl);
  const venue = content.venueLabel.trim() || event.venue?.trim() || (event.isOnline ? "Online" : "");
  const eventHref = eventPublicHref(event);
  const closes = event.endDate ? new Date(event.endDate).getTime() : new Date(event.startDate).getTime() + 86_400_000;

  const [people, setPeople] = useState(initialPeople);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [country, setCountry] = useState("IN");
  const [method, setMethod] = useState<EventPaymentMethod>("razorpay");
  const [options, setOptions] = useState<EventCheckoutOptions | null>(null);
  const [showErrors, setShowErrors] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [closed, setClosed] = useState(false);
  const edited = useRef(false);
  const started = useRef(false);
  const tracked = useRef(false);
  const requestKey = useRef("");
  const nameRef = useRef<HTMLInputElement>(null);
  const phoneRef = useRef<HTMLInputElement>(null);

  const india = country === "IN";
  const dial = countryByCode(country)?.dial ?? "+91";
  const currency = india ? "INR" : "USD";
  const onlineUnit = india ? event.priceInPaise : event.priceUsdCents ?? 0;
  const venueUnit = india ? options?.venueUnitInPaise ?? event.priceInPaise : onlineUnit;
  const unit = method === "venue" ? venueUnit : onlineUnit;
  const money = (minor: number) => formatMinorFromPaise(minor, currency);
  const saving = venueUnit > onlineUnit ? (venueUnit - onlineUnit) * people : 0;
  const errors = guestErrors({ name, phone, country });
  const peopleLabel = `${people} ${people === 1 ? "person" : "people"}`;

  useEffect(() => setClosed(closes < Date.now()), [closes]);

  // Fill in what we already know, without overwriting anything being typed.
  useEffect(() => {
    void loadRazorpayScript();
    const saved = loadEventGuest();
    if (saved?.name) setName(saved.name);
    if (saved?.country && countryByCode(saved.country)) {
      edited.current = true;
      setCountry(saved.country);
      setPhone(saved.phone ?? "");
    }
    void fetchMe()
      .then((user) => {
        if (!user) return;
        setName((v) => v || user.name?.trim() || "");
        const mobile = nationalDigits(user.phone ?? "", "+91");
        if (/^[6-9]\d{9}$/.test(mobile) && !edited.current) setPhone((v) => v || mobile);
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!edited.current) setCountry(zone === "IN" ? "IN" : zone === "GB" ? "GB" : "US");
  }, [zone]);

  useEffect(() => {
    let cancelled = false;
    void fetchEventCheckoutOptions(event.slug, people)
      .then((next) => !cancelled && setOptions(next))
      .catch(() => !cancelled && setOptions(null));
    return () => {
      cancelled = true;
    };
  }, [event.slug, people]);

  // Keep the choice valid when the country or group size changes.
  useEffect(() => {
    setMethod((current) => {
      if (current === "venue") return options && !options.venueAllowed ? (india ? "razorpay" : "stripe") : current;
      if (india) return "razorpay";
      return current === "razorpay" ? "stripe" : current;
    });
  }, [india, options]);

  const stop = (message: string | null) => {
    started.current = false;
    setBusy(false);
    setConfirming(false);
    setError(message);
  };

  const succeed = (order: { orderNumber: string; email: string }, atVenue: boolean) => {
    void playPaymentSuccessChime(order.orderNumber);
    const q = new URLSearchParams({ orderNumber: order.orderNumber, email: order.email });
    if (atVenue) q.set("cod", "1");
    router.push(`/order/confirmed?${q.toString()}`);
  };

  const openRazorpay = (order: EventCheckoutResult) => {
    if (!window.Razorpay || !order.rzpOrderId || !order.razorpayKeyId) {
      stop("The payment window did not load. Please check your connection and try again.");
      return;
    }
    let paid = false;
    const checkout = new window.Razorpay({
      key: order.razorpayKeyId,
      amount: order.amountInPaise,
      currency: order.currency,
      order_id: order.rzpOrderId,
      name: "Sarveda",
      description: `${event.title} · ${peopleLabel}`,
      prefill: { name: name.trim(), contact: `${dial}${phone}` },
      theme: { color: royal ? "#6e1d12" : "#1c352a" },
      handler: async (response: { razorpay_payment_id: string; razorpay_order_id: string; razorpay_signature: string }) => {
        paid = true;
        setConfirming(true);
        try {
          await verifyRazorpayPayment(response);
          succeed(order, false);
        } catch {
          const state = await pollUntilPaidOrTerminal(order.orderNumber, order.email).catch(() => "STILL_PENDING");
          if (state === "PAID") return succeed(order, false);
          const q = new URLSearchParams({ orderNumber: order.orderNumber, email: order.email, outcome: "pending" });
          router.push(`/payment-failed?${q.toString()}`);
        }
      },
      modal: {
        ondismiss: () => {
          if (paid) return;
          // A UPI payment can finish just as the window closes, so look before saying it failed.
          void fetchPublicOrder(order.orderNumber, order.email)
            .catch(() => null)
            .then((latest) => (latest?.paymentStatus === "CAPTURED" ? succeed(order, false) : stop(NOT_PAID)));
        }
      }
    });
    checkout.open();
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (started.current) return;
    if (errors.name || errors.phone) {
      setShowErrors(true);
      (errors.name ? nameRef : phoneRef).current?.focus();
      return;
    }
    started.current = true;
    setBusy(true);
    setError(null);
    unlockPaymentSuccessAudio();
    saveEventGuest({ name: name.trim(), phone, country });
    if (!tracked.current) {
      tracked.current = true;
      try {
        trackInitiateCheckout({
          value: unit * people,
          currency,
          items: [{ id: event.slug, name: event.title, quantity: people, price: unit }]
        });
      } catch {
        /* Tracking must never block a booking. */
      }
    }
    try {
      if (method === "venue") setConfirming(true);
      if (method === "razorpay" && !(await loadRazorpayScript())) {
        throw new Error("The payment window did not load. Please check your connection and try again.");
      }
      requestKey.current ||= crypto.randomUUID?.() ?? `event-${Date.now()}-${Math.random().toString(36).slice(2)}`;
      const order = await createEventOrder(
        { event: event.slug, people, name: name.trim(), phone: `${dial}${phone}`, country, paymentMethod: method },
        requestKey.current
      );
      if (method === "venue") return succeed(order, true);
      if (method === "razorpay") return openRazorpay(order);
      const url = method === "stripe" ? order.stripeCheckoutUrl : order.paypalApprovalUrl;
      if (!url) throw new Error("The payment page could not be opened. Please try again.");
      window.location.href = url;
    } catch (err) {
      stop(err instanceof Error ? err.message : "We could not start your booking. Please try again.");
    }
  };

  const step = (delta: number) => setPeople((n) => Math.min(EVENT_CHECKOUT_MAX_PEOPLE, Math.max(1, n + delta)));
  const stepper = "flex h-12 w-12 items-center justify-center rounded-full bg-[#ffd98a] text-[#4a1410] transition hover:bg-[#ffe29a] disabled:opacity-40";
  const label = "mb-1.5 block text-[15px] font-semibold text-brand-ink";

  return (
    <div className="bg-brand-cream px-4 pb-24 pt-6 sm:px-6 md:pt-10">
      <PaymentConfirmOverlay open={confirming} mode={method} />
      <div className="mx-auto max-w-5xl">
        <Link href={eventHref} className="inline-flex min-h-[44px] items-center text-[15px] text-[#8a5a14] underline-offset-4 hover:underline">
          Back to the event
        </Link>

        <div className="mt-3 grid rounded-3xl shadow-card-hover lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
          <section
            className={`${royal ? styles.night : styles.forest} rounded-t-3xl px-6 py-7 sm:px-9 sm:py-9 lg:flex lg:flex-col lg:justify-center lg:rounded-l-3xl lg:rounded-tr-none`}
            aria-label="Your event"
          >
            <span className={styles.frame} aria-hidden />
            <div className="relative flex items-center gap-5 lg:block">
              {poster ? (
                <Image
                  src={poster}
                  alt=""
                  width={584}
                  height={673}
                  unoptimized
                  priority
                  className="h-auto w-24 shrink-0 self-start rounded-xl border border-[#ffd98a]/50 shadow-xl sm:w-32 lg:mx-auto lg:w-full lg:max-w-[340px]"
                />
              ) : null}
              <div className="min-w-0 lg:mt-7">
                <h1 className="font-serif text-2xl font-semibold leading-tight text-[#ffe7b0] sm:text-3xl">{event.title}</h1>
                <ul className="mt-4 space-y-2.5 text-[15px] leading-snug text-white/95">
                  <Fact icon={<CalendarDays className="h-[18px] w-[18px]" aria-hidden />}>
                    {inIndia(event.startDate, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}
                  </Fact>
                  <Fact icon={<Clock className="h-[18px] w-[18px]" aria-hidden />}>
                    {inIndia(event.startDate, { hour: "numeric", minute: "2-digit" }).toUpperCase()} onwards
                  </Fact>
                  {venue ? <Fact icon={<MapPin className="h-[18px] w-[18px]" aria-hidden />}>{venue}</Fact> : null}
                </ul>
              </div>
            </div>
          </section>

          <div className="rounded-b-3xl border border-t-0 border-brand-gold/40 bg-brand-ivory px-5 py-8 sm:px-9 lg:rounded-r-3xl lg:rounded-bl-none lg:border-l-0 lg:border-t">
            {closed ? (
              <div className="py-10 text-center">
                <h2 className="font-serif text-3xl font-semibold text-[#4a1410]">Registration has closed</h2>
                <p className="mt-3 text-base text-brand-muted">This event is over. We hope to see you at the next one.</p>
                <Link href="/events" className="mt-6 inline-flex min-h-[48px] items-center rounded-full bg-brand-forest px-7 font-semibold text-brand-cream">
                  See all events
                </Link>
              </div>
            ) : (
              <form onSubmit={(e) => void submit(e)} noValidate className="space-y-6">
                <div>
                  <h2 className={`font-serif text-3xl font-semibold ${royal ? "text-[#4a1410]" : "text-brand-forest"}`}>Book your place</h2>
                  <p className="mt-1.5 text-base text-brand-muted">Just your name and mobile number. No address needed.</p>
                </div>

                <div className={`flex items-center justify-between gap-4 rounded-2xl bg-gradient-to-br px-5 py-4 text-white ${royal ? "from-[#6e1d12] to-[#3a100c]" : "from-brand-forest to-brand-night"}`} role="group" aria-label="How many people">
                  <div>
                    <p className="text-base font-semibold text-[#ffe7b0]">People</p>
                    <p className="mt-0.5 text-sm text-white/80">{money(unit)} each</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button type="button" aria-label="Fewer people" disabled={people <= 1 || busy} onClick={() => step(-1)} className={stepper}>
                      <Minus className="h-5 w-5" strokeWidth={3} aria-hidden />
                    </button>
                    <span className="w-11 text-center font-serif text-3xl font-bold lining-nums tabular-nums" aria-live="polite">{people}</span>
                    <button type="button" aria-label="More people" disabled={people >= EVENT_CHECKOUT_MAX_PEOPLE || busy} onClick={() => step(1)} className={stepper}>
                      <Plus className="h-5 w-5" strokeWidth={3} aria-hidden />
                    </button>
                  </div>
                </div>

                <div>
                  <label htmlFor="guest-name" className={label}>Your name</label>
                  <input
                    ref={nameRef}
                    id="guest-name"
                    autoComplete="name"
                    maxLength={120}
                    value={name}
                    disabled={busy}
                    onChange={(e) => setName(e.target.value)}
                    aria-invalid={showErrors && Boolean(errors.name)}
                    aria-describedby={showErrors && errors.name ? "guest-name-error" : undefined}
                    placeholder="Full name"
                    className={inputClass(showErrors && Boolean(errors.name))}
                  />
                  {showErrors && errors.name ? <p id="guest-name-error" className="mt-1.5 text-sm text-red-700">{errors.name}</p> : null}
                </div>

                <div>
                  <label htmlFor="guest-phone" className={label}>Mobile number</label>
                  <div className="flex gap-2">
                    <span className="relative shrink-0">
                      <span aria-hidden className={`${inputClass(false)} pointer-events-none flex w-auto items-center gap-1.5 font-semibold`}>
                        {dial}
                        <svg viewBox="0 0 12 12" className="h-3 w-3 text-brand-muted" fill="none" stroke="currentColor" strokeWidth={2}><path d="M2.5 4.5 6 8l3.5-3.5" /></svg>
                      </span>
                      <select
                        aria-label="Country code"
                        value={country}
                        disabled={busy}
                        onChange={(e) => {
                          edited.current = true;
                          setCountry(e.target.value);
                          setPhone((v) => nationalDigits(v, countryByCode(e.target.value)?.dial ?? "+91"));
                        }}
                        className="absolute inset-0 w-full cursor-pointer text-base opacity-0"
                      >
                        {COUNTRIES.map((c) => (
                          <option key={c.code} value={c.code}>{`${c.name} (${c.dial})`}</option>
                        ))}
                      </select>
                    </span>
                    <input
                      ref={phoneRef}
                      id="guest-phone"
                      type="tel"
                      inputMode="tel"
                      autoComplete="tel-national"
                      value={phone}
                      disabled={busy}
                      onChange={(e) => {
                        edited.current = true;
                        setPhone(nationalDigits(e.target.value, dial));
                      }}
                      aria-invalid={showErrors && Boolean(errors.phone)}
                      aria-describedby={showErrors && errors.phone ? "guest-phone-error" : "guest-phone-hint"}
                      placeholder={india ? "10-digit number" : "Mobile number"}
                      className={`${inputClass(showErrors && Boolean(errors.phone))} min-w-0 tabular-nums`}
                    />
                  </div>
                  {showErrors && errors.phone ? (
                    <p id="guest-phone-error" className="mt-1.5 text-sm text-red-700">{errors.phone}</p>
                  ) : (
                    <p id="guest-phone-hint" className="mt-1.5 text-sm text-brand-muted">We send your booking to this number on WhatsApp.</p>
                  )}
                </div>

                <fieldset disabled={busy}>
                  <legend className={label}>How would you like to pay?</legend>
                  <div className="space-y-2.5">
                    {india ? (
                      <Choice
                        checked={method === "razorpay"}
                        title="Pay online now"
                        detail="UPI, card or net banking. GST included."
                        price={money(onlineUnit * people)}
                        badge={options?.venueAllowed && saving ? `Save ${money(saving)}` : null}
                        onSelect={() => setMethod("razorpay")}
                      />
                    ) : onlineUnit > 0 ? (
                      <>
                        <Choice checked={method === "stripe"} title="Card" detail="Visa, Mastercard, Amex" price={money(onlineUnit * people)} onSelect={() => setMethod("stripe")} />
                        <Choice checked={method === "paypal"} title="PayPal" detail="Pay from your PayPal account" price={money(onlineUnit * people)} onSelect={() => setMethod("paypal")} />
                      </>
                    ) : (
                      <p className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-950">
                        Online payment for this event is only available with an Indian mobile number. Please message us on WhatsApp to register.
                      </p>
                    )}
                    {options?.venueAllowed && onlineUnit > 0 ? (
                      <Choice checked={method === "venue"} title="Pay at the venue" detail="Cash or UPI when you arrive" price={money(venueUnit * people)} onSelect={() => setMethod("venue")} />
                    ) : event.extra?.allowPayAtVenue === true && options?.venueReason ? (
                      <p className="text-sm text-brand-muted">{options.venueReason}</p>
                    ) : null}
                  </div>
                </fieldset>

                {error ? (
                  <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-[15px] leading-relaxed text-red-900">{error}</p>
                ) : null}

                <div>
                  <button
                    type="submit"
                    disabled={busy || onlineUnit <= 0}
                    className={`${styles.pay} flex min-h-[60px] w-full items-center justify-center gap-2.5 rounded-full px-6 text-lg font-bold`}
                  >
                    {busy ? (
                      "Please wait…"
                    ) : method === "venue" ? (
                      <><Ticket className="h-5 w-5" aria-hidden />Reserve for {peopleLabel}</>
                    ) : (
                      <><Wallet className="h-5 w-5" aria-hidden />Pay {money(unit * people)}</>
                    )}
                  </button>
                  <p className="mt-3 flex items-center justify-center gap-1.5 text-center text-sm text-brand-muted">
                    <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden />
                    {method === "venue"
                      ? `Pay ${money(unit * people)} when you arrive`
                      : `Secure payment by ${method === "razorpay" ? "Razorpay" : method === "stripe" ? "Stripe" : "PayPal"}`}
                  </p>
                  <p className="mt-1 text-center text-sm text-brand-muted">
                    Need help?{" "}
                    <a
                      href={whatsAppSiteUrl()}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-[44px] items-center font-semibold text-[#14543a] underline underline-offset-4"
                    >
                      Message us on WhatsApp
                    </a>
                  </p>
                </div>
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
