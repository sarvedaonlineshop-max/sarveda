import { describe, expect, it } from "vitest";

import {
  staffAdminRequestAllowed,
  staffAllowsPage,
  staffMenuHome
} from "../../src/modules/auth/staff-menu-access";

describe("staff menus", () => {
  it("leaves the existing admins on the full menu", () => {
    for (const email of ["accounts@sarveda.com", "partha@sarveda.com", "arjun@sarveda.com", "deepak@sarveda.com"]) {
      expect(staffMenuHome(email)).toBeNull();
      expect(staffAllowsPage(email, "/admin")).toBe(true);
      expect(staffAdminRequestAllowed(email, "GET", "/api/admin/dashboard")).toBe(true);
    }
  });

  it("gives Prakash and Riya tasks, products, courses, and profile", () => {
    expect(staffMenuHome("Riya@sarveda.com")).toBe("/admin/tasks");
    expect(staffAllowsPage("prakash@sarveda.com", "/admin/products")).toBe(true);
    expect(staffAllowsPage("riya@sarveda.com", "/admin/content", "?type=courses")).toBe(true);
    expect(staffAllowsPage("riya@sarveda.com", "/admin/orders")).toBe(false);
    expect(staffAdminRequestAllowed("prakash@sarveda.com", "GET", "/api/admin/products")).toBe(true);
    expect(staffAdminRequestAllowed("prakash@sarveda.com", "POST", "/api/complaints/auth/from-admin")).toBe(true);
    expect(staffAdminRequestAllowed("riya@sarveda.com", "GET", "/api/complaints/admin/whitelist")).toBe(false);
    expect(staffAdminRequestAllowed("riya@sarveda.com", "GET", "/api/admin/content/courses")).toBe(true);
    expect(staffAllowsPage("prakash@sarveda.com", "/admin/mentors")).toBe(true);
    expect(staffAllowsPage("prakash@sarveda.com", "/admin/content", "?type=mentors")).toBe(true);
    expect(staffAllowsPage("prakash@sarveda.com", "/admin/content/mentors/new")).toBe(true);
    expect(staffAdminRequestAllowed("prakash@sarveda.com", "GET", "/api/admin/content/mentors")).toBe(true);
    expect(staffAdminRequestAllowed("prakash@sarveda.com", "POST", "/api/admin/content/mentors")).toBe(true);
    expect(staffAdminRequestAllowed("prakash@sarveda.com", "PATCH", "/api/admin/content/mentors/mentor-1")).toBe(true);
    expect(staffAdminRequestAllowed("prakash@sarveda.com", "POST", "/api/admin/mentors/seo-suggest")).toBe(true);
    expect(staffAllowsPage("prakash@sarveda.com", "/admin/content", "?type=events")).toBe(false);
    expect(staffAdminRequestAllowed("riya@sarveda.com", "GET", "/api/admin/orders")).toBe(false);
  });

  it("gives Santhosh and Varun the order desk plus catalog", () => {
    expect(staffAllowsPage("santhosh@sarveda.com", "/admin/chats")).toBe(true);
    expect(staffAllowsPage("santhosh@sarveda.com", "/admin/content", "?type=courses")).toBe(true);
    expect(staffAdminRequestAllowed("santhosh@sarveda.com", "GET", "/api/admin/content/courses")).toBe(true);
    expect(staffAdminRequestAllowed("santhosh@sarveda.com", "GET", "/api/admin/content/mentors")).toBe(true);
    expect(staffAdminRequestAllowed("santhosh@sarveda.com", "POST", "/api/admin/content/mentors")).toBe(true);
    expect(staffAllowsPage("santhosh@sarveda.com", "/admin/content", "?type=mentors")).toBe(true);
    expect(staffAllowsPage("santhosh@sarveda.com", "/admin/content", "?type=events")).toBe(false);
    expect(staffAdminRequestAllowed("santhosh@sarveda.com", "GET", "/api/admin/content/events")).toBe(false);
    expect(staffAllowsPage("varun@sarveda.com", "/admin/content", "?type=events")).toBe(true);
    expect(staffAllowsPage("varun@sarveda.com", "/admin/content/events/new")).toBe(true);
    expect(staffAdminRequestAllowed("varun@sarveda.com", "GET", "/api/admin/content/events")).toBe(true);
    expect(staffAdminRequestAllowed("varun@sarveda.com", "POST", "/api/admin/content/events")).toBe(true);
    expect(staffAdminRequestAllowed("varun@sarveda.com", "PATCH", "/api/admin/content/events/event-1")).toBe(true);
    expect(staffAdminRequestAllowed("varun@sarveda.com", "POST", "/api/admin/media/upload")).toBe(true);
    expect(staffAllowsPage("varun@sarveda.com", "/admin/enrollments")).toBe(true);
    expect(staffAdminRequestAllowed("varun@sarveda.com", "GET", "/api/admin/enrollments")).toBe(true);
    expect(staffAdminRequestAllowed("varun@sarveda.com", "GET", "/api/admin/enrollments/courses")).toBe(true);
    expect(staffAllowsPage("santhosh@sarveda.com", "/admin/enrollments")).toBe(false);
    expect(staffAdminRequestAllowed("santhosh@sarveda.com", "GET", "/api/admin/enrollments")).toBe(false);
    expect(staffAllowsPage("amit@sarveda.com", "/admin/enrollments")).toBe(false);
    expect(staffAdminRequestAllowed("amit@sarveda.com", "POST", "/api/admin/media/upload")).toBe(true);
    expect(staffAllowsPage("amit@sarveda.com", "/admin/content", "?type=events")).toBe(false);
    expect(staffAdminRequestAllowed("amit@sarveda.com", "GET", "/api/admin/content/events")).toBe(false);
    expect(staffAllowsPage("varun@sarveda.com", "/admin/inventory")).toBe(true);
    expect(staffAllowsPage("varun@sarveda.com", "/admin")).toBe(true);
    expect(staffAllowsPage("amit@sarveda.com", "/admin")).toBe(true);
    expect(staffAllowsPage("amit@sarveda.com", "/admin/chats")).toBe(true);
    expect(staffAllowsPage("amit@sarveda.com", "/admin/orders")).toBe(true);
    expect(staffAllowsPage("santhosh@sarveda.com", "/admin")).toBe(false);
    expect(staffAllowsPage("varun@sarveda.com", "/admin/analytics")).toBe(false);
    expect(staffAllowsPage("amit@sarveda.com", "/admin/analytics")).toBe(false);
    expect(staffAllowsPage("amit@sarveda.com", "/admin/customers")).toBe(false);
    expect(staffAllowsPage("varun@sarveda.com", "/admin/reports")).toBe(false);
    expect(staffAdminRequestAllowed("varun@sarveda.com", "GET", "/api/admin/dashboard")).toBe(true);
    expect(staffAdminRequestAllowed("amit@sarveda.com", "GET", "/api/admin/dashboard")).toBe(true);
    expect(staffAdminRequestAllowed("amit@sarveda.com", "GET", "/api/admin/orders")).toBe(true);
    expect(staffAdminRequestAllowed("amit@sarveda.com", "GET", "/api/admin/customers")).toBe(false);
    expect(staffAdminRequestAllowed("varun@sarveda.com", "GET", "/api/admin/dashboard/shopper-funnel")).toBe(true);
    expect(staffAdminRequestAllowed("santhosh@sarveda.com", "GET", "/api/admin/dashboard")).toBe(false);
    expect(staffAdminRequestAllowed("santhosh@sarveda.com", "GET", "/api/admin/enquiries")).toBe(true);
    expect(staffAdminRequestAllowed("santhosh@sarveda.com", "GET", "/api/admin/crm/sales-quotes")).toBe(true);
    expect(staffAdminRequestAllowed("varun@sarveda.com", "GET", "/api/admin/customers")).toBe(false);
    expect(staffAdminRequestAllowed("prakash@sarveda.com", "GET", "/api/admin/crm/sales-quotes")).toBe(false);
  });

  it("hides Shiva's dashboard, reports, and analytics", () => {
    expect(staffAllowsPage("shiva@sarveda.com", "/admin")).toBe(false);
    expect(staffAllowsPage("shiva@sarveda.com", "/admin/analytics")).toBe(false);
    expect(staffAllowsPage("shiva@sarveda.com", "/admin/reports")).toBe(false);
    expect(staffAllowsPage("shiva@sarveda.com", "/admin/orders")).toBe(true);
    expect(staffAllowsPage("shiva@sarveda.com", "/admin/customers")).toBe(true);
    expect(staffAdminRequestAllowed("shiva@sarveda.com", "GET", "/api/admin/reports/export?type=sales")).toBe(false);
    expect(staffAdminRequestAllowed("shiva@sarveda.com", "GET", "/api/admin/orders")).toBe(true);
  });

  it("gives Astha and Rahul tasks, profile, and the ads report only", () => {
    expect(staffAllowsPage("astha@sarveda.com", "/admin/tasks")).toBe(true);
    expect(staffAllowsPage("rahul@sarveda.com", "/admin/orders")).toBe(false);
    expect(staffAdminRequestAllowed("astha@sarveda.com", "GET", "/api/admin/reports/export?type=attribution")).toBe(true);
    expect(staffAdminRequestAllowed("astha@sarveda.com", "POST", "/api/complaints/auth/from-admin")).toBe(true);
    expect(staffAdminRequestAllowed("santhosh@sarveda.com", "POST", "/api/complaints/auth/from-admin")).toBe(true);
    expect(staffAdminRequestAllowed("rahul@sarveda.com", "GET", "/api/admin/reports/export?type=sales")).toBe(false);
  });
});
