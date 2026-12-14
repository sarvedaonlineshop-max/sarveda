import { describe, expect, it } from "vitest";

import { deskOnlyRequestAllowed, isDeskOnlyAdminEmail } from "../../src/modules/auth/desk-only-access";

describe("desk-only admin", () => {
  it("recognises Karthik", () => {
    expect(isDeskOnlyAdminEmail("Karthik@sarveda.com")).toBe(true);
    expect(isDeskOnlyAdminEmail("sowmya@sarveda.com")).toBe(false);
  });

  it("allows the tasks handoff and profile preferences", () => {
    expect(deskOnlyRequestAllowed("POST", "/api/complaints/auth/from-admin")).toBe(true);
    expect(deskOnlyRequestAllowed("GET", "/api/admin/notification-preferences")).toBe(true);
    expect(deskOnlyRequestAllowed("PATCH", "/api/admin/notification-preferences")).toBe(true);
  });

  it("blocks chats, quotations, all tasks, and the rest of the admin", () => {
    expect(deskOnlyRequestAllowed("GET", "/api/admin/enquiries?page=1")).toBe(false);
    expect(deskOnlyRequestAllowed("GET", "/api/admin/crm/sales-quotes/approvals")).toBe(false);
    expect(deskOnlyRequestAllowed("GET", "/api/complaints/all")).toBe(false);
    expect(deskOnlyRequestAllowed("GET", "/api/admin/orders")).toBe(false);
    expect(deskOnlyRequestAllowed("GET", "/api/admin/products")).toBe(false);
    expect(deskOnlyRequestAllowed("GET", "/api/complaints/admin/whitelist")).toBe(false);
    expect(deskOnlyRequestAllowed("GET", "/api/admin/dashboard")).toBe(false);
  });
});
