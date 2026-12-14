/** Keep in sync with backend/src/modules/auth/desk-only-access.ts */
const DESK_ONLY_ADMIN_EMAILS = ["karthik@sarveda.com"] as const;

export function isDeskOnlyAdmin(email: string | null | undefined): boolean {
  const normalized = (email ?? "").trim().toLowerCase();
  return DESK_ONLY_ADMIN_EMAILS.some((allowed) => allowed === normalized);
}

export function deskOnlyAdminHome(): string {
  return "/admin/tasks";
}

export function isDeskOnlyAdminPath(pathname: string): boolean {
  return (
    pathname === "/admin/tasks" ||
    pathname.startsWith("/admin/tasks/") ||
    pathname === "/admin/profile" ||
    pathname.startsWith("/admin/profile/")
  );
}
