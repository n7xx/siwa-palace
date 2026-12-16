import { useQuery } from "@tanstack/react-query";
import { isSupabaseConfigured, loadLegacySupabase } from "./supabase-config";
import { useGuestAuth } from "@/lib/auth-context";
import { independentApiEnabled } from "@/lib/api/config";
import { fetchApiMe } from "@/lib/api/contracts";

export interface StaffRole {
  loading: boolean;
  isAdmin: boolean;
  isStaff: boolean;
  userId: string | null;
}

/**
 * Roles are a UI hint only; the backend enforces them on every request.
 * Independent API mode: roles arrive with the session identity (/api/me,
 * fresh user_roles read server-side). Legacy mode: read user_roles under
 * RLS with the caller's own session.
 */
export function useStaffRole(): StaffRole {
  const { user, roles: identityRoles, loading } = useGuestAuth();
  const apiMode = independentApiEnabled();
  const q = useQuery({
    queryKey: ["staff-role", user?.id ?? "anon"],
    enabled: !!user && !apiMode && isSupabaseConfigured,
    staleTime: 60_000,
    queryFn: async () => {
      const supabase = await loadLegacySupabase();
      const { data, error } = await supabase
        .from("user_roles")
        .select("role")
        .eq("user_id", user!.id);
      if (error) throw error;
      return data.map((r) => r.role);
    },
  });
  const roles: string[] = apiMode ? identityRoles : (q.data ?? []);
  const isAdmin = roles.includes("admin");
  return {
    loading: loading || (!apiMode && !!user && q.isLoading),
    isAdmin,
    isStaff: isAdmin || roles.includes("staff"),
    userId: user?.id ?? null,
  };
}

/** One-off role lookup right after sign-in, before the cached hook has refreshed. */
export async function fetchIsStaff(userId: string): Promise<boolean> {
  if (independentApiEnabled()) {
    try {
      const me = await fetchApiMe();
      return !!me && me.user.id === userId && me.roles.length > 0;
    } catch {
      return false;
    }
  }
  if (!isSupabaseConfigured) return false;
  const supabase = await loadLegacySupabase();
  const { data, error } = await supabase.from("user_roles").select("role").eq("user_id", userId);
  if (error) return false;
  return data.some((r) => r.role === "admin" || r.role === "staff");
}
