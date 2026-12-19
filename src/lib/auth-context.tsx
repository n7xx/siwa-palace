import { useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { stableContext } from "@/lib/stable-context";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate, useRouter } from "@tanstack/react-router";
import { AUTH_RETURN_KEY, safeReturnPath } from "@/lib/auth-navigation";
import { clearGuestDrafts } from "@/lib/booking/guest-draft-clear";
import { independentApiEnabled } from "@/lib/api/config";
import { apiSignOut, fetchApiMe, type ApiMe, type ApiRole } from "@/lib/api/contracts-core";

/** Identity shape every surface consumes, independent of the auth provider. */
export interface GuestUser {
  id: string;
  email: string;
  emailVerified: boolean;
  username?: string | null;
  credentialKind?: "username" | "email" | null;
  mustChangePassword?: boolean;
}

interface GuestAuth {
  user: GuestUser | null;
  /** Roles from the independent identity source; empty for guests. */
  roles: ApiRole[];
  loading: boolean;
  recovering: boolean;
  signOut: () => Promise<void>;
  /** Re-read identity after a sign-in or invitation acceptance. */
  refreshIdentity: (timeoutMs?: number) => Promise<GuestUser | null>;
}
const AuthContext = stableContext<GuestAuth | undefined>("GuestAuth", undefined);

/**
 * One root provider owns the independent backend session identity and
 * cache transitions. With the cutover flag off there is no identity
 * system to read, so the provider stays signed out.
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
  const recovering = false;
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

  const refreshIdentity = useCallback(
    async (timeoutMs?: number): Promise<GuestUser | null> => {
      const run = ++generationRef.current;
      if (apiMode) {
        try {
          const me = await fetchApiMe(timeoutMs);
          if (run !== generationRef.current) return userRef.current;
          return applyIdentity(me?.user ?? null, me?.roles ?? []);
        } catch {
          // Backend unreachable: keep the last known identity rather than
          // signing the user out locally; protected routes re-check.
          if (run === generationRef.current) setLoading(false);
          return userRef.current;
        }
      }
      if (run === generationRef.current) applyIdentity(null, []);
      return null;
    },
    [apiMode, applyIdentity],
  );

  useEffect(() => {
    if (apiMode) {
      void refreshIdentity();
      const reverify = () => {
        if (document.visibilityState === "visible") void refreshIdentity();
      };
      document.addEventListener("visibilitychange", reverify);
      window.addEventListener("online", reverify);
      window.addEventListener("siwa:identity-revoked", reverify);
      return () => {
        document.removeEventListener("visibilitychange", reverify);
        window.removeEventListener("online", reverify);
        window.removeEventListener("siwa:identity-revoked", reverify);
      };
    }
    setUser(null);
    setRoles([]);
    setLoading(false);
    return;
  }, [apiMode, refreshIdentity]);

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
    if (apiMode) await apiSignOut();
    generationRef.current++;
    setUser(null);
    setRoles([]);
    setLoading(false);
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
