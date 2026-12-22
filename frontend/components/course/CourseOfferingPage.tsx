import Image from "next/image";
import Link from "next/link";

import { CourseAboutTeachers } from "@/components/content/CourseAboutTeachers";
import { CourseFaqList } from "@/components/content/CourseFaqList";
import { CourseBatchSchedule } from "@/components/course/CourseBatchSchedule";
import { CourseEnrollActions } from "@/components/course/CourseEnrollActions";
import { CourseZonePrice } from "@/components/course/CourseZonePrice";
import { ProductRichText } from "@/components/product/ProductRichText";
import { JsonLd } from "@/components/seo/JsonLd";
import type { CourseDetail } from "@/lib/course-types";
import type { CourseExtra, CourseScheduleRow, CourseTeacher } from "@/lib/content-meta";
import { isCourseUpcoming } from "@/lib/content-meta";
import { courseBatchDates, courseBatchOpen } from "@/lib/course-batch";
import type { CourseCurriculumModule } from "@/lib/course-sessions";
import { breadcrumbJsonLd, courseJsonLd } from "@/lib/seo-product";
import { absoluteUrl } from "@/lib/site";

type Batch = {
  key: string;
  city: string;
  when: string;
  mode: string;
  timings: string;
};

function whenLabel(row: { startDate?: string | null; endDate?: string | null }): string {
  return courseBatchDates(row);
}

function batchesFrom(extra: CourseExtra, schedule: CourseScheduleRow[]): Batch[] {
  if (schedule.length > 0) {
    return schedule.map((row, index) => ({
      key: String(index),
      city: row.location?.trim() || extra.venue?.trim() || "Upcoming",
      when: whenLabel(row),
      mode: row.mode?.trim() || extra.mode?.trim() || "",
      timings: row.timings?.trim() || extra.timings?.trim() || ""
    }));
  }
  if (extra.startDate || extra.endDate || extra.venue || extra.mode) {
    return [
      {
        key: "0",
        city: extra.venue?.trim() || "Upcoming",
        when: whenLabel(extra),
        mode: extra.mode?.trim() || "",
        timings: extra.timings?.trim() || ""
      }
    ];
  }
  return [];
}

type Props = {
  course: CourseDetail;
  extra: CourseExtra;
  teachers: CourseTeacher[];
  teacherNames: string[];
  scheduleRows: CourseScheduleRow[];
  curriculum: CourseCurriculumModule[];
  backgroundUrl: string | null;
  city?: string;
  batch?: string;
};

export function CourseOfferingPage({
  course,
  extra,
  teachers,
  teacherNames,
  scheduleRows,
  curriculum,
  backgroundUrl,
  city,
  batch
}: Props) {
  const batches = batchesFrom(extra, scheduleRows);
  const cities = Array.from(new Set(batches.map((row) => row.city)));
  const cityFilter = city?.trim() || "";
  const visible = cityFilter
    ? batches.filter((row) => row.city.toLowerCase() === cityFilter.toLowerCase())
    : batches;
  const selected = visible.find((row) => row.key === batch) ?? visible[0] ?? null;
  const about = extra.aboutTheCourse?.trim() || course.shortDescription?.trim() || "";
  const modules = curriculum.filter((mod) => mod.name?.trim());
  const registrationOpen = isCourseUpcoming(course);
  const batchRequired = registrationOpen && scheduleRows.some((row) => courseBatchOpen(row));
  const breadcrumbItems = [
    { name: "Home", url: absoluteUrl("/") },
    { name: "Courses", url: absoluteUrl("/courses") },
    { name: course.title, url: absoluteUrl(`/course/${course.slug}`) }
  ];

  function hrefFor(nextCity?: string, nextBatch?: string) {
    const params = new URLSearchParams();
    if (nextCity) params.set("city", nextCity);
    if (nextBatch) params.set("batch", nextBatch);
    const q = params.toString();
    return q ? `/course/${course.slug}?${q}` : `/course/${course.slug}`;
  }

  return (
    <div style={{ background: "var(--brand-cream)" }}>
      <JsonLd data={[courseJsonLd(course), breadcrumbJsonLd(breadcrumbItems)]} />
      {backgroundUrl ? (
        <div className="relative w-full overflow-hidden" style={{ height: "clamp(240px,40vw,460px)" }}>
          <Image src={backgroundUrl} alt="" fill className="object-cover object-center" priority unoptimized />
          <div
            className="absolute inset-0"
            style={{
              background:
                "linear-gradient(to bottom, rgba(15,26,20,0.2) 0%, rgba(15,26,20,0.55) 55%, var(--brand-cream) 100%)"
            }}
          />
          <div className="page-shell absolute inset-x-0 bottom-0 pb-8">
            <p className="mb-3 text-[11px] font-semibold uppercase tracking-[0.16em] text-[#f3e6c8]">Course</p>
            <h1 className="max-w-3xl font-serif text-3xl font-semibold text-[#fffbf5] sm:text-5xl">{course.title}</h1>
          </div>
        </div>
      ) : (
        <div className="page-shell pt-10">
          <p className="mb-3 text-[11px] font-semibold uppercase tracking-[0.16em] text-[#8a6a32]">Course</p>
          <h1 className="max-w-3xl font-serif text-3xl font-semibold text-[#155e4d] sm:text-5xl">{course.title}</h1>
        </div>
      )}

      <main className="page-shell grid gap-10 py-10 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-10">
          {scheduleRows.length > 0 ? (
            <CourseBatchSchedule slug={course.slug} rows={scheduleRows} registrationOpen={registrationOpen} />
          ) : (
          <section>
            <h2 className="font-serif text-2xl font-semibold text-[#155e4d]">Upcoming dates</h2>
            {cities.length > 1 ? (
              <div className="mt-4 flex flex-wrap gap-2">
                <Link
                  href={hrefFor(undefined, selected?.key)}
                  className="rounded-full border px-3 py-1 text-sm"
                  style={{
                    borderColor: "var(--brand-cream-dark)",
                    background: cityFilter ? "transparent" : "var(--brand-forest)",
                    color: cityFilter ? "var(--brand-forest)" : "#fffbf5"
                  }}
                >
                  All
                </Link>
                {cities.map((name) => (
                  <Link
                    key={name}
                    href={hrefFor(name, undefined)}
                    className="rounded-full border px-3 py-1 text-sm"
                    style={{
                      borderColor: "var(--brand-cream-dark)",
                      background: cityFilter.toLowerCase() === name.toLowerCase() ? "var(--brand-forest)" : "transparent",
                      color: cityFilter.toLowerCase() === name.toLowerCase() ? "#fffbf5" : "var(--brand-forest)"
                    }}
                  >
                    {name}
                  </Link>
                ))}
              </div>
            ) : null}
            {visible.length === 0 ? (
              <p className="mt-4 text-sm text-[#5c534c]">Dates will be announced.</p>
            ) : (
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                {visible.map((row) => {
                  const active = selected?.key === row.key;
                  return (
                    <Link
                      key={row.key}
                      href={hrefFor(cityFilter || undefined, row.key)}
                      className="block rounded-xl border p-4"
                      style={{
                        borderColor: active ? "var(--brand-gold)" : "var(--brand-cream-dark)",
                        background: "var(--brand-ivory)"
                      }}
                    >
                      <p className="text-sm font-semibold text-[#155e4d]">{row.city}</p>
                      <p className="mt-1 text-sm text-[#2c2420]">{row.when}</p>
                      {row.mode ? <p className="mt-1 text-xs text-[#5c534c]">{row.mode}</p> : null}
                      {row.timings ? <p className="mt-1 text-xs text-[#5c534c]">{row.timings}</p> : null}
                    </Link>
                  );
                })}
              </div>
            )}
          </section>
          )}

          {about ? (
            <section>
              <h2 className="font-serif text-2xl font-semibold text-[#155e4d]">About</h2>
              <div className="mt-3 max-w-2xl text-[15px] leading-relaxed text-[#2c2420]">
                <ProductRichText html={about} />
              </div>
            </section>
          ) : null}

          {extra.courseIncludes?.trim() ? (
            <section>
              <h2 className="font-serif text-2xl font-semibold text-[#155e4d]">What you learn</h2>
              <div className="mt-3 max-w-2xl text-[15px] leading-relaxed text-[#2c2420]">
                <ProductRichText html={extra.courseIncludes} />
              </div>
            </section>
          ) : null}

          {modules.length > 0 ? (
            <section>
              <h2 className="font-serif text-2xl font-semibold text-[#155e4d]">Curriculum</h2>
              <div className="mt-3 flex flex-col gap-2">
                {modules.map((mod) => (
                  <details key={mod.name} className="rounded-xl border bg-[#fffbf5] px-4 py-3" style={{ borderColor: "var(--brand-cream-dark)" }}>
                    <summary className="cursor-pointer font-semibold text-[#155e4d]">{mod.name}</summary>
                    {mod.hours ? <p className="mt-2 text-sm text-[#5c534c]">{mod.hours} hours</p> : null}
                    {mod.startDate || mod.endDate ? (
                      <p className="mt-1 text-sm text-[#5c534c]">{whenLabel(mod)}</p>
                    ) : null}
                  </details>
                ))}
              </div>
            </section>
          ) : null}

          {teachers.length > 0 ? (
            <CourseAboutTeachers teachers={teachers} />
          ) : teacherNames.length > 0 ? (
            <section>
              <h2 className="font-serif text-2xl font-semibold text-[#155e4d]">Facilitators</h2>
              <ul className="mt-3 space-y-1 text-sm text-[#2c2420]">
                {teacherNames.map((name) => (
                  <li key={name}>{name}</li>
                ))}
              </ul>
            </section>
          ) : null}

          {extra.faqs?.length ? <CourseFaqList faqs={extra.faqs} /> : null}
        </div>

        <aside id="course-enroll" className="lg:sticky lg:top-24 lg:self-start">
          <div className="border bg-[#fffbf5] p-5" style={{ borderColor: "var(--brand-cream-dark)" }}>
            {course.priceInPaise > 0 || course.isFree ? (
              <CourseZonePrice
                appearance="hero"
                priceInPaise={course.priceInPaise}
                priceUsdCents={course.priceUsdCents}
                isFree={course.isFree}
              />
            ) : null}
            <CourseEnrollActions
              item={course}
              pathPrefix="course"
              registrationClosed={!registrationOpen}
              batchRequired={batchRequired}
              embedded
            />
            <Link href="/courses" className="mt-4 block text-center text-sm text-[#5c534c]">
              Back to all courses
            </Link>
          </div>
        </aside>
      </main>
    </div>
  );
}
