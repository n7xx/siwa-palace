import "./lib/error-capture";

import { handleApiProxy, isApiProxyRequest } from "./lib/api/proxy.server";
import { consumeLastCapturedError } from "./lib/error-capture";
import {
  normalizeRawNotFoundResponse,
  recoverKnownAdminDeepLink,
  renderErrorPage,
} from "./lib/error-page";
import { compressHtmlResponse } from "./lib/html-compression.server";
import {
  applySecurityHeaders,
  canonicalHostRedirect,
  crawlerResponse,
  isSoft404Path,
  isStagingOnlyPath,
  legacyRoomRedirect,
  localePrefixRedirect,
} from "./lib/security-headers.server";
import { stagingAccessResponse } from "./lib/staging-access.server";

type ServerEntry = {
  fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response> | Response;
};

let serverEntryPromise: Promise<ServerEntry> | undefined;

async function getServerEntry(): Promise<ServerEntry> {
  if (!serverEntryPromise) {
    serverEntryPromise = import("@tanstack/react-start/server-entry").then(
      (m) => (m.default ?? m) as ServerEntry,
    );
  }
  return serverEntryPromise;
}

// h3 swallows in-handler throws into a normal 500 Response with body
// {"unhandled":true,"message":"HTTPError"} — try/catch alone never fires for those.
async function normalizeCatastrophicSsrResponse(response: Response): Promise<Response> {
  if (response.status < 500) return response;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return response;

  const body = await response.clone().text();
  if (!isH3SwallowedErrorBody(body)) return response;

  console.error(consumeLastCapturedError() ?? new Error(`h3 swallowed SSR error: ${body}`));
  return new Response(renderErrorPage(500), {
    status: 500,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

function isH3SwallowedErrorBody(body: string): boolean {
  try {
    const payload = JSON.parse(body) as { unhandled?: unknown; message?: unknown };
    return payload.unhandled === true && payload.message === "HTTPError";
  } catch {
    return false;
  }
}

export default {
  async fetch(request: Request, env: unknown, ctx: unknown) {
    try {
      // Production www canonicalizes to the apex before anything else:
      // auth trusts only the apex origin, so a www sign-in page could
      // never start Google sign-in successfully.
      const canonicalRedirect = canonicalHostRedirect(request);
      if (canonicalRedirect) return applySecurityHeaders(canonicalRedirect, request);
      const localeRedirect = localePrefixRedirect(request);
      if (localeRedirect) return applySecurityHeaders(localeRedirect, request);
      const legacyRoom = legacyRoomRedirect(request);
      if (legacyRoom) return applySecurityHeaders(legacyRoom, request);
      // Same-origin /api goes to the independent backend on the private
      // network (allowlisted proxy; see lib/api/proxy.server.ts). Everything
      // else is the SSR app. The backend address never reaches the browser.
      // Source maps are not published; answer direct probes generically
      // before routing so no original source tree can be reconstructed.
      if (new URL(request.url).pathname.toLowerCase().endsWith(".map")) {
        return applySecurityHeaders(
          new Response(request.method === "HEAD" ? null : renderErrorPage(404), {
            status: 404,
            headers: { "content-type": "text/html; charset=utf-8" },
          }),
          request,
        );
      }
      if (isSoft404Path(request)) {
        return applySecurityHeaders(
          new Response(renderErrorPage(404), {
            status: 404,
            headers: { "content-type": "text/html; charset=utf-8" },
          }),
          request,
        );
      }
      // The staging dashboard sign-in page exists only in staging; in
      // production (and every other environment) it is a plain 404, so
      // guests never reach an internal sign-in surface. In staging the
      // private staging gate below protects it.
      if (isStagingOnlyPath(request)) {
        return applySecurityHeaders(
          new Response(request.method === "HEAD" ? null : renderErrorPage(404), {
            status: 404,
            headers: { "content-type": "text/html; charset=utf-8" },
          }),
          request,
        );
      }
      const stagingAccess = await stagingAccessResponse(request);
      if (stagingAccess) return applySecurityHeaders(stagingAccess, request);
      const crawler = crawlerResponse(request);
      if (crawler) return crawler;
      if (isApiProxyRequest(request)) {
        return applySecurityHeaders(await handleApiProxy(request), request);
      }
      const handler = await getServerEntry();
      const response = await handler.fetch(request, env, ctx);
      // Direct entry to /auth and /account is served by the router; an
      // unknown path must still show the styled 404, never raw text.
      const recovered = await recoverKnownAdminDeepLink(response, request, (shellRequest) =>
        handler.fetch(shellRequest, env, ctx),
      );
      const normalized = await normalizeRawNotFoundResponse(
        await normalizeCatastrophicSsrResponse(recovered),
        request,
      );
      return compressHtmlResponse(request, applySecurityHeaders(normalized, request));
    } catch (error) {
      console.error(error);
      return applySecurityHeaders(
        new Response(renderErrorPage(500), {
          status: 500,
          headers: { "content-type": "text/html; charset=utf-8" },
        }),
        request,
      );
    }
  },
};
