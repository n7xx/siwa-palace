import { useEffect } from "react";
import { useRouterState } from "@tanstack/react-router";
import { useI18n } from "@/lib/i18n";
import { interfaceCopy } from "@/lib/interface-copy";
import { copyFor, type CopyKey } from "@/lib/site-copy";
import { bookingCopy } from "@/lib/booking/copy";
import { listingCopyFor } from "@/lib/booking-listing-copy";
import { listedRoom } from "@/lib/booking-listing";
import { guestCopyFor, type GuestCopyKey } from "@/lib/guest-copy";
import { dashboardCopyFor } from "@/lib/dashboard-copy";
import { opsCopyFor } from "@/lib/ops-copy";
import { supportChatCopy } from "@/lib/support-chat-copy";
import { titleWithActiveTabBadge } from "@/lib/tab-badge";
import { roomPreferenceCategory } from "@/lib/room-reference-media";
import { factsText, ROOM_TYPE_FACTS } from "@/lib/seo-facts";

/** Synchronize browser-visible metadata with the persisted interface preference. */
export function LocalizedPageMetadata() {
  const { lang, t } = useI18n();
  const path = useRouterState({ select: (state) => state.location.pathname });
  const search = useRouterState({ select: (state) => state.location.searchStr });
  useEffect(() => {
    const requestedLang = new URLSearchParams(search).get("lang") ?? "en";
    const publicSeoPaths = new Set([
      "/",
      "/rooms",
      "/rooms/preference-single",
      "/rooms/preference-double",
      "/rooms/preference-triple",
      "/book",
      "/about",
      "/destination",
      "/siwa-hotels",
      "/gallery",
      "/faq",
      "/contact",
      "/privacy",
      "/terms",
      "/image-sources",
    ]);
    // Route heads already render the strong, language-specific SEO title
    // and description in SSR. Rewriting them after hydration to a short
    // generic label weakens the rendered signal crawlers such as Bingbot
    // may index, so public pages keep their SSR metadata untouched when
    // the interface language matches the URL language.
    if (publicSeoPaths.has(path) && lang === requestedLang) return;
    const publicKeys: Record<string, CopyKey> = {
      "/": "nav.home",
      "/rooms": "stay.title",
      "/destination": "nav.destination",
      "/gallery": "gal.title",
      "/about": "about.title",
      "/contact": "contact.title",
      "/faq": "faq.title",
      "/privacy": "footer.privacy",
      "/terms": "footer.terms",
      "/image-sources": "footer.imageSources",
    };
    const adminKeys: Record<string, string> = {
      "/admin": "admin.overview",
      "/admin/rooms": "admin.rooms",
      "/admin/gallery": "admin.gallery",
      "/admin/settings": "admin.settings",
      "/admin/integrations": "admin.integrations",
    };
    const bookingKeys: Record<string, string> = {
      "/book": "bk.search.title",
      "/book/checkout": "bk.review.title",
      "/manage": "bk.manage.title",
      "/admin/inventory": "adm.inv.title",
      "/admin/closures": "dash.roomClosures",
      "/admin/rates": "adm.rates.title",
      "/admin/reservations": "adm.res.title",
      "/admin/deposits": "adm.dep.title",
      "/admin/payments": "adm.pay.title",
      "/admin/devtools": "adm.dev.title",
    };
    const guestKeys: Record<string, GuestCopyKey> = {
      "/auth": "signIn",
      "/auth/": "signIn",
      "/auth/callback": "busy",
      "/reset-password": "reset",
      "/account": "account",
    };
    let label = publicKeys[path]
      ? copyFor(lang, publicKeys[path])
      : adminKeys[path]
        ? t(adminKeys[path])
        : bookingKeys[path]
          ? bookingCopy(lang, bookingKeys[path])
          : "";
    if (guestKeys[path]) label = guestCopyFor(lang, guestKeys[path]);
    // Dashboard sections without an i18n-dict key take their title
    // from the same copy the sidebar shows, so the browser tab is
    // never left in English while the page is Arabic.
    if (path === "/admin/messages") label = opsCopyFor(lang, "messages");
    if (path === "/admin/emails") label = opsCopyFor(lang, "emails");
    if (path === "/admin/support") label = supportChatCopy(lang, "inbox");
    if (path === "/admin/audit") label = dashboardCopyFor(lang, "auditLogs");
    if (path === "/admin/users") label = dashboardCopyFor(lang, "users");
    if (path === "/staging-dashboard") label = guestCopyFor(lang, "stagingDashboardTitle");
    if (path.startsWith("/book/payment/")) label = bookingCopy(lang, "bk.pay.title");
    if (path.startsWith("/book/confirmation/")) label = bookingCopy(lang, "bk.conf.title");
    if (path.startsWith("/book/room/")) label = bookingCopy(lang, "bk.rate.title");
    const roomId = path.startsWith("/rooms/") ? (path.split("/")[2] ?? "") : "";
    const room = roomId ? listedRoom(roomId) : undefined;
    const preference = roomId ? roomPreferenceCategory(roomId) : null;
    const roomFact = preference
      ? ROOM_TYPE_FACTS.find((entry) => entry.slug === preference)
      : undefined;
    if (path.startsWith("/rooms/"))
      label = roomFact
        ? lang === "ar"
          ? roomFact.nameAr
          : lang === "en"
            ? roomFact.nameEn
            : copyFor(lang, `room.${roomFact.slug}`)
        : room
          ? listingCopyFor(lang, room.key)
          : copyFor(lang, "stay.title");
    const brand = roomFact && lang === "ar" ? "سيوة بالاس" : interfaceCopy(lang, "Siwa Palace");
    const title = [label, brand].filter(Boolean).join(" — ");
    const synchronize = () => {
      const visibleTitle = titleWithActiveTabBadge(title);
      if (document.title !== visibleTitle) document.title = visibleTitle;
      // Canonical and og:url come from the SSR head for the requested
      // language and are never rewritten in the browser, so crawlers
      // and guests see one consistent URL per language version.
      for (const selector of ['meta[property="og:title"]', 'meta[name="twitter:title"]']) {
        const meta = document.querySelector(selector);
        if (meta && meta.getAttribute("content") !== title) meta.setAttribute("content", title);
      }
      const localized = guestKeys[path]
        ? guestCopyFor(lang, guestKeys[path])
        : roomFact
          ? factsText(lang).roomLine(roomFact)
          : room
            ? listingCopyFor(lang, room.description)
            : path === "/"
              ? copyFor(lang, "stay.lead")
              : path === "/gallery"
                ? copyFor(lang, "gal.metaDescription")
                : copyFor(lang, path.startsWith("/admin") ? "footer.owner" : "hero.lead");
      // Some editorial keys have no extra-locale translation and resolve to
      // an empty string; never publish an empty description. The gallery
      // text is state-neutral owner-media wording, in SSR and after
      // hydration alike.
      const description = localized.trim()
        ? localized
        : copyFor(lang, "footer.planNote").trim() || copyFor("en", "footer.planNote");
      for (const selector of [
        'meta[name="description"]',
        'meta[property="og:description"]',
        'meta[name="twitter:description"]',
      ]) {
        const meta = document.querySelector(selector);
        if (meta && meta.getAttribute("content") !== description)
          meta.setAttribute("content", description);
      }
    };
    synchronize();
    const observer = new MutationObserver(synchronize);
    observer.observe(document.head, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ["content"],
    });
    return () => observer.disconnect();
  }, [lang, path, search]);
  return null;
}
