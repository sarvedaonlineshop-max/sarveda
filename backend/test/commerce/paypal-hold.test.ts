import { getCommerceMocks } from "./setup-mocks";
import type { Request, Response } from "express";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("nodemailer", () => {
  const createTransport = () => ({ sendMail: vi.fn().mockResolvedValue({}) });
  return { default: { createTransport }, createTransport };
});

import {
  cleanupTestOrder,
  cleanupTestProduct,
  createPendingStripeOrder,
  createTestProductWithInventory,
  getInventory,
  prisma,
  type TestProductBundle
} from "../helpers/commerce";
import { resumePendingCheckout } from "../../src/modules/checkout/checkout.service";
import { cancelUnpaidOrderWithRelease } from "../../src/modules/orders/orders.service";
import { capturePayPalOrder } from "../../src/modules/payments/paypal";
import { paypalWebhookHandler } from "../../src/modules/payments/paypal.webhook";

const mocks = getCommerceMocks();
let bundle: TestProductBundle;
let orderId: string;
let orderNumber: string;
let email: string;
let paymentId: string;
let ppOrder: string;
let ppCapture: string;
let captureStatus: string | undefined;
let lookupStatus: string | undefined;

const json = (body: unknown) => ({ ok: true, json: async () => body }) as unknown as globalThis.Response;
const orderBody = (status: string | undefined) => ({
  status: "COMPLETED",
  purchase_units: [{ payments: { captures: [{ id: ppCapture, status, status_details: { reason: "ECHECK" } }] } }]
});

async function webhook(event_type: string): Promise<void> {
  const res = { status: () => res, json: () => res } as unknown as Response;
  const event = { event_type, resource: { id: ppCapture, custom_id: paymentId } };
  await paypalWebhookHandler({ body: Buffer.from(JSON.stringify(event)), headers: {} } as unknown as Request, res);
}
const load = () =>
  prisma.order.findUniqueOrThrow({ where: { id: orderId }, include: { payments: true, statusHistory: true } });

beforeEach(async () => {
  vi.stubEnv("PAYPAL_CLIENT_ID", "test");
  vi.stubEnv("PAYPAL_CLIENT_SECRET", "test");
  vi.stubEnv("PAYPAL_WEBHOOK_ID", "");
  vi.stubGlobal("fetch", async (url: string) => {
    if (url.endsWith("/oauth2/token")) return json({ access_token: "t" });
    if (url.endsWith("/capture")) return json(orderBody(captureStatus));
    if (url.includes("/v2/checkout/orders/")) return json(orderBody(lookupStatus));
    throw new Error(`unexpected request ${url}`);
  });
  mocks.sendPushToAdmins.mockClear();
  mocks.notifyOrderEmail.mockClear();
  bundle = await createTestProductWithInventory({ onHand: 8, reserved: 0 });
  const made = await createPendingStripeOrder(bundle, { qty: 1, unitPriceInPaise: 2500 });
  ({ id: orderId, orderNumber, email } = made.order);
  paymentId = made.payment.id;
  ppOrder = `PP-${paymentId}`;
  ppCapture = `CAP-${paymentId}`;
  captureStatus = "PENDING";
  lookupStatus = undefined;
  await prisma.payment.update({ where: { id: paymentId }, data: { provider: "PAYPAL", providerOrderId: ppOrder } });
});
afterEach(async () => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  await cleanupTestOrder(orderId);
  await cleanupTestProduct(bundle);
});
afterAll(() => prisma.$disconnect());

describe("PayPal payments that have not cleared", () => {
  it("marks the order paid when the capture itself is completed", async () => {
    captureStatus = "COMPLETED";
    expect(await capturePayPalOrder(ppOrder)).toMatchObject({ captured: true });
    expect(await load()).toMatchObject({ status: "PAID", paymentStatus: "CAPTURED" });
  });

  it("looks the capture up when PayPal leaves its status out", async () => {
    captureStatus = undefined;
    lookupStatus = "COMPLETED";
    expect(await capturePayPalOrder(ppOrder)).toMatchObject({ captured: true });
  });

  it("holds a pending capture, keeps the stock and alerts staff once", async () => {
    expect(await capturePayPalOrder(ppOrder)).toMatchObject({ captured: false, pending: true });
    await capturePayPalOrder(ppOrder);
    const order = await load();
    expect(order).toMatchObject({ status: "PENDING_PAYMENT", paymentStatus: "AUTHORIZED" });
    expect(order.payments[0]).toMatchObject({ status: "AUTHORIZED", providerPaymentId: ppCapture });
    expect((await getInventory(bundle.variantId))?.reserved).toBe(1);
    expect(mocks.sendPushToAdmins).toHaveBeenCalledTimes(1);
  });

  it("is not cancelled by the timeout and cannot be paid twice, but staff can cancel it", async () => {
    await capturePayPalOrder(ppOrder);
    expect(await cancelUnpaidOrderWithRelease(orderId, "timeout")).toBe(false);
    await expect(resumePendingCheckout(orderNumber, email)).rejects.toMatchObject({ code: "PAYMENT_PENDING_REVIEW" });
    expect(await cancelUnpaidOrderWithRelease(orderId, "admin", undefined, { includeHeldPayPal: true })).toBe(true);
  });

  it("is marked paid when PayPal confirms", async () => {
    await capturePayPalOrder(ppOrder);
    await webhook("PAYMENT.CAPTURE.COMPLETED");
    const order = await load();
    expect(order.status).toBe("PAID");
    expect(order.payments[0]?.status).toBe("CAPTURED");
  });

  it("is cancelled with stock released when PayPal declines", async () => {
    await capturePayPalOrder(ppOrder);
    await webhook("PAYMENT.CAPTURE.DENIED");
    expect(await load()).toMatchObject({ status: "CANCELLED", paymentStatus: "FAILED" });
    expect((await getInventory(bundle.variantId))?.reserved).toBe(0);
    expect(mocks.notifyOrderEmail).toHaveBeenCalledWith(orderId, "payment_failed");
  });

  it("flags a paid order once, without changing it, when PayPal declines later", async () => {
    captureStatus = "COMPLETED";
    await capturePayPalOrder(ppOrder);
    mocks.sendPushToAdmins.mockClear();
    await webhook("PAYMENT.CAPTURE.DENIED");
    await webhook("PAYMENT.CAPTURE.DENIED");
    const order = await load();
    expect(order.status).toBe("PAID");
    expect(order.statusHistory.filter((h) => h.reason?.includes("declined"))).toHaveLength(1);
    expect(mocks.sendPushToAdmins.mock.calls.filter((c) => String(c[0]).startsWith("Action needed"))).toHaveLength(1);
  });

  it("does not mark an immediately declined capture as paid", async () => {
    captureStatus = "DECLINED";
    expect(await capturePayPalOrder(ppOrder)).toMatchObject({ captured: false });
    expect((await load()).status).toBe("PENDING_PAYMENT");
  });
});
