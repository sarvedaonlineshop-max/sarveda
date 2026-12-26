import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { ContentHeroBanner } from "@/components/content/ContentHeroBanner";
import { CourseEnrollActions } from "@/components/course/CourseEnrollActions";
import { Breadcrumbs } from "@/components/product/Breadcrumbs";
import { ProductRichText } from "@/components/product/ProductRichText";
import { RoyalEventPage } from "@/components/event/royal/RoyalEventPage";
import { JsonLd } from "@/components/seo/JsonLd";
import { fetchEventBySlug, fetchEventSlugs, skipBuildTimeStaticParams } from "@/lib/api";
import { resolveMediaUrl } from "@/lib/media-cdn";
import { eventLayoutOf } from "@/lib/event-royal";
import { breadcrumbJsonLd, eventJsonLd } from "@/lib/seo-product";
import { htmlToPlainText } from "@/lib/sanitize-html";
import { absoluteUrl, canonical, isProductionSite } from "@/lib/site";

export const dynamicParams = true;
export const revalidate = 300;

export async function generateStaticParams() {
  if (skipBuildTimeStaticParams()) return [];
  const slugs = await fetchEventSlugs({ next: { revalidate: 3600 } });
  return slugs.map((slug) => ({ slug }));
}

type Props = { params: { slug: string } };

function metaDescription(raw: string | null | undefined): string | undefined {
  if (!raw?.trim()) return undefined;
  const plain = htmlToPlainText(raw);
  if (!plain) return undefined;
  return plain.length > 160 ? `${plain.slice(0, 157)}…` : plain;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const event = await fetchEventBySlug(params.slug, { next: { revalidate: 300 } });
  if (!event) return { title: "Event" };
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
    robots: isProductionSite() ? { index: true, follow: true } : { index: false, follow: false },
    alternates: { canonical: canonical(`/event/${params.slug}`) }
  };
}

export default async function EventDetailPage({ params }: Props) {
  const event = await fetchEventBySlug(params.slug, { next: { revalidate: 300 } });
  if (!event) notFound();

  const breadcrumbItems = [
    { name: "Home", url: absoluteUrl("/") },
    { name: "Events", url: absoluteUrl("/events") },
    { name: event.title, url: absoluteUrl(`/event/${event.slug}`) }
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
            <CourseEnrollActions
              item={event}
              pathPrefix="event"
              payLabel="Register"
            />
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
