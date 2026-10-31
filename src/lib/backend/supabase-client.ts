// Frontend-only migration phase: no backend is connected.
// The owner will connect their own Supabase project later by providing
// VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY (browser) and
// SUPABASE_URL / SUPABASE_PUBLISHABLE_KEY (server). Until then
// `isSupabaseConfigured` is false and guest-account features show an
// "awaiting backend integration" notice instead of pretending to work.
import { createClient } from '@supabase/supabase-js';
import type { Database } from './database.types';

export function isNewSupabaseApiKey(value: string): boolean {
  return value.startsWith('sb_publishable_') || value.startsWith('sb_secret_');
}

function readBrowserConfig(): { url: string; key: string } | null {
  const url = import.meta.env['VITE_SUPABASE_URL'] as string | undefined;
  const key = import.meta.env['VITE_SUPABASE_PUBLISHABLE_KEY'] as string | undefined;
  return url && key ? { url, key } : null;
}

/** True only when the owner has supplied their own Supabase project settings. */
export const isSupabaseConfigured = readBrowserConfig() !== null;

export class BackendNotConfiguredError extends Error {
  constructor() {
    super('Guest accounts are awaiting backend integration: no Supabase project is configured.');
    this.name = 'BackendNotConfiguredError';
  }
}

export function createSupabaseFetch(supabaseKey: string): typeof fetch {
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

function createBrowserClient() {
  const config = readBrowserConfig();
  if (!config) throw new BackendNotConfiguredError();
  return createClient<Database>(config.url, config.key, {
    global: { fetch: createSupabaseFetch(config.key) },
    auth: { persistSession: true, autoRefreshToken: true },
  });
}

let client: ReturnType<typeof createBrowserClient> | undefined;

/**
 * Lazily created browser client. Throws BackendNotConfiguredError when used
 * before a backend is connected — check `isSupabaseConfigured` first.
 */
export const supabase = new Proxy({} as ReturnType<typeof createBrowserClient>, {
  get(_, prop, receiver) {
    if (!client) client = createBrowserClient();
    return Reflect.get(client, prop, receiver);
  },
});
