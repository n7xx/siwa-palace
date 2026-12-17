import { queryOptions } from "@tanstack/react-query";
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

/**
 * Guest profile read through the independent API only (/api/me; a
 * missing profile row is an empty profile, not an error). Flag-off
 * mode fails closed instead of using the retired legacy database.
 */
export async function getGuestProfile(userId: string): Promise<GuestProfile> {
  if (!independentApiEnabled()) throw new Error("Profile unavailable");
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
  if (!independentApiEnabled()) throw new Error("Profile could not be saved");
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
