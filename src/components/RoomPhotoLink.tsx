import { Link } from "@tanstack/react-router";
import type { ComponentType, ReactNode } from "react";
import { useCopy } from "@/lib/site-copy";
import { useI18n } from "@/lib/i18n";
import { langSearch } from "@/lib/lang-search";

type RoomPhotoLinkProps = {
  to: string;
  params?: Record<string, string>;
  search?:
    Record<string, string | number> | ((prev: Record<string, unknown>) => Record<string, unknown>);
  className?: string;
  /** Localized room or category name. */
  name: string;
  /** True only when the linked card shows a real owner-uploaded photo. */
  hasRealPhoto: boolean;
  children: ReactNode;
};

// The wrapper intentionally accepts plain route strings; call sites keep
// their literal route paths, and the router resolves params/search at
// runtime exactly as it did for the inline Link elements this replaces.
const RouterLink = Link as ComponentType<Record<string, unknown>>;

/**
 * Image link for a room/category card. When no real owner photo exists the
 * accessible name discloses the placeholder state with the same localized
 * badge wording shown visually, so screen-reader link navigation is never
 * told a placeholder is a hotel photograph.
 */
export function RoomPhotoLink({
  to,
  params,
  search,
  className,
  name,
  hasRealPhoto,
  children,
}: RoomPhotoLinkProps) {
  const c = useCopy();
  const { lang } = useI18n();
  return (
    <RouterLink
      to={to}
      params={params}
      search={search ?? langSearch(lang)}
      className={className}
      aria-label={hasRealPhoto ? name : `${name} — ${c("room.photoBadge")}`}
    >
      {children}
    </RouterLink>
  );
}
