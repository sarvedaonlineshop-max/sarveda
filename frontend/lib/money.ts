/** Format integer paise as INR for display (GST-inclusive prices in DB). */
export function formatINRFromPaise(paise: number | null | undefined): string {
  if (paise == null || Number.isNaN(paise)) {
    return "—";
  }
  const rupees = paise / 100;
  return `₹${rupees.toLocaleString("en-IN", {
    minimumFractionDigits: rupees % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2
  })}`;
}

/** `$300 USD` so a `$` is not read as Australian or another local dollar. */
export function formatUsdAmount(cents: number | null | undefined): string {
  if (cents == null || Number.isNaN(cents)) return "—";
  const dollars = cents / 100;
  const num = dollars.toLocaleString("en-US", {
    minimumFractionDigits: dollars % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2
  });
  return `$${num} USD`;
}

/** Format integer minor units (paise / cents / pence) for admin / order display. */
export function formatMinorFromPaise(paise: number | null | undefined, currency: string | null | undefined): string {
  if (paise == null || Number.isNaN(paise)) return "—";
  const c = (currency ?? "INR").toUpperCase();
  if (c === "INR") return formatINRFromPaise(paise);
  const major = paise / 100;
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency: c }).format(major);
  } catch {
    return `${c} ${major.toFixed(2)}`;
  }
}

/** Cart and checkout display. USD is written out so `$` is not read as a local dollar. */
export function formatCartMoney(minor: number | null | undefined, currency: string | null | undefined): string {
  if ((currency ?? "INR").toUpperCase() === "USD") return formatUsdAmount(minor);
  return formatMinorFromPaise(minor, currency);
}

export function formatCartLineMoney(
  line: { unitPriceInPaise: number; priceUnavailable?: boolean },
  currency: string,
  quantity = 1
): string {
  if (line.priceUnavailable) return "India only";
  return formatCartMoney(line.unitPriceInPaise * quantity, currency);
}

export function discountPercentOff(mrpInPaise: number, saleInPaise: number): number | null {
  if (mrpInPaise <= saleInPaise || mrpInPaise <= 0) return null;
  return Math.round(((mrpInPaise - saleInPaise) / mrpInPaise) * 100);
}

export function savingsInPaise(mrpInPaise: number, saleInPaise: number): number {
  return Math.max(0, mrpInPaise - saleInPaise);
}
