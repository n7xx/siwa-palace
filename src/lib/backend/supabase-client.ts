// The owner's own Supabase project (never Lovable Cloud). One browser client
// owns the guest/staff session for the whole app.
export { supabase } from '@/integrations/supabase/client';

function readBrowserConfig(): { url: string; key: string } | null {
  const url = import.meta.env['VITE_SUPABASE_URL'] as string | undefined;
  const key = import.meta.env['VITE_SUPABASE_PUBLISHABLE_KEY'] as string | undefined;
  return url && key ? { url, key } : null;
}

/** True when the owner's Supabase project settings are present. */
export const isSupabaseConfigured = readBrowserConfig() !== null;

export class BackendNotConfiguredError extends Error {
  constructor() {
    super('The hotel backend is not configured: no Supabase project settings were found.');
    this.name = 'BackendNotConfiguredError';
  }
}
