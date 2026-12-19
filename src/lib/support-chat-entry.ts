export const SUPPORT_CHAT_OPEN_EVENT = "siwa:open-support-chat";
export const SUPPORT_CHAT_RETURN_PATH = "/contact?support=open";

export type SupportChatEntryKind = "hidden" | "customer" | "staff" | "signin";

export function supportChatEntryKind(input: {
  loading: boolean;
  user: { emailVerified: boolean } | null;
  roles: readonly string[];
  pathname: string;
}): SupportChatEntryKind {
  if (input.loading) return "hidden";
  if (input.pathname === "/admin" || input.pathname.startsWith("/admin/")) return "hidden";
  if (input.pathname === "/auth" || input.pathname.startsWith("/auth/")) return "hidden";
  if (input.roles.length > 0) return "staff";
  if (input.user?.emailVerified) return "customer";
  return "signin";
}

export function requestSupportChatOpen() {
  window.dispatchEvent(new Event(SUPPORT_CHAT_OPEN_EVENT));
}
