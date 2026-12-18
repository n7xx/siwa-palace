import type { FastifyReply } from "fastify";
import type { ZodError } from "zod";
import { deny, type FieldDetail } from "./identity.js";

export type { FieldDetail };

/**
 * Safe field-level validation details for API clients.
 *
 * Only the field path and a stable machine code leave the server. Submitted
 * values and raw Zod messages are deliberately omitted so validation errors
 * cannot echo personal data or internal schema wording back to a caller.
 */
export function validationFieldDetails(error: ZodError): FieldDetail[] {
  const details: FieldDetail[] = [];
  const seen = new Set<string>();
  for (const issue of error.issues) {
    const path = issue.path.length ? issue.path.map(String).join(".") : "body";
    const code = issue.code;
    const key = `${path}:${code}`;
    if (seen.has(key)) continue;
    seen.add(key);
    details.push({ path, code });
    if (details.length >= 50) break;
  }
  return details;
}

export function denyValidation(
  reply: FastifyReply,
  status: number,
  error: string,
  zodError: ZodError,
): FastifyReply {
  return deny(reply, status, error, validationFieldDetails(zodError));
}

export function fieldDetail(path: string, code: string): FieldDetail[] {
  return [{ path, code }];
}

const UUID_RE = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

/**
 * Route params that land in a PostgreSQL uuid column must be checked before
 * the query: a malformed value otherwise surfaces as a 22P02 cast error and
 * a 500 instead of a client error.
 */
export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_RE.test(value);
}

/**
 * Boolean list filters accept exactly "true"/"false". Anything else (or a
 * repeated param, which Fastify parses as an array) is invalid instead of
 * being handed to a boolean column and failing the cast with a 500.
 * Returns undefined when the filter is absent.
 */
export function parseBooleanFilter(value: unknown): boolean | undefined | null {
  if (value === undefined) return undefined;
  if (value === "true") return true;
  if (value === "false") return false;
  return null;
}
