import { useGuestAuth } from "@/lib/auth-context";
import { independentApiEnabled } from "@/lib/api/config";
import { fetchApiMe, type ApiRole } from "@/lib/api/contracts-core";

export interface StaffRole {
  loading: boolean;
  roles: ApiRole[];
  isAdmin: boolean;
  /** Write-capable team member (admin or staff). Viewer is not staff. */
  isStaff: boolean;
  /** Read-only dashboard role, with no write-capable role alongside it. */
  isViewer: boolean;
  /** Any team role: may open the dashboard and read operational data. */
  isDashboardUser: boolean;
  /** May mutate dashboard data (admin or staff, never viewer-only). */
  canWrite: boolean;
  userId: string | null;
}

/** Pure role derivation, shared by the hook and its tests. */
export function deriveStaffRole(roles: readonly ApiRole[]): Omit<StaffRole, "loading" | "userId"> {
  const isAdmin = roles.includes("admin");
  const canWrite = isAdmin || roles.includes("staff");
  return {
    roles: [...roles],
    isAdmin,
    isStaff: canWrite,
    isViewer: roles.includes("viewer") && !canWrite,
    isDashboardUser: roles.length > 0,
    canWrite,
  };
}

/**
 * Roles are a UI hint only; the backend enforces them on every request.
 * They arrive with the independent session identity (/api/me, read
 * server-side on every request). With the cutover flag off there is no
 * identity system, so nobody is staff.
 */
export function useStaffRole(): StaffRole {
  const { user, roles: identityRoles, loading } = useGuestAuth();
  const roles: ApiRole[] = independentApiEnabled() ? identityRoles : [];
  return {
    loading,
    ...deriveStaffRole(roles),
    userId: user?.id ?? null,
  };
}

/** One-off role lookup right after sign-in, before the cached hook has refreshed. */
export async function fetchIsStaff(userId: string): Promise<boolean> {
  if (!independentApiEnabled()) return false;
  try {
    const me = await fetchApiMe();
    return !!me && me.user.id === userId && me.roles.length > 0;
  } catch {
    return false;
  }
}
