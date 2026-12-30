import { prisma } from "../../config/db";

export type EventRegistration = {
  slug: string;
  title: string;
  startDate: Date;
  endDate: Date | null;
  venue: string | null;
  venueLabel: string | null;
  mapUrl: string | null;
  imageUrl: string | null;
  path: string;
  people: number;
};

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

/** The event an order registers for, or null when the order is anything else. */
export async function loadEventRegistration(orderId: string): Promise<EventRegistration | null> {
  const items = await prisma.orderItem.findMany({
    where: { orderId },
    select: {
      qtyOrdered: true,
      digitalOffer: {
        select: {
          kind: true,
          event: {
            select: {
              title: true,
              slug: true,
              publicPath: true,
              startDate: true,
              endDate: true,
              venue: true,
              imageUrl: true,
              extra: true
            }
          }
        }
      }
    }
  });
  if (!items.length || items.some((i) => i.digitalOffer?.kind !== "EVENT")) return null;
  const event = items[0].digitalOffer?.event;
  if (!event) return null;
  const royal = ((event.extra as { royal?: Record<string, unknown> } | null)?.royal ?? {}) as Record<
    string,
    unknown
  >;
  const mapUrl = text(royal.mapUrl);
  return {
    slug: event.slug,
    title: event.title,
    startDate: event.startDate,
    endDate: event.endDate,
    venue: text(event.venue),
    venueLabel: text(royal.venueLabel),
    // Staff type this link, so only web addresses are passed on to pages and messages.
    mapUrl: mapUrl && /^https?:\/\//i.test(mapUrl) ? mapUrl : null,
    imageUrl: text(royal.heroImageUrl) ?? text(event.imageUrl),
    path: event.publicPath ? `/${event.publicPath}` : `/event/${event.slug}`,
    people: items.reduce((sum, i) => sum + i.qtyOrdered, 0)
  };
}
