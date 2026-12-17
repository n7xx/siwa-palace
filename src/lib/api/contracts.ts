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

export type ApiSocialProvider = "google" | "apple";

/**
 * Only an https provider URL is accepted: a compromised or
 * misconfigured backend must not bounce the browser to a javascript:
 * or plain-http destination.
 */
function parseProviderUrl(value: unknown): string {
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

/**
 * Start a social sign-in. Returns the provider URL the browser must
 * navigate to. Provider availability is decided by the backend
 * configuration; an unconfigured provider errors here.
 */
export async function apiSocialSignInUrl(
  provider: ApiSocialProvider,
  callbackURL: string,
  errorCallbackURL: string,
): Promise<string> {
  return parseProviderUrl(
    await apiJson<unknown>("/auth/sign-in/social", {
      json: { provider, callbackURL, errorCallbackURL, disableRedirect: true },
    }),
  );
}

/**
 * Start explicitly linking a social provider to the signed-in account.
 * The caller must first mint a single-use link reauth grant with
 * apiReauth(password, "link", provider); the backend refuses the link
 * at OAuth callback time when no live grant exists, when either email
 * is unverified, or when the provider is already linked. There is no
 * implicit linking on a matching email.
 */
export async function apiLinkSocialUrl(
  provider: ApiSocialProvider,
  callbackURL: string,
  errorCallbackURL: string,
): Promise<string> {
  return parseProviderUrl(
    await apiJson<unknown>("/auth/link-social", {
      json: { provider, callbackURL, errorCallbackURL, disableRedirect: true },
    }),
  );
}

/** One login method row from GET /api/auth/list-accounts. */
export interface ApiLinkedAccount {
  /** Better Auth account row id; this is what unlink takes. */
  id: string;
  providerId: string;
  accountId: string;
}

export async function apiListLinkedAccounts(): Promise<ApiLinkedAccount[]> {
  const value = await apiJson<unknown>("/auth/list-accounts");
  if (!Array.isArray(value)) throw invalidResponse();
  return value.map((row) => {
    if (!isRecord(row)) throw invalidResponse();
    return {
      id: requireString(row, "id"),
      providerId: requireString(row, "providerId"),
      accountId: optionalString(row, "accountId"),
    };
  });
}

/**
 * Unlink one login method by its account row id. The backend refuses
 * to unlink the last remaining method and requires a fresh session
 * (signed in within the backend fresh-age window); a stale session
 * fails with code SESSION_NOT_FRESH instead of unlinking.
 */
export async function apiUnlinkAccount(accountRowId: string): Promise<void> {
  const value = await apiJson<unknown>("/auth/unlink-account", {
    json: { accountId: accountRowId },
  });
  if (!isRecord(value) || value["status"] !== true) throw invalidResponse();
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
  rate_plan_snapshot: unknown;
  /** Settled-money summary from the backend; null on older backends. */
  payment: {
    collectedMinor: number;
    refundedMinor: number;
    netMinor: number;
    outstandingMinor: number;
  } | null;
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
      rate_plan_snapshot: row["rate_plan_snapshot"] ?? null,
      payment: isRecord(row["payment"])
        ? {
            collectedMinor: Number(row["payment"]["collectedMinor"]) || 0,
            refundedMinor: Number(row["payment"]["refundedMinor"]) || 0,
            netMinor: Number(row["payment"]["netMinor"]) || 0,
            outstandingMinor: Number(row["payment"]["outstandingMinor"]) || 0,
          }
        : null,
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

/** Per-night sellable counts per active category (range capped at 366 nights). */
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
          available: Math.max(0, Number(night["availableRooms"] ?? night["available"]) || 0),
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

/** Offset page request for staff queues; backend caps limit at 100. */
export interface ApiPageOptions {
  limit?: number;
  offset?: number;
  status?: string;
}

export interface ApiPage<T> {
  items: T[];
  limit: number;
  offset: number;
  total: number;
  hasMore: boolean;
}

function pageQuery(options: ApiPageOptions): string {
  const params = new URLSearchParams();
  if (options.limit !== undefined) params.set("limit", String(options.limit));
  if (options.offset !== undefined) params.set("offset", String(options.offset));
  if (options.status !== undefined) params.set("status", options.status);
  const query = params.toString();
  return query ? `?${query}` : "";
}

function parsePage<T>(value: Record<string, unknown>, items: T[]): ApiPage<T> {
  // Tolerate a pre-pagination backend response (rows only).
  const limit = Number(value["limit"]) || 50;
  const offset = Number(value["offset"]) || 0;
  const total = Number(value["total"]) || items.length;
  return {
    items,
    limit,
    offset,
    total,
    hasMore:
      typeof value["hasMore"] === "boolean" ? value["hasMore"] : offset + items.length < total,
  };
}

/** Backend page cap for staff queues and admin CRUD lists. */
const PAGE_SIZE = 100;
/** Hard bound for fetch-all loops: 100 pages = 10,000 rows. */
const MAX_PAGES = 100;

/**
 * Drain an offset-paginated endpoint safely: stops on hasMore=false, an
 * empty page, or reaching total; dedupes by id when rows carry one (a
 * row inserted mid-scan can shift offsets); throws invalid_response if
 * the backend makes no progress or exceeds MAX_PAGES, so a broken or
 * hostile upstream cannot loop the dashboard forever.
 */
async function fetchAllPages<T extends { id?: unknown }>(
  fetchPage: (offset: number) => Promise<ApiPage<T>>,
): Promise<T[]> {
  const all: T[] = [];
  const seen = new Set<string>();
  let offset = 0;
  for (let page = 0; page < MAX_PAGES; page++) {
    const result = await fetchPage(offset);
    let added = 0;
    for (const item of result.items) {
      const id = typeof item.id === "string" ? item.id : null;
      if (id !== null) {
        if (seen.has(id)) continue;
        seen.add(id);
      }
      all.push(item);
      added++;
    }
    offset += result.items.length;
    if (!result.hasMore || result.items.length === 0 || offset >= result.total) return all;
    if (added === 0) throw invalidResponse();
  }
  throw invalidResponse();
}

export async function apiListContactMessagesPage(
  options: ApiPageOptions = {},
): Promise<ApiPage<ApiContactMessage>> {
  const value = await apiJson<unknown>(`/admin/contact-messages${pageQuery(options)}`);
  if (!isRecord(value) || !Array.isArray(value["messages"])) throw invalidResponse();
  const items: ApiContactMessage[] = value["messages"].map((row) => {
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
  return parsePage(value, items);
}

/** First page by default (historical behavior); pass limit/offset to page. */
export async function apiListContactMessages(
  options: ApiPageOptions = {},
): Promise<ApiContactMessage[]> {
  return (await apiListContactMessagesPage(options)).items;
}

/**
 * Every contact message, paging at the backend cap (100). Bounded and
 * progress-checked: a backend that repeats pages or never ends throws
 * instead of looping forever or growing memory without limit.
 */
export async function apiListAllContactMessages(
  options: Omit<ApiPageOptions, "limit" | "offset"> = {},
): Promise<ApiContactMessage[]> {
  return fetchAllPages((offset) =>
    apiListContactMessagesPage({ ...options, limit: PAGE_SIZE, offset }),
  );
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

export async function apiDeleteContactMessage(id: string): Promise<void> {
  await apiJson<unknown>(`/admin/contact-messages/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

export type ApiInvitationDelivery =
  { status: "sent" } | { status: "manual"; reason: "not_configured" | "send_failed" };

export interface ApiInvitationCreated {
  id: string;
  email: string;
  role: ApiRole;
  /**
   * Raw token for manual delivery only. Present solely when the backend
   * could not send the invitation email; omitted after a successful send.
   */
  token?: string;
  delivery: ApiInvitationDelivery;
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
  const deliveryRaw = value["delivery"];
  let delivery: ApiInvitationDelivery;
  if (deliveryRaw === undefined && typeof value["token"] === "string") {
    // Rolling-deploy tolerance for a backend that predates direct email:
    // a returned token is by definition the manual-delivery path.
    delivery = { status: "manual", reason: "not_configured" };
  } else if (isRecord(deliveryRaw) && deliveryRaw["status"] === "sent") {
    delivery = { status: "sent" };
  } else if (
    isRecord(deliveryRaw) &&
    deliveryRaw["status"] === "manual" &&
    (deliveryRaw["reason"] === "not_configured" || deliveryRaw["reason"] === "send_failed")
  ) {
    delivery = { status: "manual", reason: deliveryRaw["reason"] };
  } else {
    throw invalidResponse();
  }
  return {
    id: requireString(value, "id"),
    email: requireString(value, "email"),
    role: value["role"],
    // Never surface a token after a successful email send, even if a
    // misbehaving backend included one.
    ...(delivery.status === "manual" ? { token: requireString(value, "token") } : {}),
    delivery,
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

export async function apiListAdminReservationsPage(
  options: ApiPageOptions = {},
): Promise<ApiPage<ApiAdminReservationRow>> {
  const query = pageQuery(options);
  const value = await apiJson<unknown>(`/admin/reservations${query || "?limit=50"}`);
  if (!isRecord(value) || !Array.isArray(value["reservations"])) throw invalidResponse();
  const items = value["reservations"].map((row) => {
    if (!isRecord(row)) throw invalidResponse();
    return row;
  });
  return parsePage(value, items);
}

/** First 50 by default (historical behavior); pass limit/offset to page. */
export async function apiListAdminReservations(
  options: ApiPageOptions = {},
): Promise<ApiAdminReservationRow[]> {
  return (await apiListAdminReservationsPage(options)).items;
}

/** Every staff reservation, paging at the backend cap (100); see fetchAllPages. */
export async function apiListAllAdminReservations(
  options: Omit<ApiPageOptions, "limit" | "offset"> = {},
): Promise<ApiAdminReservationRow[]> {
  return fetchAllPages((offset) =>
    apiListAdminReservationsPage({ ...options, limit: PAGE_SIZE, offset }),
  );
}

export interface ApiRescheduleResult {
  id: string;
  reference: string;
  status: string;
  applied: boolean;
  replay: boolean;
  available: boolean;
  oldCheckIn: string;
  oldCheckOut: string;
  checkIn: string;
  checkOut: string;
  nights: number;
  oldPrice: unknown;
  newPrice: unknown;
}

/**
 * Staff reschedule. confirm=false previews the server-repriced stay and
 * availability without writing; confirm=true (default) applies it under
 * the backend category lock and returns old/new prices.
 */
export async function apiRescheduleAdminReservation(
  id: string,
  input: { checkIn: string; checkOut: string; confirm?: boolean },
): Promise<ApiRescheduleResult> {
  const value = await apiJson<unknown>(`/admin/reservations/${encodeURIComponent(id)}/reschedule`, {
    method: "PATCH",
    json: input,
  });
  if (!isRecord(value)) throw invalidResponse();
  return {
    id: requireString(value, "id"),
    reference: requireString(value, "reference"),
    status: requireString(value, "status"),
    applied: value["applied"] === true,
    replay: value["replay"] === true,
    available: value["available"] === true,
    oldCheckIn: requireString(value, "oldCheckIn"),
    oldCheckOut: requireString(value, "oldCheckOut"),
    checkIn: requireString(value, "checkIn"),
    checkOut: requireString(value, "checkOut"),
    nights: Number(value["nights"]) || 0,
    oldPrice: value["oldPrice"],
    newPrice: value["newPrice"],
  };
}

export interface ApiGuestDetailsResult {
  id: string;
  reference: string;
  status: string;
  replay: boolean;
  guest: ApiGuestInput;
}

/** Staff correction of guest contact details (partial; omitted = kept). */
export async function apiUpdateAdminReservationGuest(
  id: string,
  guest: Partial<ApiGuestInput>,
): Promise<ApiGuestDetailsResult> {
  const value = await apiJson<unknown>(
    `/admin/reservations/${encodeURIComponent(id)}/guest-details`,
    { method: "PATCH", json: guest },
  );
  if (!isRecord(value) || !isRecord(value["guest"])) throw invalidResponse();
  const g = value["guest"];
  return {
    id: requireString(value, "id"),
    reference: requireString(value, "reference"),
    status: requireString(value, "status"),
    replay: value["replay"] === true,
    guest: {
      name: optionalString(g, "name"),
      email: optionalString(g, "email"),
      phone: optionalString(g, "phone"),
      country: optionalString(g, "country"),
      arrivalTime: optionalString(g, "arrivalTime"),
      requests: optionalString(g, "requests"),
    },
  };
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

/**
 * Full list via offset pagination (backend caps each page at 100).
 * Same safety bounds as fetchAllPages: dedupe by id, stop on a short or
 * empty page, and throw instead of looping past MAX_PAGES.
 */
export async function apiListAll(path: string): Promise<Record<string, unknown>[]> {
  const all: Record<string, unknown>[] = [];
  const seen = new Set<string>();
  for (let page = 0; page < MAX_PAGES; page++) {
    const rows = parseItems(
      await apiJson<unknown>(`${path}?limit=${PAGE_SIZE}&offset=${page * PAGE_SIZE}`),
    );
    let added = 0;
    for (const row of rows) {
      const id = typeof row["id"] === "string" ? row["id"] : null;
      if (id !== null) {
        if (seen.has(id)) continue;
        seen.add(id);
      }
      all.push(row);
      added++;
    }
    if (rows.length < PAGE_SIZE) return all;
    if (added === 0) throw invalidResponse();
  }
  throw invalidResponse();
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
  /** Hotel business date (Africa/Cairo) the counts were computed for. */
  businessDate?: string;
  counts: Record<string, number>;
  adminCounts?: Record<string, number>;
}

export async function apiDashboard(): Promise<ApiDashboardCounts> {
  const value = await apiJson<unknown>("/admin/dashboard");
  if (!isRecord(value) || !isRecord(value["counts"])) throw invalidResponse();
  const numbers = (row: Record<string, unknown>) =>
    Object.fromEntries(Object.entries(row).map(([k, v]) => [k, Number(v) || 0]));
  return {
    ...(typeof value["businessDate"] === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(value["businessDate"])
      ? { businessDate: value["businessDate"] }
      : {}),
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

const STORAGE_REF =
  /^storage:\/\/([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})$/;

/** Object id inside a durable storage:// reference, or null for any other URL. */
export function storageObjectIdFromRef(ref: string): string | null {
  return STORAGE_REF.exec(ref.trim())?.[1]?.toLowerCase() ?? null;
}

/**
 * Mint a short-lived signed download path for one storage object.
 * Only the same-origin download path shape the backend issues is
 * accepted, so a malformed response cannot point an <img> at an
 * arbitrary or script URL. Signed paths expire within 5 minutes and
 * must never be persisted; callers re-sign instead.
 */
export async function apiSignStorageObject(id: string): Promise<string> {
  const value = await apiJson<unknown>(`/admin/storage/objects/${encodeURIComponent(id)}/sign`, {
    method: "POST",
    json: {},
  });
  if (!isRecord(value) || typeof value["signedUrl"] !== "string") throw invalidResponse();
  const signedUrl = value["signedUrl"];
  if (
    !/^\/api\/storage\/objects\/[0-9a-fA-F-]{36}\/download\?exp=\d+&sig=[A-Za-z0-9_-]+$/.test(
      signedUrl,
    )
  ) {
    throw invalidResponse();
  }
  return signedUrl;
}

// ---------- Admin ops: email outbox (/api/admin/ops/*) ----------

export type ApiEmailOutboxStatus = "pending" | "sending" | "sent" | "failed" | "skipped";

export interface ApiEmailOutboxRow {
  id: string;
  reservationId: string | null;
  kind: string;
  toEmail: string;
  status: ApiEmailOutboxStatus;
  attempts: number;
  lastError: string;
  createdAt: string;
  sentAt: string | null;
}

const OUTBOX_STATUSES: readonly ApiEmailOutboxStatus[] = [
  "pending",
  "sending",
  "sent",
  "failed",
  "skipped",
];

function parseEmailOutboxRow(value: unknown): ApiEmailOutboxRow {
  if (!isRecord(value)) throw invalidResponse();
  const status = value["status"];
  if (typeof status !== "string" || !OUTBOX_STATUSES.includes(status as ApiEmailOutboxStatus)) {
    throw invalidResponse();
  }
  const attempts = value["attempts"];
  if (typeof attempts !== "number" || !Number.isInteger(attempts) || attempts < 0) {
    throw invalidResponse();
  }
  return {
    id: requireString(value, "id"),
    reservationId: typeof value["reservationId"] === "string" ? value["reservationId"] : null,
    kind: requireString(value, "kind"),
    toEmail: requireString(value, "toEmail"),
    status: status as ApiEmailOutboxStatus,
    attempts,
    lastError: optionalString(value, "lastError"),
    createdAt: requireString(value, "createdAt"),
    sentAt: typeof value["sentAt"] === "string" ? value["sentAt"] : null,
  };
}

/** Newest outbox rows first; payload is never exposed by the backend. */
export async function apiListEmailOutbox(limit = 100): Promise<ApiEmailOutboxRow[]> {
  const value = await apiJson<unknown>(`/admin/ops/email-outbox?limit=${limit}`);
  if (!isRecord(value) || !Array.isArray(value["rows"])) throw invalidResponse();
  return value["rows"].map(parseEmailOutboxRow);
}

export interface ApiOpsStatus {
  emailProvider: string;
  emailConfigured: boolean;
  turnstileConfigured: boolean;
}

/** Backend ops configuration: email provider and Turnstile presence. */
export async function apiOpsStatus(): Promise<ApiOpsStatus> {
  const value = await apiJson<unknown>("/admin/ops/status");
  if (!isRecord(value) || !isRecord(value["email"]) || !isRecord(value["turnstile"])) {
    throw invalidResponse();
  }
  return {
    emailProvider: optionalString(value["email"], "provider"),
    emailConfigured: value["email"]["configured"] === true,
    turnstileConfigured: value["turnstile"]["configured"] === true,
  };
}

export async function apiFlushEmailOutbox(): Promise<void> {
  await apiJson<unknown>("/admin/ops/email-outbox/flush", { method: "POST", json: {} });
}

export async function apiRetryEmailOutbox(id: string): Promise<ApiEmailOutboxRow> {
  const value = await apiJson<unknown>(`/admin/ops/email-outbox/${encodeURIComponent(id)}/retry`, {
    method: "POST",
    json: {},
  });
  if (!isRecord(value)) throw invalidResponse();
  return parseEmailOutboxRow(value["row"]);
}
