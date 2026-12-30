import type { Prisma } from "@prisma/client";

import { sendPushToAdmins } from "../../config/firebase";
import { prisma } from "../../config/db";
import { logger } from "../../config/logger";
import { resolveSupportContactEmail } from "../../utils/customerContact";
import { notifyOrderEmail, sendMail } from "../notifications/email";
import { cancelUnpaidOrderWithRelease } from "../orders/orders.service";

import { recordGatewayPaymentAttemptFailed } from "./payment-capture.service";

/** Tells staff by push and email. Never throws: an alert must not break a payment update. */
async function alertStaff(title: string, message: string, orderId: string): Promise<void> {
  const results = await Promise.allSettled([
    sendPushToAdmins(title, message, { type: "order", orderId }),
    sendMail(resolveSupportContactEmail(), title, `<p>${message}</p>`, message)
  ]);
  for (const r of results) {
    if (r.status === "rejected") {
      logger.error("paypal_staff_alert_failed", {
        orderId,
        error: r.reason instanceof Error ? r.reason.message : String(r.reason)
      });
    }
  }
}

/**
 * PayPal accepted the payment but the money has not cleared (eCheck, review, …).
 * The order stays PENDING_PAYMENT, marked AUTHORIZED so the 15 minute timeout, the
 * payment reminder and the retry page all leave it alone until PayPal decides.
 */
export async function holdPayPalPayment(
  paymentId: string,
  captureId: string | undefined,
  reason: string | undefined
): Promise<boolean> {
  const held = await prisma.$transaction(async (tx) => {
    const payment = await tx.payment.findFirst({
      where: { id: paymentId, provider: "PAYPAL" },
      include: { order: true }
    });
    if (!payment) return null;
    if (payment.status === "AUTHORIZED") return { payment, isNew: false, applied: true };
    const claimed = await tx.order.updateMany({
      where: { id: payment.orderId, status: "PENDING_PAYMENT" },
      data: { paymentStatus: "AUTHORIZED" }
    });
    if (claimed.count === 0) return { payment, isNew: true, applied: false };
    const prev = (payment.rawPayload as Record<string, unknown> | null) ?? {};
    await tx.payment.update({
      where: { id: payment.id },
      data: {
        status: "AUTHORIZED",
        providerPaymentId: captureId ?? payment.providerPaymentId,
        rawPayload: {
          ...prev,
          paypalPendingAt: new Date().toISOString(),
          paypalPendingReason: reason ?? null
        } as Prisma.InputJsonValue
      }
    });
    await tx.orderStatusHistory.create({
      data: {
        orderId: payment.orderId,
        fromStatus: "PENDING_PAYMENT",
        toStatus: "PENDING_PAYMENT",
        reason: `PayPal payment not cleared yet${reason ? ` (${reason})` : ""} — do not ship`
      }
    });
    return { payment, isNew: true, applied: true };
  });
  if (!held) return false;

  const { orderNumber } = held.payment.order;
  if (held.isNew) {
    logger.warn("paypal_payment_held", { orderId: held.payment.orderId, reason, applied: held.applied });
    await alertStaff(
      `PayPal payment not cleared: ${orderNumber}`,
      held.applied
        ? `PayPal accepted the payment for ${orderNumber} but the money has not cleared. Do not ship it. The order will be marked paid when PayPal confirms.`
        : `PayPal has a pending payment for ${orderNumber}, but that order is no longer awaiting payment. Please check it in PayPal.`,
      held.payment.orderId
    );
  }
  return held.applied;
}

/** PayPal refused the money. Unpaid orders are cancelled; paid ones are flagged for staff. */
export async function handlePayPalDenied(paymentId: string, eventType: string): Promise<void> {
  const payment = await prisma.payment.findFirst({
    where: { id: paymentId, provider: "PAYPAL" },
    include: { order: true }
  });
  if (!payment) return;
  const { order } = payment;

  if (order.status === "PENDING_PAYMENT") {
    const wasHeld = payment.status === "AUTHORIZED";
    await recordGatewayPaymentAttemptFailed({
      paymentId: payment.id,
      extras: { source: "paypal_capture_denied", eventType }
    });
    if (!wasHeld) return;
    const cancelled = await cancelUnpaidOrderWithRelease(
      order.id,
      "PayPal declined the payment",
      undefined,
      { includeHeldPayPal: true }
    );
    if (cancelled) notifyOrderEmail(order.id, "payment_failed");
    await alertStaff(
      `PayPal payment declined: ${order.orderNumber}`,
      `PayPal declined the payment for ${order.orderNumber}. The order has been cancelled and its stock released.`,
      order.id
    );
    return;
  }

  // Another payment, or an already closed order: nothing was paid by this one.
  if (payment.status !== "CAPTURED") return;

  const prev = (payment.rawPayload as Record<string, unknown> | null) ?? {};
  if (prev.paypalDeniedAt) return;
  await prisma.$transaction([
    prisma.payment.update({
      where: { id: payment.id },
      data: {
        rawPayload: { ...prev, paypalDeniedAt: new Date().toISOString() } as Prisma.InputJsonValue
      }
    }),
    prisma.orderStatusHistory.create({
      data: {
        orderId: order.id,
        fromStatus: order.status,
        toStatus: order.status,
        reason: "PayPal declined this payment after the order was marked paid — check before shipping"
      }
    })
  ]);
  logger.error("paypal_denied_after_paid", { orderId: order.id, orderStatus: order.status });
  await alertStaff(
    `Action needed: PayPal declined ${order.orderNumber}`,
    `PayPal declined the payment for ${order.orderNumber} after it was marked paid (now ${order.status}). Do not ship it until the customer pays. The order has not been changed.`,
    order.id
  );
}
