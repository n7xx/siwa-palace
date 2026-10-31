import { createMiddleware } from '@tanstack/react-start';
import { supabase } from './supabase-client';

export { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';

/** Browser side: attaches the signed-in user's bearer token to server function calls. */
export const attachSupabaseAuth = createMiddleware({ type: 'function' }).client(async ({ next }) => {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  return next({ headers: token ? { Authorization: `Bearer ${token}` } : {} });
});
