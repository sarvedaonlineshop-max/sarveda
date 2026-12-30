"use client";

import Link from "next/link";
import { useSearchParams, useRouter } from "next/navigation";
import { Suspense, useEffect, useState } from "react";

import { getApiBase } from "@/lib/api";
import { clearCartAfterPayment } from "@/lib/clear-cart-after-payment";
import { clearPendingCheckout, loadPendingCheckout } from "@/lib/pending-checkout";

function PayPalReturnInner() {
  const search = useSearchParams();
  const router = useRouter();
  const orderNumber = search.get("orderNumber") ?? "";
  const token = search.get("token") ?? "";
  const [status, setStatus] = useState<"working" | "ok" | "err">("working");
  const [message, setMessage] = useState("Completing your PayPal payment…");

  useEffect(() => {
    if (!token) {
      const email = search.get("email")?.trim() || loadPendingCheckout()?.email || "";
      const q = new URLSearchParams({
        orderNumber,
        email,
        outcome: "dismiss"
      });
      router.replace(`/payment-failed?${q.toString()}`);
      return;
    }
    void (async () => {
      try {
        const res = await fetch(`${getApiBase()}/api/payments/paypal/capture`, {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ paypalOrderId: token })
        });
        const json = (await res.json()) as { success?: boolean; data?: { captured?: boolean; pending?: boolean; eventCheckout?: boolean }; error?: string };
        if (res.ok && json.success && json.data?.pending) {
          const held = loadPendingCheckout();
          clearPendingCheckout();
          if (!json.data.eventCheckout) await clearCartAfterPayment();
          const q = new URLSearchParams({
            orderNumber: orderNumber || held?.orderNumber || "",
            email: search.get("email")?.trim() || held?.email || "",
            outcome: "review"
          });
          router.replace(`/payment-failed?${q.toString()}`);
          return;
        }
        if (!res.ok || !json.success || !json.data?.captured) {
          throw new Error(json.error ?? "PayPal capture failed");
        }
        const pending = loadPendingCheckout();
        const email =
          search.get("email")?.trim() ||
          pending?.email ||
          "";
        clearPendingCheckout();
        if (!json.data.eventCheckout) await clearCartAfterPayment();
        setStatus("ok");
        const q = new URLSearchParams({
          orderNumber: orderNumber || pending?.orderNumber || "",
          email
        });
        router.replace(`/order/confirmed?${q.toString()}`);
      } catch (e) {
        const pending = loadPendingCheckout();
        const email =
          search.get("email")?.trim() ||
          pending?.email ||
          "";
        const q = new URLSearchParams({
          orderNumber: orderNumber || pending?.orderNumber || "",
          email,
          outcome: "pending"
        });
        router.replace(`/payment-failed?${q.toString()}`);
      }
    })();
  }, [orderNumber, router, search, token]);

  return (
    <main className="mx-auto max-w-lg px-4 py-16 text-center">
      <h1 className="font-serif text-2xl text-stone-900">PayPal</h1>
      <p className="mt-4 text-stone-600">{message}</p>
      {status === "err" ? (
        <Link href="/checkout" className="mt-8 inline-block text-amber-800 underline">
          Back to checkout
        </Link>
      ) : null}
    </main>
  );
}

export default function PayPalReturnPage() {
  return (
    <Suspense fallback={<p className="p-8 text-center text-stone-500">Loading…</p>}>
      <PayPalReturnInner />
    </Suspense>
  );
}
