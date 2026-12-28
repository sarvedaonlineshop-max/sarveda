/**
 * Limited admin menus. Keep in step with frontend/lib/staff-menu-access.ts.
 * Accounts, Partha, Arjun, and Deepak are not listed: they keep the access they already have.
 */

export type StaffMenuKind = "catalog" | "orders-desk" | "ads" | "store-without-insights";

const CATALOG = ["prakash@sarveda.com", "riya@sarveda.com"] as const;
const ORDERS_DESK = ["santhosh@sarveda.com", "varun@sarveda.com", "amit@sarveda.com"] as const;
const DASHBOARD_ORDERS_DESK = ["varun@sarveda.com", "amit@sarveda.com"] as const;
const ADS = ["astha@sarveda.com", "rahul@sarveda.com"] as const;
const STORE_WITHOUT_INSIGHTS = ["shiva@sarveda.com"] as const;

function norm(email: string | null | undefined): string {
  return (email ?? "").trim().toLowerCase();
}

export function staffMenuKind(email: string | null | undefined): StaffMenuKind | null {
  const value = norm(email);
  if ((CATALOG as readonly string[]).includes(value)) return "catalog";
  if ((ORDERS_DESK as readonly string[]).includes(value)) return "orders-desk";
  if ((ADS as readonly string[]).includes(value)) return "ads";
  if ((STORE_WITHOUT_INSIGHTS as readonly string[]).includes(value)) return "store-without-insights";
  return null;
}

export function isAdsReportAdmin(email: string | null | undefined): boolean {
  return staffMenuKind(email) === "ads";
}

/** Varun and Amit keep the order desk and also open the store dashboard. Santhosh does not. */
export function staffSeesDashboard(email: string | null | undefined): boolean {
  return (DASHBOARD_ORDERS_DESK as readonly string[]).includes(norm(email));
}

/** Varun can manage events. Other limited menus stay without Events. */
export function staffSeesEvents(email: string | null | undefined): boolean {
  return norm(email) === "varun@sarveda.com";
}

/** Varun can open course and event registrations. */
export function staffSeesEnrollments(email: string | null | undefined): boolean {
  return norm(email) === "varun@sarveda.com";
}

export function staffMenuHome(email: string | null | undefined): string | null {
  switch (staffMenuKind(email)) {
    case "catalog":
      return "/admin/tasks";
    case "orders-desk":
      return "/admin/chats";
    case "ads":
      return "/admin/reports";
    case "store-without-insights":
      return "/admin/orders";
    default:
      return null;
  }
}

function pathOnly(raw: string): string {
  return (raw.split("?")[0] ?? "").replace(/\/+$/, "") || "/";
}

function queryType(raw: string): string | null {
  const q = raw.split("?")[1] ?? "";
  return new URLSearchParams(q).get("type");
}

function under(path: string, prefix: string): boolean {
  return path === prefix || path.startsWith(`${prefix}/`);
}

/** Page gate for the admin shell. Search is the query string, with or without "?". */
export function staffAllowsPage(email: string | null | undefined, pathname: string, search = ""): boolean {
  const kind = staffMenuKind(email);
  if (!kind) return true;
  const path = pathOnly(pathname);
  const type = queryType(search.startsWith("?") ? search : `?${search}`);

  if (kind === "store-without-insights") {
    if (path === "/admin") return false;
    if (under(path, "/admin/analytics")) return false;
    if (under(path, "/admin/reports")) return false;
    return true;
  }

  if (kind === "ads") {
    return under(path, "/admin/tasks") || under(path, "/admin/profile") || under(path, "/admin/reports");
  }

  const courses =
    under(path, "/admin/content/courses") ||
    under(path, "/admin/courses") ||
    (path === "/admin/content" && type === "courses");
  const mentors =
    under(path, "/admin/mentors") ||
    under(path, "/admin/content/mentors") ||
    (path === "/admin/content" && type === "mentors");
  const events =
    staffSeesEvents(email) &&
    (under(path, "/admin/content/events") || (path === "/admin/content" && type === "events"));
  const enrollments = staffSeesEnrollments(email) && under(path, "/admin/enrollments");
  const products = under(path, "/admin/products");
  const tasks = under(path, "/admin/tasks");
  const profile = under(path, "/admin/profile");

  if (kind === "catalog") return courses || mentors || products || tasks || profile;
  const dashboard = staffSeesDashboard(email) && path === "/admin";
  return (
    dashboard ||
    courses ||
    mentors ||
    events ||
    enrollments ||
    products ||
    tasks ||
    profile ||
    under(path, "/admin/chats") ||
    under(path, "/admin/orders") ||
    under(path, "/admin/inventory")
  );
}

function profileCall(method: string, path: string): boolean {
  return (
    path === "/api/admin/notification-preferences" && (method === "GET" || method === "PATCH")
  );
}

/** Opens the embedded Tasks app from the admin cookie. Every limited menu includes Tasks. */
function tasksSessionCall(method: string, path: string): boolean {
  return method === "POST" && path === "/api/complaints/auth/from-admin";
}

function dashboardCall(email: string | null | undefined, method: string, path: string): boolean {
  if (!staffSeesDashboard(email) || method !== "GET") return false;
  return (
    path === "/api/admin/dashboard" ||
    path === "/api/admin/dashboard/shopper-funnel" ||
    path === "/api/admin/visitors/today" ||
    path === "/api/admin/visitors/today/detail"
  );
}

function productApi(method: string, path: string): boolean {
  if (under(path, "/api/admin/products")) return true;
  if (method === "POST" && path === "/api/admin/media/upload") return true;
  if (method === "POST" && path === "/api/admin/products/seo-suggest") return true;
  if (method === "GET" && (path === "/api/admin/pickup-locations" || under(path, "/api/admin/pickup-locations"))) {
    return path === "/api/admin/pickup-locations";
  }
  return false;
}

function courseApi(method: string, path: string): boolean {
  if (under(path, "/api/admin/content/courses")) return true;
  if (method === "POST" && path === "/api/admin/courses/seo-suggest") return true;
  if (method === "POST" && path === "/api/admin/media/upload") return true;
  return false;
}

/** Anyone with course access can list, add, and edit mentors. */
function mentorApi(method: string, path: string): boolean {
  if (under(path, "/api/admin/content/mentors")) return true;
  if (method === "POST" && path === "/api/admin/mentors/seo-suggest") return true;
  return false;
}

function eventApi(email: string | null | undefined, method: string, path: string): boolean {
  if (!staffSeesEvents(email)) return false;
  if (under(path, "/api/admin/content/events")) return true;
  return method === "POST" && path === "/api/admin/media/upload";
}

function enrollmentApi(email: string | null | undefined, method: string, path: string): boolean {
  if (!staffSeesEnrollments(email)) return false;
  if (method === "POST") return /^\/api\/admin\/enrollments\/[0-9a-f-]{36}\/mark-paid$/i.test(path);
  if (method !== "GET") return false;
  return path === "/api/admin/enrollments" || path === "/api/admin/enrollments/courses";
}

/** API gate. Unlisted staff are allowed through. */
export function staffAdminRequestAllowed(email: string | null | undefined, method: string, rawPath: string): boolean {
  const kind = staffMenuKind(email);
  if (!kind) return true;
  const path = pathOnly(rawPath);
  const verb = method.toUpperCase();
  if (profileCall(verb, path)) return true;
  if (tasksSessionCall(verb, path)) return true;
  if (verb === "GET" && path === "/api/admin/notifications") return true;
  if (dashboardCall(email, verb, path)) return true;

  if (kind === "store-without-insights") {
    if (under(path, "/api/admin/dashboard")) return false;
    if (under(path, "/api/admin/analytics")) return false;
    if (under(path, "/api/admin/reports")) return false;
    if (under(path, "/api/admin/visitors")) return false;
    return true;
  }

  if (kind === "ads") {
    if (verb === "GET" && path === "/api/admin/reports/export") {
      return queryType(rawPath) === "attribution";
    }
    return false;
  }

  if (
    productApi(verb, path) ||
    courseApi(verb, path) ||
    mentorApi(verb, path) ||
    eventApi(email, verb, path) ||
    enrollmentApi(email, verb, path)
  ) {
    return true;
  }
  if (kind === "orders-desk") {
    if (under(path, "/api/admin/orders")) return true;
    if (under(path, "/api/admin/inventory")) return true;
    if (under(path, "/api/admin/enquiries")) return true;
    if (under(path, "/api/admin/crm/chat-pipeline")) return true;
    if (under(path, "/api/admin/crm/sales-quotes")) return true;
    if (verb === "GET" && path === "/api/admin/crm/assignees") return true;
  }
  return false;
}
