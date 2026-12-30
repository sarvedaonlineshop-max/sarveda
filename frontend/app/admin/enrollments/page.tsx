"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import { AdminPagination } from "@/components/admin/AdminPagination";
import { useAdminPageHeader } from "@/components/admin/useAdminPageHeader";
import {
  type CourseEnrollmentFilterCourse,
  type CourseEnrollmentsListData,
  fetchAdminCourseEnrollments,
  fetchAdminEnrollmentCourses,
  markAdminVenuePayment
} from "@/lib/admin-api";
import { formatMinorFromPaise } from "@/lib/money";

const field =
  "h-10 rounded-lg border border-stone-200 bg-white px-3 text-sm text-stone-800 outline-none transition focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 dark:border-white/10 dark:bg-white/5 dark:text-stone-100";
const th = "px-3 py-3 text-left text-xs font-semibold uppercase tracking-wide text-stone-500 dark:text-stone-400";
const td = "px-3 py-3.5 align-middle text-sm text-stone-700 dark:text-stone-200";
const pill = "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold";
const tones = {
  green: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300",
  amber: "bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300",
  red: "bg-red-50 text-red-700 dark:bg-red-500/15 dark:text-red-300"
};

function Pill({ tone, children }: { tone: keyof typeof tones; children: React.ReactNode }) {
  return (
    <span className={`${pill} ${tones[tone]}`}>
      <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden />
      {children}
    </span>
  );
}

const initials = (name: string) =>
  name
    .split(/[\s@.]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");

function formatWhen(iso: string) {
  return new Date(iso).toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit"
  });
}

export default function AdminEnrollmentsPage() {
  const [q, setQ] = useState("");
  const [search, setSearch] = useState("");
  const [itemKey, setItemKey] = useState("");
  const [status, setStatus] = useState("ALL");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<CourseEnrollmentsListData | null>(null);
  const [courses, setCourses] = useState<CourseEnrollmentFilterCourse[]>([]);
  const [events, setEvents] = useState<CourseEnrollmentFilterCourse[]>([]);
  const [err, setErr] = useState<string | null>(null);

  const courseId = itemKey.startsWith("course:") ? itemKey.slice(7) : "";
  const eventId = itemKey.startsWith("event:") ? itemKey.slice(6) : "";

  useEffect(() => {
    void fetchAdminEnrollmentCourses()
      .then((d) => {
        setCourses(d.courses);
        setEvents(d.events ?? []);
      })
      .catch(() => {
        setCourses([]);
        setEvents([]);
      });
  }, []);

  const load = useCallback(async () => {
    setErr(null);
    try {
      const res = await fetchAdminCourseEnrollments({
        q: search || undefined,
        courseId: courseId || undefined,
        eventId: eventId || undefined,
        status: status || undefined,
        page,
        limit: 25
      });
      setData(res);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed to load enrollments");
      setData(null);
    }
  }, [search, courseId, eventId, status, page]);

  useEffect(() => {
    void load();
  }, [load]);

  async function markPaid(orderId: string, who: string, method: "CASH" | "UPI") {
    if (!window.confirm(`Confirm you collected the money from ${who} by ${method === "UPI" ? "UPI" : "cash"}?`)) return;
    try {
      await markAdminVenuePayment(orderId, method);
    } catch (e) {
      window.alert(e instanceof Error ? e.message : "Could not mark as paid");
    }
    await load();
  }

  function applyFilters(e: React.FormEvent) {
    e.preventDefault();
    setPage(1);
    setSearch(q.trim());
  }

  useAdminPageHeader(
    () => ({
      title: "Enrollments",
      icon: "🎓",
      subtitle: <>Course and event registrations. These do not appear in Orders or Shipments.</>
    }),
    []
  );

  const tabs = [
    ["ALL", "All"],
    ["ONLINE", "Online Enrolled"],
    ["VENUE", "Pay At Venue"],
    ["CANCELLED", "Cancelled"]
  ] as const;

  return (
    <div className="flex flex-col gap-4">
      <div className="overflow-hidden rounded-xl border border-stone-200 bg-white shadow-sm dark:border-white/10 dark:bg-white/[0.03]">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3 border-b border-stone-200 px-4 pt-3 dark:border-white/10">
          <div className="flex gap-1" role="tablist" aria-label="Payment filter">
            {tabs.map(([value, label]) => (
              <button
                key={value}
                type="button"
                role="tab"
                aria-selected={status === value}
                onClick={() => {
                  setStatus(value);
                  setPage(1);
                }}
                className={`border-b-2 px-3 pb-3 pt-1 text-sm font-semibold transition-colors ${
                  status === value
                    ? "border-emerald-700 text-stone-900 dark:border-emerald-400 dark:text-white"
                    : "border-transparent text-stone-500 hover:text-stone-800 dark:text-stone-400 dark:hover:text-stone-200"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          {data ? (
            <p className="ml-auto pb-3 text-sm text-stone-500 dark:text-stone-400">
              <strong className="font-semibold text-stone-900 dark:text-white">
                {data.pagination.total.toLocaleString("en-IN")}
              </strong>{" "}
              registration{data.pagination.total === 1 ? "" : "s"}
            </p>
          ) : null}
        </div>

        <form onSubmit={applyFilters} className="flex flex-wrap items-center gap-2 border-b border-stone-200 p-3 dark:border-white/10">
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search name, email, phone or order number"
            className={`${field} min-w-[220px] flex-1`}
          />
          <select
            value={itemKey}
            onChange={(e) => {
              setItemKey(e.target.value);
              setPage(1);
            }}
            aria-label="Course or event"
            className={`${field} max-w-full sm:max-w-xs`}
          >
            <option value="">All courses and events</option>
            {courses.map((c) => (
              <option key={`course:${c.id}`} value={`course:${c.id}`}>
                Course · {c.title}
                {c.enrollmentCount > 0 ? ` (${c.enrollmentCount})` : ""}
              </option>
            ))}
            {events.map((ev) => (
              <option key={`event:${ev.id}`} value={`event:${ev.id}`}>
                Event · {ev.title}
                {ev.enrollmentCount > 0 ? ` (${ev.enrollmentCount})` : ""}
              </option>
            ))}
          </select>
          <button type="submit" className="h-10 rounded-lg bg-emerald-800 px-5 text-sm font-semibold text-white transition hover:bg-emerald-700 active:scale-[0.98]">
            Search
          </button>
        </form>

        {err ? (
          <p className="px-4 py-3 text-sm text-red-600" role="alert">
            {err}
          </p>
        ) : null}

        {data && data.items.length === 0 ? (
          <div className="px-6 py-16 text-center">
            <p className="text-base font-semibold text-stone-900 dark:text-white">No registrations found</p>
            <p className="mt-1.5 text-sm text-stone-500 dark:text-stone-400">
              Paid and unpaid course and event checkouts are listed here. They are kept out of Orders and Shipments.
            </p>
          </div>
        ) : !err ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[960px] border-collapse">
              <thead className="bg-stone-50 dark:bg-white/[0.03]">
                <tr>
                  {["Participant", "Course / Event", "People", "Registered", "Order", "Amount", "Status"].map((h) => (
                    <th key={h} className={th}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100 dark:divide-white/5">
                {!data
                  ? [0, 1, 2, 3, 4].map((i) => (
                      <tr key={i}>
                        {[40, 48, 8, 24, 28, 16, 20].map((w, j) => (
                          <td key={j} className={td}>
                            <span className="block h-3.5 animate-pulse rounded bg-stone-200 dark:bg-white/10" style={{ width: w * 4 }} />
                          </td>
                        ))}
                      </tr>
                    ))
                  : data.items.map((row) => {
                      const name = row.user.name?.trim() || "";
                      const owed =
                        row.order?.payAtVenue &&
                        row.order.paymentStatus === "PENDING" &&
                        row.order.orderStatus !== "CANCELLED";
                      return (
                        <tr key={row.id} className="transition-colors hover:bg-stone-50 dark:hover:bg-white/[0.04]">
                          <td className={td}>
                            <div className="flex items-center gap-3">
                              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-xs font-bold text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-200" aria-hidden>
                                {initials(name || row.user.email || "Guest")}
                              </span>
                              <div className="min-w-0">
                                <p className="font-semibold text-stone-900 dark:text-white">{name || "—"}</p>
                                {row.user.email ? <a href={`mailto:${row.user.email}`} className="block text-xs text-stone-500 hover:text-emerald-700 hover:underline dark:text-stone-400">
                                  {row.user.email}
                                </a> : null}
                                {row.user.phone ? <p className="text-xs text-stone-500 dark:text-stone-400">{row.user.phone}</p> : null}
                              </div>
                            </div>
                          </td>
                          <td className={td}>
                            <Link
                              href={row.kind === "event" ? `/event/${row.course.slug}` : `/course/${row.course.slug}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="line-clamp-2 min-w-[11rem] max-w-[18rem] hover:text-emerald-700 hover:underline"
                            >
                              {row.course.title}
                            </Link>
                          </td>
                          <td className={`${td} tabular-nums`}>{row.quantity ?? 1}</td>
                          <td className={`${td} whitespace-nowrap text-stone-500 dark:text-stone-400`}>{formatWhen(row.enrolledAt)}</td>
                          <td className={td}>
                            {row.order ? (
                              <Link href={`/admin/orders/${row.order.id}`} className="whitespace-nowrap font-medium text-emerald-700 hover:underline dark:text-emerald-300">
                                {row.order.orderNumber}
                              </Link>
                            ) : (
                              "—"
                            )}
                          </td>
                          <td className={`${td} whitespace-nowrap`}>
                            {row.order ? (
                              <>
                                <p className="font-semibold tabular-nums text-stone-900 dark:text-white">
                                  {formatMinorFromPaise(row.order.grandTotalInPaise, row.order.currency)}
                                </p>
                                <p className="mt-0.5 text-xs text-stone-500 dark:text-stone-400">
                                  {row.order.payAtVenue && row.order.paymentStatus === "PENDING"
                                    ? "Unpaid, at venue"
                                    : row.order.payAtVenue
                                      ? "Paid at venue"
                                      : row.order.paymentStatus.charAt(0) + row.order.paymentStatus.slice(1).toLowerCase().replaceAll("_", " ")}
                                </p>
                              </>
                            ) : (
                              "—"
                            )}
                          </td>
                          <td className={td}>
                            <div className="flex flex-col items-start gap-2">
                              {owed ? (
                                <Pill tone="amber">To collect</Pill>
                              ) : row.status === "ACTIVE" || row.order?.paymentStatus === "CAPTURED" ? (
                                <Pill tone="green">{row.status === "ACTIVE" || row.status === "CAPTURED" ? "Enrolled" : row.status.replaceAll("_", " ")}</Pill>
                              ) : (
                                <Pill tone="red">{row.status.replaceAll("_", " ")}</Pill>
                              )}
                              {owed ? (
                                <div className="flex flex-wrap gap-1.5">
                                  {(["CASH", "UPI"] as const).map((method) => (
                                    <button
                                      key={method}
                                      type="button"
                                      onClick={() => void markPaid(row.order!.id, row.user.name || row.user.email || row.user.phone || "this guest", method)}
                                      className="min-h-[36px] whitespace-nowrap rounded-lg border border-emerald-800 px-2.5 text-xs font-semibold text-emerald-800 transition hover:bg-emerald-800 hover:text-white dark:border-emerald-400 dark:text-emerald-300"
                                    >
                                      Paid {method === "UPI" ? "UPI" : "cash"}
                                    </button>
                                  ))}
                                </div>
                              ) : null}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
              </tbody>
            </table>
          </div>
        ) : null}
      </div>

      {data ? (
        <AdminPagination
          page={page}
          totalPages={data.pagination.totalPages}
          total={data.pagination.total}
          itemLabel="payments"
          onPrev={() => setPage((p) => Math.max(1, p - 1))}
          onNext={() => setPage((p) => Math.min(data.pagination.totalPages, p + 1))}
        />
      ) : null}
    </div>
  );
}
