import { useContext, useEffect, useState, type ReactNode } from 'react';
import { stableContext } from '@/lib/stable-context';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate, useRouter } from '@tanstack/react-router';
import type { User } from '@supabase/supabase-js';
import { isSupabaseConfigured, supabase } from '@/lib/backend/supabase-client';
import { AUTH_RETURN_KEY, safeReturnPath } from '@/lib/auth-rules';
import { clearGuestDrafts } from '@/lib/booking/guest-draft';

interface GuestAuth { user: User | null; loading: boolean; recovering: boolean; signOut: () => Promise<void> }
const AuthContext = stableContext<GuestAuth | undefined>('GuestAuth', undefined);

/** One root subscriber owns session identity, recovery events and cache transitions. */
export function GuestAuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [recovering, setRecovering] = useState(false);
  const queryClient = useQueryClient();
  const router = useRouter();
  const navigate = useNavigate();
  useEffect(() => {
    // Frontend-only phase: without a configured backend there is no session to verify.
    if (!isSupabaseConfigured) { setUser(null); setLoading(false); return; }
    let active = true;
    let generation = 0;
    const verify = async () => {
      const run = ++generation;
      try {
        const { data, error } = await supabase.auth.getUser();
        if (active && run === generation) setUser(error ? null : data.user);
      } catch { if (active && run === generation) setUser(null); }
      finally { if (active && run === generation) setLoading(false); }
    };
    const { data: subscription } = supabase.auth.onAuthStateChange(event => {
      if (event === 'PASSWORD_RECOVERY') setRecovering(true);
      if (!['SIGNED_IN', 'SIGNED_OUT', 'USER_UPDATED', 'PASSWORD_RECOVERY'].includes(event)) return;
      if (event === 'SIGNED_OUT') {
        clearGuestDrafts();
        generation++;
        setUser(null); setRecovering(false); setLoading(false);
        void queryClient.cancelQueries().then(() => { queryClient.clear(); void router.invalidate(); });
        return;
      }
      queueMicrotask(() => { void verify().then(() => { if (active) { void router.invalidate(); void queryClient.invalidateQueries(); } }); });
    });
    void verify();
    return () => { active = false; subscription.subscription.unsubscribe(); };
  }, [queryClient, router]);

  useEffect(() => {
    if (!user || loading || recovering || router.state.location.pathname !== '/') return;
    const pending = sessionStorage.getItem(AUTH_RETURN_KEY);
    if (!pending) return;
    sessionStorage.removeItem(AUTH_RETURN_KEY);
    void navigate({ href: safeReturnPath(pending), replace: true });
  }, [user, loading, recovering, router, navigate]);

  const signOut = async () => {
    await queryClient.cancelQueries();
    queryClient.clear();
    clearGuestDrafts();
    if (isSupabaseConfigured) {
      const { error } = await supabase.auth.signOut();
      if (error) throw error;
    }
    await navigate({ to: '/auth', replace: true, search: { next: '/account' } });
  };
  return <AuthContext.Provider value={{ user, loading, recovering, signOut }}>{children}</AuthContext.Provider>;
}
export function useGuestAuth() {
  const auth = useContext(AuthContext);
  if (!auth) throw new Error('Guest authentication provider is missing');
  return auth;
}
