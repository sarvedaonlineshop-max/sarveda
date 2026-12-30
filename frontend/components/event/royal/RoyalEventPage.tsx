"use client";

import { motion, useReducedMotion, useScroll } from "framer-motion";
import { ArrowUpRight, CalendarDays, Clock, MapPin } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { CourseEnrollActions } from "@/components/course/CourseEnrollActions";
import { Breadcrumbs } from "@/components/product/Breadcrumbs";
import { usePricingZone } from "@/hooks/usePricingZone";
import { coursePriceForZone } from "@/lib/course-price";
import { COMPANY_WAREHOUSE_MAPS_URL } from "@/lib/company";
import { eventCheckoutHref } from "@/lib/event-checkout";
import { royalContentOf } from "@/lib/event-royal";
import type { EventDetail } from "@/lib/event-types";
import { resolveMediaUrl } from "@/lib/media-cdn";

import { PromoVideo } from "./PromoVideo";
import styles from "./RoyalEventPage.module.css";

const EASE = [0.22, 1, 0.36, 1] as const;
const IST = "Asia/Kolkata";

/** Assembled from parts: server and browser punctuate whole date strings differently. */
function formatWhen(start: Date) {
  const parts = new Intl.DateTimeFormat("en-US", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
    timeZone: IST
  }).formatToParts(start);
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? "";
  return {
    date: `${get("weekday")}, ${get("day")} ${get("month")} ${get("year")}`,
    time: `${get("hour")}:${get("minute")} ${get("dayPeriod").toUpperCase()}`
  };
}

/** Phone-only reserve button. Hides while an enquiry card, if the page has one, is on screen. */
function FloatingReserve({ href, label }: { href: string; label: string }) {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const target = document.getElementById("register");
    if (!target) {
      setShow(true);
      return;
    }
    const observer = new IntersectionObserver(([entry]) => setShow(!entry.isIntersecting));
    observer.observe(target);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    document.body.classList.toggle("royal-reserve-visible", show);
    return () => document.body.classList.remove("royal-reserve-visible");
  }, [show]);

  if (!show) return null;
  return createPortal(
    <Link href={href} className={`${styles.goldButton} ${styles.floating} text-[17px] font-bold md:hidden`}>
      {label}
    </Link>,
    document.body
  );
}

/** Fixed positions so the server and browser render the same markup. */
const MOTES = Array.from({ length: 18 }, (_, i) => ({
  left: `${(i * 37 + 7) % 100}%`,
  size: 2 + (i % 3),
  duration: `${9 + (i % 5) * 2}s`,
  delay: `${(i * 13) % 11}s`
}));

function Reveal({ children, delay = 0, className }: { children: ReactNode; delay?: number; className?: string }) {
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y: 28 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "0px 0px -60px 0px" }}
      transition={{ duration: 0.7, delay, ease: EASE }}
    >
      {children}
    </motion.div>
  );
}

/** Rings spreading outward, like sound from a bowl or handpan. */
function SoundRipples() {
  return (
    <div className={styles.ripples} aria-hidden>
      {[0, 1, 2, 3].map((i) => (
        <span key={i} style={{ animationDelay: `${i * 2.5}s` }} />
      ))}
    </div>
  );
}

function Ornament({ className = "" }: { className?: string }) {
  return (
    <div className={`flex items-center justify-center gap-3 text-brand-gold ${className}`} aria-hidden>
      <span className="h-px w-16 bg-gradient-to-r from-transparent to-current" />
      <svg viewBox="0 0 24 24" className="h-4 w-4" fill="currentColor">
        <path d="M12 1l3 8 8 3-8 3-3 8-3-8-8-3 8-3z" />
      </svg>
      <span className="h-px w-16 bg-gradient-to-l from-transparent to-current" />
    </div>
  );
}

function Heading({ children }: { children: ReactNode }) {
  return (
    <Reveal className="text-center">
      <Ornament />
      <h2 className="mt-4 font-serif text-4xl font-bold text-[#4a1410] md:text-5xl">{children}</h2>
    </Reveal>
  );
}

function Countdown({ target }: { target: string }) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const left = now == null ? 0 : new Date(target).getTime() - now;
  if (now == null || !(left > 0)) return null;

  const units = [
    ["Days", Math.floor(left / 86_400_000)],
    ["Hours", Math.floor(left / 3_600_000) % 24],
    ["Minutes", Math.floor(left / 60_000) % 60],
    ["Seconds", Math.floor(left / 1000) % 60]
  ] as const;

  return (
    <div className="mt-10 flex justify-center gap-2 sm:gap-4" aria-label="Time until the event">
      {units.map(([label, value]) => (
        <div key={label} className="w-[4.5rem] rounded-xl border border-[#ffd98a]/60 bg-black/30 py-3 backdrop-blur sm:w-24">
          <p className="font-serif text-3xl font-semibold lining-nums tabular-nums text-[#ffe7b0] sm:text-5xl">
            {String(value).padStart(2, "0")}
          </p>
          <p className="mt-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-white/85">{label}</p>
        </div>
      ))}
    </div>
  );
}

/** Schedule with a gold thread that draws itself as the guest scrolls. */
function Flow({ items }: { items: Array<{ time: string; title: string }> }) {
  const ref = useRef<HTMLOListElement>(null);
  const reduce = useReducedMotion();
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start 80%", "end 55%"] });

  return (
    <ol ref={ref} className="relative mx-auto mt-12 max-w-3xl">
      <span className="absolute bottom-0 left-[11px] top-0 w-px bg-brand-gold/20 md:left-1/2" aria-hidden />
      <motion.span
        className="absolute bottom-0 left-[11px] top-0 w-px origin-top bg-brand-gold md:left-1/2"
        style={{ scaleY: reduce ? 1 : scrollYProgress }}
        aria-hidden
      />
      {items.map((item, i) => (
        <li key={i} className={`relative pb-8 pl-10 last:pb-0 md:w-1/2 md:pl-0 ${i % 2 ? "md:ml-auto md:pl-10" : "md:pr-10 md:text-right"}`}>
          <span
            className={`absolute left-[5px] top-5 h-[13px] w-[13px] rotate-45 border border-brand-gold bg-brand-cream ${i % 2 ? "md:-left-[6px]" : "md:-right-[7px] md:left-auto"}`}
            aria-hidden
          />
          <Reveal>
            <div className={`${styles.card} rounded-2xl border border-brand-cream-dark bg-brand-ivory px-5 py-4 shadow-card`}>
              <p className="text-sm font-bold uppercase tracking-[0.1em] text-[#8a5a14]">{item.time}</p>
              <p className="mt-1 font-serif text-xl font-bold text-brand-ink md:text-2xl">{item.title}</p>
            </div>
          </Reveal>
        </li>
      ))}
    </ol>
  );
}

export function RoyalEventPage({ event }: { event: EventDetail }) {
  const content = royalContentOf(event.extra);
  const zone = usePricingZone();
  const price = coursePriceForZone(event, zone);
  const extra = event.extra as { allowPayAtVenue?: unknown; payAtVenuePriceInPaise?: unknown } | null | undefined;
  const venueRupees =
    zone === "IN" && extra?.allowPayAtVenue === true && typeof extra.payAtVenuePriceInPaise === "number"
      ? extra.payAtVenuePriceInPaise / 100
      : null;
  const poster = resolveMediaUrl(content.heroImageUrl || event.imageUrl);
  const start = new Date(event.startDate);
  const ended = (event.endDate ? new Date(event.endDate) : start).getTime() + (event.endDate ? 0 : 86_400_000) < Date.now();

  const { date, time } = formatWhen(start);
  const venue = event.venue?.trim() || (event.isOnline ? "Online" : "");

  const venueName = content.venueLabel.trim() || venue;
  // The banner reads better without the postal code.
  const bannerVenue = venueName.replace(/[\s,-]*\b\d{6}\s*$/, "");
  // Only web links: the value is typed in admin and ends up in an href.
  const mapUrl = /^https?:\/\//i.test(content.mapUrl.trim())
    ? content.mapUrl.trim()
    : event.isOnline || !venue
      ? ""
      : /sarveda warehouse/i.test(`${venueName} ${venue}`)
        ? COMPANY_WAREHOUSE_MAPS_URL
        : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(venue)}`;
  const priceLabel = event.priceInPaise > 0 ? `${price.amountLabel} only` : "Free entry";
  // Paid events go straight to checkout. Only enquiry and past events keep the card below.
  const bookable = !ended && event.priceInPaise > 0 && event.enrollmentMode !== "ENQUIRY";
  const reserveHref = bookable ? eventCheckoutHref(event.slug) : "#register";
  const reserveLabel = event.priceInPaise > 0 ? `Reserve Spot @${priceLabel}` : "Reserve Spot";
  const photos = content.photos.map((p) => resolveMediaUrl(p)).filter((p): p is string => Boolean(p));
  const video = resolveMediaUrl(content.promoVideoUrl);
  // The video takes the place of the two side photos.
  const sidePhotos = video ? [] : photos.slice(0, 2);
  const rowPhotos = photos.slice(2);
  const paragraphs = content.intro.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  // With a video, the opening line spans both columns so the text beside it is about as tall as the video.
  const spanHeading = Boolean(video) && paragraphs.length > 1;

  return (
    <div className={`${styles.page} bg-brand-cream`}>
      <header className={`${styles.night} px-5 pb-16 pt-14 text-center md:pb-24 md:pt-20`}>
        {poster ? (
          <div className={styles.backdrop} style={{ backgroundImage: `url("${poster}")` }} aria-hidden />
        ) : null}
        <SoundRipples />
        {MOTES.map((m, i) => (
          <span
            key={i}
            className={styles.mote}
            style={{ left: m.left, width: m.size, height: m.size, animationDuration: m.duration, animationDelay: m.delay }}
            aria-hidden
          />
        ))}
        <span className={styles.frame} aria-hidden />

        <div
          className={
            poster
              ? "relative mx-auto grid max-w-[1440px] items-center gap-10 lg:grid-cols-2 lg:gap-14"
              : "relative mx-auto max-w-4xl"
          }
        >
        {poster ? (
          <motion.div
            className="mx-auto w-full max-w-md lg:max-w-none"
            initial={{ opacity: 0, y: 40, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: 1.1, ease: EASE }}
          >
            <div className={styles.poster}>
              <Image src={poster} alt={event.title} width={1168} height={1346} unoptimized priority className="h-auto w-full rounded-lg" />
            </div>
          </motion.div>
        ) : null}

        <motion.div
          initial="hidden"
          animate="show"
          variants={{ show: { transition: { staggerChildren: 0.14 } } }}
        >
          {[
            content.eyebrow && (
              <p key="e" className="text-sm font-bold uppercase tracking-[0.24em] text-[#ffd98a] md:text-base">{content.eyebrow}</p>
            ),
            <h1 key="t" className={`${styles.title} mt-5 pb-2 font-serif text-4xl font-semibold leading-tight ${poster ? "sm:text-5xl xl:text-6xl" : "sm:text-6xl md:text-7xl"}`}>
              {event.title}
            </h1>,
            <Ornament key="o" className="mt-4" />,
            content.tagline && (
              <p key="g" className="mt-5 font-serif text-2xl italic text-white md:text-3xl">{content.tagline}</p>
            ),
            <div key="f" className="mt-8 flex flex-col items-center gap-4">
              <div className="flex flex-col items-center justify-center gap-3 sm:flex-row sm:flex-wrap">
                <p className="flex items-center gap-2.5 rounded-xl bg-[#fff3d6] px-5 py-3 text-lg font-bold text-[#4a1410] shadow-lg md:text-xl">
                  <CalendarDays className="h-5 w-5 shrink-0" strokeWidth={2} aria-hidden />
                  {date}
                </p>
                <p className="flex items-center gap-2.5 rounded-xl border border-[#ffc48a]/70 bg-[#c2491d] px-5 py-3 text-lg font-bold text-white shadow-lg md:text-xl">
                  <Clock className="h-5 w-5 shrink-0" strokeWidth={2} aria-hidden />
                  {time} onwards
                </p>
              </div>
              {venueName ? (
                <div className="flex flex-col items-center gap-2 rounded-2xl bg-white p-2 text-lg font-bold text-[#4a1410] shadow-lg sm:flex-row sm:gap-4 sm:rounded-full md:text-xl">
                  <span className="flex items-center gap-2.5 px-3 py-1">
                    <MapPin className="h-5 w-5 shrink-0 text-[#166d46]" strokeWidth={2} aria-hidden />
                    {bannerVenue}
                  </span>
                  {mapUrl ? (
                    <a
                      href={mapUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="group flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-full bg-[#166d46] px-5 text-base text-white transition hover:bg-[#14543a]"
                    >
                      View map
                      <ArrowUpRight className="h-4 w-4 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" strokeWidth={2.5} aria-hidden />
                    </a>
                  ) : null}
                </div>
              ) : null}
            </div>,
            <Countdown key="c" target={event.startDate} />,
            !ended && (
              <Link
                key="a"
                href={reserveHref}
                className={`${styles.goldButton} mt-10 hidden min-h-[60px] items-center justify-center rounded-full px-9 text-lg font-bold md:inline-flex sm:px-12`}
              >
                {reserveLabel}
              </Link>
            )
          ]
            .filter(Boolean)
            .map((child, i) => (
              <motion.div
                key={i}
                variants={{ hidden: { opacity: 0, y: 22 }, show: { opacity: 1, y: 0 } }}
                transition={{ duration: 0.8, ease: EASE }}
              >
                {child}
              </motion.div>
            ))}
        </motion.div>
        </div>
      </header>

      <div className={`${styles.crumbs} page-shell flex justify-center pt-6 text-center`}>
        <Breadcrumbs
          items={[{ label: "Home", href: "/" }, { label: "Events", href: "/events" }, { label: event.title }]}
        />
      </div>

      {paragraphs.length ? (
        <section className="page-shell py-14 md:py-20">
          <div
            className={
              video
                ? "mx-auto grid max-w-7xl items-center gap-12 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:gap-14"
                : sidePhotos.length
                  ? "mx-auto grid max-w-6xl items-center gap-12 lg:grid-cols-2 lg:gap-16"
                  : "mx-auto max-w-3xl"
            }
          >
            {spanHeading ? (
              <Reveal className="mx-auto max-w-4xl text-center lg:col-span-2">
                <p className="font-serif text-2xl font-semibold leading-snug text-[#4a1410] md:text-3xl">{paragraphs[0]}</p>
              </Reveal>
            ) : null}
            <Reveal className={`space-y-6 text-center ${video || sidePhotos.length ? "lg:text-left" : ""}`}>
              {paragraphs.slice(spanHeading ? 1 : 0).map((p, i) => (
                <p key={i} className={i === 0 && !spanHeading ? "font-serif text-2xl font-semibold leading-snug text-[#4a1410] md:text-3xl" : "text-lg leading-8 text-brand-ink md:text-xl md:leading-9"}>
                  {p}
                </p>
              ))}
            </Reveal>
            {video ? (
              <Reveal className="mx-auto w-full max-w-3xl">
                <div className={`${styles.photo} rounded-lg`}>
                  <PromoVideo src={video} title={event.title} />
                </div>
              </Reveal>
            ) : null}
            {sidePhotos.length ? (
              <div className="mx-auto flex w-full max-w-xl items-start justify-center gap-4 sm:gap-6">
                {sidePhotos.map((src, i) => (
                  <Reveal key={src + i} delay={i * 0.15} className={`w-1/2 ${i ? "mt-10 sm:mt-16" : ""}`}>
                    <div className={`${styles.photo} ${styles.arch} relative aspect-[2/3]`}>
                      <Image src={src} alt="" fill unoptimized className="object-cover" />
                    </div>
                  </Reveal>
                ))}
              </div>
            ) : null}
          </div>
        </section>
      ) : null}

      {content.artists.length ? (
        <section className="page-shell pb-16 md:pb-24">
          <Heading>{content.artistsHeading}</Heading>
          <div className="mx-auto mt-12 flex max-w-5xl flex-wrap justify-center gap-6">
            {content.artists.map((artist, i) => {
              const photo = resolveMediaUrl(artist.imageUrl);
              return (
                <Reveal key={i} delay={(i % 2) * 0.12} className="flex w-full md:w-[calc(50%-0.75rem)]">
                  <article className={`${styles.card} ${styles.artist} flex w-full flex-col items-center rounded-t-[120px] rounded-b-3xl px-6 pb-9 pt-10 text-center md:px-8`}>
                    <div className="relative flex h-24 w-24 items-center justify-center overflow-hidden rounded-full border-2 border-[#ffd98a] bg-black/25 font-serif text-4xl lining-nums text-[#ffd98a] ring-4 ring-[#ffd98a]/15">
                      {photo ? <Image src={photo} alt="" fill unoptimized className="object-cover" /> : i + 1}
                    </div>
                    <h3 className="mt-5 font-serif text-2xl font-bold text-[#ffe7b0]">{artist.title}</h3>
                    <p className="mt-3 whitespace-pre-line text-base leading-7 text-white/90">{artist.description}</p>
                  </article>
                </Reveal>
              );
            })}
          </div>
        </section>
      ) : null}

      {rowPhotos.length ? (
        <section className="page-shell pb-16 md:pb-24">
          <div className="mx-auto flex max-w-6xl flex-wrap justify-center gap-4 sm:gap-6">
            {rowPhotos.map((src, i) => (
              <Reveal key={src + i} delay={(i % 3) * 0.12} className="w-[calc(50%-0.5rem)] md:w-[calc(33.333%-1rem)]">
                <div className={`${styles.photo} relative aspect-square rounded-2xl`}>
                  <Image src={src} alt="" fill unoptimized className="object-cover" />
                </div>
              </Reveal>
            ))}
          </div>
        </section>
      ) : null}

      {content.flow.length ? (
        <section className="page-shell pb-16 md:pb-24">
          <Heading>{content.flowHeading}</Heading>
          <Flow items={content.flow} />
        </section>
      ) : null}

      {content.experienceHeading || content.experienceText ? (
        <section className={`${styles.night} px-6 py-16 text-center md:py-20`}>
          <Reveal className="relative mx-auto max-w-2xl">
            <Ornament />
            <h2 className="mt-5 font-serif text-4xl font-bold text-[#ffe7b0] md:text-5xl">{content.experienceHeading}</h2>
            <p className="mt-5 whitespace-pre-line text-lg leading-8 text-white/90 md:text-xl md:leading-9">{content.experienceText}</p>
          </Reveal>
        </section>
      ) : null}

      {bookable ? null : (
      <section id="register" className="page-shell scroll-mt-40 py-16 md:py-24">
        <Reveal>
          <div className="mx-auto max-w-xl rounded-3xl border border-brand-gold/50 bg-brand-ivory p-2 shadow-card-hover">
            <div className="rounded-[1.25rem] border border-brand-gold/25 px-5 py-9 text-center md:px-9">
              <p className="text-sm font-bold uppercase tracking-[0.2em] text-[#8a5a14]">Your invitation</p>
              <p className="mt-3 font-serif text-6xl font-bold lining-nums text-[#4a1410]">
                {priceLabel}
              </p>
              {event.priceInPaise > 0 ? <p className="mt-1 text-base text-brand-ink/80">per person</p> : null}
              {venueRupees ? (
                <p className="mt-2 text-sm font-semibold text-[#8a5a14]">
                  Book online at {price.amountLabel}, or pay ₹{venueRupees.toLocaleString("en-IN")} at the venue
                </p>
              ) : null}
              {content.notes.length ? (
                <ul className="mt-6 space-y-3 border-t border-brand-gold/25 pt-6 text-base leading-7 text-brand-ink">
                  {content.notes.map((note, i) => (
                    <li key={i}>{note}</li>
                  ))}
                </ul>
              ) : null}
              <div className={`${styles.register} mt-7 text-left`}>
                <CourseEnrollActions item={event} pathPrefix="event" payLabel="Register Now" embedded registrationClosed={ended} />
              </div>
            </div>
          </div>
        </Reveal>
      </section>
      )}

      {content.closingTitle || content.closingText ? (
        <section className="page-shell pb-16 text-center md:pb-24">
          <Reveal>
            <Ornament />
            <p className="mt-6 font-serif text-3xl font-bold uppercase tracking-[0.1em] text-[#4a1410] md:text-5xl">
              {content.closingTitle}
            </p>
            <p className="mt-4 font-serif text-xl italic text-brand-ink md:text-2xl">{content.closingText}</p>
            {bookable ? (
              <Link
                href={reserveHref}
                className={`${styles.goldButton} mt-9 hidden min-h-[60px] items-center justify-center rounded-full px-12 text-lg font-bold md:inline-flex`}
              >
                {reserveLabel}
              </Link>
            ) : null}
          </Reveal>
        </section>
      ) : null}

      {ended ? null : <FloatingReserve href={reserveHref} label={reserveLabel} />}

      <p className="pb-12 text-center text-base">
        <Link href="/events" className="text-brand-gold underline-offset-4 hover:underline">
          All events
        </Link>
      </p>
    </div>
  );
}
