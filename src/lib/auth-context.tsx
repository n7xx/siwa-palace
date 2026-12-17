import { useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { stableContext } from "@/lib/stable-context";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate, useRouter } from "@tanstack/react-router";
import { isSupabaseConfigured, loadLegacySupabase } from "@/lib/backend/supabase-config";
import { AUTH_RETURN_KEY, safeReturnPath } from "@/lib/auth-navigation";
import { clearGuestDrafts } from "@/lib/booking/guest-draft-clear";
import { independentApiEnabled } from "@/lib/api/config";
import { apiSignOut, fetchApiMe, type ApiMe, type ApiRole } from "@/lib/api/contracts";

/** Identity shape every surface consumes, independent of the auth provider. */
export interface GuestUser {
  id: string;
  email: string;
  emailVerified: boolean;
}

interface GuestAuth {
  user: GuestUser | null;
  /** Roles from the identity source; empty for guests and on the legacy path. */
  roles: ApiRole[];
  loading: boolean;
  recovering: boolean;
  signOut: () => Promise<void>;
  /** Re-read identity after a sign-in or invitation acceptance. */
  refreshIdentity: () => Promise<GuestUser | null>;
}
const AuthContext = stableContext<GuestAuth | undefined>("GuestAuth", undefined);

/**
 * One root provider owns session identity, recovery events and cache
 * transitions. Exactly one identity system is active per deployment:
 * the independent backend session (cutover flag on, seeded by SSR
 * identity) or the legacy Supabase session (flag off).
 */
export function GuestAuthProvider({
  children,
  initialIdentity = null,
}: {
  children: ReactNode;
  initialIdentity?: ApiMe | null;
}) {
  const apiMode = independentApiEnabled();
  const [user, setUser] = useState<GuestUser | null>(
    apiMode && initialIdentity ? initialIdentity.user : null,
  );
  const [roles, setRoles] = useState<ApiRole[]>(
    apiMode && initialIdentity ? initialIdentity.roles : [],
  );
  const [loading, setLoading] = useState(true);
  const [recovering, setRecovering] = useState(false);
  const queryClient = useQueryClient();
  const router = useRouter();
  const navigate = useNavigate();
  const userRef = useRef(user);
  userRef.current = user;
  const generationRef = useRef(0);

  const applyIdentity = useCallback(
    (next: GuestUser | null, nextRoles: ApiRole[]) => {
      const previous = userRef.current;
      if (previous && (!next || next.id !== previous.id)) {
        // Identity changed or ended: never leak the previous account's
        // drafts or cached private data into the next session.
        clearGuestDrafts();
        void queryClient.cancelQueries().then(() => queryClient.clear());
      }
      setUser(next);
      setRoles(nextRoles);
      setLoading(false);
      return next;
    },
    [queryClient],
  );

  const refreshIdentity = useCallback(async (): Promise<GuestUser | null> => {
    const run = ++generationRef.current;
    if (apiMode) {
      try {
        const me = await fetchApiMe();
        if (run !== generationRef.current) return userRef.current;
        return applyIdentity(me?.user ?? null, me?.roles ?? []);
      } catch {
        // Backend unreachable: keep the last known identity rather than
        // signing the user out locally; protected routes re-check.
        if (run === generationRef.current) setLoading(false);
        return userRef.current;
      }
    }
    if (!isSupabaseConfigured) {
      if (run === generationRef.current) applyIdentity(null, []);
      return null;
    }
    try {
      const supabase = await loadLegacySupabase();
      const { data, error } = await supabase.auth.getUser();
      if (run !== generationRef.current) return userRef.current;
      return applyIdentity(
        error || !data.user
          ? null
          : {
              id: data.user.id,
              email: data.user.email ?? "",
              emailVerified: !!data.user.email_confirmed_at,
            },
        [],
      );
    } catch {
      if (run === generationRef.current) applyIdentity(null, []);
      return null;
    }
  }, [apiMode, applyIdentity]);

  useEffect(() => {
    if (apiMode) {
      void refreshIdentity();
      const reverify = () => {
        if (document.visibilityState === "visible") void refreshIdentity();
      };
      document.addEventListener("visibilitychange", reverify);
      window.addEventListener("online", reverify);
      return () => {
        document.removeEventListener("visibilitychange", reverify);
        window.removeEventListener("online", reverify);
      };
    }
    // Legacy path: without a configured backend there is no session to verify.
    if (!isSupabaseConfigured) {
      setUser(null);
      setLoading(false);
      return;
    }
    let active = true;
    let unsubscribe: (() => void) | undefined;
    // The legacy client chunk loads on demand; in independent-API mode
    // (handled above) or without a configured project it never loads.
    void loadLegacySupabase()
      .then((supabase) => {
        if (!active) return;
        const { data: subscription } = supabase.auth.onAuthStateChange((event) => {
          if (event === "PASSWORD_RECOVERY") setRecovering(true);
          if (!["SIGNED_IN", "SIGNED_OUT", "USER_UPDATED", "PASSWORD_RECOVERY"].includes(event))
            return;
          if (event === "SIGNED_OUT") {
            generationRef.current++;
            applyIdentity(null, []);
            setRecovering(false);
            void router.invalidate();
            return;
          }
          queueMicrotask(() => {
            void refreshIdentity().then(() => {
              if (active) {
                void router.invalidate();
                void queryClient.invalidateQueries();
              }
            });
          });
        });
        unsubscribe = () => subscription.subscription.unsubscribe();
        if (!active) unsubscribe();
      })
      .catch(() => {
        if (active) applyIdentity(null, []);
      });
    void refreshIdentity();
    return () => {
      active = false;
      unsubscribe?.();
    };
  }, [apiMode, queryClient, refreshIdentity, router, applyIdentity]);

  useEffect(() => {
    if (!user || loading || recovering || router.state.location.pathname !== "/") return;
    const pending = sessionStorage.getItem(AUTH_RETURN_KEY);
    if (!pending) return;
    sessionStorage.removeItem(AUTH_RETURN_KEY);
    void navigate({ href: safeReturnPath(pending), replace: true });
  }, [user, loading, recovering, router, navigate]);

  const signOut = async () => {
    await queryClient.cancelQueries();
    queryClient.clear();
    clearGuestDrafts();
    if (apiMode) {
      await apiSignOut();
      generationRef.current++;
      setUser(null);
      setRoles([]);
      setRecovering(false);
      setLoading(false);
    } else if (isSupabaseConfigured) {
      const supabase = await loadLegacySupabase();
      const { error } = await supabase.auth.signOut();
      if (error) throw error;
    }
    await navigate({ to: "/auth", replace: true, search: { next: "/account" } });
  };
  return (
    <AuthContext.Provider value={{ user, roles, loading, recovering, signOut, refreshIdentity }}>
      {children}
    </AuthContext.Provider>
  );
}
export function useGuestAuth() {
  const auth = useContext(AuthContext);
  if (!auth) throw new Error("Guest authentication provider is missing");
  return auth;
}
