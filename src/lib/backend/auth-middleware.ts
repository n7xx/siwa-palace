import { createMiddleware } from "@tanstack/react-start";

export { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

/**
 * Browser side of server-function calls. Identity is the independent
 * backend's httpOnly session cookie, which server functions read from
 * the request, so there is no bearer token to attach and the legacy
 * client is never loaded here.
 */
export const attachSupabaseAuth = createMiddleware({ type: "function" }).client(
  async ({ next }) => next({ headers: {} }),
);
