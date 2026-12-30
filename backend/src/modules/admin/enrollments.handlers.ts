import type { DigitalAccessStatus } from "@prisma/client";
import type { Request, Response, NextFunction } from "express";

import {
  listCourseEnrollments,
  listCoursesForEnrollmentFilter,
  markVenuePaymentCollected
} from "./enrollments.service";

function parseStatus(raw: unknown): DigitalAccessStatus | "ALL" | "ONLINE" | "VENUE" | undefined {
  const s = String(raw ?? "").trim().toUpperCase();
  if (s === "ACTIVE" || s === "CANCELLED" || s === "ONLINE" || s === "VENUE") return s;
  if (s === "ALL") return "ALL";
  return undefined;
}

export async function courseEnrollmentsList(req: Request, res: Response, next: NextFunction) {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 25));
    const courseId = String(req.query.courseId ?? "").trim() || undefined;
    const eventId = String(req.query.eventId ?? "").trim() || undefined;
    const q = String(req.query.q ?? "").trim() || undefined;
    const status = parseStatus(req.query.status);

    const data = await listCourseEnrollments({
      page,
      limit,
      courseId,
      eventId,
      q,
      status
    });

    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function courseEnrollmentsCourses(req: Request, res: Response, next: NextFunction) {
  try {
    const { courses, events } = await listCoursesForEnrollmentFilter();
    res.json({ success: true, data: { courses, events } });
  } catch (err) {
    next(err);
  }
}

export async function enrollmentMarkPaid(req: Request, res: Response, next: NextFunction) {
  try {
    const method = req.body?.method === "UPI" ? "UPI" : "CASH";
    const result = await markVenuePaymentCollected(String(req.params.orderId), {
      method,
      staffEmail: req.authUser?.email ?? "unknown"
    });
    if (result !== "ok") {
      const error = {
        not_found: "This is not a pay-at-venue booking.",
        already_paid: "This booking is already marked as paid.",
        not_payable: "This booking was cancelled."
      }[result];
      res.status(result === "not_found" ? 404 : 409).json({ success: false, error, code: result.toUpperCase() });
      return;
    }
    res.json({ success: true, data: { paid: true } });
  } catch (err) {
    next(err);
  }
}
