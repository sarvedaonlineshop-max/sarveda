import type { DigitalAccessStatus, Prisma } from "@prisma/client";

import { prisma } from "../../config/db";
import { isAccountingSalesPostingEnabled } from "../accounting/accounting-flag";
import { postOrderPaidByIdentifier } from "../accounting/order-paid-posting.service";
import { isGuestEmail } from "../events/event-guest";
import { isPayAtVenuePayment } from "../events/pay-at-venue";
import { ensureOrderInvoicePdf } from "../invoices/invoice.service";
import { logger } from "../../config/logger";
import { digitalPaymentOrderWhere } from "./live-order-filter";

export type ListEnrollmentsParams = {
  page: number;
  limit: number;
  courseId?: string;
  eventId?: string;
  q?: string;
  /** ONLINE and VENUE split the active registrations by how they are paid. */
  status?: DigitalAccessStatus | "ALL" | "ONLINE" | "VENUE";
};

/** Course and event checkout orders. These are hidden from the shop Orders list. */
function digitalPaymentListWhere(): Prisma.OrderWhereInput {
  return {
    deletedAt: null,
    AND: [digitalPaymentOrderWhere()]
  };
}

export async function listCourseEnrollments(params: ListEnrollmentsParams) {
  const { page, limit, courseId, eventId, q } = params;
  const skip = (page - 1) * limit;
  const where: Prisma.OrderWhereInput = digitalPaymentListWhere();
  const and: Prisma.OrderWhereInput[] = [];

  if (courseId) {
    and.push({
      OR: [
        { items: { some: { digitalOffer: { is: { courseId } } } } },
        { enrollments: { some: { courseId } } }
      ]
    });
  }

  if (eventId) {
    and.push({
      OR: [
        { items: { some: { digitalOffer: { is: { eventId } } } } },
        { bookings: { some: { eventId } } }
      ]
    });
  }

  if (params.status === "ONLINE" || params.status === "VENUE") {
    const bookedAtVenue: Prisma.OrderWhereInput = {
      payments: { some: { rawPayload: { path: ["payAtVenue"], equals: true } } }
    };
    and.push(params.status === "VENUE" ? bookedAtVenue : { NOT: bookedAtVenue });
    // Go by the order: a repeat booking moves the single booking record to the newest order,
    // and the earlier order must still be listed.
    and.push({
      status: { notIn: ["CANCELLED", "REFUNDED", "PENDING_PAYMENT"] },
      bookings: { none: { status: "CANCELLED" } },
      enrollments: { none: { status: "CANCELLED" } }
    });
  } else if (params.status === "ACTIVE") {
    and.push({
      OR: [
        { enrollments: { some: { status: "ACTIVE" } } },
        { bookings: { some: { status: "ACTIVE" } } }
      ]
    });
  } else if (params.status === "CANCELLED") {
    and.push({
      OR: [
        { enrollments: { some: { status: "CANCELLED" } } },
        { bookings: { some: { status: "CANCELLED" } } },
        {
          enrollments: { none: {} },
          bookings: { none: {} },
          status: { in: ["CANCELLED", "REFUNDED"] }
        }
      ]
    });
  }

  const trimmedQ = q?.trim();
  if (trimmedQ) {
    and.push({
      OR: [
        { email: { contains: trimmedQ, mode: "insensitive" } },
        { phone: { contains: trimmedQ } },
        { orderNumber: { contains: trimmedQ, mode: "insensitive" } },
        { customer: { name: { contains: trimmedQ, mode: "insensitive" } } },
        { customer: { email: { contains: trimmedQ, mode: "insensitive" } } },
        { items: { some: { nameSnapshot: { contains: trimmedQ, mode: "insensitive" } } } },
        {
          items: {
            some: {
              digitalOffer: { is: { course: { title: { contains: trimmedQ, mode: "insensitive" } } } }
            }
          }
        },
        {
          items: {
            some: {
              digitalOffer: { is: { event: { title: { contains: trimmedQ, mode: "insensitive" } } } }
            }
          }
        }
      ]
    });
  }

  if (and.length) {
    const base = digitalPaymentListWhere();
    where.AND = [...(Array.isArray(base.AND) ? base.AND : []), ...and];
  }

  const [total, rows] = await prisma.$transaction([
    prisma.order.count({ where }),
    prisma.order.findMany({
      where,
      skip,
      take: limit,
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        orderNumber: true,
        email: true,
        phone: true,
        status: true,
        paymentStatus: true,
        payments: { select: { rawPayload: true } },
        grandTotalInPaise: true,
        currency: true,
        placedAt: true,
        createdAt: true,
        customer: { select: { id: true, email: true, name: true, phone: true } },
        enrollments: {
          take: 1,
          orderBy: { createdAt: "desc" },
          select: {
            id: true,
            status: true,
            createdAt: true,
            course: { select: { id: true, slug: true, title: true } }
          }
        },
        bookings: {
          take: 1,
          orderBy: { createdAt: "desc" },
          select: {
            id: true,
            status: true,
            createdAt: true,
            event: { select: { id: true, slug: true, title: true } }
          }
        },
        items: {
          take: 1,
          select: {
            nameSnapshot: true,
            qtyOrdered: true,
            digitalOffer: {
              select: {
                kind: true,
                course: { select: { id: true, slug: true, title: true } },
                event: { select: { id: true, slug: true, title: true } }
              }
            }
          }
        }
      }
    })
  ]);

  return {
    items: rows.map((row) => {
      const enrollment = row.enrollments[0] ?? null;
      const booking = row.bookings[0] ?? null;
      const offer = row.items[0]?.digitalOffer ?? null;
      const kind = booking || offer?.kind === "EVENT" ? "event" : "course";
      const offering =
        kind === "event"
          ? booking?.event ?? offer?.event ?? null
          : enrollment?.course ?? offer?.course ?? null;
      const person = row.customer;
      const access = kind === "event" ? booking : enrollment;
      return {
        id: access?.id ?? row.id,
        kind,
        status: access?.status ?? row.paymentStatus,
        enrolledAt: (access?.createdAt ?? row.placedAt ?? row.createdAt).toISOString(),
        user: {
          id: person?.id ?? row.id,
          email: isGuestEmail(person?.email ?? row.email) ? "" : person?.email ?? row.email,
          name: person?.name ?? null,
          phone: person?.phone ?? row.phone ?? null
        },
        course: {
          id: offering?.id ?? "",
          slug: offering?.slug ?? "",
          title: offering?.title ?? row.items[0]?.nameSnapshot ?? (kind === "event" ? "Event" : "Course")
        },
        quantity: row.items[0]?.qtyOrdered ?? 1,
        order: {
          id: row.id,
          orderNumber: row.orderNumber,
          grandTotalInPaise: row.grandTotalInPaise,
          currency: row.currency,
          paymentStatus: row.paymentStatus,
          orderStatus: row.status,
          payAtVenue: row.payments.some(isPayAtVenuePayment)
        }
      };
    }),
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit) || 1
    }
  };
}

/** Course and event titles for the admin enrollments filter. */
export async function listCoursesForEnrollmentFilter() {
  const [courses, events] = await Promise.all([
    prisma.course.findMany({
      orderBy: { title: "asc" },
      select: {
        id: true,
        slug: true,
        title: true,
        status: true,
        _count: { select: { enrollments: true } }
      }
    }),
    prisma.event.findMany({
      orderBy: { title: "asc" },
      select: {
        id: true,
        slug: true,
        title: true,
        status: true,
        _count: { select: { bookings: true } }
      }
    })
  ]);
  return {
    courses: courses.map((c) => ({
      id: c.id,
      slug: c.slug,
      title: c.title,
      status: c.status,
      enrollmentCount: c._count.enrollments
    })),
    events: events.map((e) => ({
      id: e.id,
      slug: e.slug,
      title: e.title,
      status: e.status,
      enrollmentCount: e._count.bookings
    }))
  };
}

/** Record cash or UPI collected at the door for a pay-at-venue booking. */
export async function markVenuePaymentCollected(
  orderId: string,
  input: { method: "CASH" | "UPI"; staffEmail: string }
): Promise<"ok" | "not_found" | "already_paid" | "not_payable"> {
  const order = await prisma.order.findFirst({
    where: { id: orderId, deletedAt: null },
    include: { payments: true }
  });
  const payment = order?.payments.find(isPayAtVenuePayment);
  if (!order || !payment) return "not_found";
  if (order.status === "CANCELLED" || order.status === "REFUNDED") return "not_payable";

  const claimed = await prisma.$transaction(async (tx) => {
    // Guarded on PENDING so two staff tapping at once record the money only once.
    const updated = await tx.payment.updateMany({
      where: { id: payment.id, status: "PENDING" },
      data: {
        status: "CAPTURED",
        rawPayload: {
          ...(payment.rawPayload as object),
          collected: { method: input.method, by: input.staffEmail, at: new Date().toISOString() }
        }
      }
    });
    if (!updated.count) return false;
    await tx.order.update({
      where: { id: order.id },
      data: { paymentStatus: "CAPTURED", afterPaidRanAt: new Date() }
    });
    await tx.orderStatusHistory.create({
      data: {
        orderId: order.id,
        fromStatus: order.status,
        toStatus: order.status,
        reason: `Collected at venue (${input.method}) by ${input.staffEmail}`
      }
    });
    return true;
  });
  if (!claimed) return "already_paid";

  void ensureOrderInvoicePdf(order.id).catch((err) =>
    logger.error("venue_payment_invoice_failed", { orderId: order.id, err })
  );
  if (isAccountingSalesPostingEnabled()) {
    await postOrderPaidByIdentifier({ orderId: order.id }).catch((err) =>
      logger.error("venue_payment_posting_failed", { orderId: order.id, err })
    );
  }
  return "ok";
}
