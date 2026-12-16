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
