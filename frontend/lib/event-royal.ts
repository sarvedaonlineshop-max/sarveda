/** Content of the "Royal" event page design, stored in Event.extra.royal. */
export type RoyalArtist = { title: string; description: string; imageUrl: string };
export type RoyalFlowItem = { time: string; title: string };

export type RoyalContent = {
  eyebrow: string;
  tagline: string;
  intro: string;
  artistsHeading: string;
  artists: RoyalArtist[];
  flowHeading: string;
  flow: RoyalFlowItem[];
  experienceHeading: string;
  experienceText: string;
  notes: string[];
  closingTitle: string;
  closingText: string;
  /** Picture inside the event page. Empty means use the event banner. */
  heroImageUrl: string;
  /** First two sit beside the introduction, the rest form a photo row. */
  photos: string[];
  /** Short venue name for the top of the page. Empty means the full venue. */
  venueLabel: string;
  /** Map link for the venue. */
  mapUrl: string;
  /** Promo video beside the introduction. Replaces the two side photos. */
  promoVideoUrl: string;
};

export type EventLayout = "STANDARD" | "ROYAL";

export function emptyRoyalContent(): RoyalContent {
  return {
    eyebrow: "",
    tagline: "",
    intro: "",
    artistsHeading: "The artists & experiences",
    artists: [],
    flowHeading: "The evening flow",
    flow: [],
    experienceHeading: "",
    experienceText: "",
    notes: [],
    closingTitle: "",
    closingText: "",
    heroImageUrl: "",
    photos: [],
    venueLabel: "",
    mapUrl: "",
    promoVideoUrl: ""
  };
}

const text = (value: unknown) => (typeof value === "string" ? value : "");
const rows = (value: unknown) =>
  Array.isArray(value)
    ? value.filter((v): v is Record<string, unknown> => Boolean(v) && typeof v === "object")
    : [];

export function eventLayoutOf(extra: unknown): EventLayout {
  return (extra as { eventLayout?: unknown } | null)?.eventLayout === "ROYAL" ? "ROYAL" : "STANDARD";
}

/** Tolerant reader: missing or malformed stored values become empty. */
export function royalContentOf(extra: unknown): RoyalContent {
  const raw = (extra as { royal?: unknown } | null)?.royal as Record<string, unknown> | undefined;
  const base = emptyRoyalContent();
  if (!raw || typeof raw !== "object") return base;
  return {
    eyebrow: text(raw.eyebrow),
    tagline: text(raw.tagline),
    intro: text(raw.intro),
    artistsHeading: text(raw.artistsHeading) || base.artistsHeading,
    artists: rows(raw.artists).map((a) => ({
      title: text(a.title),
      description: text(a.description),
      imageUrl: text(a.imageUrl)
    })),
    flowHeading: text(raw.flowHeading) || base.flowHeading,
    flow: rows(raw.flow).map((f) => ({ time: text(f.time), title: text(f.title) })),
    experienceHeading: text(raw.experienceHeading),
    experienceText: text(raw.experienceText),
    notes: Array.isArray(raw.notes) ? raw.notes.map(text) : [],
    closingTitle: text(raw.closingTitle),
    closingText: text(raw.closingText),
    heroImageUrl: text(raw.heroImageUrl),
    photos: Array.isArray(raw.photos) ? raw.photos.map(text) : [],
    venueLabel: text(raw.venueLabel),
    mapUrl: text(raw.mapUrl),
    promoVideoUrl: text(raw.promoVideoUrl)
  };
}

/** Drop blank rows before saving. */
export function cleanRoyalContent(content: RoyalContent): RoyalContent {
  return {
    ...content,
    artists: content.artists.filter((a) => a.title.trim() || a.description.trim() || a.imageUrl),
    flow: content.flow.filter((f) => f.time.trim() || f.title.trim()),
    notes: content.notes.map((n) => n.trim()).filter(Boolean),
    photos: content.photos.filter(Boolean)
  };
}
