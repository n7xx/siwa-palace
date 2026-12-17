import { ApiError } from "./client";
import type { L7, PriceBreakdown, ReservationStatus } from "@/lib/booking/types";

/** Shared row-shape helpers for the public data and lazy mapper modules. */

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function invalidResponse(): ApiError {
  return new ApiError(200, "API returned an unexpected response shape", "invalid_response");
}

export function rows(value: unknown, key: string): Record<string, unknown>[] {
  if (!isRecord(value) || !Array.isArray(value[key])) throw invalidResponse();
  return value[key].map((row) => {
    if (!isRecord(row)) throw invalidResponse();
    return row;
  });
}

export function str(row: Record<string, unknown>, key: string): string {
  const value = row[key];
  return typeof value === "string" ? value : "";
}

export function requiredStr(row: Record<string, unknown>, key: string): string {
  const value = str(row, key);
  if (!value) throw invalidResponse();
  return value;
}

export function num(row: Record<string, unknown>, key: string): number {
  const value = Number(row[key]);
  return Number.isFinite(value) ? value : 0;
}

export function strArray(row: Record<string, unknown>, key: string): string[] {
  const value = row[key];
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
}

export const l7 = (value: unknown): L7 => ({
  en: "",
  ar: "",
  fr: "",
  de: "",
  it: "",
  es: "",
  ru: "",
  ...(isRecord(value) ? (value as Record<string, string>) : {}),
});

export const RESERVATION_STATUSES: ReservationStatus[] = [
  "pending",
  "awaiting_payment",
  "confirmed",
  "cancelled",
  "expired",
  "payment_failed",
  "refund_pending",
  "refunded",
];

export function toPrice(value: unknown): PriceBreakdown {
  if (!isRecord(value)) throw invalidResponse();
  return value as unknown as PriceBreakdown;
}

export function isoDate(value: unknown): string {
  return typeof value === "string" ? value.slice(0, 10) : "";
}
