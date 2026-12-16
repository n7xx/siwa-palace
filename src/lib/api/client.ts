import { buildApiUrl } from "./config";

/**
 * Minimal fetch client for the future same-origin backend API.
 *
 * Rules this client enforces for every caller:
 * - Requests go to relative paths under the API base path only (see
 *   config.ts); there is no way to pass an absolute or cross-origin URL.
 * - Credentials mode is fixed to "same-origin", so the session cookie set
 *   by the backend auth layer is sent to this origin and nowhere else.
 *   No bearer token is read from or written to web storage here; adding
 *   token handling is an auth-design decision that needs its own review.
 * - JSON in, JSON out, with a bounded timeout so a hung backend cannot
 *   hang the page forever.
 *
 * App callers use this client only behind the cutover flag in config.ts
 * (independentApiEnabled). The same-origin /api proxy that serves these
 * calls lives in proxy.server.ts.
 */

export interface ApiFieldDetail {
  path: string;
  code: string;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string | undefined;
  readonly fields: ApiFieldDetail[];

  constructor(status: number, message: string, code?: string, fields: ApiFieldDetail[] = []) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

export interface ApiRequestOptions extends Omit<RequestInit, "body" | "credentials"> {
  /** Value serialized as the JSON request body. */
  json?: unknown;
  /** Abort after this many milliseconds. Default 15000; 0 disables. */
  timeoutMs?: number;
}

const DEFAULT_TIMEOUT_MS = 15_000;

export async function apiFetch(path: string, options: ApiRequestOptions = {}): Promise<Response> {
  const { json, timeoutMs = DEFAULT_TIMEOUT_MS, signal, headers, ...init } = options;
  const finalHeaders = new Headers(headers);
  if (!finalHeaders.has("Accept")) finalHeaders.set("Accept", "application/json");
  let body: string | undefined;
  if (json !== undefined) {
    if (!finalHeaders.has("Content-Type")) {
      finalHeaders.set("Content-Type", "application/json");
    }
    body = JSON.stringify(json);
  }

  const controller = new AbortController();
  const onCallerAbort = () => controller.abort(signal?.reason);
  if (signal) {
    if (signal.aborted) controller.abort(signal.reason);
    else signal.addEventListener("abort", onCallerAbort, { once: true });
  }
  const timer =
    timeoutMs > 0
      ? setTimeout(
          () => controller.abort(new DOMException("API request timed out", "TimeoutError")),
          timeoutMs,
        )
      : undefined;

  try {
    return await fetch(buildApiUrl(path), {
      ...init,
      method: init.method ?? (json !== undefined ? "POST" : "GET"),
      headers: finalHeaders,
      ...(body !== undefined ? { body } : {}),
      credentials: "same-origin",
      signal: controller.signal,
    });
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    if (signal) signal.removeEventListener("abort", onCallerAbort);
  }
}

/**
 * Call the API and parse a JSON response.
 *
 * Non-2xx responses throw ApiError with the HTTP status and, when the
 * backend returns the agreed error envelope ({ error: { code, message } }
 * or a flat { code, message }), its code and message. A 204 response
 * resolves to undefined.
 */
export async function apiJson<T>(path: string, options: ApiRequestOptions = {}): Promise<T> {
  const response = await apiFetch(path, options);
  if (response.status === 204) return undefined as T;
  const text = await response.text();
  let parsed: unknown;
  if (text !== "") {
    try {
      parsed = JSON.parse(text);
    } catch {
      if (response.ok) {
        throw new ApiError(response.status, "API returned a non-JSON response", "invalid_response");
      }
    }
  }
  if (!response.ok) {
    const envelope = extractErrorEnvelope(parsed);
    throw new ApiError(
      response.status,
      envelope.message ?? `API request failed with status ${response.status}`,
      envelope.code,
      envelope.fields,
    );
  }
  return parsed as T;
}

function extractErrorEnvelope(parsed: unknown): {
  code?: string;
  message?: string;
  fields: ApiFieldDetail[];
} {
  if (typeof parsed !== "object" || parsed === null) return { fields: [] };
  const record = parsed as Record<string, unknown>;
  const fields = Array.isArray(record["fields"])
    ? record["fields"]
        .filter(
          (field): field is Record<string, unknown> =>
            typeof field === "object" && field !== null && !Array.isArray(field),
        )
        .map((field) => ({
          path: typeof field["path"] === "string" ? field["path"] : "body",
          code: typeof field["code"] === "string" ? field["code"] : "invalid",
        }))
        .slice(0, 50)
    : [];
  // The independent backend denies with { error: "<code>", fields? }; the
  // proxy uses { error: { code, message } } and Better Auth a flat shape.
  if (typeof record["error"] === "string") return { code: record["error"], fields };
  const nested =
    typeof record["error"] === "object" && record["error"] !== null
      ? (record["error"] as Record<string, unknown>)
      : record;
  return {
    ...(typeof nested["code"] === "string" ? { code: nested["code"] } : {}),
    ...(typeof nested["message"] === "string" ? { message: nested["message"] } : {}),
    fields,
  };
}
