/** Store admins who may use only Tasks and Profile. */
export const DESK_ONLY_ADMIN_EMAILS = ["karthik@sarveda.com"] as const;

export function isDeskOnlyAdminEmail(email: string | null | undefined): boolean {
  const normalized = (email ?? "").trim().toLowerCase();
  return (DESK_ONLY_ADMIN_EMAILS as readonly string[]).includes(normalized);
}

/**
 * Tasks opens through the admin handoff. Profile saves notification preferences.
 * The team-wide task list stays closed.
 */
export function deskOnlyRequestAllowed(method: string, rawPath: string): boolean {
  const path = (rawPath.split("?")[0] ?? "").replace(/\/+$/, "") || "/";
  if (method === "POST" && path === "/api/complaints/auth/from-admin") return true;
  if (
    (method === "GET" || method === "PATCH") &&
    path === "/api/admin/notification-preferences"
  ) {
    return true;
  }
  return false;
}
