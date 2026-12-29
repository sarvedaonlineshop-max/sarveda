import type { Prisma } from "@prisma/client";
import { z } from "zod";

const line = z.string().max(300);
const paragraph = z.string().max(4000);

export const eventLayoutSchema = z.enum(["STANDARD", "ROYAL"]);

export const eventRoyalSchema = z.object({
  eyebrow: line,
  tagline: line,
  intro: paragraph,
  artistsHeading: line,
  artists: z
    .array(z.object({ title: line, description: paragraph, imageUrl: z.string().max(1000) }))
    .max(24),
  flowHeading: line,
  flow: z.array(z.object({ time: line, title: line })).max(40),
  experienceHeading: line,
  experienceText: paragraph,
  notes: z.array(line).max(20),
  closingTitle: line,
  closingText: line,
  heroImageUrl: z.string().max(1000).optional(),
  photos: z.array(z.string().max(1000)).max(10).optional(),
  venueLabel: line.optional(),
  mapUrl: z.string().max(1000).optional(),
  promoVideoUrl: z.string().max(1000).optional()
});

/** Store the event page design inside Event.extra without dropping other keys. */
export function mergeEventExtra(
  existing: unknown,
  body: {
    eventLayout?: z.infer<typeof eventLayoutSchema>;
    eventRoyal?: z.infer<typeof eventRoyalSchema>;
    allowPayAtVenue?: boolean;
    payAtVenuePriceInPaise?: number | null;
  }
): Prisma.InputJsonValue | undefined {
  if (
    body.eventLayout === undefined &&
    body.eventRoyal === undefined &&
    body.allowPayAtVenue === undefined &&
    body.payAtVenuePriceInPaise === undefined
  ) {
    return undefined;
  }
  const extra =
    existing && typeof existing === "object" && !Array.isArray(existing)
      ? { ...(existing as Record<string, unknown>) }
      : {};
  if (body.eventLayout !== undefined) extra.eventLayout = body.eventLayout;
  if (body.eventRoyal !== undefined) extra.royal = body.eventRoyal;
  if (body.allowPayAtVenue !== undefined) extra.allowPayAtVenue = body.allowPayAtVenue;
  if (body.payAtVenuePriceInPaise !== undefined) {
    extra.payAtVenuePriceInPaise = body.payAtVenuePriceInPaise;
  }
  return extra as Prisma.InputJsonValue;
}
