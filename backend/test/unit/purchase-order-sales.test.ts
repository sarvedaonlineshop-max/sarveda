import { describe, expect, it } from "vitest";

import {
  purchaseSuggestion,
  signPurchaseOrderSales,
  verifyPurchaseOrderSales
} from "../../src/modules/purchases/purchase-order-sales.logic";

describe("purchase order sales link", () => {
  it("accepts a signature for the same order and rejects a different one", () => {
    const previous = process.env.JWT_SECRET;
    process.env.JWT_SECRET = "test-secret-that-is-long-enough";
    const exp = Math.floor(Date.now() / 1000) + 3600;
    const sig = signPurchaseOrderSales("11111111-1111-1111-1111-111111111111", exp);
    expect(verifyPurchaseOrderSales("11111111-1111-1111-1111-111111111111", String(exp), sig)).toBe(true);
    expect(verifyPurchaseOrderSales("22222222-2222-2222-2222-222222222222", String(exp), sig)).toBe(false);
    expect(verifyPurchaseOrderSales("11111111-1111-1111-1111-111111111111", "1", sig)).toBe(false);
    if (previous === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previous;
  });
});

describe("purchaseSuggestion", () => {
  it("says to place the order when sales hold and stock is under a month", () => {
    const result = purchaseSuggestion({
      linked: true,
      unitsInRange: 30,
      recentUnits: 12,
      priorUnits: 10,
      available: 4,
      rangeDays: 90
    });
    expect(result.suggestion).toBe("order");
  });

  it("says to wait when nothing sold", () => {
    const result = purchaseSuggestion({
      linked: true,
      unitsInRange: 0,
      recentUnits: 0,
      priorUnits: 0,
      available: 20,
      rangeDays: 90
    });
    expect(result.suggestion).toBe("wait");
  });

  it("says to wait when stock covers three months", () => {
    const result = purchaseSuggestion({
      linked: true,
      unitsInRange: 9,
      recentUnits: 3,
      priorUnits: 3,
      available: 40,
      rangeDays: 90
    });
    expect(result.suggestion).toBe("wait");
  });
});
