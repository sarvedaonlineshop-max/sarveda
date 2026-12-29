import type { Metadata } from "next";
import Link from "next/link";

import { ContentHeroBanner } from "@/components/content/ContentHeroBanner";
import { CourseEnrollActions } from "@/components/course/CourseEnrollActions";
import { RoyalEventPage } from "@/components/event/royal/RoyalEventPage";
import { Breadcrumbs } from "@/components/product/Breadcrumbs";
import { ProductRichText } from "@/components/product/ProductRichText";
import { JsonLd } from "@/components/seo/JsonLd";
import { eventPublicHref } from "@/lib/event-public-path";
import type { EventDetail } from "@/lib/event-types";
import { eventLayoutOf } from "@/lib/event-royal";
import { resolveMediaUrl } from "@/lib/media-cdn";
import { htmlToPlainText } from "@/lib/sanitize-html";
import { breadcrumbJsonLd, eventJsonLd } from "@/lib/seo-product";
import { absoluteUrl, canonical, isProductionSite } from "@/lib/site";

function metaDescription(raw: string | null | undefined): string | undefined {
  if (!raw?.trim()) return undefined;
  const plain = htmlToPlainText(raw);
  if (!plain) return undefined;
  return plain.length > 160 ? `${plain.slice(0, 157)}…` : plain;
}

export function eventDetailMetadata(event: EventDetail): Metadata {
  const title = event.seoTitle || event.title;
  const description = metaDescription(
    event.seoDescription || event.shortDescription || event.description
  );
  return {
    title,
    description,
    openGraph: {
      title,
      description,
      images: event.imageUrl ? [{ url: event.imageUrl }] : undefined,
      siteName: "Sarveda"
    },
    twitter: event.imageUrl
      ? { card: "summary_large_image", title, description, images: [event.imageUrl] }
      : undefined,
    robots: isProductionSite() ? { index: true, follow: true } : { index: false, follow: false },
    alternates: { canonical: canonical(eventPublicHref(event)) }
  };
}

export function EventDetailView({ event }: { event: EventDetail }) {
  const href = eventPublicHref(event);
  const breadcrumbItems = [
    { name: "Home", url: absoluteUrl("/") },
    { name: "Events", url: absoluteUrl("/events") },
    { name: event.title, url: absoluteUrl(href) }
  ];

  if (eventLayoutOf(event.extra) === "ROYAL") {
    return (
      <>
        <JsonLd data={[eventJsonLd(event), breadcrumbJsonLd(breadcrumbItems)]} />
        <RoyalEventPage event={event} />
      </>
    );
  }

  return (
    <>
      <JsonLd data={[eventJsonLd(event), breadcrumbJsonLd(breadcrumbItems)]} />

      {resolveMediaUrl(event.imageUrl) ? (
        <ContentHeroBanner src={resolveMediaUrl(event.imageUrl)!} alt={event.title} priority />
      ) : null}

      <div className="border-b border-stone-100 bg-stone-50">
        <div className="page-shell py-5 md:py-6">
          <Breadcrumbs
            items={[
              { label: "Home", href: "/" },
              { label: "Events", href: "/events" },
              { label: event.title }
            ]}
          />
        </div>
      </div>

      <main className="page-shell py-8">
        <div className="grid gap-10 lg:grid-cols-[1fr_340px] lg:gap-12">
          <div>
            <h1 className="font-serif text-3xl font-semibold tracking-tight text-stone-900 md:text-4xl">
              {event.title}
            </h1>

            {event.description ? (
              <div className="mt-8">
                <ProductRichText html={event.description} />
              </div>
            ) : null}
          </div>

          <aside className="lg:sticky lg:top-24 lg:self-start">
            <CourseEnrollActions item={event} pathPrefix="event" payLabel="Register Now" />
            <p className="mt-4 text-center text-sm text-stone-500">
              <Link href="/events" className="text-amber-800 underline hover:text-amber-900">
                ← All events
              </Link>
            </p>
          </aside>
        </div>
      </main>
    </>
  );
}
