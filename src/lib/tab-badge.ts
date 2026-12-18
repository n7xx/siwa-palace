const BADGE_PREFIX = /^\(\d+\+?\)\s*(?:🔔\s*)?/;

export function tabBadgeLabel(count: number): string {
  if (!Number.isFinite(count) || count <= 0) return "";
  return count > 99 ? "99+" : String(Math.floor(count));
}

export function stripTabBadge(title: string): string {
  return title.replace(BADGE_PREFIX, "").trim();
}

export function titleWithTabBadge(baseTitle: string, count: number, latest?: string): string {
  const base = stripTabBadge(baseTitle) || "Siwa Palace";
  const label = tabBadgeLabel(count);
  if (!label) return base;
  const detail = latest?.trim();
  return detail ? `(${label}) 🔔 ${detail} · ${base}` : `(${label}) 🔔 ${base}`;
}

// LocalizedPageMetadata owns the localized base title and observes <head>.
// It must compose that base with the active badge instead of resetting
// document.title to the bare base, otherwise the two MutationObservers
// fight and the bare title wins on staging.
let activeTabBadge: { owner: symbol; count: number; latest: string } | null = null;

export function titleWithActiveTabBadge(baseTitle: string): string {
  return activeTabBadge
    ? titleWithTabBadge(baseTitle, activeTabBadge.count, activeTabBadge.latest)
    : stripTabBadge(baseTitle) || "Siwa Palace";
}

function baseTitleFrom(title: string, latest: string): string {
  const stripped = stripTabBadge(title);
  const detail = latest.trim();
  if (detail && stripped.startsWith(`${detail} · `)) {
    return stripped.slice(detail.length + 3).trim();
  }
  return stripped;
}

interface NavigatorWithBadge extends Omit<Navigator, "setAppBadge" | "clearAppBadge"> {
  setAppBadge?: (count?: number) => Promise<void>;
  clearAppBadge?: () => Promise<void>;
}

export interface TabBadgeController {
  update: (count: number, latest?: string) => void;
  dispose: () => void;
}

/**
 * Mirrors the dashboard unread count outside the page: browser tab title,
 * favicon badge, and the installed-app badge where the browser supports it.
 * Route metadata may replace document.title at any time, so the controller
 * observes the title element and reapplies the badge to the new base title.
 */
export function createTabBadge(doc: Document = document): TabBadgeController {
  let count = 0;
  let latest = "";
  let disposed = false;
  let renderToken = 0;
  const owner = Symbol("tab-badge");
  let baseTitle = stripTabBadge(doc.title) || "Siwa Palace";
  const originalHrefs = new Map<HTMLLinkElement, string>();
  let badgeHref: string | null = null;
  const faviconCache = new Map<string, Promise<string | null>>();

  const currentIconLinks = () => {
    const links = [...doc.querySelectorAll<HTMLLinkElement>('link[rel~="icon"]')];
    for (const link of links) {
      if (!originalHrefs.has(link)) {
        const href = link.getAttribute("href") ?? "";
        originalHrefs.set(link, href === badgeHref ? "/favicon.png" : href);
      }
    }
    return links;
  };
  currentIconLinks();

  const expectedTitle = () => titleWithTabBadge(baseTitle, count, latest);
  const applyTitle = () => {
    const next = expectedTitle();
    if (doc.title !== next) doc.title = next;
  };

  const observer =
    typeof MutationObserver === "undefined"
      ? null
      : new MutationObserver(() => {
          if (disposed) return;
          if (doc.title !== expectedTitle()) {
            baseTitle = baseTitleFrom(doc.title, latest) || baseTitle;
            applyTitle();
          }
          // TanStack HeadContent can replace/reset icon links on route or
          // metadata updates. Reapply the generated badge to the live links,
          // not only to the nodes captured when the controller mounted.
          if (count > 0 && badgeHref) {
            for (const link of currentIconLinks()) {
              if (link.getAttribute("href") !== badgeHref) link.setAttribute("href", badgeHref);
            }
          } else {
            currentIconLinks();
          }
        });
  if (observer && doc.head) {
    observer.observe(doc.head, {
      childList: true,
      characterData: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["href"],
    });
  }

  const drawFavicon = (label: string): Promise<string | null> => {
    const cached = faviconCache.get(label);
    if (cached) return cached;
    const pending = new Promise<string | null>((resolve) => {
      const canvas = doc.createElement("canvas");
      canvas.width = 64;
      canvas.height = 64;
      const context = canvas.getContext("2d");
      if (!context) return resolve(null);

      const finish = () => {
        const textWidth = label.length > 2 ? 34 : label.length > 1 ? 30 : 24;
        context.beginPath();
        context.fillStyle = "#dc2626";
        context.arc(64 - textWidth / 2, textWidth / 2, textWidth / 2, 0, Math.PI * 2);
        context.fill();
        context.lineWidth = 3;
        context.strokeStyle = "#ffffff";
        context.stroke();
        context.fillStyle = "#ffffff";
        context.font = `700 ${label.length > 2 ? 17 : 20}px Arial, sans-serif`;
        context.textAlign = "center";
        context.textBaseline = "middle";
        context.fillText(label, 64 - textWidth / 2, textWidth / 2 + 1);
        try {
          resolve(canvas.toDataURL("image/png"));
        } catch {
          resolve(null);
        }
      };

      const image = new Image();
      image.onload = () => {
        context.drawImage(image, 0, 0, 64, 64);
        finish();
      };
      image.onerror = () => {
        context.fillStyle = "#531e0e";
        context.fillRect(0, 0, 64, 64);
        context.fillStyle = "#ffffff";
        context.font = "700 34px Georgia, serif";
        context.textAlign = "center";
        context.textBaseline = "middle";
        context.fillText("S", 28, 35);
        finish();
      };
      image.src = [...originalHrefs.values()].find(Boolean) || "/favicon.png";
    });
    faviconCache.set(label, pending);
    return pending;
  };

  const applyFavicon = async (label: string, token: number) => {
    if (!label) {
      badgeHref = null;
      for (const link of currentIconLinks()) {
        link.setAttribute("href", originalHrefs.get(link) ?? "");
      }
      return;
    }
    const href = await drawFavicon(label);
    if (disposed || token !== renderToken || !href) return;
    badgeHref = href;
    for (const link of currentIconLinks()) link.setAttribute("href", href);
  };

  return {
    update(nextCount, nextLatest = "") {
      if (disposed) return;
      count = Math.max(0, Math.floor(nextCount) || 0);
      latest = count ? nextLatest : "";
      activeTabBadge = { owner, count, latest };
      const token = ++renderToken;
      applyTitle();
      void applyFavicon(tabBadgeLabel(count), token);
      const nav = navigator as NavigatorWithBadge;
      try {
        if (count > 0) void nav.setAppBadge?.(count).catch(() => undefined);
        else void nav.clearAppBadge?.().catch(() => undefined);
      } catch {
        // App badges are optional; tab title and favicon remain authoritative.
      }
    },
    dispose() {
      disposed = true;
      renderToken += 1;
      if (activeTabBadge?.owner === owner) activeTabBadge = null;
      observer?.disconnect();
      doc.title = baseTitle;
      badgeHref = null;
      for (const link of currentIconLinks()) {
        link.setAttribute("href", originalHrefs.get(link) ?? "");
      }
      try {
        void (navigator as NavigatorWithBadge).clearAppBadge?.().catch(() => undefined);
      } catch {
        // Ignore unsupported app-badge cleanup.
      }
    },
  };
}
