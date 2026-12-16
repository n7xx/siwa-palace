// The owner's own Supabase project. One browser client
// owns the guest/staff session for the whole app.
//
// Importing this module pulls @supabase/supabase-js into the caller's
// chunk. Root/public code must import the configuration check from
// "./supabase-config" instead and load this client lazily through
// loadLegacySupabase(); direct imports are for route-split surfaces
// (admin, auth) that only load when visited.
export { supabase } from "@/integrations/supabase/client";
export {
  isSupabaseConfigured,
  BackendNotConfiguredError,
  loadLegacySupabase,
  type LegacySupabaseClient,
} from "./supabase-config";
