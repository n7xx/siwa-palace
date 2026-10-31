// Frontend-only migration phase: no backend is connected.
// The project owner will connect their own Supabase project later by setting
// VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY (and the matching
// server-side SUPABASE_URL / SUPABASE_PUBLISHABLE_KEY). Until then
// `isSupabaseConfigured` is false and every guest-account feature shows an
// "awaiting backend integration" notice instead of pretending to work.
import { createClient } from '@supabase/supabase-js';
import type { Database } from './types';

function isNewSupabaseApiKey(value: string): boolean {
  return value.startsWith('sb_publishable_') || value.startsWith('sb_secret_');
}

function readConfig(): { url: string; key: string } | null {
  const url =
    import.meta.env['VITE_SUPABASE_URL'] ||
    (typeof process !== 'undefined' ? process.env['SUPABASE_URL'] : undefined);
  const key =
    import.meta.env['VITE_SUPABASE_PUBLISHABLE_KEY'] ||
    (typeof process !== 'undefined' ? process.env['SUPABASE_PUBLISHABLE_KEY'] : undefined);
  return url && key ? { url, key } : null;
}

/** True only when the owner has supplied their own Supabase project settings. */
export const isSupabaseConfigured = readConfig() !== null;

export class BackendNotConfiguredError extends Error {
  constructor() {
    super('Guest accounts are awaiting backend integration: no Supabase project is configured.');
    this.name = 'BackendNotConfiguredError';
  }
}

function createSupabaseFetch(supabaseKey: string): typeof fetch {
  return (input, init) => {
    const headers = new Headers(
      typeof Request !== 'undefined' && input instanceof Request ? input.headers : undefined,
    );
    if (init?.headers) new Headers(init.headers).forEach((value, key) => headers.set(key, value));
    // New Supabase API keys are opaque strings, not bearer JWTs.
    if (isNewSupabaseApiKey(supabaseKey) && headers.get('Authorization') === `Bearer ${supabaseKey}`) {
      headers.delete('Authorization');
    }
    headers.set('apikey', supabaseKey);
    return fetch(input, { ...init, headers });
  };
}

function createSupabaseClient() {
  const config = readConfig();
  if (!config) throw new BackendNotConfiguredError();
  return createClient<Database>(config.url, config.key, {
    global: { fetch: createSupabaseFetch(config.key) },
    auth: { persistSession: true, autoRefreshToken: true },
  });
}

let _supabase: ReturnType<typeof createSupabaseClient> | undefined;

// Lazily created; throws BackendNotConfiguredError when used before a backend is connected.
// Always check `isSupabaseConfigured` before calling it.
export const supabase = new Proxy({} as ReturnType<typeof createSupabaseClient>, {
  get(_, prop, receiver) {
    if (!_supabase) _supabase = createSupabaseClient();
    return Reflect.get(_supabase, prop, receiver);
  },
});
