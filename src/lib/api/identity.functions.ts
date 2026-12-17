import { createServerFn } from "@tanstack/react-start";
import { getRequest, setResponseHeader } from "@tanstack/react-start/server";
import { independentApiEnabled } from "./config";
import { parseApiMe, type ApiMe } from "./contracts-core";

/**
 * SSR identity for the independent backend.
 *
 * The root route loader calls this so the first HTML already knows the
 * signed-in user and roles instead of rendering as anonymous and
 * flipping after hydration. The request's cookies are forwarded through
 * the same allowlisted proxy the browser uses (in-process), so cookie
 * filtering, upstream validation and error shaping stay identical; the
 * backend address and the session cookie never reach the browser.
 *
 * Returns null when the cutover flag is off, when no backend session
 * cookie is present, or when the backend does not recognize the
 * session. A backend outage also yields null here: SSR must not fail
 * the whole page because identity lookup is down, and the client-side
 * provider re-verifies against /api/me after mount.
 */
export const getSsrIdentity = createServerFn({ method: "GET" }).handler(
  async (): Promise<ApiMe | null> => {
    if (!independentApiEnabled()) return null;
    const request = getRequest();
    const cookie = request?.headers.get("cookie") ?? "";
    if (!/(?:^|;\s*)(?:__Secure-|__Host-)?siwa\./.test(cookie)) return null;
    // Only a request carrying a session cookie can produce personalized
    // HTML. Marking every anonymous document no-store also blocked HTML
    // compression and any shared caching for public pages.
    setResponseHeader("Cache-Control", "no-store");
    setResponseHeader("Vary", "Cookie");
    try {
      const { handleApiProxy } = await import("./proxy.server");
      const origin = new URL(request.url).origin;
      const response = await handleApiProxy(
        new Request(`${origin}/api/me`, {
          headers: { accept: "application/json", cookie },
        }),
      );
      if (!response.ok) return null;
      return parseApiMe(await response.json());
    } catch {
      return null;
    }
  },
);
