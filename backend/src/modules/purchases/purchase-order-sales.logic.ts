import { createHmac, timingSafeEqual } from "crypto";

import { addDaysInstant, dateKeyKolkata, monthKeyKolkata, startOfDayKolkata } from "../../utils/reporting-time";

const LINK_DAYS = 14;

export type SalesSuggestion = "order" | "wait" | "caution";

export function salesLinkSecret(): string {
  const secret = process.env.JWT_SECRET?.trim() || "";
  if (secret.length < 16) throw new Error("Sales link is not configured");
  return secret;
}

export function signPurchaseOrderSales(poId: string, exp: number, secret = salesLinkSecret()): string {
  return createHmac("sha256", secret).update(`${poId}.${exp}`).digest("hex").slice(0, 32);
}

export function purchaseOrderSalesExpiry(now = Date.now()): number {
  return Math.floor(now / 1000) + LINK_DAYS * 24 * 60 * 60;
}

export function publicSiteOrigin(): string {
  const raw = process.env.FRONTEND_URL?.split(",")[0]?.trim() || "https://sarveda.com";
  return raw.replace(/\/$/, "");
}

export function purchaseOrderSalesUrl(poId: string, now = Date.now()): string {
  const exp = purchaseOrderSalesExpiry(now);
  const sig = signPurchaseOrderSales(poId, exp);
  return `${publicSiteOrigin()}/po-sales/${poId}?e=${exp}&s=${sig}`;
}

export function verifyPurchaseOrderSales(
  poId: string,
  expRaw: string | undefined,
  sig: string | undefined,
  now = Date.now()
): boolean {
  const exp = Number(expRaw);
  const given = (sig || "").trim().toLowerCase();
  if (!poId || !Number.isFinite(exp) || exp * 1000 < now || !/^[0-9a-f]{32}$/.test(given)) return false;
  let secret: string;
  try {
    secret = salesLinkSecret();
  } catch {
    return false;
  }
  const expected = signPurchaseOrderSales(poId, exp, secret);
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export function defaultSalesRange(now = new Date()): { from: string; to: string } {
  const endDay = dateKeyKolkata(now);
  const [yearText, monthText, dayText] = endDay.split("-");
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const backMonth = month - 3;
  const fromYear = backMonth > 0 ? year : year - 1;
  const fromMonth = backMonth > 0 ? backMonth : backMonth + 12;
  const fromDay = Math.min(day, new Date(fromYear, fromMonth, 0).getDate());
  const from = `${fromYear}-${String(fromMonth).padStart(2, "0")}-${String(fromDay).padStart(2, "0")}`;
  return { from, to: endDay };
}

export type SalesPoint = { label: string; units: number };

export function salesBuckets(
  from: Date,
  to: Date,
  rows: Array<{ at: Date; units: number }>
): SalesPoint[] {
  const spanDays = (to.getTime() - from.getTime()) / 86_400_000;
  const weekly = spanDays <= 45;
  const keys: string[] = [];
  if (weekly) {
    const start = startOfDayKolkata(from).getTime();
    const end = to.getTime();
    for (let cursor = start; cursor < end; cursor += 7 * 86_400_000) {
      keys.push(dateKeyKolkata(new Date(cursor)));
    }
  } else {
    let cursor = startOfDayKolkata(from);
    const endKey = monthKeyKolkata(addDaysInstant(to, -1));
    let guard = 0;
    while (monthKeyKolkata(cursor) <= endKey && guard < 80) {
      guard += 1;
      keys.push(monthKeyKolkata(cursor));
      const [y, m] = monthKeyKolkata(cursor).split("-").map(Number);
      const nextMonth = m === 12 ? 1 : m + 1;
      const nextYear = m === 12 ? y + 1 : y;
      cursor = new Date(`${nextYear}-${String(nextMonth).padStart(2, "0")}-01T00:00:00+05:30`);
    }
  }
  const totals = new Map<string, number>(keys.map((key) => [key, 0]));
  const origin = startOfDayKolkata(from).getTime();
  for (const row of rows) {
    const key = weekly
      ? dateKeyKolkata(new Date(origin + Math.floor((startOfDayKolkata(row.at).getTime() - origin) / (7 * 86_400_000)) * 7 * 86_400_000))
      : monthKeyKolkata(row.at);
    if (!totals.has(key)) continue;
    totals.set(key, (totals.get(key) || 0) + row.units);
  }
  return keys.map((key) => ({
    label: weekly ? key.slice(5) : key,
    units: totals.get(key) || 0
  }));
}

export function purchaseSuggestion(input: {
  linked: boolean;
  unitsInRange: number;
  recentUnits: number;
  priorUnits: number;
  available: number | null;
  rangeDays: number;
}): { suggestion: SalesSuggestion; insight: string } {
  if (!input.linked) {
    return {
      suggestion: "caution",
      insight: "This line is not linked to a catalog variant, so there is no sales history to judge. Do not treat it as a reorder until it is linked."
    };
  }
  if (input.unitsInRange <= 0) {
    return {
      suggestion: "wait",
      insight: "No sales in this period. Do not place this order unless the product is new or you already know a season is about to start."
    };
  }
  const months = Math.max(input.rangeDays / 30, 1);
  const perMonth = input.unitsInRange / months;
  const cover = input.available == null || perMonth <= 0 ? null : input.available / perMonth;
  const falling = input.priorUnits > 0 && input.recentUnits < input.priorUnits * 0.6;
  const holding = input.recentUnits >= input.priorUnits * 0.8;

  if (falling) {
    return {
      suggestion: "caution",
      insight: `Sales fell from ${input.priorUnits} to ${input.recentUnits} in the latest 30 days. Order a smaller quantity, or wait.`
    };
  }
  if (cover != null && cover >= 3) {
    return {
      suggestion: "wait",
      insight: `Stock still covers about ${cover.toFixed(1)} months at the current pace. Wait before placing this order.`
    };
  }
  if (cover != null && cover < 1.2 && holding) {
    return {
      suggestion: "order",
      insight: `Sales are holding and available stock covers about ${cover.toFixed(1)} months. Place the order.`
    };
  }
  if (input.available != null && input.available <= 0) {
    return {
      suggestion: "order",
      insight: `${input.unitsInRange} sold in this period and nothing is available to sell. Place the order.`
    };
  }
  return {
    suggestion: "caution",
    insight:
      cover == null
        ? `${input.unitsInRange} sold in this period. Stock is not on file, so place the order only if the vendor needs lead time.`
        : `${input.unitsInRange} sold in this period and stock covers about ${cover.toFixed(1)} months. Place the order only if the vendor lead time is longer than two weeks.`
  };
}
