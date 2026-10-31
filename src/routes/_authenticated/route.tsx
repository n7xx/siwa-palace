import { createFileRoute, Outlet, redirect } from '@tanstack/react-router';
import { isSupabaseConfigured, supabase } from '@/lib/backend/supabase-client';

// Guest authentication gate: session is browser-owned; protected server functions validate separately.
export const Route = createFileRoute('/_authenticated')({
  ssr: false,
  beforeLoad: async ({ location }) => {
    // Frontend-only phase: no backend means no guest session; the sign-in page explains this.
    if (!isSupabaseConfigured) throw redirect({ to: '/auth', search: { next: location.href } });
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) throw redirect({ to: '/auth', search: { next: location.href } });
    return { guestUser: data.user };
  },
  component: () => <Outlet />,
});