import { ApiError, apiFetch, apiJson } from "./client";

/**
 * Typed client for the independent backend contracts that exist today
 * (backend/src/routes + the Better Auth handler under /api/auth/*).
 *
 * Rules:
 * - Every function here is only called behind independentApiEnabled();
 *   the legacy Supabase path never touches this module's network calls.
 * - Responses are shape-checked before use. A malformed payload throws
 *   ApiError("invalid_response") instead of flowing into the UI as
 *   trusted identity or data.
 * - No token is read from or written to web storage. The session is the
 *   backend's httpOnly cookie; reauth grants and invitation tokens are
 *   passed through memory only, exactly once, to their endpoint.
 */

export type ApiRole = "admin" | "staff";

export interface ApiUser {
  id: string;
  email: string;
  emailVerified: boolean;
}

export interface ApiProfile {
  full_name: string;
  phone: string;
  country: string;
  avatar_url: string;
}

export interface ApiMe {
  user: ApiUser;
  roles: ApiRole[];
  providers: string[];
  profile: ApiProfile | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function invalidResponse(): ApiError {
  return new ApiError(200, "API returned an unexpected response shape", "invalid_response");
}

function requireString(record: Record<string, unknown>, key: string): string {
  const value = record[key];
  if (typeof value !== "string") throw invalidResponse();
  return value;
}

function optionalString(record: Record<string, unknown>, key: string): string {
  const value = record[key];
  return typeof value === "string" ? value : "";
}

/** Validate a /api/me payload (also used for SSR identity seeding). */
export function parseApiMe(value: unknown): ApiMe {
  if (!isRecord(value) || !isRecord(value["user"])) throw invalidResponse();
  const user = value["user"];
  const rolesRaw = value["roles"];
  const providersRaw = value["providers"];
  if (!Array.isArray(rolesRaw) || !Array.isArray(providersRaw)) throw invalidResponse();
  const roles = rolesRaw.filter((r): r is ApiRole => r === "admin" || r === "staff");
  if (roles.length !== rolesRaw.length) throw invalidResponse();
  const providers = providersRaw.filter((p): p is string => typeof p === "string");
  if (providers.length !== providersRaw.length) throw invalidResponse();
  let profile: ApiProfile | null = null;
  if (value["profile"] !== null && value["profile"] !== undefined) {
    if (!isRecord(value["profile"])) throw invalidResponse();
    const p = value["profile"];
    profile = {
      full_name: optionalString(p, "full_name"),
      phone: optionalString(p, "phone"),
      country: optionalString(p, "country"),
      avatar_url: optionalString(p, "avatar_url"),
    };
  }
  return {
    user: {
      id: requireString(user, "id"),
      email: requireString(user, "email"),
      emailVerified: user["emailVerified"] === true,
    },
    roles,
    providers,
    profile,
  };
}

/** Current identity from the server session, or null when signed out. */
export async function fetchApiMe(): Promise<ApiMe | null> {
  try {
    return parseApiMe(await apiJson<unknown>("/me"));
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) return null;
    throw error;
  }
}

// ---------- Better Auth endpoints (/api/auth/*) ----------

function parseAuthUser(value: unknown): ApiUser {
  if (!isRecord(value) || !isRecord(value["user"])) throw invalidResponse();
  const user = value["user"];
  return {
    id: requireString(user, "id"),
    email: requireString(user, "email"),
    emailVerified: user["emailVerified"] === true,
  };
}

export async function apiSignInEmail(email: string, password: string): Promise<ApiUser> {
  return parseAuthUser(
    await apiJson<unknown>("/auth/sign-in/email", { json: { email, password } }),
  );
}

export async function apiSignUpEmail(
  name: string,
  email: string,
  password: string,
  callbackURL: string,
): Promise<ApiUser> {
  return parseAuthUser(
    await apiJson<unknown>("/auth/sign-up/email", {
      json: { name, email, password, callbackURL },
    }),
  );
}

export async function apiSignOut(): Promise<void> {
  await apiJson<unknown>("/auth/sign-out", { method: "POST", json: {} });
}

export async function apiRequestPasswordReset(email: string, redirectTo: string): Promise<void> {
  await apiJson<unknown>("/auth/request-password-reset", { json: { email, redirectTo } });
}

export async function apiResetPassword(token: string, newPassword: string): Promise<void> {
  await apiJson<unknown>("/auth/reset-password", { json: { token, newPassword } });
}

export async function apiSendVerificationEmail(email: string, callbackURL: string): Promise<void> {
  await apiJson<unknown>("/auth/send-verification-email", { json: { email, callbackURL } });
}

/**
 * Start a social sign-in. Returns the provider URL the browser must
 * navigate to. Only an https URL is accepted: a compromised or
 * misconfigured backend must not bounce the browser to a javascript:
 * or plain-http destination. Provider availability is decided by the
 * backend configuration; an unconfigured provider errors here.
 */
export async function apiSocialSignInUrl(
  provider: "google" | "apple",
  callbackURL: string,
  errorCallbackURL: string,
): Promise<string> {
  const value = await apiJson<unknown>("/auth/sign-in/social", {
    json: { provider, callbackURL, errorCallbackURL, disableRedirect: true },
  });
  if (!isRecord(value) || typeof value["url"] !== "string") throw invalidResponse();
  let url: URL;
  try {
    url = new URL(value["url"]);
  } catch {
    throw invalidResponse();
  }
  if (url.protocol !== "https:") throw invalidResponse();
  return url.toString();
}

// ---------- Account ----------

export interface ApiProfileInput {
  fullName: string;
  phone: string;
  country: string;
}

export async function apiUpdateProfile(input: ApiProfileInput): Promise<ApiProfile> {
  const value = await apiJson<unknown>("/me/profile", { method: "PATCH", json: input });
  if (!isRecord(value) || !isRecord(value["profile"])) throw invalidResponse();
  const p = value["profile"];
  return {
    full_name: optionalString(p, "full_name"),
    phone: optionalString(p, "phone"),
    country: optionalString(p, "country"),
    avatar_url: optionalString(p, "avatar_url"),
  };
}

/** One row of GET /api/me/reservations (ownership by guest_user_id only). */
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
  created_at: string;
}

export async function apiMyReservations(): Promise<ApiMyReservation[]> {
  const value = await apiJson<unknown>("/me/reservations");
  if (!isRecord(value) || !Array.isArray(value["reservations"])) throw invalidResponse();
  return value["reservations"].map((row) => {
    if (!isRecord(row)) throw invalidResponse();
    return {
      id: requireString(row, "id"),
      reference: requireString(row, "reference"),
      category_id: requireString(row, "category_id"),
      check_in: requireString(row, "check_in"),
      check_out: requireString(row, "check_out"),
      nights: Number(row["nights"]) || 0,
      rooms: Number(row["rooms"]) || 0,
      adults: Number(row["adults"]) || 0,
      children: Number(row["children"]) || 0,
      status: requireString(row, "status"),
      price: row["price"],
      created_at: optionalString(row, "created_at"),
    };
  });
}

export type ReauthPurpose = "sensitive" | "admin" | "link";

/** Exchange the account password for a hashed, single-use reauth grant. */
export async function apiReauth(
  password: string,
  purpose: ReauthPurpose,
  providerId?: "google" | "apple",
): Promise<string> {
  const value = await apiJson<unknown>("/reauth", {
    json: { password, purpose, ...(providerId ? { providerId } : {}) },
  });
  if (!isRecord(value) || typeof value["grant"] !== "string" || !value["grant"]) {
    throw invalidResponse();
  }
  return value["grant"];
}

export async function apiRevokeAllSessions(grant: string): Promise<void> {
  await apiJson<unknown>("/me/revoke-all-sessions", {
    method: "POST",
    json: {},
    headers: { "x-reauth-grant": grant },
  });
}

export async function apiBootstrapClaim(token: string, idempotencyKey: string): Promise<void> {
  await apiJson<unknown>("/bootstrap/claim", {
    json: { token },
    headers: { "idempotency-key": idempotencyKey },
  });
}

export async function apiAcceptInvitation(token: string): Promise<ApiRole> {
  const value = await apiJson<unknown>("/invitations/accept", {
    json: { token, accept: true },
  });
  if (!isRecord(value) || (value["role"] !== "admin" && value["role"] !== "staff")) {
    throw invalidResponse();
  }
  return value["role"];
}

// ---------- Public ----------

export interface ApiContactInput {
  name: string;
  email: string;
  phone: string;
  subject: string;
  message: string;
  captchaToken: string;
  clientRequestId: string;
}

export async function apiSubmitContact(input: ApiContactInput): Promise<void> {
  await apiJson<unknown>("/public/contact", { json: input });
}

export interface ApiStayInput {
  categoryId: string;
  ratePlanId: string;
  checkIn: string;
  checkOut: string;
  rooms: number;
  adults: number;
  children: number;
}

export interface ApiGuestInput {
  name: string;
  email: string;
  phone: string;
  country: string;
  arrivalTime: string;
  requests: string;
}

export interface ApiCreatedReservation {
  id: string;
  reference: string;
  email: string;
  status: string;
  price: unknown;
  replay: boolean;
}

function parseCreatedReservation(value: unknown): ApiCreatedReservation {
  if (!isRecord(value)) throw invalidResponse();
  return {
    id: requireString(value, "id"),
    reference: requireString(value, "reference"),
    email: requireString(value, "email"),
    status: requireString(value, "status"),
    price: value["price"],
    replay: value["replay"] === true,
  };
}

/**
 * Public booking creation. Pricing, availability, captcha (single-use,
 * fail-closed) and ownership are all decided server-side; the payload
 * carries no price, status or room assignment (strict backend schema).
 */
export async function apiCreateReservation(input: {
  clientRequestId: string;
  stay: ApiStayInput;
  guest: ApiGuestInput;
  captchaToken?: string;
  website?: string;
}): Promise<ApiCreatedReservation> {
  return parseCreatedReservation(
    await apiJson<unknown>("/public/reservations", {
      json: {
        ...input.stay,
        clientRequestId: input.clientRequestId,
        guest: input.guest,
        ...(input.captchaToken ? { captchaToken: input.captchaToken } : {}),
        website: input.website ?? "",
      },
    }),
  );
}

/** Staff-created booking (phone, walk-in, email); same server pricing. */
export async function apiCreateStaffReservation(input: {
  clientRequestId: string;
  stay: ApiStayInput;
  guest: ApiGuestInput;
  roomId?: string;
  status: "pending" | "confirmed";
  sourceChannel: "phone" | "walk_in" | "email" | "other";
  notes: string;
}): Promise<ApiCreatedReservation> {
  return parseCreatedReservation(
    await apiJson<unknown>("/admin/reservations", {
      json: {
        ...input.stay,
        clientRequestId: input.clientRequestId,
        guest: input.guest,
        ...(input.roomId ? { roomId: input.roomId } : {}),
        status: input.status,
        sourceChannel: input.sourceChannel,
        notes: input.notes,
      },
    }),
  );
}

/** Guest-safe reservation view rows from lookup/cancel (raw DB columns). */
export interface ApiGuestReservationView {
  reservation: Record<string, unknown>;
  payments: Record<string, unknown>[];
  category: { id: string; name: unknown; photos: string[] } | null;
  cancellable: boolean;
}

function parseGuestView(value: unknown): ApiGuestReservationView {
  if (!isRecord(value) || !isRecord(value["reservation"]) || !Array.isArray(value["payments"])) {
    throw invalidResponse();
  }
  const payments = value["payments"].map((row) => {
    if (!isRecord(row)) throw invalidResponse();
    return row;
  });
  let category: ApiGuestReservationView["category"] = null;
  if (isRecord(value["category"])) {
    const c = value["category"];
    category = {
      id: requireString(c, "id"),
      name: c["name"],
      photos: Array.isArray(c["photos"])
        ? c["photos"].filter((x): x is string => typeof x === "string")
        : [],
    };
  }
  return {
    reservation: value["reservation"],
    payments,
    category,
    cancellable: value["cancellable"] === true,
  };
}

export async function apiLookupReservation(
  reference: string,
  email: string,
): Promise<ApiGuestReservationView> {
  return parseGuestView(
    await apiJson<unknown>("/public/reservations/lookup", { json: { reference, email } }),
  );
}

export async function apiCancelReservation(
  reference: string,
  email: string,
): Promise<ApiGuestReservationView> {
  return parseGuestView(
    await apiJson<unknown>("/public/reservations/cancel", { json: { reference, email } }),
  );
}

export interface ApiQuote {
  price: unknown;
  nights: number;
  availableRooms: number;
  canBook: boolean;
  holdMinutes: number;
  checkInTime: string;
  checkOutTime: string;
}

export async function apiQuoteStay(stay: ApiStayInput): Promise<ApiQuote> {
  const value = await apiJson<unknown>("/public/quote", { json: stay });
  if (!isRecord(value)) throw invalidResponse();
  return {
    price: value["price"],
    nights: Number(value["nights"]) || 0,
    availableRooms: Number(value["availableRooms"]) || 0,
    canBook: value["canBook"] === true,
    holdMinutes: Number(value["holdMinutes"]) || 0,
    checkInTime: optionalString(value, "checkInTime"),
    checkOutTime: optionalString(value, "checkOutTime"),
  };
}

export interface ApiCategoryAvailability {
  categoryId: string;
  nights: Array<{ date: string; available: number }>;
}

/** Per-night sellable counts per active category (range capped at 92 nights). */
export async function apiPublicAvailability(
  from: string,
  to: string,
): Promise<ApiCategoryAvailability[]> {
  const value = await apiJson<unknown>(
    `/public/availability?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
  );
  if (!isRecord(value) || !Array.isArray(value["availability"])) throw invalidResponse();
  return value["availability"].map((entry) => {
    if (!isRecord(entry) || !Array.isArray(entry["nights"])) throw invalidResponse();
    return {
      categoryId: requireString(entry, "categoryId"),
      nights: entry["nights"].map((night) => {
        if (!isRecord(night)) throw invalidResponse();
        return {
          date: requireString(night, "date"),
          available: Math.max(0, Number(night["available"]) || 0),
        };
      }),
    };
  });
}

// ---------- Admin / staff ----------

export interface ApiContactMessage {
  id: string;
  name: string;
  email: string;
  phone: string;
  subject: string;
  message: string;
  status: "new" | "read" | "archived";
  created_at: string;
}

export async function apiListContactMessages(): Promise<ApiContactMessage[]> {
  const value = await apiJson<unknown>("/admin/contact-messages");
  if (!isRecord(value) || !Array.isArray(value["messages"])) throw invalidResponse();
  return value["messages"].map((row) => {
    if (!isRecord(row)) throw invalidResponse();
    const status = row["status"];
    if (status !== "new" && status !== "read" && status !== "archived") throw invalidResponse();
    return {
      id: requireString(row, "id"),
      name: optionalString(row, "name"),
      email: optionalString(row, "email"),
      phone: optionalString(row, "phone"),
      subject: optionalString(row, "subject"),
      message: optionalString(row, "message"),
      status,
      created_at: optionalString(row, "created_at"),
    };
  });
}

export async function apiSetContactMessageStatus(
  id: string,
  status: ApiContactMessage["status"],
): Promise<void> {
  await apiJson<unknown>(`/admin/contact-messages/${encodeURIComponent(id)}/status`, {
    method: "PATCH",
    json: { status },
  });
}

export interface ApiInvitationCreated {
  id: string;
  email: string;
  role: ApiRole;
  /** Raw token, returned once by the backend for delivery to the invitee. */
  token: string;
  expiresAt: string;
}

export async function apiCreateInvitation(
  email: string,
  role: ApiRole,
): Promise<ApiInvitationCreated> {
  const value = await apiJson<unknown>("/admin/invitations", { json: { email, role } });
  if (!isRecord(value) || (value["role"] !== "admin" && value["role"] !== "staff")) {
    throw invalidResponse();
  }
  return {
    id: requireString(value, "id"),
    email: requireString(value, "email"),
    role: value["role"],
    token: requireString(value, "token"),
    expiresAt: optionalString(value, "expiresAt"),
  };
}

export async function apiRevokeInvitation(id: string): Promise<void> {
  await apiJson<unknown>(`/admin/invitations/${encodeURIComponent(id)}/revoke`, {
    method: "POST",
    json: {},
  });
}

export async function apiRevokeRole(userId: string, role: ApiRole, grant: string): Promise<void> {
  await apiJson<unknown>("/admin/roles/revoke", {
    json: { userId, role },
    headers: { "x-reauth-grant": grant },
  });
}

export async function apiRevokeUserSessions(userId: string, grant: string): Promise<void> {
  await apiJson<unknown>(`/admin/users/${encodeURIComponent(userId)}/revoke-sessions`, {
    method: "POST",
    json: {},
    headers: { "x-reauth-grant": grant },
  });
}

/** Full reservation row as returned by GET /api/admin/reservations (staff). */
export type ApiAdminReservationRow = Record<string, unknown>;

export async function apiListAdminReservations(): Promise<ApiAdminReservationRow[]> {
  const value = await apiJson<unknown>("/admin/reservations?limit=50");
  if (!isRecord(value) || !Array.isArray(value["reservations"])) throw invalidResponse();
  return value["reservations"].map((row) => {
    if (!isRecord(row)) throw invalidResponse();
    return row;
  });
}

export async function apiSetAdminReservationStatus(id: string, status: string): Promise<void> {
  await apiJson<unknown>(`/admin/reservations/${encodeURIComponent(id)}/status`, {
    method: "PATCH",
    json: { status },
  });
}

// ---------- Admin CRUD / settings / payments / directory ----------

export type ApiCrudResource =
  | "room-categories"
  | "physical-rooms"
  | "rate-plans"
  | "inventory-blocks"
  | "site-content"
  | "faqs"
  | "gallery-items";

function parseItems(value: unknown): Record<string, unknown>[] {
  if (!isRecord(value) || !Array.isArray(value["items"])) throw invalidResponse();
  return value["items"].map((row) => {
    if (!isRecord(row)) throw invalidResponse();
    return row;
  });
}

function parseItem(value: unknown): Record<string, unknown> {
  if (!isRecord(value) || !isRecord(value["item"])) throw invalidResponse();
  return value["item"];
}

/** Full list via offset pagination (backend caps each page at 100). */
export async function apiListAll(path: string): Promise<Record<string, unknown>[]> {
  const all: Record<string, unknown>[] = [];
  for (let offset = 0; ; offset += 100) {
    const page = parseItems(await apiJson<unknown>(`${path}?limit=100&offset=${offset}`));
    all.push(...page);
    if (page.length < 100) return all;
  }
}

export const apiListResource = (resource: ApiCrudResource) => apiListAll(`/admin/${resource}`);

export async function apiCreateResource(
  resource: ApiCrudResource,
  body: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  return parseItem(await apiJson<unknown>(`/admin/${resource}`, { json: body }));
}

export async function apiPatchResource(
  resource: ApiCrudResource,
  id: string,
  body: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  return parseItem(
    await apiJson<unknown>(`/admin/${resource}/${encodeURIComponent(id)}`, {
      method: "PATCH",
      json: body,
    }),
  );
}

export async function apiDeleteResource(resource: ApiCrudResource, id: string): Promise<void> {
  await apiJson<unknown>(`/admin/${resource}/${encodeURIComponent(id)}`, { method: "DELETE" });
}

export type ApiSettingsResource = "booking-settings" | "site-settings" | "notification-settings";

export async function apiGetSettings(
  resource: ApiSettingsResource,
): Promise<Record<string, unknown> | null> {
  const value = await apiJson<unknown>(`/admin/${resource}`);
  if (!isRecord(value)) throw invalidResponse();
  return isRecord(value["item"]) ? value["item"] : null;
}

export async function apiPatchSettings(
  resource: ApiSettingsResource,
  body: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  return parseItem(await apiJson<unknown>(`/admin/${resource}`, { method: "PATCH", json: body }));
}

export async function apiCreatePayment(
  body: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  return parseItem(await apiJson<unknown>("/admin/payments", { json: body }));
}

export async function apiPatchPaymentStatus(id: string, status: string): Promise<void> {
  await apiJson<unknown>(`/admin/payments/${encodeURIComponent(id)}`, {
    method: "PATCH",
    json: { status },
  });
}

/** Staff reservation patch: notes, assignee and room assignment only. */
export async function apiPatchAdminReservation(
  id: string,
  body: { notes?: string; assignedTo?: string | null; roomId?: string | null },
): Promise<void> {
  await apiJson<unknown>(`/admin/reservations/${encodeURIComponent(id)}`, {
    method: "PATCH",
    json: body,
  });
}

export interface ApiDashboardCounts {
  counts: Record<string, number>;
  adminCounts?: Record<string, number>;
}

export async function apiDashboard(): Promise<ApiDashboardCounts> {
  const value = await apiJson<unknown>("/admin/dashboard");
  if (!isRecord(value) || !isRecord(value["counts"])) throw invalidResponse();
  const numbers = (row: Record<string, unknown>) =>
    Object.fromEntries(Object.entries(row).map(([k, v]) => [k, Number(v) || 0]));
  return {
    counts: numbers(value["counts"]),
    ...(isRecord(value["adminCounts"]) ? { adminCounts: numbers(value["adminCounts"]) } : {}),
  };
}

export interface ApiAdminUser {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  createdAt: string;
  roles: ApiRole[];
}

export async function apiListUsers(): Promise<ApiAdminUser[]> {
  const rows = await apiListAll("/admin/users");
  return rows.map((row) => ({
    id: requireString(row, "id"),
    name: optionalString(row, "name"),
    email: optionalString(row, "email"),
    emailVerified: row["email_verified"] === true,
    createdAt: optionalString(row, "created_at"),
    roles: Array.isArray(row["roles"])
      ? row["roles"].filter((r): r is ApiRole => r === "admin" || r === "staff")
      : [],
  }));
}

export interface ApiAdminInvitation {
  id: string;
  email: string;
  role: ApiRole;
  status: string;
  expiresAt: string;
  createdAt: string;
}

export async function apiListInvitations(): Promise<ApiAdminInvitation[]> {
  const rows = await apiListAll("/admin/invitations");
  return rows.map((row) => {
    if (row["role"] !== "admin" && row["role"] !== "staff") throw invalidResponse();
    return {
      id: requireString(row, "id"),
      email: optionalString(row, "email"),
      role: row["role"],
      status: optionalString(row, "status"),
      expiresAt: optionalString(row, "expires_at"),
      createdAt: optionalString(row, "created_at"),
    };
  });
}

// ---------- Storage (admin media) ----------

export interface ApiUploadedObject {
  id: string;
  /** Durable storage:// reference for gallery/category persistence. */
  ref: string;
  /** Short-lived signed download path (5 minutes), for immediate preview. */
  signedUrl: string;
}

/**
 * Upload one image/video. The backend validates magic bytes against the
 * declared type and caps size; the returned storage:// reference is what
 * gallery items and category photos persist (public projections resolve
 * it to a fresh signed URL per response).
 */
export async function apiUploadStorageObject(file: File): Promise<ApiUploadedObject> {
  const response = await apiFetch(
    `/admin/storage/objects?filename=${encodeURIComponent(file.name)}`,
    {
      method: "POST",
      headers: { "Content-Type": file.type },
      body: file,
      timeoutMs: 120_000,
    } as Parameters<typeof apiFetch>[1],
  );
  const value: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const code = isRecord(value) && typeof value["error"] === "string" ? value["error"] : undefined;
    throw new ApiError(response.status, `Upload failed with status ${response.status}`, code);
  }
  if (!isRecord(value) || !isRecord(value["object"])) throw invalidResponse();
  const id = requireString(value["object"], "id");
  return { id, ref: `storage://${id}`, signedUrl: optionalString(value, "signedUrl") };
}

export async function apiSignStorageObject(id: string): Promise<string> {
  const value = await apiJson<unknown>(`/admin/storage/objects/${encodeURIComponent(id)}/sign`, {
    method: "POST",
    json: {},
  });
  if (!isRecord(value) || typeof value["signedUrl"] !== "string") throw invalidResponse();
  return value["signedUrl"];
}
