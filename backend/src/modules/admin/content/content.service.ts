import type {
  CourseEnrollmentMode,
  CourseStatus,
  EventStatus,
  PostStatus,
  Prisma
} from "@prisma/client";

import { prisma } from "../../../config/db";
import { slugify } from "../../../utils/slugify";
import { ensureCourseCheckoutVariant } from "../../../utils/course-checkout-product";
import { ensureDigitalCheckoutOffer } from "../../../utils/digital-checkout-offer";
import { stripSessionsFromHtml } from "../../../utils/course-sessions";
import { mergeEventExtra } from "./eventLayout";
import {
  assertEventPublicPathAvailable,
  normalizeEventPublicPath
} from "../../events/event-public-path";
import type {
  ContentCreateBody,
  ContentListResult,
  ContentListRow,
  ContentType,
  ContentUpdateBody
} from "./content.types";

function httpError(message: string, status = 400, code = "REQUEST_ERROR") {
  const e = new Error(message) as Error & { statusCode: number; code: string };
  e.statusCode = status;
  e.code = code;
  return e;
}

function pickTitle(body: ContentCreateBody, fallback = "Untitled") {
  return (body.title ?? body.name ?? body.authorName ?? fallback).trim() || fallback;
}

async function uniqueSlug(base: string, type: ContentType, excludeId?: string) {
  let candidate = slugify(base);
  let n = 0;
  for (;;) {
    const slug = n === 0 ? candidate : `${candidate}-${n}`;
    const exists = await slugExists(type, slug, excludeId);
    if (!exists) return slug;
    n += 1;
  }
}

async function slugExists(type: ContentType, slug: string, excludeId?: string): Promise<boolean> {
  const where = { slug, ...(excludeId ? { NOT: { id: excludeId } } : {}) };
  switch (type) {
    case "pages":
      return !!(await prisma.cmsPage.findFirst({ where, select: { id: true } }));
    case "courses":
      return !!(await prisma.course.findFirst({ where, select: { id: true } }));
    case "events":
      return !!(await prisma.event.findFirst({ where, select: { id: true } }));
    case "blog":
      return !!(await prisma.blogPost.findFirst({ where, select: { id: true } }));
    case "vaidyas":
      return !!(await prisma.vaidya.findFirst({ where, select: { id: true } }));
    case "mentors":
      return !!(await prisma.mentor.findFirst({ where, select: { id: true } }));
    case "retreats":
      return !!(await prisma.retreat.findFirst({ where, select: { id: true } }));
    case "offers":
      return !!(await prisma.offer.findFirst({ where, select: { id: true } }));
    case "testimonials":
      return !!(await prisma.testimonial.findFirst({ where, select: { id: true } }));
    default:
      return false;
  }
}

function normalizePostStatus(raw?: string): PostStatus {
  if (raw === "PUBLISHED" || raw === "ARCHIVED") return raw;
  return "DRAFT";
}

function normalizeCourseStatus(raw?: string): CourseStatus {
  if (raw === "PUBLISHED" || raw === "ARCHIVED") return raw;
  return "DRAFT";
}

function normalizeCourseEnrollmentMode(raw?: string): CourseEnrollmentMode {
  if (raw === "CHECKOUT" || raw === "BOTH") return raw;
  return "ENQUIRY";
}

function coursePricingFromBody(body: ContentCreateBody | ContentUpdateBody) {
  const isFree = body.isFree === true || (body.priceInPaise ?? 0) <= 0;
  const enrollmentMode = normalizeCourseEnrollmentMode(body.enrollmentMode);
  const priceInPaise = isFree ? 0 : Math.max(0, Math.round(body.priceInPaise ?? 0));
  const priceUsdCents =
    body.priceUsdCents != null && body.priceUsdCents > 0
      ? Math.round(body.priceUsdCents)
      : null;

  return { isFree, priceInPaise, priceUsdCents, enrollmentMode };
}

async function resolveCheckoutVariantSku(
  sku: string | null | undefined,
  excludeCourseId?: string
): Promise<string | null> {
  const trimmed = sku?.trim();
  if (!trimmed) return null;

  const variant = await prisma.productVariant.findFirst({
    where: { sku: trimmed },
    select: { id: true }
  });
  if (!variant) {
    throw httpError(`No product variant found for SKU "${trimmed}"`, 400, "VARIANT_NOT_FOUND");
  }

  const taken = await prisma.course.findFirst({
    where: {
      checkoutVariantId: variant.id,
      ...(excludeCourseId ? { NOT: { id: excludeCourseId } } : {})
    },
    select: { title: true }
  });
  if (taken) {
    throw httpError(
      `SKU "${trimmed}" is already linked to course "${taken.title}"`,
      409,
      "VARIANT_IN_USE"
    );
  }

  return variant.id;
}

async function courseCheckoutVariantId(
  body: ContentCreateBody | ContentUpdateBody,
  pricing: ReturnType<typeof coursePricingFromBody>,
  opts: {
    excludeCourseId?: string;
    courseSlug: string;
    title: string;
    imageUrl: string | null;
    courseId?: string;
  }
): Promise<string | null> {
  const { isFree, enrollmentMode, priceInPaise, priceUsdCents } = pricing;
  if (isFree || enrollmentMode === "ENQUIRY") return null;

  const trimmedSku = body.checkoutVariantSku?.trim();
  if (trimmedSku) {
    return resolveCheckoutVariantSku(trimmedSku, opts.excludeCourseId);
  }

  // Always sync DigitalCheckoutOffer metadata; never attach ProductVariant stubs to Course.
  if (priceInPaise <= 0) return null;

  await ensureCourseCheckoutVariant(prisma, {
    courseSlug: opts.courseSlug,
    title: opts.title,
    priceInPaise,
    priceUsdCents,
    imageUrl: opts.imageUrl,
    courseId: opts.courseId ?? opts.excludeCourseId,
    materializeVariant: false
  });
  return null;
}

function normalizeEventStatus(raw?: string): EventStatus {
  if (raw === "PUBLISHED" || raw === "CANCELLED") return raw;
  return "DRAFT";
}

function parseOptionalDate(raw: string | undefined, label: string): Date | null {
  if (!raw?.trim()) return null;
  const value = new Date(raw);
  if (Number.isNaN(value.getTime())) throw httpError(`Invalid ${label}`);
  return value;
}

async function syncEventCheckoutOffer(event: {
  id: string;
  slug: string;
  title: string;
  imageUrl: string | null;
  priceInPaise: number;
  priceUsdCents: number | null;
  enrollmentMode: CourseEnrollmentMode;
}) {
  if (event.enrollmentMode === "ENQUIRY" || event.priceInPaise <= 0) return;
  await ensureDigitalCheckoutOffer(prisma, {
    kind: "EVENT",
    entitySlug: event.slug,
    eventId: event.id,
    title: event.title,
    priceInPaise: event.priceInPaise,
    priceUsdCents: event.priceUsdCents,
    imageUrl: event.imageUrl,
    skuPrefix: "EVENT",
    materializeVariant: false
  });
}

function parseCourseExtraRecord(extra: Prisma.JsonValue | null | undefined): Record<string, unknown> {
  if (!extra || typeof extra !== "object" || Array.isArray(extra)) return {};
  return extra as Record<string, unknown>;
}

async function teachersFromMentorIds(mentorIds: string[]) {
  if (!mentorIds.length) return [];
  const rows = await prisma.mentor.findMany({
    where: { id: { in: mentorIds }, isActive: true },
    select: {
      id: true,
      name: true,
      bio: true,
      photoUrl: true,
      expertise: true
    }
  });
  const order = new Map(mentorIds.map((id, i) => [id, i]));
  return rows
    .sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0))
    .map((m) => ({
      name: m.name,
      bio: m.bio,
      imageUrl: m.photoUrl,
      designation: m.expertise
    }));
}

function buildCourseExtra(
  body: Pick<
    ContentCreateBody,
    | "mentorIds"
    | "teachers"
    | "layoutTemplate"
    | "durationHours"
    | "duration"
    | "sessions"
    | "curriculum"
    | "courseStartDate"
    | "courseEndDate"
    | "seoKeyword"
    | "mode"
    | "venue"
    | "venueImageUrl"
    | "venueUrl"
    | "timings"
    | "courseIncludes"
    | "aboutTheCourse"
    | "faqs"
    | "schedule"
    | "videoUrl"
    | "posterUrl"
  >,
  existing?: Prisma.JsonValue | null,
  resolvedTeachers?: Array<{
    name: string;
    bio?: string | null;
    imageUrl?: string | null;
    designation?: string | null;
  }>
): Prisma.InputJsonValue {
  const extra = { ...parseCourseExtraRecord(existing) };

  if (body.mentorIds !== undefined) {
    extra.mentorIds = body.mentorIds;
  }
  if (resolvedTeachers !== undefined) {
    extra.teachers = resolvedTeachers;
  } else if (body.teachers !== undefined) {
    extra.teachers = body.teachers
      .map((t) => ({
        name: t.name.trim(),
        bio: t.bio?.trim() || null,
        imageUrl: t.imageUrl?.trim() || null,
        designation: t.designation?.trim() || null
      }))
      .filter((t) => t.name);
  }
  if (body.layoutTemplate !== undefined) {
    extra.layoutTemplate = body.layoutTemplate;
  }
  if (body.durationHours !== undefined) {
    extra.durationHours = body.durationHours;
  }
  if (body.duration !== undefined) {
    const d = body.duration?.trim();
    extra.duration = d || null;
  }
  if (body.sessions !== undefined) {
    extra.sessions = body.sessions
      .map((s) => ({
        sessionId: s.sessionId.trim(),
        header: s.header?.trim() || null,
        name: s.name.trim(),
        mentorId: s.mentorId?.trim() || null,
        teacherName: s.teacherName?.trim() || null,
        content: s.content.trim(),
        scheduledAt: s.scheduledAt?.trim() || null,
        scheduleNote: s.scheduleNote?.trim() || null
      }))
      .filter((s) => s.name);
  }
  if (body.curriculum !== undefined) {
    extra.curriculum = body.curriculum
      .map((m) => ({
        name: m.name.trim(),
        hours: m.hours ?? null,
        priceInr: m.priceInr ?? null,
        priceUsd: m.priceUsd ?? null,
        startDate: m.startDate?.trim() || null,
        endDate: m.endDate?.trim() || null
      }))
      .filter((m) => m.name);
  }
  if (body.courseStartDate !== undefined) {
    const s = body.courseStartDate?.trim();
    extra.startDate = s || null;
  }
  if (body.courseEndDate !== undefined) {
    const e = body.courseEndDate?.trim();
    extra.endDate = e || null;
  }
  if (body.seoKeyword !== undefined) {
    const kw = body.seoKeyword?.trim();
    extra.seoKeyword = kw || null;
  }
  if (body.mode !== undefined) {
    extra.mode = body.mode?.trim() || null;
  }
  if (body.venue !== undefined) {
    extra.venue = body.venue?.trim() || null;
  }
  if (body.venueImageUrl !== undefined) {
    extra.venueImageUrl = body.venueImageUrl?.trim() || null;
  }
  if (body.venueUrl !== undefined) {
    extra.venueUrl = body.venueUrl?.trim() || null;
  }
  if (body.timings !== undefined) {
    extra.timings = body.timings?.trim() || null;
  }
  if (body.courseIncludes !== undefined) {
    extra.courseIncludes = body.courseIncludes?.trim() || null;
  }
  if (body.aboutTheCourse !== undefined) {
    extra.aboutTheCourse = body.aboutTheCourse?.trim() || null;
  }
  if (body.faqs !== undefined) {
    extra.faqs = body.faqs
      .map((f) => ({
        question: f.question.trim(),
        answer: f.answer.trim()
      }))
      .filter((f) => f.question && f.answer);
  }
  if (body.schedule !== undefined) {
    extra.schedule = body.schedule
      .map((r) => ({
        startDate: r.startDate?.trim() || null,
        endDate: r.endDate?.trim() || null,
        mode: r.mode?.trim() || null,
        location: r.location?.trim() || null,
        timings: r.timings?.trim() || null,
        duration: r.duration?.trim() || null
      }))
      .filter(
        (r) =>
          r.startDate ||
          r.endDate ||
          r.mode ||
          r.location ||
          r.timings ||
          r.duration
      );
  }
  if (body.videoUrl !== undefined) {
    const v = body.videoUrl?.trim();
    extra.videoLink = v || null;
  }
  if (body.posterUrl !== undefined) {
    extra.posterUrl = body.posterUrl?.trim() || null;
  }

  if (!extra.startDate && !extra.endDate) {
    const schedule = extra.schedule;
    if (Array.isArray(schedule) && schedule.length > 0) {
      const row = schedule[0] as { startDate?: string | null; endDate?: string | null };
      if (row.startDate) extra.startDate = row.startDate;
      if (row.endDate) extra.endDate = row.endDate;
    }
  }

  return extra as Prisma.InputJsonValue;
}

function courseExtraFieldsPresent(
  body: ContentCreateBody | ContentUpdateBody
): boolean {
  return (
    body.mentorIds !== undefined ||
    body.teachers !== undefined ||
    body.layoutTemplate !== undefined ||
    body.durationHours !== undefined ||
    body.duration !== undefined ||
    body.sessions !== undefined ||
    body.curriculum !== undefined ||
    body.courseStartDate !== undefined ||
    body.courseEndDate !== undefined ||
    body.seoKeyword !== undefined ||
    body.mode !== undefined ||
    body.venue !== undefined ||
    body.venueImageUrl !== undefined ||
    body.venueUrl !== undefined ||
    body.timings !== undefined ||
    body.courseIncludes !== undefined ||
    body.aboutTheCourse !== undefined ||
    body.faqs !== undefined ||
    body.schedule !== undefined ||
    body.videoUrl !== undefined ||
    body.posterUrl !== undefined
  );
}

function sanitizeCourseDescription(
  description: string | null | undefined,
  layoutTemplate: string | null | undefined
): string | null {
  const raw = description?.trim();
  if (!raw) return null;
  if (layoutTemplate === "SESSIONS" && /<h3[^>]*>\s*Session\s+\d+/i.test(raw)) {
    return stripSessionsFromHtml(raw) || null;
  }
  return raw;
}

async function buildCourseExtraPayload(
  body: ContentCreateBody | ContentUpdateBody,
  existing?: Prisma.JsonValue | null
) {
  const resolvedTeachers =
    body.mentorIds !== undefined ? await teachersFromMentorIds(body.mentorIds) : undefined;
  return buildCourseExtra(body, existing, resolvedTeachers);
}

function statusFromPost(s: PostStatus) {
  return s;
}

function statusFromBool(active: boolean, label: "ACTIVE" | "PUBLISHED" = "ACTIVE") {
  return active ? label : "DRAFT";
}

function toListRow(
  type: ContentType,
  row: {
    id: string;
    slug: string;
    updatedAt: Date;
    title?: string;
    name?: string;
    authorName?: string;
    status?: PostStatus | CourseStatus | EventStatus;
    isActive?: boolean;
    isPublished?: boolean;
  }
): ContentListRow {
  const title = row.title ?? row.name ?? row.authorName ?? "—";
  let status = "DRAFT";
  if (row.status !== undefined) status = row.status;
  else if (row.isActive !== undefined) status = statusFromBool(row.isActive);
  else if (row.isPublished !== undefined) status = statusFromBool(row.isPublished, "PUBLISHED");

  return {
    id: row.id,
    slug: row.slug,
    title,
    status,
    updatedAt: row.updatedAt.toISOString()
  };
}

function titleSearch(q: string) {
  return { title: { contains: q, mode: "insensitive" as const } };
}

function nameSearch(q: string) {
  return { name: { contains: q, mode: "insensitive" as const } };
}

function authorSearch(q: string) {
  return { authorName: { contains: q, mode: "insensitive" as const } };
}

export async function listContent(
  type: ContentType,
  opts: { page?: number; limit?: number; q?: string }
): Promise<ContentListResult> {
  const page = Math.max(1, opts.page ?? 1);
  const limit = Math.min(100, Math.max(1, opts.limit ?? 24));
  const skip = (page - 1) * limit;
  const q = opts.q?.trim();

  switch (type) {
    case "pages": {
      const where = q ? titleSearch(q) : {};
      const [items, total] = await Promise.all([
        prisma.cmsPage.findMany({
          where,
          orderBy: { updatedAt: "desc" },
          skip,
          take: limit,
          select: { id: true, slug: true, title: true, status: true, updatedAt: true }
        }),
        prisma.cmsPage.count({ where })
      ]);
      return {
        items: items.map((r) => toListRow(type, r)),
        pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) }
      };
    }
    case "courses": {
      const where = q ? titleSearch(q) : {};
      const [items, total] = await Promise.all([
        prisma.course.findMany({
          where,
          orderBy: { updatedAt: "desc" },
          skip,
          take: limit,
          select: { id: true, slug: true, title: true, status: true, updatedAt: true }
        }),
        prisma.course.count({ where })
      ]);
      return {
        items: items.map((r) => toListRow(type, r)),
        pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) }
      };
    }
    case "events": {
      const where = q ? titleSearch(q) : {};
      const [items, total] = await Promise.all([
        prisma.event.findMany({
          where,
          orderBy: { updatedAt: "desc" },
          skip,
          take: limit,
          select: { id: true, slug: true, title: true, status: true, updatedAt: true }
        }),
        prisma.event.count({ where })
      ]);
      return {
        items: items.map((r) => toListRow(type, r)),
        pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) }
      };
    }
    case "blog": {
      const where = q ? titleSearch(q) : {};
      const [items, total] = await Promise.all([
        prisma.blogPost.findMany({
          where,
          orderBy: { updatedAt: "desc" },
          skip,
          take: limit,
          select: { id: true, slug: true, title: true, status: true, updatedAt: true }
        }),
        prisma.blogPost.count({ where })
      ]);
      return {
        items: items.map((r) => toListRow(type, r)),
        pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) }
      };
    }
    case "vaidyas": {
      const where = q ? nameSearch(q) : {};
      const [items, total] = await Promise.all([
        prisma.vaidya.findMany({
          where,
          orderBy: { updatedAt: "desc" },
          skip,
          take: limit,
          select: { id: true, slug: true, name: true, isActive: true, updatedAt: true }
        }),
        prisma.vaidya.count({ where })
      ]);
      return {
        items: items.map((r) => toListRow(type, r)),
        pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) }
      };
    }
    case "mentors": {
      const where = q ? nameSearch(q) : {};
      const [items, total] = await Promise.all([
        prisma.mentor.findMany({
          where,
          orderBy: { name: "asc" },
          skip,
          take: limit,
          select: { id: true, slug: true, name: true, isActive: true, updatedAt: true }
        }),
        prisma.mentor.count({ where })
      ]);
      return {
        items: items.map((r) => toListRow(type, r)),
        pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) }
      };
    }
    case "retreats": {
      const where = q ? titleSearch(q) : {};
      const [items, total] = await Promise.all([
        prisma.retreat.findMany({
          where,
          orderBy: { updatedAt: "desc" },
          skip,
          take: limit,
          select: { id: true, slug: true, title: true, isActive: true, updatedAt: true }
        }),
        prisma.retreat.count({ where })
      ]);
      return {
        items: items.map((r) => toListRow(type, r)),
        pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) }
      };
    }
    case "offers": {
      const where = q ? titleSearch(q) : {};
      const [items, total] = await Promise.all([
        prisma.offer.findMany({
          where,
          orderBy: { updatedAt: "desc" },
          skip,
          take: limit,
          select: { id: true, slug: true, title: true, isActive: true, updatedAt: true }
        }),
        prisma.offer.count({ where })
      ]);
      return {
        items: items.map((r) => toListRow(type, r)),
        pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) }
      };
    }
    case "testimonials": {
      const where = q ? authorSearch(q) : {};
      const [items, total] = await Promise.all([
        prisma.testimonial.findMany({
          where,
          orderBy: { updatedAt: "desc" },
          skip,
          take: limit,
          select: { id: true, slug: true, authorName: true, isPublished: true, updatedAt: true }
        }),
        prisma.testimonial.count({ where })
      ]);
      return {
        items: items.map((r) => toListRow(type, r)),
        pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) }
      };
    }
    default:
      throw httpError("Unknown content type", 404);
  }
}

export async function getContent(type: ContentType, id: string) {
  switch (type) {
    case "pages": {
      const item = await prisma.cmsPage.findUnique({ where: { id } });
      if (!item) throw httpError("Not found", 404);
      return { item: { ...item, status: statusFromPost(item.status) } };
    }
    case "courses": {
      const item = await prisma.course.findUnique({
        where: { id },
        include: { checkoutVariant: { select: { sku: true } } }
      });
      if (!item) throw httpError("Not found", 404);
      return {
        item: {
          ...item,
          checkoutVariantSku: item.checkoutVariant?.sku ?? ""
        }
      };
    }
    case "events": {
      const item = await prisma.event.findUnique({ where: { id } });
      if (!item) throw httpError("Not found", 404);
      return { item };
    }
    case "blog": {
      const item = await prisma.blogPost.findUnique({ where: { id } });
      if (!item) throw httpError("Not found", 404);
      return { item: { ...item, status: statusFromPost(item.status) } };
    }
    case "vaidyas": {
      const item = await prisma.vaidya.findUnique({ where: { id } });
      if (!item) throw httpError("Not found", 404);
      return { item: { ...item, status: statusFromBool(item.isActive) } };
    }
    case "mentors": {
      const item = await prisma.mentor.findUnique({ where: { id } });
      if (!item) throw httpError("Not found", 404);
      return { item: { ...item, status: statusFromBool(item.isActive) } };
    }
    case "retreats": {
      const item = await prisma.retreat.findUnique({ where: { id } });
      if (!item) throw httpError("Not found", 404);
      return { item: { ...item, status: statusFromBool(item.isActive) } };
    }
    case "offers": {
      const item = await prisma.offer.findUnique({ where: { id } });
      if (!item) throw httpError("Not found", 404);
      return { item: { ...item, status: statusFromBool(item.isActive) } };
    }
    case "testimonials": {
      const item = await prisma.testimonial.findUnique({ where: { id } });
      if (!item) throw httpError("Not found", 404);
      return {
        item: {
          ...item,
          title: item.authorName,
          status: statusFromBool(item.isPublished, "PUBLISHED")
        }
      };
    }
    default:
      throw httpError("Unknown content type", 404);
  }
}

export async function createContent(type: ContentType, body: ContentCreateBody) {
  const title = pickTitle(body);
  const slug = body.slug?.trim()
    ? await uniqueSlug(body.slug.trim(), type)
    : await uniqueSlug(title, type);

  switch (type) {
    case "pages": {
      const item = await prisma.cmsPage.create({
        data: {
          title,
          slug,
          content: body.content ?? null,
          status: normalizePostStatus(body.status),
          seoTitle: body.seoTitle ?? null,
          seoDescription: body.seoDescription ?? null
        }
      });
      return { item };
    }
    case "courses": {
      const pricing = coursePricingFromBody(body);
      const checkoutVariantId = await courseCheckoutVariantId(body, pricing, {
        courseSlug: slug,
        title,
        imageUrl: body.imageUrl ?? null
      });
      const extra = courseExtraFieldsPresent(body)
        ? await buildCourseExtraPayload(body)
        : undefined;
      const layoutTemplate =
        body.layoutTemplate ??
        (extra && typeof extra === "object" && "layoutTemplate" in extra
          ? String((extra as Record<string, unknown>).layoutTemplate)
          : undefined);
      const item = await prisma.course.create({
        data: {
          title,
          slug,
          description: sanitizeCourseDescription(
            body.description ?? body.content ?? null,
            layoutTemplate
          ),
          shortDescription: body.shortDescription ?? null,
          imageUrl: body.imageUrl ?? null,
          videoUrl: body.videoUrl ?? null,
          status: normalizeCourseStatus(body.status),
          seoTitle: body.seoTitle ?? null,
          seoDescription: body.seoDescription ?? null,
          isFree: pricing.isFree,
          priceInPaise: pricing.priceInPaise,
          priceUsdCents: pricing.priceUsdCents,
          enrollmentMode: pricing.enrollmentMode,
          checkoutVariantId,
          ...(extra ? { extra } : {})
        },
        include: { checkoutVariant: { select: { sku: true } } }
      });
      return {
        item: { ...item, checkoutVariantSku: item.checkoutVariant?.sku ?? "" }
      };
    }
    case "events": {
      const startDate = body.startDate ? new Date(body.startDate) : new Date();
      if (Number.isNaN(startDate.getTime())) throw httpError("Invalid startDate");
      const pricing = coursePricingFromBody(body);
      let publicPath: string | null = null;
      try {
        publicPath = normalizeEventPublicPath(body.publicPath);
        if (publicPath) await assertEventPublicPathAvailable(publicPath);
      } catch (err) {
        throw httpError(err instanceof Error ? err.message : "Invalid public URL");
      }
      const item = await prisma.event.create({
        data: {
          title,
          slug,
          publicPath,
          description: body.description ?? body.content ?? null,
          shortDescription: body.shortDescription ?? null,
          startDate,
          endDate: parseOptionalDate(body.endDate, "endDate"),
          venue: body.venue?.trim() || null,
          imageUrl: body.imageUrl ?? null,
          priceInPaise: pricing.priceInPaise,
          priceUsdCents: pricing.priceUsdCents,
          enrollmentMode: pricing.enrollmentMode,
          status: normalizeEventStatus(body.status),
          seoTitle: body.seoTitle ?? null,
          seoDescription: body.seoDescription ?? null,
          extra: mergeEventExtra(null, body)
        }
      });
      await syncEventCheckoutOffer(item);
      return { item };
    }
    case "blog": {
      const item = await prisma.blogPost.create({
        data: {
          title,
          slug,
          content: body.content ?? "",
          excerpt: body.description ?? null,
          status: normalizePostStatus(body.status),
          publishedAt: body.status === "PUBLISHED" ? new Date() : null,
          seoTitle: body.seoTitle ?? null,
          seoDescription: body.seoDescription ?? null,
          seoKeyword: body.seoKeyword ?? null
        }
      });
      return { item };
    }
    case "vaidyas": {
      const name = (body.name ?? body.title ?? title).trim();
      const item = await prisma.vaidya.create({
        data: {
          name,
          slug,
          bio: body.bio ?? body.content ?? null,
          photoUrl: body.photoUrl ?? null,
          speciality: body.speciality ?? null,
          isActive: body.status !== "DRAFT" && body.status !== "ARCHIVED",
          seoTitle: body.seoTitle ?? null,
          seoDescription: body.seoDescription ?? null
        }
      });
      return { item: { ...item, status: statusFromBool(item.isActive) } };
    }
    case "mentors": {
      const name = (body.name ?? body.title ?? title).trim();
      const item = await prisma.mentor.create({
        data: {
          name,
          slug,
          bio: body.bio ?? body.content ?? null,
          photoUrl: body.photoUrl ?? null,
          expertise: body.expertise ?? null,
          isActive: body.status !== "DRAFT" && body.status !== "ARCHIVED",
          seoTitle: body.seoTitle ?? null,
          seoDescription: body.seoDescription ?? null
        }
      });
      return { item: { ...item, status: statusFromBool(item.isActive) } };
    }
    case "retreats": {
      const item = await prisma.retreat.create({
        data: {
          title,
          slug,
          description: body.description ?? body.content ?? null,
          isActive: body.status !== "DRAFT" && body.status !== "ARCHIVED",
          seoTitle: body.seoTitle ?? null,
          seoDescription: body.seoDescription ?? null
        }
      });
      return { item: { ...item, status: statusFromBool(item.isActive) } };
    }
    case "offers": {
      const item = await prisma.offer.create({
        data: {
          title,
          slug,
          description: body.description ?? body.content ?? null,
          isActive: body.status !== "DRAFT" && body.status !== "ARCHIVED",
          seoTitle: body.seoTitle ?? null,
          seoDescription: body.seoDescription ?? null
        }
      });
      return { item: { ...item, status: statusFromBool(item.isActive) } };
    }
    case "testimonials": {
      const authorName = (body.authorName ?? body.title ?? title).trim();
      const isPublished =
        body.status === "PUBLISHED" || body.status === "ACTIVE";
      const item = await prisma.testimonial.create({
        data: {
          authorName,
          slug,
          body: body.body ?? body.content ?? null,
          isPublished
        }
      });
      return {
        item: {
          ...item,
          title: item.authorName,
          status: statusFromBool(item.isPublished, "PUBLISHED")
        }
      };
    }
    default:
      throw httpError("Unknown content type", 404);
  }
}

export async function updateContent(type: ContentType, id: string, body: ContentUpdateBody) {
  const existing = await getContent(type, id);
  const raw = existing.item as Record<string, unknown>;

  switch (type) {
    case "pages": {
      const title = body.title ?? (raw.title as string);
      const slug = body.slug
        ? await uniqueSlug(body.slug, type, id)
        : (raw.slug as string);
      const item = await prisma.cmsPage.update({
        where: { id },
        data: {
          title,
          slug,
          content: body.content !== undefined ? body.content : (raw.content as string | null),
          status: body.status ? normalizePostStatus(body.status) : (raw.status as PostStatus),
          seoTitle: body.seoTitle !== undefined ? body.seoTitle : (raw.seoTitle as string | null),
          seoDescription:
            body.seoDescription !== undefined
              ? body.seoDescription
              : (raw.seoDescription as string | null)
        }
      });
      return { item };
    }
    case "courses": {
      const title = body.title ?? (raw.title as string);
      const slug = body.slug ? await uniqueSlug(body.slug, type, id) : (raw.slug as string);
      const pricing =
        body.isFree !== undefined ||
        body.priceInPaise !== undefined ||
        body.enrollmentMode !== undefined
          ? coursePricingFromBody({
              isFree: body.isFree ?? (raw.isFree as boolean),
              priceInPaise:
                body.priceInPaise !== undefined
                  ? body.priceInPaise
                  : (raw.priceInPaise as number),
              priceUsdCents:
                body.priceUsdCents !== undefined
                  ? body.priceUsdCents
                  : (raw.priceUsdCents as number | null),
              enrollmentMode:
                body.enrollmentMode ?? (raw.enrollmentMode as string)
            })
          : null;

      const checkoutVariantId = pricing
        ? await courseCheckoutVariantId(body, pricing, {
            excludeCourseId: id,
            courseSlug: slug,
            title,
            imageUrl:
              body.imageUrl !== undefined
                ? body.imageUrl
                : ((raw.imageUrl as string | null) ?? null),
            courseId: id
          })
        : body.checkoutVariantSku !== undefined
          ? await resolveCheckoutVariantSku(body.checkoutVariantSku, id)
          : undefined;

      const nextLayout =
        body.layoutTemplate ??
        ((raw.extra as Record<string, unknown> | null)?.layoutTemplate as string | undefined);
      const nextDescription =
        body.description !== undefined
          ? body.description
          : body.content !== undefined
            ? body.content
            : (raw.description as string | null);

      const item = await prisma.course.update({
        where: { id },
        data: {
          title,
          slug,
          description: sanitizeCourseDescription(nextDescription, nextLayout),
          shortDescription:
            body.shortDescription !== undefined
              ? body.shortDescription
              : (raw.shortDescription as string | null),
          imageUrl:
            body.imageUrl !== undefined ? body.imageUrl : (raw.imageUrl as string | null),
          videoUrl:
            body.videoUrl !== undefined ? body.videoUrl : (raw.videoUrl as string | null),
          status: body.status ? normalizeCourseStatus(body.status) : (raw.status as CourseStatus),
          seoTitle: body.seoTitle !== undefined ? body.seoTitle : (raw.seoTitle as string | null),
          seoDescription:
            body.seoDescription !== undefined
              ? body.seoDescription
              : (raw.seoDescription as string | null),
          ...(pricing
            ? {
                isFree: pricing.isFree,
                priceInPaise: pricing.priceInPaise,
                priceUsdCents: pricing.priceUsdCents,
                enrollmentMode: pricing.enrollmentMode
              }
            : {}),
          ...(checkoutVariantId !== undefined ? { checkoutVariantId } : {}),
          ...(courseExtraFieldsPresent(body)
            ? {
                extra: await buildCourseExtraPayload(
                  body,
                  raw.extra as Prisma.JsonValue | null
                )
              }
            : {})
        },
        include: { checkoutVariant: { select: { sku: true } } }
      });
      return {
        item: { ...item, checkoutVariantSku: item.checkoutVariant?.sku ?? "" }
      };
    }
    case "events": {
      const title = body.title ?? (raw.title as string);
      const slug = body.slug ? await uniqueSlug(body.slug, type, id) : (raw.slug as string);
      const pricing =
        body.isFree !== undefined ||
        body.priceInPaise !== undefined ||
        body.priceUsdCents !== undefined ||
        body.enrollmentMode !== undefined
          ? coursePricingFromBody({
              isFree: body.isFree ?? ((raw.priceInPaise as number) <= 0),
              priceInPaise:
                body.priceInPaise !== undefined
                  ? body.priceInPaise
                  : (raw.priceInPaise as number),
              priceUsdCents:
                body.priceUsdCents !== undefined
                  ? body.priceUsdCents
                  : (raw.priceUsdCents as number | null),
              enrollmentMode: body.enrollmentMode ?? (raw.enrollmentMode as string)
            })
          : null;
      let publicPath = (raw.publicPath as string | null) ?? null;
      if (body.publicPath !== undefined) {
        try {
          publicPath = normalizeEventPublicPath(body.publicPath);
          if (publicPath) await assertEventPublicPathAvailable(publicPath, id);
        } catch (err) {
          throw httpError(err instanceof Error ? err.message : "Invalid public URL");
        }
      }
      const data: Prisma.EventUpdateInput = {
        extra: mergeEventExtra(raw.extra, body),
        title,
        slug,
        publicPath,
        description:
          body.description !== undefined
            ? body.description
            : body.content !== undefined
              ? body.content
              : (raw.description as string | null),
        shortDescription:
          body.shortDescription !== undefined
            ? body.shortDescription
            : (raw.shortDescription as string | null),
        venue: body.venue !== undefined ? body.venue?.trim() || null : (raw.venue as string | null),
        imageUrl:
          body.imageUrl !== undefined ? body.imageUrl : (raw.imageUrl as string | null),
        status: body.status ? normalizeEventStatus(body.status) : (raw.status as EventStatus),
        seoTitle: body.seoTitle !== undefined ? body.seoTitle : (raw.seoTitle as string | null),
        seoDescription:
          body.seoDescription !== undefined
            ? body.seoDescription
            : (raw.seoDescription as string | null),
        ...(pricing
          ? {
              priceInPaise: pricing.priceInPaise,
              priceUsdCents: pricing.priceUsdCents,
              enrollmentMode: pricing.enrollmentMode
            }
          : {})
      };
      if (body.startDate) {
        const d = new Date(body.startDate);
        if (Number.isNaN(d.getTime())) throw httpError("Invalid startDate");
        data.startDate = d;
      }
      if (body.endDate !== undefined) {
        data.endDate = parseOptionalDate(body.endDate, "endDate");
      }
      const item = await prisma.event.update({ where: { id }, data });
      await syncEventCheckoutOffer(item);
      return { item };
    }
    case "blog": {
      const title = body.title ?? (raw.title as string);
      const slug = body.slug ? await uniqueSlug(body.slug, type, id) : (raw.slug as string);
      const nextStatus = body.status ? normalizePostStatus(body.status) : (raw.status as PostStatus);
      const item = await prisma.blogPost.update({
        where: { id },
        data: {
          title,
          slug,
          content: body.content !== undefined ? (body.content ?? "") : (raw.content as string),
          excerpt:
            body.description !== undefined ? body.description : (raw.excerpt as string | null),
          status: nextStatus,
          publishedAt:
            nextStatus === "PUBLISHED"
              ? (raw.publishedAt as Date | null) ?? new Date()
              : nextStatus === "DRAFT"
                ? null
                : (raw.publishedAt as Date | null),
          seoTitle: body.seoTitle !== undefined ? body.seoTitle : (raw.seoTitle as string | null),
          seoDescription:
            body.seoDescription !== undefined
              ? body.seoDescription
              : (raw.seoDescription as string | null),
          seoKeyword:
            body.seoKeyword !== undefined ? body.seoKeyword : (raw.seoKeyword as string | null)
        }
      });
      return { item };
    }
    case "vaidyas": {
      const name = body.name ?? body.title ?? (raw.name as string);
      const slug = body.slug ? await uniqueSlug(body.slug, type, id) : (raw.slug as string);
      const isActive =
        body.status !== undefined
          ? body.status === "ACTIVE" || body.status === "PUBLISHED"
          : (raw.isActive as boolean);
      const item = await prisma.vaidya.update({
        where: { id },
        data: {
          name,
          slug,
          bio: body.bio !== undefined ? body.bio : body.content !== undefined ? body.content : (raw.bio as string | null),
          photoUrl: body.photoUrl !== undefined ? body.photoUrl : (raw.photoUrl as string | null),
          speciality:
            body.speciality !== undefined ? body.speciality : (raw.speciality as string | null),
          isActive,
          seoTitle: body.seoTitle !== undefined ? body.seoTitle : (raw.seoTitle as string | null),
          seoDescription:
            body.seoDescription !== undefined
              ? body.seoDescription
              : (raw.seoDescription as string | null)
        }
      });
      return { item: { ...item, status: statusFromBool(item.isActive) } };
    }
    case "mentors": {
      const name = body.name ?? body.title ?? (raw.name as string);
      const slug = body.slug ? await uniqueSlug(body.slug, type, id) : (raw.slug as string);
      const isActive =
        body.status !== undefined
          ? body.status === "ACTIVE" || body.status === "PUBLISHED"
          : (raw.isActive as boolean);
      const item = await prisma.mentor.update({
        where: { id },
        data: {
          name,
          slug,
          bio: body.bio !== undefined ? body.bio : body.content !== undefined ? body.content : (raw.bio as string | null),
          photoUrl: body.photoUrl !== undefined ? body.photoUrl : (raw.photoUrl as string | null),
          expertise:
            body.expertise !== undefined ? body.expertise : (raw.expertise as string | null),
          isActive,
          seoTitle: body.seoTitle !== undefined ? body.seoTitle : (raw.seoTitle as string | null),
          seoDescription:
            body.seoDescription !== undefined
              ? body.seoDescription
              : (raw.seoDescription as string | null)
        }
      });
      return { item: { ...item, status: statusFromBool(item.isActive) } };
    }
    case "retreats": {
      const title = body.title ?? (raw.title as string);
      const slug = body.slug ? await uniqueSlug(body.slug, type, id) : (raw.slug as string);
      const isActive =
        body.status !== undefined
          ? body.status === "ACTIVE" || body.status === "PUBLISHED"
          : (raw.isActive as boolean);
      const item = await prisma.retreat.update({
        where: { id },
        data: {
          title,
          slug,
          description:
            body.description !== undefined
              ? body.description
              : body.content !== undefined
                ? body.content
                : (raw.description as string | null),
          isActive,
          seoTitle: body.seoTitle !== undefined ? body.seoTitle : (raw.seoTitle as string | null),
          seoDescription:
            body.seoDescription !== undefined
              ? body.seoDescription
              : (raw.seoDescription as string | null)
        }
      });
      return { item: { ...item, status: statusFromBool(item.isActive) } };
    }
    case "offers": {
      const title = body.title ?? (raw.title as string);
      const slug = body.slug ? await uniqueSlug(body.slug, type, id) : (raw.slug as string);
      const isActive =
        body.status !== undefined
          ? body.status === "ACTIVE" || body.status === "PUBLISHED"
          : (raw.isActive as boolean);
      const item = await prisma.offer.update({
        where: { id },
        data: {
          title,
          slug,
          description:
            body.description !== undefined
              ? body.description
              : body.content !== undefined
                ? body.content
                : (raw.description as string | null),
          isActive,
          seoTitle: body.seoTitle !== undefined ? body.seoTitle : (raw.seoTitle as string | null),
          seoDescription:
            body.seoDescription !== undefined
              ? body.seoDescription
              : (raw.seoDescription as string | null)
        }
      });
      return { item: { ...item, status: statusFromBool(item.isActive) } };
    }
    case "testimonials": {
      const authorName = body.authorName ?? body.title ?? (raw.authorName as string);
      const slug = body.slug ? await uniqueSlug(body.slug, type, id) : (raw.slug as string);
      const isPublished =
        body.status !== undefined
          ? body.status === "PUBLISHED" || body.status === "ACTIVE"
          : (raw.isPublished as boolean);
      const item = await prisma.testimonial.update({
        where: { id },
        data: {
          authorName,
          slug,
          body: body.body !== undefined ? body.body : body.content !== undefined ? body.content : (raw.body as string | null),
          isPublished
        }
      });
      return {
        item: {
          ...item,
          title: item.authorName,
          status: statusFromBool(item.isPublished, "PUBLISHED")
        }
      };
    }
    default:
      throw httpError("Unknown content type", 404);
  }
}

export async function deleteContent(type: ContentType, id: string) {
  await getContent(type, id);

  switch (type) {
    case "pages":
      await prisma.cmsPage.update({ where: { id }, data: { status: "ARCHIVED" } });
      break;
    case "courses":
      await prisma.course.update({ where: { id }, data: { status: "ARCHIVED" } });
      break;
    case "events":
      await prisma.event.update({ where: { id }, data: { status: "CANCELLED" } });
      break;
    case "blog":
      await prisma.blogPost.update({ where: { id }, data: { status: "ARCHIVED" } });
      break;
    case "vaidyas":
      await prisma.vaidya.update({ where: { id }, data: { isActive: false } });
      break;
    case "mentors":
      await prisma.mentor.update({ where: { id }, data: { isActive: false } });
      break;
    case "retreats":
      await prisma.retreat.update({ where: { id }, data: { isActive: false } });
      break;
    case "offers":
      await prisma.offer.update({ where: { id }, data: { isActive: false } });
      break;
    case "testimonials":
      await prisma.testimonial.update({ where: { id }, data: { isPublished: false } });
      break;
    default:
      throw httpError("Unknown content type", 404);
  }

  return { message: "Content deactivated" };
}
