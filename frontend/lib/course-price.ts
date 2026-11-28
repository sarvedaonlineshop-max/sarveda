import type { Zone } from "@/lib/currency";
import { formatINRFromPaise, formatMinorFromPaise } from "@/lib/money";

export const INDIA_ONLY_COURSE_MESSAGE =
  "This price is for India. Online payment from other countries needs a USD price. Please enquire, or choose India if you are paying in rupees.";

export type CoursePriceInput = {
  priceInPaise: number;
  priceUsdCents?: number | null;
  isFree?: boolean;
};

export type CoursePriceQuote = {
  amountLabel: string;
  canPay: boolean;
  detail: string | null;
};

/** India shows the rupee price. Other countries show the USD price, or the India price with pay closed. */
export function coursePriceForZone(course: CoursePriceInput, zone: Zone): CoursePriceQuote {
  if (course.isFree || course.priceInPaise <= 0) {
    return { amountLabel: "Free", canPay: false, detail: null };
  }
  if (zone === "IN") {
    return {
      amountLabel: formatINRFromPaise(course.priceInPaise),
      canPay: true,
      detail: "GST inclusive"
    };
  }
  if (course.priceUsdCents != null && course.priceUsdCents > 0) {
    return {
      amountLabel: formatMinorFromPaise(course.priceUsdCents, "USD"),
      canPay: true,
      detail: "Price in USD"
    };
  }
  return {
    amountLabel: formatINRFromPaise(course.priceInPaise),
    canPay: false,
    detail: INDIA_ONLY_COURSE_MESSAGE
  };
}
