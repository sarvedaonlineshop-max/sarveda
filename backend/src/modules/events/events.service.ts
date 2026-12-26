import type { CourseEnrollmentMode, EventStatus } from "@prisma/client";

import { prisma } from "../../config/db";

export type EventListItem = {
  id: string;
  slug: string;
  publicPath: string | null;
  title: string;
  shortDescription: string | null;
  imageUrl: string | null;
  startDate: string;
  endDate: string | null;
  venue: string | null;
  isOnline: boolean;
  priceInPaise: number;
  priceUsdCents: number | null;
  enrollmentMode: CourseEnrollmentMode;
  checkoutVariantId: string | null;
  extra: unknown;
};

export type EventDetail = EventListItem & {
  description: string | null;
  zoomLink: string | null;
  seoTitle: string | null;
  seoDescription: string | null;
  extra: unknown;
};

export async function listPublishedEvents(): Promise<EventListItem[]> {
  const rows = await prisma.event.findMany({
    where: { status: "PUBLISHED" },
    orderBy: { startDate: "desc" },
    select: {
      id: true,
      slug: true,
      publicPath: true,
      title: true,
      shortDescription: true,
      imageUrl: true,
      startDate: true,
      endDate: true,
      venue: true,
      isOnline: true,
      priceInPaise: true,
      priceUsdCents: true,
      enrollmentMode: true,
      checkoutVariantId: true,
      extra: true
    }
  });
  return rows.map((r) => ({
    ...r,
    startDate: r.startDate.toISOString(),
    endDate: r.endDate?.toISOString() ?? null
  }));
}

export async function getEventBySlug(slug: string): Promise<EventDetail | null> {
  const row = await prisma.event.findFirst({
    where: { slug, status: "PUBLISHED" as EventStatus },
    select: {
      id: true,
      slug: true,
      publicPath: true,
      title: true,
      shortDescription: true,
      description: true,
      imageUrl: true,
      startDate: true,
      endDate: true,
      venue: true,
      isOnline: true,
      zoomLink: true,
      priceInPaise: true,
      priceUsdCents: true,
      enrollmentMode: true,
      checkoutVariantId: true,
      seoTitle: true,
      seoDescription: true,
      extra: true
    }
  });
  if (!row) return null;
  return {
    ...row,
    startDate: row.startDate.toISOString(),
    endDate: row.endDate?.toISOString() ?? null
  };
}

export async function getEventByPublicPath(path: string): Promise<EventDetail | null> {
  const row = await prisma.event.findFirst({
    where: {
      status: "PUBLISHED" as EventStatus,
      publicPath: { equals: path, mode: "insensitive" }
    },
    select: {
      id: true,
      slug: true,
      publicPath: true,
      title: true,
      shortDescription: true,
      description: true,
      imageUrl: true,
      startDate: true,
      endDate: true,
      venue: true,
      isOnline: true,
      zoomLink: true,
      priceInPaise: true,
      priceUsdCents: true,
      enrollmentMode: true,
      checkoutVariantId: true,
      seoTitle: true,
      seoDescription: true,
      extra: true
    }
  });
  if (!row) return null;
  return {
    ...row,
    startDate: row.startDate.toISOString(),
    endDate: row.endDate?.toISOString() ?? null
  };
}

export async function listEventPublicPaths(): Promise<string[]> {
  const rows = await prisma.event.findMany({
    where: { status: "PUBLISHED", publicPath: { not: null } },
    select: { publicPath: true },
    orderBy: { publicPath: "asc" }
  });
  return rows.map((r) => r.publicPath).filter((path): path is string => Boolean(path));
}

export async function listEventSlugs(): Promise<string[]> {
  const rows = await prisma.event.findMany({
    where: { status: "PUBLISHED" },
    select: { slug: true },
    orderBy: { slug: "asc" }
  });
  return rows.map((r) => r.slug);
}

/** JIT materialize Cart/Order stub for paid event checkout (not shop catalog). */
/** Ensure DigitalCheckoutOffer exists for paid event checkout (no ProductVariant). */
export async function prepareEventCheckoutVariant(
  slug: string
): Promise<{ digitalOfferId: string; sku: string } | null> {
  const event = await prisma.event.findFirst({
    where: { slug, status: "PUBLISHED" },
    select: {
      id: true,
      slug: true,
      title: true,
      imageUrl: true,
      priceInPaise: true,
      priceUsdCents: true,
      enrollmentMode: true
    }
  });
  if (!event) return null;
  if (event.enrollmentMode === "ENQUIRY" || event.priceInPaise <= 0) {
    return null;
  }

  const { ensureDigitalCheckoutOffer } = await import("../../utils/digital-checkout-offer");
  const { offerId, sku } = await ensureDigitalCheckoutOffer(prisma, {
    kind: "EVENT",
    entitySlug: event.slug,
    eventId: event.id,
    title: event.title,
    priceInPaise: event.priceInPaise,
    priceUsdCents: event.priceUsdCents,
    imageUrl: event.imageUrl,
    skuPrefix: "EVENT",
    materializeVariant: false
  });
  return { digitalOfferId: offerId, sku };
}
