import type { OrderStatus, PaymentStatus } from "@prisma/client";

import { prisma } from "../../config/db";
import { excludeCoursePaymentOrders, liveAdminOrderWhere } from "../admin/live-order-filter";
import { unpaidCheckoutAttemptWhere } from "./abandoned-checkout";

type DeskOrder = {
  id: string;
  email: string;
  createdAt: Date;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  payments: { provider: string }[];
};

/** Same rule as the orders desk: unpaid online checkout, not a captured or COD order. */
export function isAbandonedDeskOrder(order: {
  status: string;
  paymentStatus: string;
  payments?: { provider: string }[];
}): boolean {
  const provider = order.payments?.[0]?.provider ?? null;
  if (provider === "COD") return false;
  if (order.paymentStatus === "CAPTURED" || order.paymentStatus === "PARTIALLY_REFUNDED") return false;
  return order.status === "PENDING_PAYMENT" || order.status === "CANCELLED";
}

/**
 * Abandoned rows whose email has a later real shop order.
 * A later order is anything the desk does not treat as abandoned.
 */
export async function recoveredLaterOrderIds(rows: DeskOrder[]): Promise<Set<string>> {
  const abandoned = rows.filter(isAbandonedDeskOrder);
  const recovered = new Set<string>();
  if (abandoned.length === 0) return recovered;

  const emails = [...new Set(abandoned.map((row) => row.email.trim().toLowerCase()).filter(Boolean))];
  if (emails.length === 0) return recovered;
  const earliest = new Date(Math.min(...abandoned.map((row) => row.createdAt.getTime())));
  const placed = await prisma.order.findMany({
    where: {
      AND: [
        liveAdminOrderWhere(),
        excludeCoursePaymentOrders(),
        { NOT: unpaidCheckoutAttemptWhere },
        { createdAt: { gt: earliest } },
        {
          OR: emails.map((email) => ({
            email: { equals: email, mode: "insensitive" as const }
          }))
        }
      ]
    },
    select: { email: true, createdAt: true }
  });

  const laterByEmail = new Map<string, number[]>();
  for (const order of placed) {
    const key = order.email.trim().toLowerCase();
    const times = laterByEmail.get(key) ?? [];
    times.push(order.createdAt.getTime());
    laterByEmail.set(key, times);
  }

  for (const row of abandoned) {
    const times = laterByEmail.get(row.email.trim().toLowerCase()) ?? [];
    if (times.some((at) => at > row.createdAt.getTime())) recovered.add(row.id);
  }
  return recovered;
}
