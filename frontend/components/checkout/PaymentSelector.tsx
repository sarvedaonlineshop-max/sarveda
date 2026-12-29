"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import {
  CheckoutApiError,
  createOrder,
  pollUntilPaidOrTerminal,
  resumePendingOrder,
  verifyRazorpayPayment,
  type CreateOrderBody,
  type CreateOrderResponse,
  fetchPayAtVenue
} from "@/lib/checkout-api";
import { cartLineKey, clearSession } from "@/lib/cart-api";
import type { CartApiItem } from "@/lib/cart-api";
import type { CheckoutAddressForm } from "@/components/checkout/AddressFields";
import { validateCheckoutFormDetailed } from "@/lib/checkout-validation";
import { trackInitiateCheckout } from "@/lib/analytics";
import { DEFAULT_DISPLAY_GST_RATE, extractGst } from "@/lib/gst";
import { formatCartLineMoney, formatINRFromPaise, formatMinorFromPaise, formatUsdAmount } from "@/lib/money";
import type { ShippingBreakdown } from "@/lib/shipping-rates-api";
import { loadRazorpayScript } from "@/lib/load-razorpay";
import { fetchShippingRatesEstimate } from "@/lib/shipping-rates-api";
import {
  buildCommercialFingerprint,
  clearPendingCheckout,
  loadPendingCheckout,
  pendingMatchesCommercial,
  savePendingCheckout
} from "@/lib/pending-checkout";
import { saveCheckoutShipping } from "@/lib/checkout-prefill";
import { PaymentConfirmOverlay } from "@/components/checkout/PaymentConfirmOverlay";
import { playPaymentSuccessChime, unlockPaymentSuccessAudio } from "@/lib/payment-success-chime";

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => {
      open: () => void;
      on: (ev: string, fn: (err?: { error?: { description?: string; code?: string } }) => void) => void;
    };
  }
}

function mapRazorpayClientError(err?: { error?: { description?: string; code?: string } }): string {
  const code = err?.error?.code ?? "";
  const desc = (err?.error?.description ?? "").toLowerCase();
  if (desc.includes("timeout") || code.includes("TIMEOUT")) {
    return "Connection timeout. Your money is safe — please retry or check your order status in a few minutes.";
  }
  if (desc.includes("insufficient")) {
    return "Insufficient funds. Please try another payment method.";
  }
  if (desc.includes("declined") || desc.includes("authentication")) {
    return "Your card was declined. Please try another card.";
  }
  if (code === "BAD_REQUEST_ERROR") {
    return err?.error?.description || "We could not process this payment. Please check your details and try again.";
  }
  if (code === "GATEWAY_ERROR") {
    return "The payment gateway is temporarily unavailable. Please try again shortly.";
  }
  if (code === "SERVER_ERROR") {
    return "Something went wrong. Please retry in a moment.";
  }
  return err?.error?.description || "Payment could not be completed. Your cart is still saved — you can try again.";
}

type PaymentMode = "razorpay" | "cod" | "stripe" | "paypal" | "venue";

function resumeMatchesMode(order: CreateOrderResponse, mode: PaymentMode): boolean {
  switch (mode) {
    case "stripe":
      return order.paymentMethod === "stripe" && Boolean(order.stripeCheckoutUrl);
    case "paypal":
      return order.paymentMethod === "paypal" && Boolean(order.paypalApprovalUrl);
    case "venue":
      return order.paymentMethod === "venue";
    case "cod":
      return order.paymentMethod === "cod" || Boolean(order.codConfirmed);
    case "razorpay":
      return order.paymentMethod === "razorpay" && Boolean(order.rzpOrderId && order.razorpayKeyId);
    default:
      return false;
  }
}

type Props = {
  rzpReady: boolean;
  idempotencyKey: string;
  form: CreateOrderBody;
  addressForm: CheckoutAddressForm;
  cartItems: CartApiItem[];
  isDigitalOnly?: boolean;
  pricingMessage?: string | null;
  subtotalInPaise: number;
  discountInPaise?: number;
  cartCurrency: string;
  itemCount: number;
  onRefreshCart: () => Promise<void>;
  onCheckoutCompleting: () => void;
  onFieldErrors: (errors: Partial<Record<keyof CheckoutAddressForm, string>>) => void;
  resumeOrderNumber?: string | null;
  /** When resuming an unpaid order, lock payment UI to the order's provider initially. */
  resumePaymentMethod?: PaymentMode | null;
};

export function PaymentSelector({
  rzpReady,
  idempotencyKey,
  form,
  addressForm,
  cartItems,
  isDigitalOnly = false,
  pricingMessage = null,
  subtotalInPaise,
  discountInPaise = 0,
  cartCurrency,
  itemCount,
  onRefreshCart,
  onCheckoutCompleting,
  onFieldErrors,
  resumeOrderNumber,
  resumePaymentMethod
}: Props) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [paymentMode, setPaymentMode] = useState<PaymentMode>("razorpay");
  const [shippingInPaise, setShippingInPaise] = useState<number | null>(null);
  const [shippingCodInPaise, setShippingCodInPaise] = useState<number | null>(null);
  const [shippingCurrency, setShippingCurrency] = useState("INR");
  const [shippingBreakdown, setShippingBreakdown] = useState<ShippingBreakdown | null>(null);
  const [shippingLoading, setShippingLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [venueAllowed, setVenueAllowed] = useState(false);
  const [venueTotalInPaise, setVenueTotalInPaise] = useState<number | null>(null);
  const payStarted = useRef(false); // set true after Pay now so we do not double-submit
  const payFailedAtGateway = useRef(false);
  const checkoutTracked = useRef(false);
  const isIndia = (form.country ?? "IN").toUpperCase() === "IN";
  const displayCurrency = isIndia ? "INR" : cartCurrency || shippingCurrency;
  const estimatedShipping = isDigitalOnly
    ? 0
    : paymentMode === "cod" && shippingCodInPaise != null
      ? shippingCodInPaise
      : shippingInPaise ?? 0;
  // Paying at the door can cost more, so the summary follows the chosen method.
  const shownSubtotal = paymentMode === "venue" && isIndia && venueTotalInPaise ? venueTotalInPaise : subtotalInPaise;
  const merchandiseAfterDiscount = Math.max(0, shownSubtotal - discountInPaise);
  const shippingReady = isDigitalOnly || shippingInPaise != null;
  /** Payable estimate used for commercial fingerprint — merchandise + shipping when known. */
  const estimatedTotal =
    merchandiseAfterDiscount + (isDigitalOnly ? 0 : shippingReady ? estimatedShipping : 0);

  const cartFingerprint = useMemo(() => {
    if (!shippingReady && !isDigitalOnly) return "";
    return buildCommercialFingerprint({
      lines: cartItems.map((i) => ({
        variantId: i.digitalOfferId ? `d:${i.digitalOfferId}` : i.variantId!,
        quantity: i.quantity
      })),
      currency: displayCurrency,
      payableMinor: estimatedTotal
    });
  }, [cartItems, displayCurrency, estimatedTotal, shippingReady, isDigitalOnly]);

  const checkoutIdempotencyKey = useMemo(
    () => `${idempotencyKey}:${paymentMode}:${form.country ?? "IN"}:${cartFingerprint || "empty"}`,
    [idempotencyKey, paymentMode, form.country, cartFingerprint]
  );

  useEffect(() => {
    if (resumePaymentMethod) {
      setPaymentMode(resumePaymentMethod);
      return;
    }
    setPaymentMode(isIndia ? "razorpay" : "stripe");
  }, [isIndia, resumePaymentMethod]);

  useEffect(() => {
    payStarted.current = false;
    payFailedAtGateway.current = false;
    setErr(null);
  }, [paymentMode]);

  const formatMoney = (minor: number) =>
    isIndia
      ? formatINRFromPaise(minor)
      : displayCurrency === "USD"
        ? formatUsdAmount(minor)
        : formatMinorFromPaise(minor, displayCurrency);

  const { gstInPaise } = extractGst(merchandiseAfterDiscount, DEFAULT_DISPLAY_GST_RATE);

  useEffect(() => {
    if (isDigitalOnly) {
      setShippingInPaise(0);
      setShippingCodInPaise(null);
      setShippingBreakdown(null);
      return;
    }
    if (cartItems.length === 0) {
      setShippingInPaise(null);
      setShippingCodInPaise(null);
      return;
    }
    const pin = form.postalCode.replace(/\D/g, "").slice(0, 6);
    if (form.country === "IN" && pin.length !== 6) {
      setShippingInPaise(null);
      setShippingCodInPaise(null);
      return;
    }
    const handle = window.setTimeout(() => {
      setShippingLoading(true);
      void fetchShippingRatesEstimate({
        country: form.country ?? "IN",
        pincode: form.postalCode,
        variantIds: cartItems.filter((i) => i.variantId).map((i) => i.variantId!),
        quantities: cartItems.filter((i) => i.variantId).map((i) => i.quantity)
      })
        .then((r) => {
          setShippingInPaise(r.standardShippingInMinorUnits);
          setShippingCodInPaise(r.withCodInMinorUnits);
          setShippingCurrency(r.currency);
          setShippingBreakdown(
            paymentMode === "cod" && r.breakdown?.withCod
              ? r.breakdown.withCod
              : r.breakdown?.standard ?? null
          );
        })
        .catch(() => {
          setShippingInPaise(null);
          setShippingCodInPaise(null);
        })
        .finally(() => setShippingLoading(false));
    }, 400);
    return () => window.clearTimeout(handle);
  }, [cartItems, form.country, form.postalCode, paymentMode, isDigitalOnly]);

  useEffect(() => {
    if (!isDigitalOnly || cartItems.length === 0) {
      setVenueAllowed(false);
      return;
    }
    let cancelled = false;
    void fetchPayAtVenue()
      .then((r) => {
        if (cancelled) return;
        setVenueAllowed(r.allowed);
        setVenueTotalInPaise(r.venueTotalInPaise ?? null);
      })
      .catch(() => !cancelled && setVenueAllowed(false));
    return () => {
      cancelled = true;
    };
  }, [cartItems, isDigitalOnly]);

  // The choice can stop applying, e.g. the group grows past the limit.
  useEffect(() => {
    if (!venueAllowed && paymentMode === "venue") setPaymentMode(isIndia ? "razorpay" : "stripe");
  }, [venueAllowed, paymentMode, isIndia]);

  const goSuccess = useCallback(
    (orderNumber: string, cod: boolean) => {
      void playPaymentSuccessChime(orderNumber);
      clearPendingCheckout();
      clearSession();
      onCheckoutCompleting();
      const q = new URLSearchParams({
        orderNumber,
        email: form.email.trim().toLowerCase()
      });
      if (cod) q.set("cod", "1");
      router.push(`/order/confirmed?${q.toString()}`);
      void onRefreshCart();
    },
    [form.email, onCheckoutCompleting, onRefreshCart, router]
  );

  const goFailure = useCallback(
    (orderNumber: string, outcome: "dismiss" | "failed" | "pending") => {
      payStarted.current = false;
      setBusy(false);
      setProcessing(false);
      const q = new URLSearchParams({
        orderNumber,
        email: form.email.trim().toLowerCase(),
        outcome
      });
      router.push(`/payment-failed?${q.toString()}`);
    },
    [form.email, router]
  );

  const persistPending = useCallback(
    (order: CreateOrderResponse) => {
      // Persist fingerprint from the Order snapshot (authoritative), not a second pricing path.
      const fp = buildCommercialFingerprint({
        lines: cartItems.map((i) => ({
          variantId: i.digitalOfferId ? `d:${i.digitalOfferId}` : i.variantId!,
          quantity: i.quantity
        })),
        currency: order.currency,
        payableMinor: order.amountInPaise
      });
      savePendingCheckout(order, form.email, fp);
    },
    [form.email, cartItems]
  );

  const openRazorpay = useCallback(
    (order: CreateOrderResponse & { razorpayKeyId: string; rzpOrderId: string }) => {
      persistPending(order);

      if (!window.Razorpay) {
        setErr("Payment script not loaded. Please refresh the page.");
        setBusy(false);
        setProcessing(false);
        payStarted.current = false;
        return;
      }

      const rzp = new window.Razorpay({
        key: order.razorpayKeyId,
        amount: order.amountInPaise,
        currency: order.currency,
        order_id: order.rzpOrderId,
        name: "Sarveda",
        description: `Order ${order.orderNumber}`,
        prefill: {
          email: form.email.trim(),
          contact: form.phone.trim()
        },
        theme: { color: "#44403c" },
        handler: async (response: {
          razorpay_payment_id: string;
          razorpay_order_id: string;
          razorpay_signature: string;
        }) => {
          setProcessing(true);
          try {
            try {
              const { orderNumber } = await verifyRazorpayPayment({
                razorpay_order_id: response.razorpay_order_id,
                razorpay_payment_id: response.razorpay_payment_id,
                razorpay_signature: response.razorpay_signature
              });
              goSuccess(orderNumber, false);
            } catch {
              const polled = await pollUntilPaidOrTerminal(order.orderNumber, form.email, 30_000);
              if (polled === "PAID") {
                goSuccess(order.orderNumber, false);
              } else if (polled === "CANCELLED") {
                goFailure(order.orderNumber, "failed");
              } else {
                payStarted.current = false;
                goFailure(order.orderNumber, "pending");
              }
            }
          } catch (e) {
            payStarted.current = false;
            setErr(e instanceof Error ? e.message : "Verification failed");
          } finally {
            setProcessing(false);
            setBusy(false);
            payStarted.current = false;
          }
        },
        modal: {
          ondismiss: () => {
            setBusy(false);
            setProcessing(false);
            payStarted.current = false;
            goFailure(order.orderNumber, payFailedAtGateway.current ? "failed" : "dismiss");
            payFailedAtGateway.current = false;
          }
        }
      });

      const rzpAny = rzp as unknown as {
        on?: (ev: string, fn: (failure?: { error?: { description?: string; code?: string } }) => void) => void;
      };
      rzpAny.on?.("payment.failed", (failure) => {
        payFailedAtGateway.current = true;
        setErr(mapRazorpayClientError(failure));
        setProcessing(false);
        setBusy(false);
        payStarted.current = false;
      });

      rzp.open();
      setBusy(false);
    },
    [form.email, form.phone, goFailure, goSuccess, persistPending]
  );

  const resolvePayableOrder = useCallback(async (): Promise<CreateOrderResponse> => {
    const email = form.email.trim().toLowerCase();
    const pending = loadPendingCheckout();
    const gatewayMethod =
      paymentMode === "razorpay" || paymentMode === "stripe" || paymentMode === "paypal"
        ? paymentMode
        : undefined;

    const redirectIfExpired = (orderNumber: string, code?: string) => {
      if (code !== "ORDER_EXPIRED" && code !== "ORDER_NOT_PAYABLE") return false;
      clearPendingCheckout();
      router.replace(
        `/order/cancelled?${new URLSearchParams({ orderNumber, email }).toString()}`
      );
      return true;
    };

    // URL resume (Try again): reuse the still-valid order, including a different gateway.
    if (resumeOrderNumber && paymentMode !== "cod" && paymentMode !== "venue") {
      try {
        const order = await resumePendingOrder(resumeOrderNumber, email, {
          ...(gatewayMethod ? { paymentMethod: gatewayMethod } : {})
        });
        if (resumeMatchesMode(order, paymentMode)) return order;
        throw new Error(
          `This order is set up for ${order.paymentMethod}. Switch payment method or start checkout again.`
        );
      } catch (e) {
        if (e instanceof CheckoutApiError && redirectIfExpired(resumeOrderNumber, e.code)) {
          throw e;
        }
        throw e;
      }
    }

    // Resume only when commercial fingerprint (lines + currency + payable) still matches.
    const canResumePending =
      Boolean(cartFingerprint) && pendingMatchesCommercial(pending, cartFingerprint, email);

    if (canResumePending && pending && paymentMode !== "cod" && paymentMode !== "venue") {
      try {
        const order = await resumePendingOrder(pending.orderNumber, email, {
          currency: displayCurrency,
          amountInPaise: estimatedTotal,
          ...(gatewayMethod ? { paymentMethod: gatewayMethod } : {})
        });
        const orderCurrency = (order.currency || "").toUpperCase();
        if (
          resumeMatchesMode(order, paymentMode) &&
          orderCurrency === displayCurrency.toUpperCase() &&
          order.amountInPaise === estimatedTotal
        ) {
          return order;
        }
        clearPendingCheckout();
      } catch (e) {
        if (e instanceof CheckoutApiError && redirectIfExpired(pending.orderNumber, e.code)) {
          throw e;
        }
        if (e instanceof CheckoutApiError && e.code === "ORDER_SNAPSHOT_MISMATCH") {
          clearPendingCheckout();
        }
      }
    } else if (pending) {
      // Legacy / mismatched / incomplete commercial fingerprint — never silent-resume.
      clearPendingCheckout();
    }

    return createOrder(
      {
        email: form.email.trim(),
        phone: form.phone.trim(),
        shippingFullName: form.shippingFullName.trim(),
        line1: form.line1.trim(),
        line2: form.line2?.trim() || undefined,
        city: form.city.trim(),
        state: form.state.trim(),
        postalCode: form.postalCode.trim(),
        country: form.country ?? "IN",
        codDelivery: paymentMode === "cod",
        paymentMethod: paymentMode
      },
      checkoutIdempotencyKey
    );
  }, [
    form,
    checkoutIdempotencyKey,
    paymentMode,
    cartFingerprint,
    displayCurrency,
    estimatedTotal,
    resumeOrderNumber,
    router
  ]);

  const onSubmit = useCallback(async () => {
    if (busy || payStarted.current || processing) return;
    const validation = validateCheckoutFormDetailed(addressForm);
    if (validation.message) {
      onFieldErrors(validation.fieldErrors);
      setErr(validation.message);
      return;
    }
    onFieldErrors({});
    setErr(null);
    saveCheckoutShipping(addressForm);
    unlockPaymentSuccessAudio();
    setBusy(true);
    payStarted.current = true;
    if (!checkoutTracked.current) {
      checkoutTracked.current = true;
      try {
        trackInitiateCheckout({
          value: shippingInPaise != null ? estimatedTotal : merchandiseAfterDiscount,
          currency: displayCurrency,
          items: (cartItems ?? []).map((i) => ({
            id: cartLineKey(i),
            name: i.productName,
            quantity: i.quantity,
            price: i.unitPriceInPaise
          }))
        });
      } catch {
        /* tracking must never block payment */
      }
    }

    try {
      if (paymentMode === "venue") {
        setProcessing(true);
        const order = await resolvePayableOrder();
        if (order.paymentMethod === "venue") {
          goSuccess(order.orderNumber, true);
          return;
        }
        throw new Error("Pay at venue is not available for this booking.");
      }

      if (paymentMode === "cod") {
        setProcessing(true);
        const order = await resolvePayableOrder();
        if (order.codConfirmed || order.paymentMethod === "cod") {
          goSuccess(order.orderNumber, true);
          return;
        }
        throw new Error("COD checkout is not available for this order.");
      }

      if (paymentMode === "stripe") {
        setProcessing(true);
        const order = await resolvePayableOrder();
        if (order.stripeCheckoutUrl) {
          persistPending(order);
          window.location.href = order.stripeCheckoutUrl;
          return;
        }
        throw new Error(
          order.paymentMethod === "stripe"
            ? "Stripe checkout could not be started. Please try again."
            : `This order is set up for ${order.paymentMethod}. Switch payment method or start checkout again.`
        );
      }

      if (paymentMode === "paypal") {
        setProcessing(true);
        const order = await resolvePayableOrder();
        if (order.paypalApprovalUrl) {
          persistPending(order);
          window.location.href = order.paypalApprovalUrl;
          return;
        }
        throw new Error(
          order.paymentMethod === "paypal"
            ? "PayPal checkout could not be started. Please try again."
            : `This order is set up for ${order.paymentMethod}. Switch payment method or start checkout again.`
        );
      }

      const ready = rzpReady || (await loadRazorpayScript());
      if (!ready) {
        throw new Error("Payment gateway did not load. Check your connection and try again.");
      }
      const order = await resolvePayableOrder();
      if (order.codConfirmed) {
        goSuccess(order.orderNumber, true);
        return;
      }
      if (!order.rzpOrderId || !order.razorpayKeyId) {
        throw new Error("Payment session missing. Please try again.");
      }
      openRazorpay(order as CreateOrderResponse & { razorpayKeyId: string; rzpOrderId: string });
    } catch (e) {
      payStarted.current = false;
      const raw =
        e instanceof CheckoutApiError ? e.message : e instanceof Error ? e.message : "Checkout failed";
      setErr(
        raw.toLowerCase().includes("route not found")
          ? "Checkout is temporarily unavailable. Please refresh the page and try again."
          : raw
      );
      setBusy(false);
      setProcessing(false);
    }
  }, [
    addressForm,
    busy,
    form.email,
    goSuccess,
    onFieldErrors,
    openRazorpay,
    paymentMode,
    processing,
    resolvePayableOrder,
    persistPending,
    rzpReady,
    cartItems,
    estimatedTotal,
    merchandiseAfterDiscount,
    shippingInPaise,
    displayCurrency
  ]);

  return (
    <div className="rounded-2xl border border-brand-cream-dark bg-white p-5 shadow-card md:p-6">
      <p className="text-xs font-semibold uppercase tracking-[0.18em] text-brand-gold">Your order</p>
      <h2 className="mt-1 font-serif text-2xl font-semibold text-brand-ink">Order summary</h2>

      {cartItems.length > 0 ? (
        <ul className="mt-4 space-y-2 border-b border-brand-cream-dark pb-4 text-sm">
          {cartItems.map((item) => (
            <li
              key={item.digitalOfferId ? `d:${item.digitalOfferId}` : item.variantId!}
              className="flex items-start justify-between gap-3"
            >
              <div className="min-w-0">
                <p className="line-clamp-2 font-sans font-medium text-brand-ink">{item.productName}</p>
                {item.variantLabel ? (
                  <p className="text-xs text-brand-muted">{item.variantLabel}</p>
                ) : null}
                <p className="text-xs text-brand-muted">
                  {item.variantLabel === "Event" && item.digitalOfferId
                    ? `${item.quantity} ${item.quantity === 1 ? "person" : "people"}`
                    : `Qty ${item.quantity}`}
                </p>
              </div>
              <p className="shrink-0 font-medium text-brand-ink">
                {item.priceUnavailable
                  ? "India only"
                  : displayCurrency === "USD"
                    ? formatUsdAmount(item.unitPriceInPaise * item.quantity)
                    : formatCartLineMoney(item, displayCurrency, item.quantity)}
              </p>
            </li>
          ))}
        </ul>
      ) : null}

      <dl className="mt-4 space-y-2 border-b border-brand-cream-dark pb-4 text-sm">
        <div className="flex justify-between gap-4">
          <dt className="text-brand-muted">Subtotal ({itemCount} items)</dt>
          <dd className="font-medium text-brand-ink">{formatMoney(shownSubtotal)}</dd>
        </div>
        {discountInPaise > 0 ? (
          <div className="flex justify-between gap-4 text-brand-sage">
            <dt>Coupon discount</dt>
            <dd className="font-medium">−{formatMoney(discountInPaise)}</dd>
          </div>
        ) : null}
        <div className="flex justify-between gap-4">
          <dt className="text-brand-muted">Shipping</dt>
          <dd className="text-right font-medium text-brand-ink">
            {isDigitalOnly ? (
              <span className="text-emerald-700">Free (digital)</span>
            ) : shippingLoading ? (
              <span className="text-stone-400">Calculating…</span>
            ) : shippingInPaise != null ? (
              formatMoney(estimatedShipping)
            ) : (
              <span className="text-xs text-stone-500">
                {isIndia ? "Enter PIN to estimate" : "Enter address to estimate"}
              </span>
            )}
          </dd>
        </div>
        {paymentMode === "cod" && shippingCodInPaise != null && shippingCodInPaise !== shippingInPaise ? (
          <p className="text-xs text-amber-800">COD delivery rates applied to shipping.</p>
        ) : null}
        {isIndia ? (
          <div
            style={{
              borderTop: "1px solid var(--brand-cream-dark)",
              paddingTop: "8px",
              marginTop: "4px"
            }}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                fontSize: "11px",
                color: "var(--brand-muted)"
              }}
            >
              <span>GST included ({DEFAULT_DISPLAY_GST_RATE}%)</span>
              <span>₹{(gstInPaise / 100).toLocaleString("en-IN")}</span>
            </div>
            <p
              style={{
                fontSize: "10px",
                color: "var(--brand-muted)",
                marginTop: "2px"
              }}
            >
              {paymentMode === "venue"
                ? "All prices are GST-inclusive. Your tax invoice is issued once you pay at the venue."
                : "All prices are GST-inclusive. Tax invoice emailed after order."}
            </p>
          </div>
        ) : null}
        <div className="flex items-baseline justify-between gap-4 border-t border-brand-cream-dark pt-3">
          <dt className="text-sm font-semibold text-brand-ink">Estimated total</dt>
          <dd className="text-right text-lg font-bold text-brand-forest">
            {pricingMessage
              ? "—"
              : shippingInPaise != null
              ? formatMoney(estimatedTotal)
              : formatMoney(merchandiseAfterDiscount)}
            {isIndia ? (
              <span className="mt-0.5 block text-xs font-normal text-brand-muted">GST included</span>
            ) : null}
          </dd>
        </div>
      </dl>

      {isIndia ? (
        <fieldset className="mt-4 space-y-2">
          <legend>
            <span className="block text-xs font-semibold uppercase tracking-[0.18em] text-brand-gold">Payment</span>
            <span className="mt-1 block font-serif text-lg font-semibold text-brand-ink">Payment method</span>
          </legend>
          <label
            className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition-colors ${
              paymentMode === "razorpay"
                ? "border-brand-forest bg-brand-cream/60 ring-1 ring-brand-forest"
                : "border-brand-cream-dark hover:border-brand-forest/40"
            }`}
          >
            <input
              type="radio"
              name="paymentMode"
              className="mt-1 accent-[#1c352a]"
              checked={paymentMode === "razorpay"}
              onChange={() => setPaymentMode("razorpay")}
            />
            <span>
              <span className="font-medium text-brand-ink">Pay online now</span>
              <span className="mt-0.5 block text-xs text-brand-muted">UPI, cards, netbanking via Razorpay</span>
            </span>
          </label>
          {!isDigitalOnly ? (
          <label
            className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition-colors ${
              paymentMode === "cod"
                ? "border-brand-forest bg-brand-cream/60 ring-1 ring-brand-forest"
                : "border-brand-cream-dark hover:border-brand-forest/40"
            }`}
          >
            <input
              type="radio"
              name="paymentMode"
              className="mt-1 accent-[#1c352a]"
              checked={paymentMode === "cod"}
              onChange={() => setPaymentMode("cod")}
            />
            <span>
              <span className="font-medium text-brand-ink">Cash on delivery (COD)</span>
              <span className="mt-0.5 block text-xs text-brand-muted">Pay when the courier delivers your order</span>
            </span>
          </label>
          ) : null}
          {venueAllowed ? (
            <label
              className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition-colors ${
                paymentMode === "venue"
                  ? "border-brand-forest bg-brand-cream/60 ring-1 ring-brand-forest"
                  : "border-brand-cream-dark hover:border-brand-forest/40"
              }`}
            >
              <input
                type="radio"
                name="paymentMode"
                className="mt-1 accent-[#1c352a]"
                checked={paymentMode === "venue"}
                onChange={() => setPaymentMode("venue")}
              />
              <span>
                <span className="font-medium text-brand-ink">Pay at the venue</span>
                <span className="mt-0.5 block text-xs text-brand-muted">
                  {isIndia && venueTotalInPaise
                    ? `Book now and pay ${formatMoney(venueTotalInPaise)} by cash or UPI when you arrive`
                    : "Book now and pay by cash or UPI when you arrive"}
                </span>
              </span>
            </label>
          ) : null}
        </fieldset>
      ) : (
        <fieldset className="mt-4 space-y-2">
          <legend>
            <span className="block text-xs font-semibold uppercase tracking-[0.18em] text-brand-gold">Payment</span>
            <span className="mt-1 block font-serif text-lg font-semibold text-brand-ink">Payment method</span>
          </legend>
          <label
            className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition-colors ${
              paymentMode === "stripe"
                ? "border-brand-forest bg-brand-cream/60 ring-1 ring-brand-forest"
                : "border-brand-cream-dark hover:border-brand-forest/40"
            }`}
          >
            <input
              type="radio"
              name="paymentMode"
              className="mt-1 accent-[#1c352a]"
              checked={paymentMode === "stripe"}
              onChange={() => setPaymentMode("stripe")}
            />
            <span>
              <span className="font-medium text-brand-ink">Card (Stripe)</span>
              <span className="mt-0.5 block text-xs text-brand-muted">Visa, Mastercard, Amex — secure checkout</span>
            </span>
          </label>
          <label
            className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition-colors ${
              paymentMode === "paypal"
                ? "border-brand-forest bg-brand-cream/60 ring-1 ring-brand-forest"
                : "border-brand-cream-dark hover:border-brand-forest/40"
            }`}
          >
            <input
              type="radio"
              name="paymentMode"
              className="mt-1 accent-[#1c352a]"
              checked={paymentMode === "paypal"}
              onChange={() => setPaymentMode("paypal")}
            />
            <span>
              <span className="font-medium text-brand-ink">PayPal</span>
              <span className="mt-0.5 block text-xs text-brand-muted">Pay with your PayPal balance or linked card</span>
            </span>
          </label>
          {venueAllowed ? (
            <label
              className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition-colors ${
                paymentMode === "venue"
                  ? "border-brand-forest bg-brand-cream/60 ring-1 ring-brand-forest"
                  : "border-brand-cream-dark hover:border-brand-forest/40"
              }`}
            >
              <input
                type="radio"
                name="paymentMode"
                className="mt-1 accent-[#1c352a]"
                checked={paymentMode === "venue"}
                onChange={() => setPaymentMode("venue")}
              />
              <span>
                <span className="font-medium text-brand-ink">Pay at the venue</span>
                <span className="mt-0.5 block text-xs text-brand-muted">
                  {isIndia && venueTotalInPaise
                    ? `Book now and pay ${formatMoney(venueTotalInPaise)} by cash or UPI when you arrive`
                    : "Book now and pay by cash or UPI when you arrive"}
                </span>
              </span>
            </label>
          ) : null}
        </fieldset>
      )}

      {pricingMessage ? (
        <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm leading-snug text-amber-950" role="status">
          {pricingMessage}
        </div>
      ) : null}

      {err ? (
        <div className="mt-4 rounded-xl border border-red-100 bg-red-50/80 p-3 text-sm text-red-800" role="alert">
          {err}
        </div>
      ) : null}

      {processing ? <PaymentConfirmOverlay open mode={paymentMode} /> : null}

      <button
        type="button"
        disabled={
          busy ||
          processing ||
          Boolean(pricingMessage) ||
          (paymentMode === "razorpay" && !rzpReady && !busy)
        }
        onClick={() => void onSubmit()}
        className="mt-6 flex min-h-[52px] w-full items-center justify-center rounded-full bg-brand-forest py-3.5 text-base font-semibold tracking-wide text-brand-cream shadow-card transition-colors hover:bg-brand-night disabled:cursor-not-allowed disabled:bg-stone-300 disabled:text-stone-600"
      >
          {busy || processing
          ? paymentMode === "venue"
            ? "Booking…"
            : paymentMode === "cod"
              ? "Placing order…"
              : "Confirming payment…"
          : paymentMode === "venue"
            ? "Confirm booking"
            : paymentMode === "cod"
            ? "Place order (COD)"
            : paymentMode === "stripe"
              ? "Continue to Stripe"
              : paymentMode === "paypal"
                ? "Continue to PayPal"
                : !rzpReady
                  ? "Loading payment…"
                  : "Pay now"}
      </button>
    </div>
  );
}
