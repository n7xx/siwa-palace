import type { ApiRole } from "@/lib/api/contracts-core";

/**
 * Dashboard page access by role. Viewer and staff share the operational
 * read surface; viewer differs only in that every write is refused.
 * Administration pages (rates, rooms, gallery, settings, emails,
 * integrations, audit) are admin-only: hidden from staff/viewer nav and
 * answered with a specific forbidden page on a direct link, never a
 * blank or silently empty screen. The backend enforces the same split
 * on every API request; this only decides what the UI presents.
 */
export const DASHBOARD_READ_PATHS = [
  "/admin",
  "/admin/reservations",
  "/admin/deposits",
  "/admin/inventory",
  "/admin/closures",
  "/admin/payments",
  "/admin/messages",
  "/admin/support",
  // Split surface (#58): staff/viewer see team profiles and staff edits
  // their own; invitations, roles and deletion stay admin-only inside
  // the page and on the backend, and the nav label says "Team profiles"
  // for non-admins instead of "Users & permissions".
  "/admin/users",
] as const;

export const ADMIN_ONLY_PATHS = [
  "/admin/rates",
  "/admin/gallery",
  "/admin/settings",
  "/admin/emails",
  "/admin/integrations",
  "/admin/audit",
] as const;

function normalize(pathname: string): string {
  return pathname.length > 1 && pathname.endsWith("/") ? pathname.slice(0, -1) : pathname;
}

export type AdminPageAccess = "allowed" | "forbidden" | "no-dashboard-role";

export function adminPageAccess(pathname: string, roles: readonly ApiRole[]): AdminPageAccess {
  if (roles.length === 0) return "no-dashboard-role";
  if (roles.includes("admin")) return "allowed";
  const path = normalize(pathname);
  if ((DASHBOARD_READ_PATHS as readonly string[]).includes(path)) return "allowed";
  if (
    (ADMIN_ONLY_PATHS as readonly string[]).some(
      (adminPath) => path === adminPath || path.startsWith(`${adminPath}/`),
    )
  )
    return "forbidden";
  // Default-deny every other dashboard subpath for staff/viewer. An
  // unknown or nested direct link must get the explicit forbidden page,
  // never a blank outlet that looks like an empty permitted screen.
  return path === "/admin" || path.startsWith("/admin/") ? "forbidden" : "allowed";
}

export function canSeeAdminNavItem(pathname: string, roles: readonly ApiRole[]): boolean {
  return adminPageAccess(pathname, roles) === "allowed";
}
