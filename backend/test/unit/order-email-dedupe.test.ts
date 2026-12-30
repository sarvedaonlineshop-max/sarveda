import { Job, type Queue } from "bullmq";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { store, enqueued, enqueue } = vi.hoisted(() => ({
  store: new Map<string, string>(),
  enqueued: [] as string[],
  enqueue: { fail: false }
}));

vi.mock("../../src/config/redisConnection", () => ({
  getRedisConnection: () => ({
    set: async (key: string, value: string, _ex: string, _ttl: number, nx?: string) => {
      if (nx === "NX" && store.has(key)) return null;
      store.set(key, value);
      return "OK";
    },
    del: async (key: string) => Number(store.delete(key))
  })
}));
vi.mock("../../src/jobs/emailQueue", () => ({
  enqueueEmail: async (_job: unknown, jobId: string) => {
    if (enqueue.fail) throw new Error("queue down");
    enqueued.push(jobId);
  }
}));
vi.mock("../../src/modules/notifications/whatsapp", () => ({ notifyOrderWhatsApp: () => {} }));

import { notifyOrderEmail, orderEmailJobId } from "../../src/modules/notifications/email";

const ORDER = "390b41d4-8e28-4649-8fef-9b951a443a23";
const flush = () => new Promise((resolve) => setTimeout(resolve, 20));

/** Runs BullMQ's own validation of custom job ids. */
function bullmqAccepts(jobId: string): void {
  const queue = { opts: {}, toKey: () => "", qualifiedName: "q", keys: {} } as unknown as Queue;
  const job = new Job(queue as never, "order_email", {}, { jobId });
  (job as unknown as { validateOptions(data: unknown): void }).validateOptions({ data: "{}" });
}

beforeEach(() => {
  store.clear();
  enqueued.length = 0;
  enqueue.fail = false;
});

describe("order email job ids", () => {
  it("rejects the old four-part format, so this check is meaningful", () => {
    expect(() => bullmqAccepts(`order-email:${ORDER}:order_shipped:AWB1`)).toThrow(/cannot contain :/);
  });

  it("are accepted by BullMQ for every kind of notice", () => {
    for (const id of [
      orderEmailJobId(ORDER, "order_confirmed"),
      orderEmailJobId(ORDER, "order_shipped"),
      orderEmailJobId(ORDER, "order_shipped", { awb: "12:34" }),
      orderEmailJobId(ORDER, "refund_initiated", { refundId: "r1", refundAmountInPaise: 500 }),
      orderEmailJobId(ORDER, "refund_initiated", { refundAmountInPaise: 500 })
    ]) {
      expect(() => bullmqAccepts(id)).not.toThrow();
    }
  });
});

describe("order email dedupe", () => {
  it("sends one shipped email per parcel, however late the carrier update is", async () => {
    notifyOrderEmail(ORDER, "order_shipped", { awb: "AWB1" });
    await flush();
    notifyOrderEmail(ORDER, "order_shipped", { awb: "AWB1" });
    notifyOrderEmail(ORDER, "order_shipped", { awb: "AWB2" });
    await flush();
    expect(enqueued).toHaveLength(2);
  });

  it("does not repeat a refund email when the webhook follows the admin refund", async () => {
    notifyOrderEmail(ORDER, "refund_initiated", { refundId: "r1", refundAmountInPaise: 500 });
    await flush();
    notifyOrderEmail(ORDER, "refund_initiated", { refundAmountInPaise: 500 });
    await flush();
    notifyOrderEmail(ORDER, "refund_initiated", { refundId: "r2", refundAmountInPaise: 500 });
    await flush();
    expect(enqueued).toHaveLength(2);
  });

  it("can be retried after the queue fails", async () => {
    enqueue.fail = true;
    notifyOrderEmail(ORDER, "order_shipped", { awb: "AWB1" });
    await flush();
    enqueue.fail = false;
    notifyOrderEmail(ORDER, "order_shipped", { awb: "AWB1" });
    await flush();
    expect(enqueued).toHaveLength(1);
  });
});
