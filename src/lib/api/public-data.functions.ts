import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { independentApiEnabled } from "./config";

const PUBLIC_PATHS = new Set([
  "/",
  "/rooms",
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

/** Raw public JSON; the root loader parses it with the shared mappers. */
export interface SsrPublicData {
  siteJson: string;
  roomsJson: string;
}

/**
 * SSR seed for public pages: published content, FAQs, gallery, room
 * categories, rates and inventory counts in the first HTML, so
 * crawlers and answer engines read prices and rooms without waiting
 * for JavaScript. Fetched through the same allowlisted proxy the
 * browser uses; any failure returns null and the client refresh
 * fills the page exactly as before.
 */
export const getSsrPublicData = createServerFn({ method: "GET" }).handler(
  async (): Promise<SsrPublicData | null> => {
    if (!independentApiEnabled()) return null;
    const request = getRequest();
    if (!request) return null;
    const url = new URL(request.url);
    const isPublic = PUBLIC_PATHS.has(url.pathname) || url.pathname.startsWith("/rooms/");
    if (!isPublic) return null;
    try {
      const { handleApiProxy } = await import("./proxy.server");
      const fetchPublic = async (path: string): Promise<unknown> => {
        const response = await handleApiProxy(
          new Request(`${url.origin}${path}`, {
            headers: { accept: "application/json" },
          }),
        );
        if (!response.ok) throw new Error(`public_data_${response.status}`);
        return response.json();
      };
      const [site, rooms] = await Promise.all([
        fetchPublic("/api/public/site"),
        fetchPublic("/api/public/rooms"),
      ]);
      return { siteJson: JSON.stringify(site), roomsJson: JSON.stringify(rooms) };
    } catch {
      return null;
    }
  },
);
