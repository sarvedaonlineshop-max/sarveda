"use client";

import { ContentImageUpload } from "@/components/admin/ContentImageUpload";
import type { RoyalContent } from "@/lib/event-royal";

type Props = {
  value: RoyalContent;
  onChange: (next: RoyalContent) => void;
  inputClass: string;
};

const headingClass =
  "text-xs font-semibold uppercase tracking-wider text-[var(--admin-label,#4a3728)]";
const smallButton =
  "rounded-md border border-[var(--admin-input-border,#e0d8ce)] px-2.5 py-1 text-xs font-medium disabled:opacity-40";

/** Returns a copy with the row at `from` moved to `to`. */
function move<T>(list: T[], from: number, to: number): T[] {
  const next = [...list];
  const [row] = next.splice(from, 1);
  next.splice(to, 0, row);
  return next;
}

function RowControls({ index, count, onMove, onRemove }: {
  index: number;
  count: number;
  onMove: (to: number) => void;
  onRemove: () => void;
}) {
  return (
    <div className="flex gap-2">
      <button type="button" className={smallButton} disabled={index === 0} onClick={() => onMove(index - 1)}>
        Move up
      </button>
      <button type="button" className={smallButton} disabled={index === count - 1} onClick={() => onMove(index + 1)}>
        Move down
      </button>
      <button type="button" className={`${smallButton} text-red-600`} onClick={onRemove}>
        Remove
      </button>
    </div>
  );
}

export function EventRoyalFields({ value, onChange, inputClass }: Props) {
  const set = (patch: Partial<RoyalContent>) => onChange({ ...value, ...patch });

  const field = (label: string, key: keyof RoyalContent, placeholder: string, rows?: number) => (
    <label className="block">
      <span className={headingClass}>{label}</span>
      {rows ? (
        <textarea
          rows={rows}
          className={inputClass}
          placeholder={placeholder}
          value={value[key] as string}
          onChange={(e) => set({ [key]: e.target.value })}
        />
      ) : (
        <input
          className={inputClass}
          placeholder={placeholder}
          value={value[key] as string}
          onChange={(e) => set({ [key]: e.target.value })}
        />
      )}
    </label>
  );

  return (
    <div className="space-y-4 rounded-xl border border-[#b98a3e]/50 p-4">
      <p className="text-sm font-semibold">Royal page content</p>
      <p className="text-xs opacity-70">
        Title, date, venue, price and banner come from the fields above. Empty sections are hidden on the page.
      </p>

      <ContentImageUpload
        label="Picture inside the event page (optional)"
        url={value.heroImageUrl}
        onUrlChange={(heroImageUrl) => set({ heroImageUrl })}
        folder="events"
      />
      <p className="text-xs opacity-70">
        Leave empty to show the event banner. The event banner is always used on the home page, events list and shared links.
      </p>

      {field("Short venue name at the top (optional)", "venueLabel", "Sarveda Warehouse, Mysore 570016")}
      {field("Map link (optional)", "mapUrl", "https://maps.app.goo.gl/…")}
      <p className="text-xs opacity-70">
        Without a map link, a Sarveda Warehouse venue opens the warehouse map; other venues open a map search.
      </p>

      {field("Line above the title", "eyebrow", "A Sarveda New Year's Eve Gathering")}
      {field("Line below the title", "tagline", "An evening of sound, spirit & togetherness")}
      {field("Introduction", "intro", "Leave a blank line between paragraphs", 7)}

      {field("Promo video link (optional)", "promoVideoUrl", "https://….mp4")}
      <p className="text-xs opacity-70">
        An MP4 shown beside the introduction instead of the first two photos. It plays muted when scrolled into view.
      </p>

      <p className={headingClass}>Photos</p>
      <p className="text-xs opacity-70">
        The first two appear beside the introduction, the rest in a photo row. Up to 10.
      </p>
      {value.photos.map((url, i) => (
        <div key={i} className="space-y-2 rounded-lg border border-[var(--admin-input-border,#e0d8ce)] p-3">
          <ContentImageUpload
            label={`Photo ${i + 1}`}
            url={url}
            onUrlChange={(next) => set({ photos: value.photos.map((p, j) => (j === i ? next : p)) })}
            folder="events"
          />
          <RowControls
            index={i}
            count={value.photos.length}
            onMove={(to) => set({ photos: move(value.photos, i, to) })}
            onRemove={() => set({ photos: value.photos.filter((_, j) => j !== i) })}
          />
        </div>
      ))}
      <button type="button" className={smallButton} disabled={value.photos.length >= 10} onClick={() => set({ photos: [...value.photos, ""] })}>
        + Add photo
      </button>

      {field("Artists section heading", "artistsHeading", "The artists & experiences")}
      {value.artists.map((artist, i) => {
        const update = (patch: Partial<typeof artist>) =>
          set({ artists: value.artists.map((a, j) => (j === i ? { ...a, ...patch } : a)) });
        return (
          <div key={i} className="space-y-2 rounded-lg border border-[var(--admin-input-border,#e0d8ce)] p-3">
            <input className={inputClass} placeholder="Artist or experience name" value={artist.title} onChange={(e) => update({ title: e.target.value })} />
            <textarea className={inputClass} rows={3} placeholder="Description" value={artist.description} onChange={(e) => update({ description: e.target.value })} />
            <ContentImageUpload label="Photo (optional)" url={artist.imageUrl} onUrlChange={(imageUrl) => update({ imageUrl })} folder="events" />
            <RowControls
              index={i}
              count={value.artists.length}
              onMove={(to) => set({ artists: move(value.artists, i, to) })}
              onRemove={() => set({ artists: value.artists.filter((_, j) => j !== i) })}
            />
          </div>
        );
      })}
      <button type="button" className={smallButton} onClick={() => set({ artists: [...value.artists, { title: "", description: "", imageUrl: "" }] })}>
        + Add artist or experience
      </button>

      {field("Schedule heading", "flowHeading", "The evening flow")}
      {value.flow.map((item, i) => {
        const update = (patch: Partial<typeof item>) =>
          set({ flow: value.flow.map((f, j) => (j === i ? { ...f, ...patch } : f)) });
        return (
          <div key={i} className="space-y-2 rounded-lg border border-[var(--admin-input-border,#e0d8ce)] p-3">
            <div className="grid gap-2 sm:grid-cols-[220px_1fr]">
              <input className={inputClass} placeholder="8:00 – 9:00 PM" value={item.time} onChange={(e) => update({ time: e.target.value })} />
              <input className={inputClass} placeholder="Kirtan & Sacred Music" value={item.title} onChange={(e) => update({ title: e.target.value })} />
            </div>
            <RowControls
              index={i}
              count={value.flow.length}
              onMove={(to) => set({ flow: move(value.flow, i, to) })}
              onRemove={() => set({ flow: value.flow.filter((_, j) => j !== i) })}
            />
          </div>
        );
      })}
      <button type="button" className={smallButton} onClick={() => set({ flow: [...value.flow, { time: "", title: "" }] })}>
        + Add schedule entry
      </button>

      {field("Experience heading", "experienceHeading", "Come for the music. Stay for the magic.")}
      {field("Experience text", "experienceText", "What guests can expect", 4)}

      <label className="block">
        <span className={headingClass}>Good to know (one per line)</span>
        <textarea
          rows={4}
          className={inputClass}
          value={value.notes.join("\n")}
          onChange={(e) => set({ notes: e.target.value.split("\n") })}
        />
      </label>

      {field("Closing title", "closingTitle", "New Year with Intention")}
      {field("Closing line", "closingText", "Let's celebrate, connect, move, sing and begin together.")}
    </div>
  );
}
