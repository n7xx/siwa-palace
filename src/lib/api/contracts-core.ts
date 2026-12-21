import { ApiError, apiJson } from "./client";

/**
 * The small contract surface every public page needs at startup:
 * session identity, sign-out and anonymous availability.
 *
 * Keep account, booking-write and admin contracts in contracts.ts.
 * Rolldown emits that module as a shared chunk for the lazy routes
 * that use it; importing it from the root providers made every home
 * visitor preload the whole admin/account contract surface too.
 */

export type ApiRole = "admin" | "staff" | "viewer";

export function isApiRole(value: unknown): value is ApiRole {
  return value === "admin" || value === "staff" || value === "viewer";
}

export interface ApiUser {
  id: string;
  email: string;
  emailVerified: boolean;
  username?: string | null;
  credentialKind?: "username" | "email" | null;
  mustChangePassword?: boolean;
}

export interface ApiProfile {
  full_name: string;
  phone: string;
  country: string;
  avatar_url: string;
  job_title?: string;
  department?: string;
  bio?: string;
}

export interface ApiMe {
  user: ApiUser;
  roles: ApiRole[];
  providers: string[];
  profile: ApiProfile | null;
}

export function isApiRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function invalidApiResponse(): ApiError {
  return new ApiError(200, "API returned an unexpected response shape", "invalid_response");
}

export function requireApiString(record: Record<string, unknown>, key: string): string {
  const value = record[key];
  if (typeof value !== "string") throw invalidApiResponse();
  return value;
}

export function optionalApiString(record: Record<string, unknown>, key: string): string {
  const value = record[key];
  return typeof value === "string" ? value : "";
}

/** Validate a /api/me payload (also used for SSR identity seeding). */
export function parseApiMe(value: unknown): ApiMe | null {
  if (!isApiRecord(value)) throw invalidApiResponse();
  // Anonymous session probe: 200 with a null user, empty roles/providers.
  if (value["user"] === null) {
    const rolesRaw = value["roles"];
    const providersRaw = value["providers"];
    if (!Array.isArray(rolesRaw) || rolesRaw.length !== 0) throw invalidApiResponse();
    if (!Array.isArray(providersRaw) || providersRaw.length !== 0) throw invalidApiResponse();
    return null;
  }
  if (!isApiRecord(value["user"])) throw invalidApiResponse();
  const user = value["user"];
  const rolesRaw = value["roles"];
  const providersRaw = value["providers"];
  if (!Array.isArray(rolesRaw) || !Array.isArray(providersRaw)) throw invalidApiResponse();
  const roles = rolesRaw.filter(isApiRole);
  if (roles.length !== rolesRaw.length) throw invalidApiResponse();
  const providers = providersRaw.filter((p): p is string => typeof p === "string");
  if (providers.length !== providersRaw.length) throw invalidApiResponse();
  let profile: ApiProfile | null = null;
  if (value["profile"] !== null && value["profile"] !== undefined) {
    if (!isApiRecord(value["profile"])) throw invalidApiResponse();
    const p = value["profile"];
    profile = {
      full_name: optionalApiString(p, "full_name"),
      phone: optionalApiString(p, "phone"),
      country: optionalApiString(p, "country"),
      avatar_url: optionalApiString(p, "avatar_url"),
      job_title: optionalApiString(p, "job_title"),
      department: optionalApiString(p, "department"),
      bio: optionalApiString(p, "bio"),
    };
  }
  return {
    user: {
      id: requireApiString(user, "id"),
      email: requireApiString(user, "email"),
      emailVerified: user["emailVerified"] === true,
      ...(typeof user["username"] === "string" ? { username: user["username"] } : {}),
      ...(user["credentialKind"] === "username" || user["credentialKind"] === "email"
        ? { credentialKind: user["credentialKind"] }
        : {}),
      ...(user["mustChangePassword"] === true ? { mustChangePassword: true } : {}),
    },
    roles,
    providers,
    profile,
  };
}

/** Current identity from the server session, or null when signed out. */
export async function fetchApiMe(timeoutMs: number | unknown = 8_000): Promise<ApiMe | null> {
  // Also used directly as a React Query queryFn, which passes a context
  // object instead of a timeout; only a numeric argument bounds the call.
  const boundedTimeoutMs = typeof timeoutMs === "number" ? timeoutMs : 8_000;
  try {
    return parseApiMe(await apiJson<unknown>("/me", { timeoutMs: boundedTimeoutMs }));
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) return null;
    throw error;
  }
}

export async function apiSignOut(): Promise<void> {
  await apiJson<unknown>("/auth/sign-out", { method: "POST", json: {} });
}

export interface ApiMyReservation {
  id: string;
  reference: string;
  category_id: string;
  check_in: string;
  check_out: string;
  nights: number;
  rooms: number;
  adults: number;
  children: number;
  status: string;
  price: unknown;
  rate_plan_snapshot: unknown;
  /** Settled-money summary from the backend; null on older backends. */
  payment: {
    collectedMinor: number;
    refundedMinor: number;
    netMinor: number;
    outstandingMinor: number;
  } | null;
  created_at: string;
  payment_due_at?: string | null;
  payment_link_url?: string | null;
  payment_link_issued_at?: string | null;
  payment_link_sent_at?: string | null;
  payment_link_seen_at?: string | null;
}

/** Guest-safe reservation view rows from lookup (raw DB columns). */
export interface ApiGuestReservationView {
  reservation: Record<string, unknown>;
  payments: Record<string, unknown>[];
  category: { id: string; name: unknown; photos: string[] } | null;
  /** Legacy alias of changeRequestable. */
  cancellable: boolean;
  changeRequestable: boolean;
}

export interface ApiCategoryAvailability {
  categoryId: string;
  nights: Array<{ date: string; available: number }>;
}

/** Per-night sellable counts per active category (range capped at 366 nights). */
export async function apiPublicAvailability(
  from: string,
  to: string,
): Promise<ApiCategoryAvailability[]> {
  const value = await apiJson<unknown>(
    `/public/availability?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
  );
  if (!isApiRecord(value) || !Array.isArray(value["availability"])) throw invalidApiResponse();
  return value["availability"].map((entry) => {
    if (!isApiRecord(entry) || !Array.isArray(entry["nights"])) throw invalidApiResponse();
    return {
      categoryId: requireApiString(entry, "categoryId"),
      nights: entry["nights"].map((night) => {
        if (!isApiRecord(night)) throw invalidApiResponse();
        return {
          date: requireApiString(night, "date"),
          available: Math.max(0, Number(night["availableRooms"] ?? night["available"]) || 0),
        };
      }),
    };
  });
}
