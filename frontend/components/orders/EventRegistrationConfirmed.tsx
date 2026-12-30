"use client";

import { CalendarDays, Clock, MapPin, Users } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";

import { PaymentSuccessMark } from "@/components/orders/PaymentSuccessMark";
import { formatMinorFromPaise } from "@/lib/money";
import type { OrderPublic } from "@/lib/orders-api";

type Props = {
  order: OrderPublic;
  registration: NonNullable<OrderPublic["registration"]>;
  invoiceBusy: boolean;
  invoiceErr: string | null;
  onDownloadInvoice: () => void;
};

const inIndia = (value: string, options: Intl.DateTimeFormatOptions) =>
  new Date(value).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", ...options });

function Detail({ icon, label, children }: { icon: ReactNode; label: string; children: ReactNode }) {
  return (
    <div className="flex gap-3">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-cream text-brand-forest">
        {icon}
      </span>
      <div className="min-w-0">
        <dt className="text-xs font-semibold uppercase tracking-[0.14em] text-brand-muted">{label}</dt>
        <dd className="mt-0.5 text-sm font-medium text-brand-ink">{children}</dd>
      </div>
    </div>
  );
}

export function EventRegistrationConfirmed({
  order,
  registration,
  invoiceBusy,
  invoiceErr,
  onDownloadInvoice
}: Props) {
  const toPay = Boolean(order.payAtVenue) && order.paymentStatus !== "CAPTURED";
  const amount = formatMinorFromPaise(order.grandTotalInPaise, order.currency);
  const venueName = registration.venueLabel ?? registration.venue;
  const address = registration.venue && registration.venue !== venueName ? registration.venue : null;

  return (
    <div className="mx-auto max-w-3xl">
      <div className="relative overflow-hidden rounded-t-3xl bg-gradient-to-br from-[#1c352a] via-[#2d5040] to-[#48705a] px-6 py-9 text-center">
        <span className="pointer-events-none absolute -left-10 top-6 h-32 w-32 rounded-full bg-brand-gold/20 blur-2xl" aria-hidden />
        <span className="pointer-events-none absolute -right-8 bottom-4 h-28 w-28 rounded-full bg-brand-gold-pale/25 blur-2xl" aria-hidden />
        <PaymentSuccessMark playSound soundKey={order.orderNumber} />
        <p className="mt-5 text-xs font-semibold uppercase tracking-[0.22em] text-brand-gold-pale">Your place is booked</p>
        <h1 className="mt-2 font-serif text-3xl font-semibold text-white sm:text-4xl">You are registered</h1>
        <p className="mx-auto mt-3 max-w-md font-serif text-lg text-brand-cream">{registration.title}</p>
      </div>

      {/* The entry pass visitors show at the door. */}
      <div className="rounded-b-3xl border border-t-0 border-brand-gold/30 bg-white shadow-card">
        <div className="grid gap-6 p-6 sm:grid-cols-[1fr_200px] sm:p-8">
          <dl className="space-y-5">
            <Detail icon={<CalendarDays className="h-5 w-5" aria-hidden />} label="Date">
              {inIndia(registration.startDate, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}
            </Detail>
            <Detail icon={<Clock className="h-5 w-5" aria-hidden />} label="Time">
              {inIndia(registration.startDate, { hour: "numeric", minute: "2-digit" })} IST
            </Detail>
            {venueName ? (
              <Detail icon={<MapPin className="h-5 w-5" aria-hidden />} label="Venue">
                {venueName}
                {address ? <span className="mt-1 block text-xs font-normal text-brand-muted">{address}</span> : null}
                {registration.mapUrl ? (
                  <a
                    href={registration.mapUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-3 flex w-fit min-h-[40px] items-center gap-2 rounded-full border border-brand-forest/25 px-5 text-sm font-semibold text-brand-forest transition-colors hover:bg-brand-forest hover:text-brand-cream"
                  >
                    <MapPin className="h-4 w-4" aria-hidden />
                    View map
                  </a>
                ) : null}
              </Detail>
            ) : null}
            <Detail icon={<Users className="h-5 w-5" aria-hidden />} label="People">
              {registration.people}
            </Detail>
          </dl>
          {registration.imageUrl ? (
            <Image
              src={registration.imageUrl}
              alt={registration.title}
              width={440}
              height={550}
              sizes="220px"
              className="mx-auto h-auto w-full max-w-[220px] self-start rounded-2xl"
            />
          ) : null}
        </div>

        <div className="mx-6 border-t-2 border-dashed border-brand-cream-dark sm:mx-8" />

        <div className="flex flex-col gap-4 p-6 sm:flex-row sm:items-center sm:justify-between sm:p-8">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-brand-muted">Registration reference</p>
            <p className="mt-1 font-mono text-lg font-semibold tracking-wide text-brand-ink">{order.orderNumber}</p>
          </div>
          <div className={`rounded-2xl px-6 py-3 sm:text-right ${toPay ? "bg-amber-50 ring-1 ring-amber-200" : "bg-brand-cream"}`}>
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-brand-muted">
              {toPay ? "To pay at the venue" : "Paid"}
            </p>
            <p className="mt-1 text-2xl font-bold text-brand-forest">{amount}</p>
            {toPay ? <p className="text-xs text-brand-muted">Cash or UPI on arrival</p> : null}
          </div>
        </div>
      </div>

      <p className="mt-5 text-center text-sm text-brand-muted">
        {order.guestEmail ? (
          <>
            Show this reference at the entrance. Please take a screenshot. We are also sending it on WhatsApp to{" "}
            <span className="font-medium text-brand-ink">{order.shippingAddress?.phone}</span>.
          </>
        ) : (
          <>
            Show this reference at the entrance. A confirmation has been sent to{" "}
            <span className="font-medium text-brand-ink">{order.email}</span>.
          </>
        )}
      </p>

      <div className="mt-6 flex flex-wrap justify-center gap-3">
        <Link
          href={registration.path}
          className="inline-flex min-h-[44px] items-center justify-center rounded-full bg-brand-forest px-6 text-sm font-semibold text-brand-cream transition-colors hover:bg-brand-night"
        >
          Back to the event
        </Link>
        {!toPay ? (
          <button
            type="button"
            disabled={invoiceBusy}
            onClick={onDownloadInvoice}
            className="inline-flex min-h-[44px] items-center justify-center rounded-full border border-brand-forest/25 px-6 text-sm font-medium text-brand-forest hover:bg-brand-forest/5 disabled:opacity-60"
          >
            {invoiceBusy ? "Preparing PDF…" : "Download GST invoice"}
          </button>
        ) : null}
      </div>
      {invoiceErr ? <p className="mt-3 text-center text-sm text-red-700">{invoiceErr}</p> : null}
    </div>
  );
}
