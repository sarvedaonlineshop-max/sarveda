"use client";

import { coursePriceForZone, type CoursePriceInput } from "@/lib/course-price";
import { usePricingZone } from "@/hooks/usePricingZone";

type Props = CoursePriceInput & {
  appearance?: "hero" | "plain";
};

export function CourseZonePrice({
  priceInPaise,
  priceUsdCents,
  isFree,
  appearance = "plain"
}: Props) {
  const zone = usePricingZone();
  const quote = coursePriceForZone({ priceInPaise, priceUsdCents, isFree }, zone);

  if (appearance === "hero") {
    return (
      <div
        style={{
          padding: "20px 24px",
          borderBottom: "1px solid var(--brand-cream-dark)",
          background: "linear-gradient(135deg,var(--brand-forest),var(--brand-night))"
        }}
      >
        <p
          style={{
            color: "var(--brand-gold-pale)",
            fontSize: "9px",
            fontWeight: 700,
            letterSpacing: "0.18em",
            textTransform: "uppercase",
            marginBottom: "6px"
          }}
        >
          Investment
        </p>
        <p
          className="font-sans tabular-nums"
          style={{ color: "#fffbf5", fontSize: "1.75rem", fontWeight: 600, letterSpacing: "-0.02em" }}
        >
          {quote.amountLabel}
        </p>
        {quote.detail ? (
          <p style={{ color: "rgba(253,246,237,0.75)", fontSize: "11px", marginTop: "6px", lineHeight: 1.45 }}>
            {quote.detail}
          </p>
        ) : null}
      </div>
    );
  }

  return (
    <p className="mt-2 text-sm font-semibold text-stone-900">
      {quote.amountLabel}
      {quote.detail ? <span className="mt-1 block text-xs font-normal text-stone-500">{quote.detail}</span> : null}
    </p>
  );
}
