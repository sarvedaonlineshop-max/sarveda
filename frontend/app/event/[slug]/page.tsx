import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";

import { EventDetailView, eventDetailMetadata } from "@/components/event/EventDetailView";
import { fetchEventBySlug, fetchEventSlugs, skipBuildTimeStaticParams } from "@/lib/api";
import { eventPublicHref } from "@/lib/event-public-path";

export const dynamicParams = true;
export const revalidate = 300;

export async function generateStaticParams() {
  if (skipBuildTimeStaticParams()) return [];
  const slugs = await fetchEventSlugs({ next: { revalidate: 3600 } });
  return slugs.map((slug) => ({ slug }));
}

type Props = { params: { slug: string } };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const event = await fetchEventBySlug(params.slug, { next: { revalidate: 300 } });
  if (!event) return { title: "Event" };
  return eventDetailMetadata(event);
}

export default async function EventDetailPage({ params }: Props) {
  const event = await fetchEventBySlug(params.slug, { next: { revalidate: 300 } });
  if (!event) notFound();
  if (event.publicPath?.trim()) permanentRedirect(eventPublicHref(event));
  return <EventDetailView event={event} />;
}
