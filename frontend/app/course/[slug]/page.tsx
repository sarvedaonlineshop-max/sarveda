import type { Metadata } from "next";
import Link from "next/link";
import Image from "next/image";
import { notFound } from "next/navigation";

import { CourseAboutTeachers } from "@/components/content/CourseAboutTeachers";
import { CourseCurriculumList } from "@/components/content/CourseCurriculumList";
import { CourseFaqList } from "@/components/content/CourseFaqList";
import { CourseSessionsList } from "@/components/content/CourseSessionsList";
import { CourseEnrollActions } from "@/components/course/CourseEnrollActions";
import { CourseOfferingPage } from "@/components/course/CourseOfferingPage";
import { CourseZonePrice } from "@/components/course/CourseZonePrice";
import { CourseFacilitatorNames } from "@/components/course/CourseFacilitatorNames";
import { ProductRichText } from "@/components/product/ProductRichText";
import { JsonLd } from "@/components/seo/JsonLd";
import { fetchCourseBySlug, fetchCourseSlugs, skipBuildTimeStaticParams } from "@/lib/api";
import {
  courseBackgroundUrl,
  coursePosterUrl,
  courseTeachers,
  formatCourseDuration,
  isCourseUpcoming,
  parseCourseExtra,
  parseCourseSchedule,
  parseCourseSessions,
  parseCourseTeachers
} from "@/lib/content-meta";
import { resolveMediaUrl } from "@/lib/media-cdn";
import { breadcrumbJsonLd, courseJsonLd } from "@/lib/seo-product";
import { htmlToPlainText } from "@/lib/sanitize-html";
import { absoluteUrl, canonical, isProductionSite } from "@/lib/site";
import { parseVideoSource, type VideoSource } from "@/lib/video-embed";

export const dynamic = "force-dynamic";
export const dynamicParams = true;
export const revalidate = 0;

export async function generateStaticParams() {
  if (skipBuildTimeStaticParams()) return [];
  const slugs = await fetchCourseSlugs({ next: { revalidate: 3600 } });
  return slugs.map((slug) => ({ slug }));
}

type Props = { params: { slug: string }; searchParams?: { city?: string | string[]; batch?: string | string[] } };

function firstQuery(value: string | string[] | undefined): string | undefined {
  const raw = Array.isArray(value) ? value[0] : value;
  const trimmed = raw?.trim();
  return trimmed || undefined;
}

function metaDescription(raw: string | null | undefined): string | undefined {
  if (!raw?.trim()) return undefined;
  const plain = htmlToPlainText(raw);
  if (!plain) return undefined;
  return plain.length > 160 ? `${plain.slice(0, 157)}…` : plain;
}

function prettyDate(s: string | null | undefined) {
  if (!s) return null;
  const d = new Date(s);
  if (isNaN(d.getTime())) return null;
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" });
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const course = await fetchCourseBySlug(params.slug, { cache: "no-store" });
  if (!course) return { title: "Course" };
  const title = course.seoTitle || course.title;
  const description = metaDescription(course.seoDescription || course.shortDescription || course.description);
  const ogImage = resolveMediaUrl(coursePosterUrl(course));
  return {
    title, description,
    openGraph: { title, description, images: ogImage ? [{ url: ogImage }] : undefined, siteName: "Sarveda" },
    robots: isProductionSite() ? { index: true, follow: true } : { index: false, follow: false },
    alternates: { canonical: canonical(`/course/${params.slug}`) }
  };
}

export default async function CourseDetailPage({ params, searchParams }: Props) {
  const course = await fetchCourseBySlug(params.slug, { cache: "no-store" });
  if (!course) notFound();

  const extra = parseCourseExtra(course.extra);
  const teachers = courseTeachers(extra);
  const teacherProfiles = parseCourseTeachers(extra);
  const s = prettyDate(extra.startDate);
  const e = prettyDate(extra.endDate);
  const dateRange = s && e && s !== e ? `${s} – ${e}` : s ?? null;

  const breadcrumbItems = [
    { name: "Home", url: absoluteUrl("/") },
    { name: "Courses", url: absoluteUrl("/courses") },
    { name: course.title, url: absoluteUrl(`/course/${course.slug}`) }
  ];

  const backgroundUrl = resolveMediaUrl(courseBackgroundUrl(course));
  const posterUrl = extra.posterUrl?.trim() || course.imageUrl || null;
  const videoUrl = course.videoUrl || extra.videoLink || null;
  const videoSource = videoUrl ? parseVideoSource(videoUrl) : null;
  const faqs = extra.faqs;
  const scheduleRows = parseCourseSchedule(extra);
  const sessionRows = parseCourseSessions(extra);
  const curriculumModules = extra.curriculum ?? [];
  const durationLabel = formatCourseDuration(extra);
  const layout =
    extra.layoutTemplate ??
    (sessionRows.length >= 2 ? "SESSIONS" : curriculumModules.length >= 2 ? "CURRICULUM" : "STANDARD");
  const showMainDescription =
    layout === "CUSTOM" ||
    layout === "STANDARD" ||
    (layout === "SESSIONS" && sessionRows.length === 0) ||
    (layout === "CURRICULUM" && curriculumModules.length === 0);
  const showScheduleTable =
    scheduleRows.length > 0 &&
    !(layout === "SESSIONS" && sessionRows.length > 0) &&
    !(
      layout === "CURRICULUM" &&
      curriculumModules.length > 0 &&
      curriculumModules.some((m) => m.startDate || m.endDate)
    );

  const teachersSection = <CourseAboutTeachers teachers={teacherProfiles} />;
  const registrationOpen = isCourseUpcoming(course);

  const venueLabel = extra.venue?.trim() || "";
  const venueHref = extra.venueUrl?.trim() || "";
  const programmeRows = [
    teachers.length > 0 && { label: "Facilitators", value: teachers.join(", ") },
    dateRange && { label: "When", value: dateRange },
    durationLabel && { label: "Duration", value: durationLabel },
    extra.mode && { label: "Mode", value: extra.mode },
    (venueLabel || venueHref) && {
      label: "Location",
      value: venueLabel || "Google Maps",
      href: venueHref || undefined
    },
    extra.timings && { label: "Timings", value: extra.timings }
  ].filter(Boolean) as Array<{ label: string; value: string; href?: string }>;

  const courseRichTextCss = `
    .course-rich-text { color: var(--brand-ink); line-height: 1.85; font-size: 15px; overflow-wrap: anywhere; word-break: break-word; max-width: 42rem; }
    .course-rich-text h1 { font-family: var(--font-fraunces,serif); color:var(--brand-forest); font-size:clamp(1.6rem,2.8vw,1.9rem); font-weight:700; margin-top:2.25rem; margin-bottom:0.85rem; letter-spacing:-0.02em; }
    .course-rich-text h2 { font-family: var(--font-fraunces,serif); color:var(--brand-forest); font-size:clamp(1.35rem,2.4vw,1.6rem); font-weight:700; margin-top:2.25rem; margin-bottom:0.85rem; letter-spacing:-0.02em; }
    .course-rich-text h3 { font-family: var(--font-fraunces,serif); color:var(--brand-forest); font-size:clamp(1.12rem,2vw,1.28rem); font-weight:700; margin-top:1.75rem; margin-bottom:0.7rem; padding-bottom:0.45rem; border-bottom:1px solid var(--brand-cream-dark); }
    .course-rich-text h4 { color:var(--brand-forest); font-size:1.02rem; font-weight:700; margin-top:1.25rem; margin-bottom:0.5rem; }
    .course-rich-text li:empty,
    .course-rich-text li:has(br:only-child) { display: none; }
    .course-rich-text p { margin: 0 0 1.15rem; line-height: 1.85; }
    .course-rich-text p:last-child { margin-bottom: 0; }
    .course-rich-text .course-slot-time { display:inline-block; margin-top:0.15rem; color:var(--brand-forest); font-weight:700; font-size:14px; letter-spacing:0.01em; }
    .course-rich-text ul, .course-rich-text ol { padding-left:1.25rem; margin:0 0 1.15rem; }
    .course-rich-text li { margin-bottom:0.55rem; line-height:1.75; }
    .course-rich-text strong { color:var(--brand-forest); }
    .course-rich-text em { font-style: italic; }
    .course-rich-text a { color:var(--brand-gold); text-decoration:underline; overflow-wrap: anywhere; }
    .course-rich-text img, .course-rich-text video, .course-rich-text iframe { max-width: 100% !important; height: auto !important; }
    .course-rich-text table { display: block; max-width: 100%; overflow-x: auto; }
    .course-rich-text pre { overflow-x: auto; max-width: 100%; white-space: pre-wrap; }
  `;

  if (layout === "OFFERING") {
    return (
      <CourseOfferingPage
        course={course}
        extra={extra}
        teachers={teacherProfiles}
        teacherNames={teachers}
        scheduleRows={scheduleRows}
        curriculum={curriculumModules}
        backgroundUrl={backgroundUrl}
        city={firstQuery(searchParams?.city)}
        batch={firstQuery(searchParams?.batch)}
      />
    );
  }

  return (
    <div style={{ background: "var(--brand-cream)" }}>
      <JsonLd data={[courseJsonLd(course), breadcrumbJsonLd(breadcrumbItems)]} />

      {/* Hero image — full bleed with forest gradient overlay */}
      {backgroundUrl && (
        <div className="relative w-full overflow-hidden" style={{ height: "clamp(280px,45vw,520px)" }}>
          <Image src={backgroundUrl} alt={course.title} fill className="object-cover object-center" priority unoptimized />
          <div className="absolute inset-0" style={{
            background: "linear-gradient(to bottom, rgba(15,26,20,0.25) 0%, rgba(15,26,20,0.65) 60%, var(--brand-cream) 100%)"
          }} />
          {/* Title on hero */}
          <div className="page-shell absolute inset-x-0 bottom-0 pb-10">
            <span style={{ display:"inline-block", background:"var(--brand-gold)", color:"#fff", fontSize:"9px", fontWeight:700, letterSpacing:"0.18em", textTransform:"uppercase", padding:"5px 12px", marginBottom:"14px" }}>Course</span>
            <h1 className="font-serif" style={{ color:"#fffbf5", fontSize:"clamp(1.7rem,4vw,2.8rem)", fontWeight:700, lineHeight:1.15, maxWidth:"700px", textShadow:"0 2px 12px rgba(0,0,0,0.4)" }}>
              {course.title}
            </h1>
            {course.shortDescription ? (
              <p
                className="mt-3 max-w-2xl"
                style={{
                  color: "rgba(255,251,245,0.88)",
                  fontSize: "clamp(0.95rem,2vw,1.1rem)",
                  lineHeight: 1.55,
                  textShadow: "0 1px 8px rgba(0,0,0,0.35)"
                }}
              >
                {course.shortDescription}
              </p>
            ) : null}
          </div>
        </div>
      )}

      {/* Breadcrumb */}
      <div style={{ borderBottom:"1px solid var(--brand-cream-dark)", background:"var(--brand-ivory)" }}>
        <div className="page-shell py-3">
          <nav style={{ display:"flex", gap:"6px", alignItems:"center", fontSize:"12px", color:"var(--brand-muted)" }}>
            <Link href="/" style={{ color:"var(--brand-muted)" }}>Home</Link>
            <span>/</span>
            <Link href="/courses" style={{ color:"var(--brand-muted)" }}>Courses</Link>
            <span>/</span>
            <span className="min-w-0 truncate" style={{ color:"var(--brand-ink)" }}>{course.title}</span>
          </nav>
        </div>
      </div>

      {/* No image fallback title */}
      {!backgroundUrl && (
        <div style={{ background:"linear-gradient(160deg,var(--brand-forest),var(--brand-night))", borderBottom:"3px solid var(--brand-gold)" }}>
          <div className="page-shell py-14">
            <span style={{ display:"inline-block", background:"var(--brand-gold)", color:"#fff", fontSize:"9px", fontWeight:700, letterSpacing:"0.18em", textTransform:"uppercase", padding:"5px 12px", marginBottom:"14px" }}>Course</span>
            <h1 className="font-serif" style={{ color:"#fffbf5", fontSize:"clamp(1.8rem,4vw,3rem)", fontWeight:700, lineHeight:1.15 }}>{course.title}</h1>
          </div>
        </div>
      )}

      {/* Main — avoid overflow-x:hidden here; it breaks sticky enroll on desktop */}
      <main className="page-shell py-12">
        <div className="grid min-w-0 items-start gap-12 lg:grid-cols-[minmax(0,1fr)_340px]">

          {/* Left */}
          <div className="min-w-0 max-w-full">
            {!backgroundUrl && course.shortDescription ? (
              <p className="break-words" style={{ color:"var(--brand-muted)", fontSize:"1.1rem", lineHeight:1.8, marginBottom:"32px", maxWidth:"620px" }}>
                {course.shortDescription}
              </p>
            ) : null}

            {programmeRows.length > 0 && (
              <div className="min-w-0" style={{ border:"1px solid var(--brand-cream-dark)", background:"var(--brand-ivory)", padding:"22px 18px", marginBottom:"40px" }}>
                <p style={{ color:"var(--brand-gold)", fontSize:"12px", fontWeight:700, letterSpacing:"0.16em", textTransform:"uppercase", marginBottom:"18px" }}>
                  Programme Details
                </p>
                <div style={{ display:"flex", flexDirection:"column", gap:"0" }}>
                  {programmeRows.map((row, i) => (
                    <div key={row.label} className="flex flex-col gap-1 py-3.5 sm:flex-row sm:items-start sm:gap-5" style={{ borderBottom: i < programmeRows.length - 1 ? "1px solid var(--brand-cream-dark)" : "none" }}>
                      <span className="shrink-0" style={{ color:"var(--brand-muted)", fontSize:"13px", fontWeight:700, letterSpacing:"0.08em", textTransform:"uppercase", minWidth:"110px", paddingTop:"3px" }}>{row.label}</span>
                      <span className="min-w-0 break-words" style={{ color:"var(--brand-ink)", fontSize:"16px", lineHeight:1.65 }}>
                        {row.label === "Facilitators" ? (
                          <CourseFacilitatorNames
                            teachers={
                              teacherProfiles.length > 0
                                ? teacherProfiles
                                : teachers.map((name) => ({ name }))
                            }
                          />
                        ) : row.href ? (
                          <a href={row.href} target="_blank" rel="noopener noreferrer" style={{ color:"var(--brand-forest)", fontWeight:700, textDecoration:"underline", textUnderlineOffset:"3px" }}>
                            {row.value}
                          </a>
                        ) : (
                          row.value
                        )}
                        {row.href ? (
                          <a href={row.href} target="_blank" rel="noopener noreferrer" style={{ display:"block", marginTop:"4px", color:"var(--brand-gold)", fontSize:"14px", fontWeight:700, textDecoration:"none" }}>
                            (Click to open in google maps)
                          </a>
                        ) : null}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {layout === "CUSTOM" && showMainDescription && course.description ? (
              <div className="course-rich-text min-w-0" style={{ marginBottom: "40px" }}>
                <style>{courseRichTextCss}</style>
                <ProductRichText html={course.description} />
              </div>
            ) : null}

            {layout !== "CUSTOM" && extra.aboutTheCourse?.trim() && (
              <section style={{ marginBottom:"40px" }}>
                <h2 className="font-serif" style={{ color:"var(--brand-forest)", fontSize:"1.5rem", fontWeight:700, marginBottom:"16px" }}>
                  About the Course
                </h2>
                <div className="course-rich-text min-w-0" style={{ color:"var(--brand-ink)", lineHeight:1.85, fontSize:"15px" }}>
                  <style>{courseRichTextCss}</style>
                  <ProductRichText html={extra.aboutTheCourse} />
                </div>
                <CoursePreviewVideo source={videoSource} title={course.title} posterUrl={posterUrl} />
              </section>
            )}

            {!(layout !== "CUSTOM" && extra.aboutTheCourse?.trim()) ? (
              <CoursePreviewVideo source={videoSource} title={course.title} posterUrl={posterUrl} spaced />
            ) : null}

            {layout === "SESSIONS" && sessionRows.length > 0 ? (
              <CourseSessionsList sessions={sessionRows} />
            ) : null}

            {layout === "CURRICULUM" && curriculumModules.length > 0 ? (
              <CourseCurriculumList modules={curriculumModules} />
            ) : null}

            {showScheduleTable && (
              <section style={{ marginBottom:"40px" }}>
                <h2 className="font-serif" style={{ color:"var(--brand-forest)", fontSize:"1.5rem", fontWeight:700, marginBottom:"20px" }}>
                  Schedule
                </h2>
                <div style={{ overflowX:"auto", border:"1px solid var(--brand-cream-dark)" }}>
                  <table style={{ width:"100%", borderCollapse:"collapse", fontSize:"14px", background:"var(--brand-ivory)" }}>
                    <thead>
                      <tr style={{ background:"var(--brand-forest)", color:"#fffbf5", textAlign:"left" }}>
                        {["Dates", "Mode", "Location", "Timings", "Duration"].map((h) => (
                          <th key={h} style={{ padding:"12px 14px", fontSize:"11px", fontWeight:700, letterSpacing:"0.1em", textTransform:"uppercase" }}>{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {scheduleRows.map((row, i) => {
                        const rs = prettyDate(row.startDate);
                        const re = prettyDate(row.endDate);
                        const dates = rs && re && rs !== re ? `${rs} – ${re}` : rs ?? re ?? "—";
                        return (
                          <tr key={i} style={{ borderTop:"1px solid var(--brand-cream-dark)" }}>
                            <td style={{ padding:"12px 14px", color:"var(--brand-ink)" }}>{dates}</td>
                            <td style={{ padding:"12px 14px", color:"var(--brand-muted)" }}>{row.mode || "—"}</td>
                            <td style={{ padding:"12px 14px", color:"var(--brand-muted)" }}>{row.location || "—"}</td>
                            <td style={{ padding:"12px 14px", color:"var(--brand-muted)" }}>{row.timings || "—"}</td>
                            <td style={{ padding:"12px 14px", color:"var(--brand-muted)" }}>{row.duration || "—"}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </section>
            )}

            {/* Description — hidden for SESSIONS when structured sessions exist (no duplicate) */}
            {layout !== "CUSTOM" && showMainDescription && course.description && (
              <div className="course-rich-text min-w-0" style={{ marginBottom: "40px" }}>
                <style>{courseRichTextCss}</style>
                <ProductRichText html={course.description} />
              </div>
            )}

            {extra.courseIncludes?.trim() && (
              <section style={{ marginBottom: "40px" }}>
                <h2 className="font-serif" style={{ color: "var(--brand-forest)", fontSize: "1.5rem", fontWeight: 700, marginBottom: "16px" }}>
                  What&apos;s Included
                </h2>
                <div
                  className="course-rich-text min-w-0"
                  style={{
                    color: "var(--brand-ink)",
                    lineHeight: 1.85,
                    fontSize: "15px",
                    border: "1px solid var(--brand-cream-dark)",
                    background: "var(--brand-ivory)",
                    padding: "18px 20px",
                    borderLeft: "4px solid var(--brand-gold)"
                  }}
                >
                  <style>{courseRichTextCss}</style>
                  <ProductRichText html={extra.courseIncludes} />
                </div>
              </section>
            )}

            {faqs?.length ? <CourseFaqList faqs={faqs} /> : null}

            {teachersSection}
          </div>

          {/* Sidebar — sticky through sessions + teacher bios on desktop */}
          <aside className="min-w-0 lg:sticky lg:top-24 lg:z-20">
            <div style={{ border:"1px solid var(--brand-cream-dark)", background:"var(--brand-ivory)", boxShadow:"0 4px 18px rgba(44,36,32,0.08)" }}>
              {course.priceInPaise > 0 || course.isFree ? (
                <CourseZonePrice
                  appearance="hero"
                  priceInPaise={course.priceInPaise}
                  priceUsdCents={course.priceUsdCents}
                  isFree={course.isFree}
                />
              ) : null}
              <div className="min-w-0" style={{ padding:"20px 24px" }}>
                <CourseEnrollActions
                  item={course}
                  pathPrefix="course"
                  registrationClosed={!registrationOpen}
                  embedded
                />
                <Link href="/courses" style={{ display:"block", textAlign:"center", marginTop:"14px", color:"var(--brand-muted)", fontSize:"13px" }}>
                  ← Back to all courses
                </Link>
              </div>
            </div>
          </aside>
        </div>
      </main>
    </div>
  );
}

function CoursePreviewVideo({
  source,
  title,
  posterUrl,
  spaced = false
}: {
  source: VideoSource | null;
  title: string;
  posterUrl: string | null;
  spaced?: boolean;
}) {
  if (!source) return null;
  return (
    <div
      className={spaced ? "mb-10 overflow-hidden bg-black" : "mt-6 overflow-hidden bg-black"}
      style={{ aspectRatio: "16/9", border: "1px solid var(--brand-cream-dark)" }}
    >
      {source.type === "file" ? (
        <video
          src={resolveMediaUrl(source.url) ?? source.url}
          poster={posterUrl ?? undefined}
          className="h-full w-full object-cover"
          controls
          playsInline
          preload="metadata"
        />
      ) : (
        <iframe
          src={source.embedUrl}
          title={`${title} preview`}
          className="h-full w-full"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
          allowFullScreen
        />
      )}
    </div>
  );
}
