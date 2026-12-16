import { createServerFn } from "@tanstack/react-start";
import { setResponseHeader } from "@tanstack/react-start/server";
import { queryOptions } from "@tanstack/react-query";
import { requireSupabaseAuth } from "@/lib/backend/auth-middleware";
import { profileSchema } from "./auth-rules";
import { independentApiEnabled } from "@/lib/api/config";
import { apiUpdateProfile, fetchApiMe } from "@/lib/api/contracts";

export interface GuestProfile {
  id: string;
  full_name: string;
  phone: string;
  country: string;
  avatar_url: string;
}

const getGuestProfileLegacy = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<GuestProfile> => {
    setResponseHeader("Cache-Control", "no-store");
    const { data, error } = await context.supabase
      .from("profiles")
      .select("id, full_name, phone, country, avatar_url")
      .eq("id", context.userId)
      .single();
    if (error) throw new Error("Profile unavailable");
    return data;
  });

const updateGuestProfileLegacy = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .validator((input: unknown) => profileSchema.parse(input))
  .handler(async ({ data, context }): Promise<GuestProfile> => {
    setResponseHeader("Cache-Control", "no-store");
    const result = await context.supabase
      .from("profiles")
      .update(data)
      .eq("id", context.userId)
      .select("id, full_name, phone, country, avatar_url")
      .single();
    if (result.error) throw new Error("Profile could not be saved");
    return result.data;
  });

/**
 * Guest profile read. Independent API mode reads /api/me (a missing
 * profile row is an empty profile, not an error); legacy mode keeps the
 * authenticated server function.
 */
export async function getGuestProfile(userId: string): Promise<GuestProfile> {
  if (!independentApiEnabled()) return getGuestProfileLegacy();
  const me = await fetchApiMe();
  if (!me || me.user.id !== userId) throw new Error("Profile unavailable");
  return {
    id: me.user.id,
    full_name: me.profile?.full_name ?? "",
    phone: me.profile?.phone ?? "",
    country: me.profile?.country ?? "",
    avatar_url: me.profile?.avatar_url ?? "",
  };
}

export async function updateGuestProfile(
  userId: string,
  input: { full_name: string; phone: string; country: string },
): Promise<GuestProfile> {
  const data = profileSchema.parse(input);
  if (!independentApiEnabled()) return updateGuestProfileLegacy({ data });
  const profile = await apiUpdateProfile({
    fullName: data.full_name,
    phone: data.phone,
    country: data.country,
  });
  return { id: userId, ...profile };
}

export const guestProfileOptions = (userId: string) =>
  queryOptions({
    queryKey: ["guest-profile", userId],
    queryFn: () => getGuestProfile(userId),
    staleTime: 60_000,
  });
