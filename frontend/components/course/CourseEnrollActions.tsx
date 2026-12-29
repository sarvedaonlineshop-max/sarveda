"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { cartAddDigital, cartGet } from "@/lib/cart-api";
import { submitCourseEnquiry } from "@/lib/course-enquiry";
import { buildCourseEnquiryMessage, buildEnquiryWhatsAppUrl } from "@/lib/enquiry";
import { coursePriceForZone } from "@/lib/course-price";
import { usePricingZone } from "@/hooks/usePricingZone";
import type { EnrollableItem } from "@/lib/enrollable";
import { absoluteUrl } from "@/lib/site";
import { useEnquiryAntiSpam } from "@/components/enquiries/useEnquiryAntiSpam";
import { SeatPicker } from "@/components/course/SeatPicker";
import { COURSE_BATCH_EVENT, readCourseBatch, type CourseBatchChoice } from "@/lib/course-batch";

type Props = {
  item: EnrollableItem;
  /** URL path segment: course or event */
  pathPrefix: "course" | "event";
  payLabel?: string;
  /** When true, checkout / enrol is hidden (e.g. past course intake). */
  registrationClosed?: boolean;
  /** Sidebar embed — skip card wrapper and duplicate price block. */
  embedded?: boolean;
  /** When the course has open schedule rows, require a chosen batch before paying. */
  batchRequired?: boolean;
};

export function CourseEnrollActions({
  item: course,
  pathPrefix,
  payLabel,
  registrationClosed = false,
  embedded = false,
  batchRequired = false
}: Props) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [enquiryMessage, setEnquiryMessage] = useState("");
  const [emailSending, setEmailSending] = useState(false);
  const [emailSent, setEmailSent] = useState(false);
  const [batchLabel, setBatchLabel] = useState<string | null>(null);
  const [seats, setSeats] = useState(1);
  const eventSeatMax = 20;
  const { honeypot, turnstile, antiSpamPayload, resetTurnstile, turnstileReady } =
    useEnquiryAntiSpam();

  const zone = usePricingZone();
  const priceQuote = coursePriceForZone(course, zone);
  const courseUrl = absoluteUrl(`/${pathPrefix}/${course.slug}`);
  const resolvedPayLabel =
    payLabel ??
    (priceQuote.canPay ? `Pay and Enroll ${priceQuote.amountLabel} only` : "Pay and Enroll");

  useEffect(() => {
    if (pathPrefix !== "course") return;
    const sync = () => setBatchLabel(readCourseBatch(course.slug)?.label ?? null);
    sync();
    const onBatch = (event: Event) => {
      const detail = (event as CustomEvent<CourseBatchChoice>).detail;
      if (detail?.slug === course.slug) setBatchLabel(detail.label);
    };
    window.addEventListener(COURSE_BATCH_EVENT, onBatch);
    return () => window.removeEventListener(COURSE_BATCH_EVENT, onBatch);
  }, [course.slug, pathPrefix]);
  useEffect(() => {
    if (pathPrefix !== "course") return;
    const base = buildCourseEnquiryMessage(course.title);
    setEnquiryMessage(batchLabel ? `${base} I want to enroll for ${batchLabel}.` : base);
  }, [course.title, batchLabel, pathPrefix]);
  useEffect(() => {
    if (pathPrefix !== "event") return;
    let cancelled = false;
    void cartGet()
      .then((cart) => {
        if (cancelled) return;
        const line = cart.items.find(
          (item) => item.variantLabel === "Event" && item.productSlug === course.slug
        );
        if (line && line.quantity >= 1) setSeats((n) => (n === 1 ? Math.min(eventSeatMax, line.quantity) : n));
      })
      .catch(() => {
        /* Cart is optional before the first Register Now. */
      });
    return () => {
      cancelled = true;
    };
  }, [course.slug, pathPrefix]);
  const showPay =
    !registrationClosed &&
    (course.enrollmentMode === "CHECKOUT" || course.enrollmentMode === "BOTH") &&
    priceQuote.canPay;
  const showEnquire =
    !registrationClosed &&
    (course.enrollmentMode === "ENQUIRY" || course.enrollmentMode === "BOTH" || !showPay);

  const pay = async () => {
    if (batchRequired && !readCourseBatch(course.slug)) {
      setError("Choose a date from the schedule before enrolling.");
      document.getElementById("course-enroll-schedule")?.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const prepRes = await fetch(`/api/${pathPrefix}s/${encodeURIComponent(course.slug)}/prepare-checkout`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" }
      });
      const prepJson = (await prepRes.json()) as {
        success?: boolean;
        data?: { digitalOfferId?: string; variantId?: string };
        error?: string;
      };
      const digitalOfferId = prepJson.data?.digitalOfferId;
      if (!prepRes.ok || !digitalOfferId) {
        throw new Error(prepJson.error || "prepare-checkout failed");
      }
      const quantity = pathPrefix === "event" ? seats : 1;
      try {
        await cartAddDigital(digitalOfferId, quantity);
      } catch (err) {
        const message = err instanceof Error ? err.message : "";
        if (!/limited to quantity 1/i.test(message)) throw err;
      }
      router.push("/checkout");
    } catch {
      setError("Could not start checkout. Please try again or contact us.");
    } finally {
      setLoading(false);
    }
  };

  const sendEmailEnquiry = async () => {
    if (!email.trim()) {
      setError("Please enter your email address.");
      return;
    }
    if (!turnstileReady) {
      setError("Please complete the security check.");
      return;
    }
    setEmailSending(true);
    setError(null);
    try {
      await submitCourseEnquiry({
        email: email.trim(),
        courseTitle: course.title,
        courseUrl,
        message: enquiryMessage.trim() || buildCourseEnquiryMessage(course.title),
        ...antiSpamPayload()
      });
      setEmailSent(true);
    } catch (ex) {
      resetTurnstile();
      setError(ex instanceof Error ? ex.message : "Could not send enquiry. Please try WhatsApp.");
    } finally {
      setEmailSending(false);
    }
  };

  const wrapperClass = embedded ? "space-y-0" : "rounded-2xl border border-stone-200 bg-stone-50 p-5 md:p-6";

  return (
    <div className={wrapperClass}>
      {registrationClosed ? (
        <>
          <p
            className={
              embedded
                ? "text-base font-semibold text-stone-900"
                : "font-serif text-lg font-semibold text-stone-900"
            }
          >
            Registration closed
          </p>
          <p className="mt-2 text-sm text-stone-600">
            This {pathPrefix === "course" ? "programme" : "event"} has ended. Online enrolment and
            payment are no longer available for this intake.
          </p>
          <div className="mt-5 flex flex-col gap-3">
            <a
              href={buildEnquiryWhatsAppUrl(course.title, courseUrl)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[44px] items-center justify-center rounded-full border border-emerald-600 bg-emerald-50 px-5 text-sm font-semibold text-emerald-900 transition hover:bg-emerald-100"
            >
              Ask about a future intake
            </a>
            <Link
              href={pathPrefix === "course" ? "/courses" : "/events"}
              className="text-center text-sm font-medium text-amber-800 underline hover:text-amber-900"
            >
              View {pathPrefix === "course" ? "all courses" : "all events"}
            </Link>
          </div>
        </>
      ) : (
        <>
          {!embedded && course.priceInPaise > 0 ? (
            <p className="font-sans text-2xl font-semibold tabular-nums tracking-tight text-stone-900">
              {priceQuote.amountLabel}
              {priceQuote.detail ? (
                <span className="mt-1 block text-sm font-normal leading-snug text-stone-500">
                  {priceQuote.detail}
                </span>
              ) : null}
            </p>
          ) : !embedded ? (
            <p className="font-sans text-xl font-semibold text-stone-900">Enquire for pricing</p>
          ) : null}

          {batchLabel ? (
            <p className="mb-3 text-sm font-medium text-stone-800">Enrolling for {batchLabel}</p>
          ) : batchRequired ? (
            <p className="mb-3 text-sm text-stone-600">Choose a date from the schedule to enroll.</p>
          ) : null}

          {showPay && pathPrefix === "event" && embedded ? (
            <SeatPicker
              seats={seats}
              max={eventSeatMax}
              disabled={loading}
              total={zone === "IN" ? `₹${((course.priceInPaise * seats) / 100).toLocaleString("en-IN")}` : null}
              onChange={setSeats}
            />
          ) : showPay && pathPrefix === "event" ? (
            <div className={`flex items-center gap-3 pb-4 ${embedded ? "justify-center" : "pt-4"}`}>
              <span className="text-sm font-medium text-stone-700">People</span>
              <div className="inline-flex items-center rounded-full border border-stone-300 bg-white">
                <button
                  type="button"
                  aria-label="Fewer people"
                  disabled={seats <= 1 || loading}
                  onClick={() => setSeats((n) => Math.max(1, n - 1))}
                  className="flex h-10 w-10 items-center justify-center text-lg text-stone-800 disabled:opacity-40"
                >
                  −
                </button>
                <span className="min-w-[2rem] text-center text-sm font-semibold tabular-nums">{seats}</span>
                <button
                  type="button"
                  aria-label="More people"
                  disabled={seats >= eventSeatMax || loading}
                  onClick={() => setSeats((n) => Math.min(eventSeatMax, n + 1))}
                  className="flex h-10 w-10 items-center justify-center text-lg text-stone-800 disabled:opacity-40"
                >
                  +
                </button>
              </div>
            </div>
          ) : null}

          <div className={`flex flex-col gap-3 ${embedded ? "" : "mt-5 sm:flex-row sm:flex-wrap"}`}>
            {showPay ? (
              <button
                type="button"
                onClick={() => void pay()}
                disabled={loading}
                className="inline-flex min-h-[48px] w-full flex-1 items-center justify-center whitespace-nowrap rounded-full bg-stone-900 px-4 text-sm font-semibold text-amber-50 transition hover:bg-stone-800 disabled:opacity-60 sm:px-5"
              >
                {loading ? "Please wait…" : resolvedPayLabel}
              </button>
            ) : null}

            {showEnquire ? (
              <>
                <a
                  href={buildEnquiryWhatsAppUrl(
                    batchLabel ? `${course.title} (${batchLabel})` : course.title,
                    courseUrl
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-full border border-emerald-600 bg-emerald-50 px-6 text-sm font-semibold text-emerald-900 transition hover:bg-emerald-100"
                >
                  WhatsApp enquiry
                </a>
              </>
            ) : null}
          </div>

          {showEnquire && pathPrefix === "course" ? (
            <div className={`min-w-0 space-y-3 ${embedded ? "mt-4 border-t border-stone-200 pt-4" : "mt-4"}`}>
              {emailSent ? (
                <p className="text-sm text-emerald-700">Enquiry sent. We will reply to {email}.</p>
              ) : (
                <div className="relative min-w-0 max-w-full space-y-3">
                  {honeypot}
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="Your email address"
                    className="box-border block w-full min-w-0 max-w-full rounded-lg border border-stone-300 bg-white px-3 py-2.5 text-sm text-stone-900"
                  />
                  <textarea
                    value={enquiryMessage}
                    onChange={(e) => setEnquiryMessage(e.target.value)}
                    rows={3}
                    placeholder="Your questions about this course…"
                    className="box-border block w-full min-w-0 max-w-full resize-y rounded-lg border border-stone-300 bg-white px-3 py-2.5 text-sm text-stone-900"
                  />
                  {turnstile}
                  <button
                    type="button"
                    onClick={() => void sendEmailEnquiry()}
                    disabled={emailSending}
                    className="inline-flex min-h-[44px] w-full items-center justify-center rounded-full px-6 text-sm font-semibold text-[#fffbf5] transition hover:opacity-90 disabled:opacity-60"
                    style={{ background: "var(--brand-forest)" }}
                  >
                    {emailSending ? "Sending…" : "Submit enquiry"}
                  </button>
                </div>
              )}
            </div>
          ) : showEnquire && pathPrefix === "event" ? (
            <EventEmailEnquiry title={course.title} slug={course.slug} courseUrl={courseUrl} />
          ) : null}

          {course.enrollmentMode === "BOTH" && showPay && pathPrefix !== "course" ? (
            <p className="mt-3 text-xs text-stone-500">
              Prefer to speak with us first? Use WhatsApp or email — we are happy to help before you pay.
            </p>
          ) : null}

          {error ? <p className="mt-3 text-sm text-red-700">{error}</p> : null}

          {showPay && pathPrefix !== "course" ? (
            <p className="mt-3 text-xs text-stone-500">
              Sign in before checkout to see your course or event under Profile → Courses & events.
            </p>
          ) : null}
        </>
      )}
    </div>
  );
}

function EventEmailEnquiry({
  title,
  courseUrl
}: {
  title: string;
  slug: string;
  courseUrl: string;
}) {
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { honeypot, turnstile, antiSpamPayload, resetTurnstile, turnstileReady } =
    useEnquiryAntiSpam({ quiet: true });

  return (
    <div className="relative mt-4 min-w-0 space-y-2 overflow-x-hidden">
      {sent ? (
        <p className="text-sm text-emerald-700">Enquiry sent. We will reply to {email}.</p>
      ) : (
        <>
          {honeypot}
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="Your email"
            className="w-full rounded-md border border-stone-300 bg-white px-2.5 py-1.5 text-sm"
          />
          <textarea
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            rows={2}
            placeholder="Your message"
            className="w-full resize-none rounded-md border border-stone-300 bg-white px-2.5 py-1.5 text-sm"
          />
          {turnstile}
          {error ? <p className="text-sm text-red-700">{error}</p> : null}
          <button
            type="button"
            disabled={sending}
            onClick={() => {
              void (async () => {
                if (!email.trim()) {
                  setError("Please enter your email.");
                  return;
                }
                if (!message.trim()) {
                  setError("Please enter your message.");
                  return;
                }
                if (!turnstileReady) {
                  setError("Please complete the security check.");
                  return;
                }
                setSending(true);
                setError(null);
                try {
                  const { submitEnquiry } = await import("@/lib/enquiry-api");
                  await submitEnquiry({
                    source: "EVENT",
                    subjectCategory: "COURSE",
                    name: email.split("@")[0] || "Guest",
                    email: email.trim(),
                    message: message.trim(),
                    contextTitle: title,
                    contextUrl: courseUrl,
                    ...antiSpamPayload()
                  });
                  setSent(true);
                } catch (e) {
                  resetTurnstile();
                  setError(e instanceof Error ? e.message : "Could not send enquiry.");
                } finally {
                  setSending(false);
                }
              })();
            }}
            className="inline-flex min-h-[48px] w-full items-center justify-center rounded-full border border-stone-300 bg-white px-6 text-sm font-semibold text-stone-800 hover:border-amber-400 hover:bg-amber-50 disabled:opacity-60"
          >
            {sending ? "Sending…" : "Email enquiry"}
          </button>
        </>
      )}
    </div>
  );
}
