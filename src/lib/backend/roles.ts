import { useGuestAuth } from "@/lib/auth-context";
import { independentApiEnabled } from "@/lib/api/config";
import { fetchApiMe } from "@/lib/api/contracts-core";

export interface StaffRole {
  loading: boolean;
  isAdmin: boolean;
  isStaff: boolean;
  userId: string | null;
}

/**
 * Roles are a UI hint only; the backend enforces them on every request.
 * They arrive with the independent session identity (/api/me, read
 * server-side on every request). With the cutover flag off there is no
 * identity system, so nobody is staff.
 */
export function useStaffRole(): StaffRole {
  const { user, roles: identityRoles, loading } = useGuestAuth();
  const roles: string[] = independentApiEnabled() ? identityRoles : [];
  const isAdmin = roles.includes("admin");
  return {
    loading,
    isAdmin,
    isStaff: isAdmin || roles.includes("staff"),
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
