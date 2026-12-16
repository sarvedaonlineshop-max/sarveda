"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams, useSearchParams } from "next/navigation";

import { getApiBase } from "@/lib/api";

type SalesPoint = { label: string; units: number };
type SalesLine = {
  itemName: string;
  productName: string;
  variantLabel: string;
  sku: string | null;
  poQuantity: number;
  available: number | null;
  unitsSold: number;
  points: SalesPoint[];
  suggestion: "order" | "wait" | "caution";
  insight: string;
};
type SalesFlow = {
  poNumber: string;
  vendorName: string;
  from: string;
  to: string;
  lines: SalesLine[];
};

const SUGGESTION_LABEL: Record<SalesLine["suggestion"], string> = {
  order: "Place the order",
  wait: "Do not order now",
  caution: "Order carefully"
};

const SUGGESTION_COLOR: Record<SalesLine["suggestion"], string> = {
  order: "#1c352a",
  wait: "#8a4030",
  caution: "#8a5a12"
};

function Bars({ points }: { points: SalesPoint[] }) {
  const max = Math.max(1, ...points.map((point) => point.units));
  if (points.length === 0) {
    return <p className="text-sm text-[#8a7060]">No months in this range.</p>;
  }
  return (
    <div className="mt-4 flex items-end gap-2 overflow-x-auto" style={{ minHeight: 180 }}>
      {points.map((point) => (
        <div key={point.label} className="flex min-w-[52px] flex-1 flex-col items-center justify-end">
          <span className="mb-1 text-[11px] font-semibold text-[#1c352a]">{point.units}</span>
          <div
            className="w-full rounded-t-md"
            style={{
              height: `${Math.max(4, Math.round((point.units / max) * 120))}px`,
              background: "linear-gradient(180deg, #2d5040, #1c352a)"
            }}
          />
          <span className="mt-2 text-center text-[11px] text-[#6b5c52]">{point.label}</span>
        </div>
      ))}
    </div>
  );
}

export function SalesFlowPage() {
  const params = useParams();
  const search = useSearchParams();
  const id = String(params.id || "");
  const exp = search.get("e") || "";
  const sig = search.get("s") || "";
  const [from, setFrom] = useState(search.get("from") || "");
  const [to, setTo] = useState(search.get("to") || "");
  const [flow, setFlow] = useState<SalesFlow | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(
    async (range?: { from: string; to: string }) => {
      if (!exp || !sig) {
        setError("This sales link is incomplete. Open it from the purchase order or the approval message.");
        setLoading(false);
        return;
      }
      setLoading(true);
      setError(null);
      const query = new URLSearchParams({ e: exp, s: sig });
      if (range?.from && range?.to) {
        query.set("from", range.from);
        query.set("to", range.to);
      }
      try {
        const res = await fetch(`${getApiBase()}/api/purchases/sales-flow/${id}?${query.toString()}`);
        const json = (await res.json()) as { success?: boolean; data?: SalesFlow; error?: string };
        if (!res.ok || json.success === false || !json.data) {
          throw new Error(json.error || "Could not load the sales flow");
        }
        setFlow(json.data);
        setFrom((current) => current || json.data!.from);
        setTo((current) => current || json.data!.to);
      } catch (err) {
        setFlow(null);
        setError(err instanceof Error ? err.message : "Could not load the sales flow");
      } finally {
        setLoading(false);
      }
    },
    [exp, id, sig]
  );

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <main className="min-h-screen bg-[#f6f1ea] px-4 py-8 text-[#1c352a] sm:px-8">
      <div className="mx-auto max-w-3xl">
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#8a7060]">Sarveda purchase approval</p>
        <h1 className="mt-2 text-2xl font-extrabold">{flow?.poNumber || "Sales flow"}</h1>
        <p className="mt-1 text-sm text-[#6b5c52]">
          {flow ? `${flow.vendorName}. Units sold on successful orders.` : "Sales for each product on this purchase order."}
        </p>

        <form
          className="mt-6 flex flex-wrap items-end gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            void load({ from, to });
          }}
        >
          <label className="flex flex-col gap-1 text-xs font-bold">
            From
            <input
              type="date"
              value={from}
              onChange={(event) => setFrom(event.target.value)}
              className="rounded-lg border border-[#e0d8ce] bg-white px-3 py-2 text-sm"
            />
          </label>
          <label className="flex flex-col gap-1 text-xs font-bold">
            To
            <input
              type="date"
              value={to}
              onChange={(event) => setTo(event.target.value)}
              className="rounded-lg border border-[#e0d8ce] bg-white px-3 py-2 text-sm"
            />
          </label>
          <button
            type="submit"
            className="rounded-lg px-4 py-2 text-sm font-semibold text-[#fffbf5]"
            style={{ background: "linear-gradient(135deg, #1c352a, #2d5040)" }}
          >
            Update range
          </button>
          <p className="text-xs text-[#8a7060]">Default is the past 3 months.</p>
        </form>

        {error ? (
          <p className="mt-6 rounded-lg border border-[#f0c7c0] bg-white px-4 py-3 text-sm text-[#8a4030]" role="alert">
            {error}
          </p>
        ) : null}
        {loading && !flow ? <p className="mt-6 text-sm text-[#8a7060]">Loading sales…</p> : null}

        <div className="mt-6 space-y-4">
          {flow?.lines.map((line) => (
            <section key={`${line.productName}-${line.sku}-${line.itemName}`} className="rounded-2xl border border-[#e8e2d9] bg-white p-5 shadow-sm">
              <h2 className="text-lg font-extrabold">{line.productName}</h2>
              <p className="mt-1 text-sm text-[#4a3f38]">{line.variantLabel || line.itemName}</p>
              <p className="mt-3 text-xs text-[#8a7060]">
                On this order: {line.poQuantity}
                {" · "}
                Available now: {line.available == null ? "not on file" : line.available}
                {" · "}
                Sold in range: {line.unitsSold}
              </p>
              <Bars points={line.points} />
              <p className="mt-4 text-sm font-extrabold" style={{ color: SUGGESTION_COLOR[line.suggestion] }}>
                {SUGGESTION_LABEL[line.suggestion]}
              </p>
              <p className="mt-1 text-sm leading-relaxed text-[#4a3f38]">{line.insight}</p>
            </section>
          ))}
        </div>
      </div>
    </main>
  );
}
