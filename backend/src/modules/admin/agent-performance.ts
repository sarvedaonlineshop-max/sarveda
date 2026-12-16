import { OrderStatus } from "@prisma/client";

import { prisma } from "../../config/db";

/** Paid through delivered. Pending, cancelled, and refunded orders pay no incentive. */
export const SUCCESSFUL_ORDER_STATUSES: OrderStatus[] = [
  "PAID",
  "PROCESSING",
  "PACKED",
  "SHIPPED",
  "DELIVERED"
];

export const AGENT_COMMISSION_RATE = 0.02;

export function commissionInPaise(orderValueInPaise: number): number {
  if (!Number.isFinite(orderValueInPaise) || orderValueInPaise <= 0) return 0;
  return Math.round(orderValueInPaise * AGENT_COMMISSION_RATE);
}

export type AgentPerformanceOrder = {
  orderNumber: string;
  placedAt: Date | null;
  customerName: string;
  email: string;
  status: OrderStatus;
  orderValueInPaise: number;
  commissionInPaise: number;
};

export type AgentPerformanceReport = {
  agent: { id: string; name: string | null; email: string };
  orders: AgentPerformanceOrder[];
  salesAttended: number;
  orderValueInPaise: number;
  commissionInPaise: number;
};

/**
 * A sale counts when this admin owns the customer chat that carries the order number,
 * or owns the CRM deal linked to the order. Only successful orders in the date range are included.
 */
export async function buildAgentPerformanceReport(
  agentId: string,
  from: Date,
  to: Date
): Promise<AgentPerformanceReport> {
  const agent = await prisma.user.findFirst({
    where: { id: agentId, deletedAt: null, role: { in: ["ADMIN", "SUPER_ADMIN"] } },
    select: { id: true, name: true, email: true }
  });
  if (!agent) throw new Error("Choose a sales admin");

  const [threads, deals] = await Promise.all([
    prisma.enquiryThread.findMany({
      where: { crmOwnerUserId: agent.id, orderNumber: { not: null } },
      select: { orderNumber: true }
    }),
    prisma.crmDeal.findMany({
      where: { ownerUserId: agent.id, orderId: { not: null } },
      select: { orderId: true }
    })
  ]);

  const orderNumbers = [...new Set(threads.map((thread) => thread.orderNumber?.trim()).filter(Boolean))] as string[];
  const orderIds = [...new Set(deals.map((deal) => deal.orderId).filter(Boolean))] as string[];
  if (orderNumbers.length === 0 && orderIds.length === 0) {
    return {
      agent,
      orders: [],
      salesAttended: 0,
      orderValueInPaise: 0,
      commissionInPaise: 0
    };
  }

  const identity: Array<{ orderNumber?: { in: string[] }; id?: { in: string[] } }> = [];
  if (orderNumbers.length) identity.push({ orderNumber: { in: orderNumbers } });
  if (orderIds.length) identity.push({ id: { in: orderIds } });

  const rows = await prisma.order.findMany({
    where: {
      deletedAt: null,
      status: { in: SUCCESSFUL_ORDER_STATUSES },
      AND: [
        { OR: identity },
        {
          OR: [
            { placedAt: { gte: from, lt: to } },
            { AND: [{ placedAt: null }, { createdAt: { gte: from, lt: to } }] }
          ]
        }
      ]
    },
    select: {
      orderNumber: true,
      email: true,
      status: true,
      placedAt: true,
      createdAt: true,
      grandTotalInPaise: true,
      reportingTotalInInrPaise: true,
      addresses: { where: { type: "SHIPPING" }, take: 1, select: { fullName: true } }
    },
    orderBy: [{ placedAt: "asc" }, { createdAt: "asc" }]
  });

  const orders: AgentPerformanceOrder[] = rows.map((row) => {
    const orderValueInPaise = row.reportingTotalInInrPaise ?? row.grandTotalInPaise;
    return {
      orderNumber: row.orderNumber,
      placedAt: row.placedAt ?? row.createdAt,
      customerName: row.addresses[0]?.fullName?.trim() || row.email,
      email: row.email,
      status: row.status,
      orderValueInPaise,
      commissionInPaise: commissionInPaise(orderValueInPaise)
    };
  });

  const orderValueInPaise = orders.reduce((sum, order) => sum + order.orderValueInPaise, 0);
  const commissionTotal = orders.reduce((sum, order) => sum + order.commissionInPaise, 0);
  return {
    agent,
    orders,
    salesAttended: orders.length,
    orderValueInPaise,
    commissionInPaise: commissionTotal
  };
}
