// Lightweight legacy-backend configuration check.
//
// This module must stay free of any runtime import of the Supabase
// client: root providers import it on every public page, and pulling
// @supabase/supabase-js into that chain costs every visitor the full
// legacy client bundle even in independent-API mode (cutover flag on)
// or when no legacy project is configured at all. The client itself is
// loaded on demand through loadLegacySupabase(), only on the legacy
// path with a configured project.

function readBrowserConfig(): { url: string; key: string } | null {
  const url = import.meta.env["VITE_SUPABASE_URL"] as string | undefined;
  const key = import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"] as string | undefined;
  return url && key ? { url, key } : null;
}

/** True when the owner's Supabase project settings are present. */
export const isSupabaseConfigured = readBrowserConfig() !== null;

export class BackendNotConfiguredError extends Error {
  constructor() {
    super("The hotel backend is not configured: no Supabase project settings were found.");
    this.name = "BackendNotConfiguredError";
  }
}

export type LegacySupabaseClient = (typeof import("@/integrations/supabase/client"))["supabase"];

/**
 * Load the legacy Supabase client chunk. Callers must check
 * isSupabaseConfigured first: without project settings the client
 * factory throws, and public pages must never surface that as a
 * console error when the legacy backend simply is not configured.
 */
export async function loadLegacySupabase(): Promise<LegacySupabaseClient> {
  const { supabase } = await import("@/integrations/supabase/client");
  return supabase;
}
