"use client";

import type { CourseScheduleRow } from "@/lib/content-meta";
import { courseBatchDates, courseBatchLabel, courseBatchOpen, saveCourseBatch } from "@/lib/course-batch";

type Props = {
  slug: string;
  rows: CourseScheduleRow[];
  registrationOpen: boolean;
};

export function CourseBatchSchedule({ slug, rows, registrationOpen }: Props) {
  if (!rows.length) return null;

  function enroll(row: CourseScheduleRow) {
    saveCourseBatch({ slug, label: courseBatchLabel(row) });
    document.getElementById("course-enroll")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  return (
    <section id="course-enroll-schedule" style={{ marginBottom: "40px" }}>
      <h2
        className="font-serif"
        style={{ color: "var(--brand-forest)", fontSize: "1.5rem", fontWeight: 700, marginBottom: "20px" }}
      >
        Dates and locations
      </h2>
      <div style={{ overflowX: "auto", border: "1px solid var(--brand-cream-dark)" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "14px", background: "var(--brand-ivory)" }}>
          <thead>
            <tr style={{ background: "var(--brand-forest)", color: "#fffbf5", textAlign: "left" }}>
              {["Dates", "Mode", "Location", "Timings", "Duration", ""].map((heading) => (
                <th
                  key={heading || "enroll"}
                  style={{
                    padding: "12px 14px",
                    fontSize: "11px",
                    fontWeight: 700,
                    letterSpacing: "0.1em",
                    textTransform: "uppercase"
                  }}
                >
                  {heading}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => (
              <tr key={`${courseBatchLabel(row)}-${index}`} style={{ borderTop: "1px solid var(--brand-cream-dark)" }}>
                <td style={{ padding: "12px 14px", color: "var(--brand-ink)" }}>{courseBatchDates(row)}</td>
                <td style={{ padding: "12px 14px", color: "var(--brand-muted)" }}>{row.mode || "—"}</td>
                <td style={{ padding: "12px 14px", color: "var(--brand-muted)" }}>{row.location || "—"}</td>
                <td style={{ padding: "12px 14px", color: "var(--brand-muted)" }}>{row.timings || "—"}</td>
                <td style={{ padding: "12px 14px", color: "var(--brand-muted)" }}>{row.duration || "—"}</td>
                <td style={{ padding: "12px 14px" }}>
                  {registrationOpen && courseBatchOpen(row) ? (
                    <button
                      type="button"
                      onClick={() => enroll(row)}
                      className="inline-flex min-h-[40px] items-center justify-center rounded-full bg-[#1c3d32] px-4 text-sm font-semibold text-[#fffbf5]"
                    >
                      Enroll Now
                    </button>
                  ) : (
                    <span style={{ color: "var(--brand-muted)" }}>Closed</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
