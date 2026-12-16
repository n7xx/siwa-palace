import { createMiddleware } from "@tanstack/react-start";
import { isSupabaseConfigured, loadLegacySupabase } from "./supabase-config";
import { independentApiEnabled } from "@/lib/api/config";

export { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

/**
 * Browser side: attaches the signed-in user's bearer token to server
 * function calls. Independent API mode has no bearer token to attach
 * (identity is the backend's httpOnly session cookie, which server
 * functions read from the request), and touching the legacy client
 * there would fail when Supabase is not configured at all.
 */
export const attachSupabaseAuth = createMiddleware({ type: "function" }).client(
  async ({ next }) => {
    if (independentApiEnabled() || !isSupabaseConfigured) return next({ headers: {} });
    const supabase = await loadLegacySupabase();
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    return next({ headers: token ? { Authorization: `Bearer ${token}` } : {} });
  },
);
