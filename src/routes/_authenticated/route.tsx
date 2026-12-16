import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { isSupabaseConfigured, loadLegacySupabase } from "@/lib/backend/supabase-config";
import { independentApiEnabled } from "@/lib/api/config";
import { fetchApiMe } from "@/lib/api/contracts";

// Guest authentication gate. Independent API mode verifies the backend
// session cookie against /api/me; legacy mode verifies the browser-owned
// Supabase session. SSR stays off for this subtree: account/admin loaders
// are client queries, and root SSR identity already seeds the header.
export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async ({ location }) => {
    if (independentApiEnabled()) {
      const me = await fetchApiMe().catch(() => null);
      if (!me) throw redirect({ to: "/auth", search: { next: location.href } });
      return { guestUser: me.user };
    }
    // Frontend-only phase: no backend means no guest session; the sign-in page explains this.
    if (!isSupabaseConfigured) throw redirect({ to: "/auth", search: { next: location.href } });
    const supabase = await loadLegacySupabase();
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) throw redirect({ to: "/auth", search: { next: location.href } });
    return {
      guestUser: {
        id: data.user.id,
        email: data.user.email ?? "",
        emailVerified: !!data.user.email_confirmed_at,
      },
    };
  },
  component: () => <Outlet />,
});
