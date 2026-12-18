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
  let baseTitle = stripTabBadge(doc.title) || "Siwa Palace";
  const iconLinks = [...doc.querySelectorAll<HTMLLinkElement>('link[rel~="icon"]')];
  const originalHrefs = new Map(iconLinks.map((link) => [link, link.getAttribute("href") ?? ""]));
  const faviconCache = new Map<string, Promise<string | null>>();

  const expectedTitle = () => titleWithTabBadge(baseTitle, count, latest);
  const applyTitle = () => {
    const next = expectedTitle();
    if (doc.title !== next) doc.title = next;
  };

  const observer =
    typeof MutationObserver === "undefined"
      ? null
      : new MutationObserver(() => {
          if (disposed || doc.title === expectedTitle()) return;
          baseTitle = stripTabBadge(doc.title) || baseTitle;
          applyTitle();
        });
  const titleElement = doc.querySelector("title");
  if (observer && titleElement) {
    observer.observe(titleElement, { childList: true, characterData: true, subtree: true });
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
      image.src = originalHrefs.values().next().value || "/favicon.png";
    });
    faviconCache.set(label, pending);
    return pending;
  };

  const applyFavicon = async (label: string, token: number) => {
    if (!label) {
      for (const link of iconLinks) link.setAttribute("href", originalHrefs.get(link) ?? "");
      return;
    }
    const href = await drawFavicon(label);
    if (disposed || token !== renderToken || !href) return;
    for (const link of iconLinks) link.setAttribute("href", href);
  };

  return {
    update(nextCount, nextLatest = "") {
      if (disposed) return;
      count = Math.max(0, Math.floor(nextCount) || 0);
      latest = count ? nextLatest : "";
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
      observer?.disconnect();
      doc.title = baseTitle;
      for (const link of iconLinks) link.setAttribute("href", originalHrefs.get(link) ?? "");
      try {
        void (navigator as NavigatorWithBadge).clearAppBadge?.().catch(() => undefined);
      } catch {
        // Ignore unsupported app-badge cleanup.
      }
    },
  };
}
