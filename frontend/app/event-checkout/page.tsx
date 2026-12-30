import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { EventCheckout } from "@/components/event/checkout/EventCheckout";
import { fetchEventBySlug } from "@/lib/api";
import { clampPeople, eventCheckoutHref } from "@/lib/event-checkout";
import { eventPublicHref } from "@/lib/event-public-path";

export const metadata: Metadata = {
  title: "Book your place",
  description: "Register for a Sarveda event",
  robots: { index: false, follow: false }
};

type Props = { searchParams: { event?: string | string[]; people?: string | string[] } };

export default async function EventCheckoutPage({ searchParams }: Props) {
  const slug = typeof searchParams.event === "string" ? searchParams.event : "";
  if (!slug) redirect("/events");
  const event = await fetchEventBySlug(slug, { cache: "no-store" });
  // Also reached when the API is briefly unavailable, so offer a retry rather than a 404.
  if (!event) {
    return (
      <div className="mx-auto max-w-lg px-6 py-24 text-center">
        <h1 className="font-serif text-3xl font-semibold text-brand-ink">We could not open this booking</h1>
        <p className="mt-3 text-base text-brand-muted">Please try again in a moment. You have not been charged.</p>
        <div className="mt-7 flex flex-wrap justify-center gap-3">
          <a
            href={eventCheckoutHref(slug, clampPeople(searchParams.people))}
            className="inline-flex min-h-[48px] items-center rounded-full bg-brand-forest px-7 font-semibold text-brand-cream"
          >
            Try again
          </a>
          <Link href="/events" className="inline-flex min-h-[48px] items-center rounded-full border border-brand-forest/30 px-7 font-semibold text-brand-forest">
            See all events
          </Link>
        </div>
      </div>
    );
  }
  // Free and enquiry-only events have nothing to pay for.
  if (event.priceInPaise <= 0 || event.enrollmentMode === "ENQUIRY") redirect(eventPublicHref(event));
  return <EventCheckout event={event} initialPeople={clampPeople(searchParams.people)} />;
}
