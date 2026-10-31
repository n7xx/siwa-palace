import { createMiddleware } from '@tanstack/react-start';
import { getRequest } from '@tanstack/react-start/server';
import { createClient } from '@supabase/supabase-js';
import type { Database } from './database.types';
import { BackendNotConfiguredError, createSupabaseFetch, isSupabaseConfigured, supabase } from './supabase-client';

/** Browser side: attaches the guest's bearer token to server function calls once a backend exists. */
export const attachSupabaseAuth = createMiddleware({ type: 'function' }).client(async ({ next }) => {
  if (!isSupabaseConfigured) return next();
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  return next({ headers: token ? { Authorization: `Bearer ${token}` } : {} });
});

/** Server side: verifies the guest's token against the owner's Supabase project. */
export const requireSupabaseAuth = createMiddleware({ type: 'function' }).server(async ({ next }) => {
  const url = process.env['SUPABASE_URL'];
  const key = process.env['SUPABASE_PUBLISHABLE_KEY'];
  if (!url || !key) throw new BackendNotConfiguredError();

  const authHeader = getRequest()?.headers.get('authorization');
  if (!authHeader?.startsWith('Bearer ')) throw new Error('Unauthorized: No bearer token provided');
  const token = authHeader.slice('Bearer '.length);
  if (!token || token.split('.').length !== 3) throw new Error('Unauthorized: Invalid token');

  const client = createClient<Database>(url, key, {
    global: { fetch: createSupabaseFetch(key), headers: { Authorization: `Bearer ${token}` } },
    auth: { storage: undefined, persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await client.auth.getClaims(token);
  if (error || !data?.claims?.sub) throw new Error('Unauthorized: Invalid token');

  return next({ context: { supabase: client, userId: data.claims.sub, claims: data.claims } });
});
