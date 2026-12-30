import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { store, order } = vi.hoisted(() => ({
  store: new Set<string>(),
  order: {
    id: "o1", orderNumber: "SRV-1", email: "a@example.com", phone: "+919000000001", currency: "INR",
    grandTotalInPaise: 50_000, items: [], shipments: [], payments: [],
    addresses: [{ fullName: "Asha Rao", phone: "+919000000001" }]
  }
}));

vi.mock("../../src/config/redisConnection", () => ({
  getRedisConnection: () => ({
    set: async (key: string) => {
      if (store.has(key)) return null;
      store.add(key);
      return "OK";
    }
  })
}));
vi.mock("../../src/config/db", () => ({ prisma: { order: { findFirst: async () => order } } }));
vi.mock("../../src/modules/notifications/email", () => ({
  resolveAuthoritativeRefundAmountInPaise: async (_id: string, opts: { refundAmountInPaise: number }) =>
    opts.refundAmountInPaise
}));

import { sendOrderWhatsApp } from "../../src/modules/notifications/whatsapp";

const send = vi.fn(async () => new Response(JSON.stringify({ response: { whatsapp: { messages: [{ sid: "s" }] } } })));

beforeEach(() => {
  store.clear();
  send.mockClear();
  vi.stubGlobal("fetch", send);
  for (const k of ["ACCOUNT_SID", "API_KEY", "API_TOKEN", "WHATSAPP_FROM"]) vi.stubEnv(`EXOTEL_${k}`, "test");
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("refund WhatsApp messages", () => {
  it("does not repeat when the gateway webhook follows an admin refund", async () => {
    await sendOrderWhatsApp("o1", "refund_initiated", { refundId: "r1", refundAmountInPaise: 50_000 });
    await sendOrderWhatsApp("o1", "refund_initiated", { refundAmountInPaise: 50_000 });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("still sends one message for each separate refund", async () => {
    await sendOrderWhatsApp("o1", "refund_initiated", { refundId: "r1", refundAmountInPaise: 20_000 });
    await sendOrderWhatsApp("o1", "refund_initiated", { refundId: "r2", refundAmountInPaise: 20_000 });
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("sends for a refund made directly at the gateway", async () => {
    await sendOrderWhatsApp("o1", "refund_initiated", { refundAmountInPaise: 50_000 });
    expect(send).toHaveBeenCalledTimes(1);
  });
});
