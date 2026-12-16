import { OrderStatus } from "@prisma/client";

import { prisma } from "../../config/db";
import { addDaysInstant } from "../../utils/reporting-time";
import { resolveCustomReportRange } from "../admin/reports.handlers";
import {
  defaultSalesRange,
  purchaseOrderSalesUrl,
  purchaseSuggestion,
  salesBuckets,
  type SalesPoint,
  type SalesSuggestion
} from "./purchase-order-sales.logic";

const SUCCESSFUL: OrderStatus[] = ["PAID", "PROCESSING", "PACKED", "SHIPPED", "DELIVERED"];

export type PurchaseSalesLine = {
  itemName: string;
  productName: string;
  variantLabel: string;
  sku: string | null;
  poQuantity: number;
  available: number | null;
  unitsSold: number;
  points: SalesPoint[];
  suggestion: SalesSuggestion;
  insight: string;
};

export type PurchaseSalesFlow = {
  poNumber: string;
  vendorName: string;
  from: string;
  to: string;
  lines: PurchaseSalesLine[];
};

function variantLabel(values: Array<{ attributeValue: { value: string; attribute: { name: string } } }>): string {
  return values
    .map((row) => {
      const name = row.attributeValue.attribute.name.trim();
      const value = row.attributeValue.value.trim();
      return name && value ? `${name}: ${value}` : value;
    })
    .filter(Boolean)
    .join(", ");
}

export async function loadPurchaseOrderSalesFlow(
  poId: string,
  fromYmd?: string,
  toYmd?: string
): Promise<PurchaseSalesFlow> {
  const fallback = defaultSalesRange();
  const range = resolveCustomReportRange(fromYmd || fallback.from, toYmd || fallback.to);
  const priorFrom = addDaysInstant(range.to, -60);
  const fetchFrom = priorFrom < range.from ? priorFrom : range.from;

  const po = await prisma.purchaseOrder.findUnique({
    where: { id: poId },
    select: {
      poNumber: true,
      vendor: { select: { name: true } },
      lines: {
        orderBy: { sortOrder: "asc" },
        select: {
          itemName: true,
          sku: true,
          quantity: true,
          variantId: true,
          variant: {
            select: {
              sku: true,
              productRel: { select: { name: true } },
              inventory: { select: { onHand: true, reserved: true } },
              attributeValues: {
                select: {
                  attributeValue: { select: { value: true, attribute: { select: { name: true } } } }
                }
              }
            }
          }
        }
      }
    }
  });
  if (!po) throw new Error("Purchase order not found");

  const variantIds = [...new Set(po.lines.map((line) => line.variantId).filter(Boolean))] as string[];
  const sold = variantIds.length
    ? await prisma.orderItem.findMany({
        where: {
          variantId: { in: variantIds },
          order: {
            deletedAt: null,
            status: { in: SUCCESSFUL },
            OR: [
              { placedAt: { gte: fetchFrom, lt: range.to } },
              { AND: [{ placedAt: null }, { createdAt: { gte: fetchFrom, lt: range.to } }] }
            ]
          }
        },
        select: {
          variantId: true,
          qtyOrdered: true,
          order: { select: { placedAt: true, createdAt: true } }
        }
      })
    : [];

  const byVariant = new Map<string, Array<{ at: Date; units: number }>>();
  for (const row of sold) {
    if (!row.variantId) continue;
    const list = byVariant.get(row.variantId) ?? [];
    list.push({ at: row.order.placedAt ?? row.order.createdAt, units: row.qtyOrdered });
    byVariant.set(row.variantId, list);
  }

  const recentFrom = addDaysInstant(range.to, -30);
  const rangeDays = Math.max(1, Math.round((range.to.getTime() - range.from.getTime()) / 86_400_000));

  const lines: PurchaseSalesLine[] = po.lines.map((line) => {
    const history = line.variantId ? byVariant.get(line.variantId) ?? [] : [];
    const inChart = history.filter((row) => row.at >= range.from && row.at < range.to);
    const unitsSold = inChart.reduce((sum, row) => sum + row.units, 0);
    const recentUnits = history
      .filter((row) => row.at >= recentFrom && row.at < range.to)
      .reduce((sum, row) => sum + row.units, 0);
    const priorUnits = history
      .filter((row) => row.at >= priorFrom && row.at < recentFrom)
      .reduce((sum, row) => sum + row.units, 0);
    const available = line.variant?.inventory
      ? Math.max(0, line.variant.inventory.onHand - line.variant.inventory.reserved)
      : null;
    const decision = purchaseSuggestion({
      linked: Boolean(line.variantId),
      unitsInRange: unitsSold,
      recentUnits,
      priorUnits,
      available,
      rangeDays
    });
    const productName = line.variant?.productRel.name?.trim() || line.itemName;
    const attributes = line.variant ? variantLabel(line.variant.attributeValues) : "";
    return {
      itemName: line.itemName,
      productName,
      variantLabel: attributes || line.sku || line.variant?.sku || "",
      sku: line.sku || line.variant?.sku || null,
      poQuantity: line.quantity,
      available,
      unitsSold,
      points: salesBuckets(range.from, range.to, inChart),
      suggestion: decision.suggestion,
      insight: decision.insight
    };
  });

  return {
    poNumber: po.poNumber,
    vendorName: po.vendor.name,
    from: fromYmd || fallback.from,
    to: toYmd || fallback.to,
    lines
  };
}

export async function salesFlowLinkForPurchaseOrder(poId: string): Promise<{ url: string; poNumber: string }> {
  const po = await prisma.purchaseOrder.findUnique({
    where: { id: poId },
    select: { poNumber: true }
  });
  if (!po) throw new Error("Purchase order not found");
  return { url: purchaseOrderSalesUrl(poId), poNumber: po.poNumber };
}
