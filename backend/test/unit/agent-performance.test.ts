import { describe, expect, it } from "vitest";

import { commissionInPaise } from "../../src/modules/admin/agent-performance";

describe("commissionInPaise", () => {
  it("pays 2 percent of a successful order, rounded to the paise", () => {
    expect(commissionInPaise(10_000)).toBe(200);
    expect(commissionInPaise(100)).toBe(2);
    expect(commissionInPaise(1)).toBe(0);
    expect(commissionInPaise(0)).toBe(0);
  });
});
