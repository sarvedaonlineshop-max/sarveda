import type { Metadata } from "next";
import { Suspense } from "react";

import { SalesFlowPage } from "@/components/purchases/SalesFlowPage";

export const metadata: Metadata = {
  title: "Purchase sales flow | Sarveda",
  robots: { index: false, follow: false }
};

export default function PurchaseSalesFlowRoute() {
  return (
    <Suspense fallback={<main className="min-h-screen bg-[#f6f1ea] px-4 py-8 text-sm text-[#8a7060]">Loading sales…</main>}>
      <SalesFlowPage />
    </Suspense>
  );
}
