import { auditQuery, type AuditLogFilters, type AuditLogRow } from "@/lib/audit-logs";
import { ApiError, apiFetch, apiJson } from "./client";
import { buildApiUrl } from "./config";
import {
  invalidApiResponse as invalidResponse,
  isApiRecord as isRecord,
  isApiRole,
  optionalApiString as optionalString,
  requireApiString as requireString,
  type ApiGuestReservationView,
  type ApiMyReservation,
  type ApiProfile,
  type ApiRole,
  type ApiUser,
} from "./contracts-core";

export {
  apiPublicAvailability,
  apiSignOut,
  fetchApiMe,
  parseApiMe,
  type ApiCategoryAvailability,
  type ApiGuestReservationView,
  type ApiMe,
  type ApiMyReservation,
  type ApiProfile,
  type ApiRole,
  type ApiUser,
} from "./contracts-core";

/**
 * Typed client for the independent backend contracts that exist today
 * (backend/src/routes + the Better Auth handler under /api/auth/*).
 *
 * Rules:
 * - Every function here is only called behind independentApiEnabled().
 * - Responses are shape-checked before use. A malformed payload throws
 *   ApiError("invalid_response") instead of flowing into the UI as
 *   trusted identity or data.
 * - No token is read from or written to web storage. The session is the
 *   backend's httpOnly cookie; reauth grants and invitation tokens are
 *   passed through memory only, exactly once, to their endpoint.
 */

// ---------- Better Auth endpoints (/api/auth/*) ----------

function parseAuthUser(value: unknown): ApiUser {
  if (!isRecord(value) || !isRecord(value["user"])) throw invalidResponse();
  const user = value["user"];
  return {
    id: requireString(user, "id"),
    email: requireString(user, "email"),
    emailVerified: user["emailVerified"] === true,
    ...(typeof user["username"] === "string" ? { username: user["username"] } : {}),
    ...(user["credentialKind"] === "username" || user["credentialKind"] === "email"
      ? { credentialKind: user["credentialKind"] }
      : {}),
    ...(user["mustChangePassword"] === true ? { mustChangePassword: true } : {}),
  };
}

export async function apiSignInEmail(email: string, password: string): Promise<ApiUser> {
  return parseAuthUser(
    await apiJson<unknown>("/auth/sign-in/email", { json: { email, password } }),
  );
}

/** Sign in an admin-created team account by username or email. */
export async function apiSignInTeam(identifier: string, password: string): Promise<ApiUser> {
  const value = await apiJson<unknown>("/auth/team/sign-in", {
    json: { identifier, password },
  });
  if (!isRecord(value) || !isRecord(value["user"])) throw invalidResponse();
  const user = value["user"];
  return {
    id: requireString(user, "id"),
    email: optionalString(user, "email"),
    emailVerified: user["emailVerified"] === true,
    ...(typeof user["username"] === "string" ? { username: user["username"] } : {}),
    ...(user["credentialKind"] === "username" || user["credentialKind"] === "email"
      ? { credentialKind: user["credentialKind"] }
      : {}),
    ...(user["mustChangePassword"] === true ? { mustChangePassword: true } : {}),
  };
}

export async function apiChangePassword(
  currentPassword: string,
  newPassword: string,
): Promise<void> {
  await apiJson<unknown>("/me/change-password", {
    json: { currentPassword, newPassword },
  });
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
      timeoutMs: 10_000,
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

/** Every row of GET /api/me/reservations, draining offset pages (cap 100). */
export async function apiMyReservations(): Promise<ApiMyReservation[]> {
  const all: ApiMyReservation[] = [];
  const seen = new Set<string>();
  for (let page = 0; page < 100; page++) {
    const rows = await apiMyReservationsPage(page * 100);
    let added = 0;
    for (const row of rows.items) {
      if (seen.has(row.id)) continue;
      seen.add(row.id);
      all.push(row);
      added++;
    }
    if (!rows.hasMore || rows.items.length === 0 || all.length >= rows.total) return all;
    if (added === 0) throw invalidResponse();
  }
  throw invalidResponse();
}

async function apiMyReservationsPage(
  offset: number,
): Promise<{ items: ApiMyReservation[]; total: number; hasMore: boolean }> {
  const value = await apiJson<unknown>(`/me/reservations?limit=100&offset=${offset}`);
  if (!isRecord(value) || !Array.isArray(value["reservations"])) throw invalidResponse();
  const items = value["reservations"].map((row) => {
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
      payment_due_at: optionalString(row, "payment_due_at") || null,
      payment_link_url: optionalString(row, "payment_link_url") || null,
      payment_link_issued_at: optionalString(row, "payment_link_issued_at") || null,
      payment_link_sent_at: optionalString(row, "payment_link_sent_at") || null,
    };
  });
  const total = Number(value["total"]) || items.length;
  return {
    items,
    total,
    hasMore:
      typeof value["hasMore"] === "boolean" ? value["hasMore"] : offset + items.length < total,
  };
}

export type ReauthPurpose = "sensitive" | "admin" | "link";

/** Admin operation a reauth grant is bound to (backend 0034). */
export type ReauthAction =
  | "sudo_user_management"
  | "permanent_delete_user"
  | "delete_user"
  | "revoke_role"
  | "create_user"
  | "reset_password"
  | "disable_user"
  | "enable_user"
  | "change_email"
  // Sudo Mode integration point (backend 0041): only a passkey
  // step-up with purpose "sudo" mints a grant bound to this action.
  | "sudo_open";

export interface ReauthBinding {
  action: ReauthAction;
  /** Target user id; omitted only for create_user and sudo opening. */
  subjectId?: string;
  /** Sudo window scope; only "user-management" exists today. */
  scope?: "user-management";
}

export interface BoundReauthGrant {
  grant: string;
  action: ReauthAction | null;
  subjectId: string | null;
}

const REAUTH_ACTIONS: readonly string[] = [
  "sudo_user_management",
  "permanent_delete_user",
  "delete_user",
  "revoke_role",
  "create_user",
  "reset_password",
  "disable_user",
  "enable_user",
  "change_email",
  "sudo_open",
];

function parseBoundGrant(value: unknown): BoundReauthGrant {
  if (!isRecord(value) || typeof value["grant"] !== "string" || !value["grant"]) {
    throw invalidResponse();
  }
  const action = value["action"];
  const subjectId = value["subjectId"];
  if (
    (action !== null && action !== undefined && !REAUTH_ACTIONS.includes(String(action))) ||
    (subjectId !== null && subjectId !== undefined && typeof subjectId !== "string")
  ) {
    throw invalidResponse();
  }
  return {
    grant: value["grant"],
    action: (action as ReauthAction | null | undefined) ?? null,
    subjectId: (subjectId as string | null | undefined) ?? null,
  };
}

/** Exchange the account password for a hashed, single-use reauth grant. */
export async function apiReauth(
  password: string,
  purpose: ReauthPurpose,
  providerId?: "google" | "apple",
  binding?: ReauthBinding,
): Promise<string> {
  const value = await apiJson<unknown>("/reauth", {
    json: {
      password,
      purpose,
      ...(providerId ? { providerId } : {}),
      ...(binding
        ? {
            action: binding.action,
            ...(binding.subjectId ? { subjectId: binding.subjectId } : {}),
            ...(binding.scope ? { scope: binding.scope } : {}),
          }
        : {}),
    },
  });
  return parseBoundGrant(value).grant;
}

/**
 * Start Google reauth for one exact admin operation. The challenge, and
 * the grant it mints on completion, are bound to that action and subject
 * on the server, so the confirmation cannot be spent anywhere else.
 */
export async function apiStartGoogleReauth(
  binding: ReauthBinding,
  purpose: "admin" | "sensitive" = "admin",
): Promise<string> {
  const value = await apiJson<unknown>("/reauth/google/start", {
    json: {
      purpose,
      action: binding.action,
      ...(binding.subjectId ? { subjectId: binding.subjectId } : {}),
      ...(binding.scope ? { scope: binding.scope } : {}),
    },
  });
  if (!isRecord(value) || typeof value["challenge"] !== "string" || !value["challenge"]) {
    throw invalidResponse();
  }
  return value["challenge"];
}

export async function apiCompleteGoogleReauth(challenge: string): Promise<BoundReauthGrant> {
  const value = await apiJson<unknown>("/reauth/google/complete", {
    json: { challenge },
  });
  return parseBoundGrant(value);
}

// ---------- Admin passkey step-up (backend 0041) ----------

/** Own passkey as listed by the backend; never carries key material. */
export interface ApiPasskey {
  id: string;
  name: string | null;
  deviceType: string;
  backedUp: boolean;
  transports: string[];
  createdAt: string | null;
}

function parsePasskey(value: unknown): ApiPasskey {
  if (!isRecord(value) || typeof value["id"] !== "string" || !value["id"]) {
    throw invalidResponse();
  }
  return {
    id: value["id"],
    name: typeof value["name"] === "string" ? value["name"] : null,
    deviceType: typeof value["deviceType"] === "string" ? value["deviceType"] : "",
    backedUp: value["backedUp"] === true,
    transports: Array.isArray(value["transports"])
      ? value["transports"].filter((t): t is string => typeof t === "string")
      : [],
    createdAt: typeof value["createdAt"] === "string" ? value["createdAt"] : null,
  };
}

export async function apiListPasskeys(): Promise<ApiPasskey[]> {
  const value = await apiJson<unknown>("/me/passkeys", { method: "GET" });
  if (!isRecord(value) || !Array.isArray(value["passkeys"])) throw invalidResponse();
  return value["passkeys"].map(parsePasskey);
}

/**
 * Register a passkey for the signed-in admin. The backend requires a
 * fresh session for enrollment; the browser ceremony runs through
 * @simplewebauthn/browser, loaded on demand so public pages never
 * carry it. Throws ApiError session_not_fresh when the session is too
 * old, and a DOMException when the user cancels the ceremony.
 */
export async function apiRegisterPasskey(name?: string): Promise<ApiPasskey> {
  const started = await apiJson<unknown>("/me/passkeys/register/options", { json: {} });
  if (!isRecord(started) || !isRecord(started["options"])) throw invalidResponse();
  const { startRegistration } = await import("@simplewebauthn/browser");
  const response = await startRegistration({
    optionsJSON: started["options"] as never,
  });
  const value = await apiJson<unknown>("/me/passkeys/register/verify", {
    json: { response, ...(name?.trim() ? { name: name.trim() } : {}) },
  });
  if (!isRecord(value)) throw invalidResponse();
  return parsePasskey(value["passkey"]);
}

export async function apiDeletePasskey(id: string): Promise<void> {
  await apiJson<unknown>(`/me/passkeys/${encodeURIComponent(id)}`, { method: "DELETE" });
}

/**
 * What a passkey step-up proves: one bound admin operation, or
 * opening Sudo Mode. The grant it returns is the same single-use
 * bound reauth grant Google/password mint, so existing consumers
 * spend it unchanged; a sudo grant is spent by the sudo branch.
 */
export type PasskeyStepUpRequest =
  { purpose: "sudo" } | { purpose: "admin"; binding: ReauthBinding };

export async function apiPasskeyStepUp(request: PasskeyStepUpRequest): Promise<BoundReauthGrant> {
  const started = await apiJson<unknown>("/reauth/passkey/start", {
    json:
      request.purpose === "sudo"
        ? { purpose: "sudo" }
        : {
            purpose: "admin",
            action: request.binding.action,
            ...(request.binding.subjectId ? { subjectId: request.binding.subjectId } : {}),
          },
  });
  if (
    !isRecord(started) ||
    typeof started["challengeId"] !== "string" ||
    !started["challengeId"] ||
    !isRecord(started["options"])
  ) {
    throw invalidResponse();
  }
  const { startAuthentication } = await import("@simplewebauthn/browser");
  const response = await startAuthentication({
    optionsJSON: started["options"] as never,
  });
  const value = await apiJson<unknown>("/reauth/passkey/complete", {
    json: { challengeId: started["challengeId"], response },
  });
  const grant = parseBoundGrant(value);
  const expectedAction = request.purpose === "sudo" ? "sudo_open" : request.binding.action;
  const expectedSubject = request.purpose === "sudo" ? null : (request.binding.subjectId ?? null);
  if (grant.action !== expectedAction || grant.subjectId !== expectedSubject) {
    throw invalidResponse();
  }
  return grant;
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
  if (!isRecord(value) || !isApiRole(value["role"])) {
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
  paymentChoice?: "deposit" | "full";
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
  categoryId: string;
  roomId: string | null;
  roomIds: string[];
  roomLabels: string[];
  paymentChoice: "deposit" | "full" | null;
  sourceChannel: string;
  externalReference: string | null;
  commissionMinor: number;
  paidMinor: number;
  balanceMinor: number;
  paymentDueAt: string | null;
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
    categoryId: typeof value["categoryId"] === "string" ? value["categoryId"] : "",
    roomId: typeof value["roomId"] === "string" ? value["roomId"] : null,
    roomIds: Array.isArray(value["roomIds"])
      ? value["roomIds"].filter((x): x is string => typeof x === "string")
      : [],
    roomLabels: Array.isArray(value["roomLabels"])
      ? value["roomLabels"].filter((x): x is string => typeof x === "string")
      : [],
    paymentChoice:
      value["paymentChoice"] === "deposit" || value["paymentChoice"] === "full"
        ? value["paymentChoice"]
        : null,
    sourceChannel: typeof value["sourceChannel"] === "string" ? value["sourceChannel"] : "website",
    externalReference:
      typeof value["externalReference"] === "string" ? value["externalReference"] : null,
    commissionMinor: typeof value["commissionMinor"] === "number" ? value["commissionMinor"] : 0,
    paidMinor: typeof value["paidMinor"] === "number" ? value["paidMinor"] : 0,
    balanceMinor: typeof value["balanceMinor"] === "number" ? value["balanceMinor"] : 0,
    paymentDueAt: typeof value["paymentDueAt"] === "string" ? value["paymentDueAt"] : null,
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
        language:
          typeof localStorage !== "undefined"
            ? (localStorage.getItem("siwapalace.lang") ?? "en")
            : "en",
        ...(input.captchaToken ? { captchaToken: input.captchaToken } : {}),
        website: input.website ?? "",
      },
    }),
  );
}

export type ApiSourceChannel =
  "phone" | "walk_in" | "email" | "messenger" | "whatsapp" | "booking_com" | "expedia" | "other";

/**
 * Staff-created offline booking (Messenger, WhatsApp, walk-in, OTA).
 * Same server pricing, exact-room inventory and payment ledger as the
 * website; the initial payment, when present, is recorded atomically.
 */
export async function apiCreateStaffReservation(input: {
  clientRequestId: string;
  stay: ApiStayInput;
  guest: ApiGuestInput;
  roomId?: string;
  status: "pending" | "confirmed";
  sourceChannel: ApiSourceChannel;
  externalReference?: string;
  commissionMinor?: number;
  initialPayment?: {
    amountMinor: number;
    method: "cash" | "card_terminal" | "bank_transfer" | "other";
    note: string;
  } | null;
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
        externalReference: input.externalReference ?? "",
        commissionMinor: input.commissionMinor ?? 0,
        initialPayment: input.initialPayment ?? null,
        notes: input.notes,
      },
    }),
  );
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
    changeRequestable: value["changeRequestable"] === true || value["cancellable"] === true,
  };
}

/**
 * Exactly one proof that the booking is the guest's: the booking email,
 * the last 4 digits of the booking phone (lookup only, view-only on the
 * server), or the signed token from the confirmation email link.
 */
export type GuestLookupProof = { email: string } | { phoneLast4: string } | { token: string };

export async function apiLookupReservation(
  reference: string,
  proof: GuestLookupProof,
): Promise<ApiGuestReservationView> {
  return parseGuestView(
    await apiJson<unknown>("/public/reservations/lookup", { json: { reference, ...proof } }),
  );
}

export interface ApiGuestChangeRequest {
  requestId: string;
  kind: "cancellation" | "date_change";
  status: "pending";
  replay: boolean;
  reference: string;
  reservationStatus: string;
  requestedCheckIn: string | null;
  requestedCheckOut: string | null;
  available: boolean | null;
  oldTotalMinor: number | null;
  newTotalMinor: number | null;
  priceDifferenceMinor: number | null;
}

function parseGuestChangeRequest(value: unknown): ApiGuestChangeRequest {
  if (!isRecord(value)) throw invalidResponse();
  const num = (key: string) =>
    typeof value[key] === "number" && Number.isFinite(value[key]) ? value[key] : null;
  const str = (key: string) => (typeof value[key] === "string" ? value[key] : null);
  if (
    (value["kind"] !== "cancellation" && value["kind"] !== "date_change") ||
    value["status"] !== "pending"
  ) {
    throw invalidResponse();
  }
  return {
    requestId: requireString(value, "requestId"),
    kind: value["kind"],
    status: "pending",
    replay: value["replay"] === true,
    reference: requireString(value, "reference"),
    reservationStatus: requireString(value, "reservationStatus"),
    requestedCheckIn: str("requestedCheckIn"),
    requestedCheckOut: str("requestedCheckOut"),
    available: typeof value["available"] === "boolean" ? value["available"] : null,
    oldTotalMinor: num("oldTotalMinor"),
    newTotalMinor: num("newTotalMinor"),
    priceDifferenceMinor: num("priceDifferenceMinor"),
  };
}

/**
 * Ask management to cancel. The booking is not cancelled by this call;
 * it stays exactly as it was until staff/admin act on the request.
 */
export async function apiRequestCancellation(
  reference: string,
  proof: Exclude<GuestLookupProof, { phoneLast4: string }>,
  clientRequestId: string,
): Promise<ApiGuestChangeRequest> {
  return parseGuestChangeRequest(
    await apiJson<unknown>("/public/reservations/cancellation-request", {
      json: { reference, ...proof, clientRequestId },
    }),
  );
}

export interface ApiGuestDateChangePreview {
  reference: string;
  oldCheckIn: string;
  oldCheckOut: string;
  checkIn: string;
  checkOut: string;
  nights: number;
  available: boolean;
  availableRooms: number;
  oldTotalMinor: number;
  newTotalMinor: number;
  priceDifferenceMinor: number;
  currency: "USD";
}

/** Server availability + price difference for new dates, before asking. */
export async function apiPreviewDateChange(
  reference: string,
  proof: Exclude<GuestLookupProof, { phoneLast4: string }>,
  checkIn: string,
  checkOut: string,
): Promise<ApiGuestDateChangePreview> {
  const value = await apiJson<unknown>("/public/reservations/date-change-preview", {
    json: { reference, ...proof, checkIn, checkOut },
  });
  if (!isRecord(value)) throw invalidResponse();
  const num = (key: string) => {
    const n = value[key];
    if (typeof n !== "number" || !Number.isFinite(n)) throw invalidResponse();
    return n;
  };
  return {
    reference: requireString(value, "reference"),
    oldCheckIn: requireString(value, "oldCheckIn"),
    oldCheckOut: requireString(value, "oldCheckOut"),
    checkIn: requireString(value, "checkIn"),
    checkOut: requireString(value, "checkOut"),
    nights: num("nights"),
    available: value["available"] === true,
    availableRooms: num("availableRooms"),
    oldTotalMinor: num("oldTotalMinor"),
    newTotalMinor: num("newTotalMinor"),
    priceDifferenceMinor: num("priceDifferenceMinor"),
    currency: "USD",
  };
}

/** Ask management to move the dates; the booking itself does not move yet. */
export async function apiRequestDateChange(
  reference: string,
  proof: Exclude<GuestLookupProof, { phoneLast4: string }>,
  checkIn: string,
  checkOut: string,
  clientRequestId: string,
): Promise<ApiGuestChangeRequest> {
  return parseGuestChangeRequest(
    await apiJson<unknown>("/public/reservations/date-change-request", {
      json: { reference, ...proof, checkIn, checkOut, clientRequestId },
    }),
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
  /** Manual-delivery link on this environment's own origin. */
  inviteUrl?: string;
  environment?: string;
  origin?: string;
  delivery: ApiInvitationDelivery;
  expiresAt: string;
}

function parseInvitationCreated(value: unknown): ApiInvitationCreated {
  if (!isRecord(value) || !isApiRole(value["role"])) {
    throw invalidResponse();
  }
  const deliveryRaw = value["delivery"];
  let delivery: ApiInvitationDelivery;
  if (deliveryRaw === undefined && typeof value["token"] === "string") {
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
    ...(delivery.status === "manual"
      ? {
          token: requireString(value, "token"),
          ...(typeof value["inviteUrl"] === "string" ? { inviteUrl: value["inviteUrl"] } : {}),
        }
      : {}),
    ...(typeof value["environment"] === "string" ? { environment: value["environment"] } : {}),
    ...(typeof value["origin"] === "string" ? { origin: value["origin"] } : {}),
    delivery,
    expiresAt: optionalString(value, "expiresAt"),
  };
}

export async function apiCreateInvitation(
  email: string,
  role: ApiRole,
): Promise<ApiInvitationCreated> {
  const value = await apiJson<unknown>("/admin/invitations", { json: { email, role } });
  return parseInvitationCreated(value);
}

export async function apiResendInvitation(id: string): Promise<ApiInvitationCreated> {
  const value = await apiJson<unknown>(`/admin/invitations/${encodeURIComponent(id)}/resend`, {
    method: "POST",
    json: {},
  });
  return parseInvitationCreated(value);
}

export interface ApiPendingInvitationsResent {
  environment?: string;
  origin?: string;
  totalPending: number;
  resent: number;
  sent: number;
  manual: number;
  remaining: number;
  results: ApiInvitationCreated[];
}

export async function apiResendPendingInvitations(): Promise<ApiPendingInvitationsResent> {
  const value = await apiJson<unknown>("/admin/invitations/resend-pending", {
    method: "POST",
    json: {},
  });
  if (!isRecord(value) || !Array.isArray(value["results"])) throw invalidResponse();
  const num = (key: string) =>
    typeof value[key] === "number" && Number.isFinite(value[key]) ? value[key] : 0;
  return {
    ...(typeof value["environment"] === "string" ? { environment: value["environment"] } : {}),
    ...(typeof value["origin"] === "string" ? { origin: value["origin"] } : {}),
    totalPending: num("totalPending"),
    resent: num("resent"),
    sent: num("sent"),
    manual: num("manual"),
    remaining: num("remaining"),
    results: value["results"].map((row) => parseInvitationCreated(row)),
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
 * Reschedule. Staff may use confirm=false to preview the server-repriced
 * stay and availability without writing. Applying dates edits
 * customer-supplied data and is admin-only in the backend.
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

/** Admin-only correction of guest contact details (partial; omitted = kept). */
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
  | "gallery-categories"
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
      await apiJson<unknown>(
        `${path}${path.includes("?") ? "&" : "?"}limit=${PAGE_SIZE}&offset=${page * PAGE_SIZE}`,
      ),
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

export async function apiCollectDepositBalance(
  reservationId: string,
  body: {
    amountMinor: number;
    method: "cash" | "card_terminal" | "bank_transfer" | "other";
    note?: string;
    idempotencyKey: string;
  },
): Promise<{ remainingMinor: number; paidInFull: boolean }> {
  const value = await apiJson<unknown>(
    `/admin/reservations/${encodeURIComponent(reservationId)}/collect-balance`,
    { json: body },
  );
  if (
    !isRecord(value) ||
    typeof value["remainingMinor"] !== "number" ||
    typeof value["paidInFull"] !== "boolean"
  ) {
    throw invalidResponse();
  }
  return {
    remainingMinor: value["remainingMinor"],
    paidInFull: value["paidInFull"],
  };
}

export async function apiSendTabPaymentLink(
  reservationId: string,
  url: string,
  resend = false,
): Promise<Record<string, unknown>> {
  const value = await apiJson<unknown>(
    `/admin/reservations/${encodeURIComponent(reservationId)}/tab-payment-link/send`,
    { json: { url, resend }, headers: { "idempotency-key": crypto.randomUUID() } },
  );
  if (!isRecord(value) || value["ok"] !== true) throw invalidResponse();
  return value;
}

export async function apiMarkTabPaymentLinkSeen(reservationId: string): Promise<void> {
  const value = await apiJson<unknown>(
    `/me/reservations/${encodeURIComponent(reservationId)}/tab-payment-link/seen`,
    { json: {} },
  );
  if (!isRecord(value) || value["ok"] !== true) throw invalidResponse();
}

export async function apiVerifyTabPayment(
  reservationId: string,
  body: {
    tabReference: string;
    amountMinor: number;
    currency: "USD";
    baseAmountMinor: number;
    exchangeRate: number;
    note?: string;
  },
): Promise<Record<string, unknown>> {
  const value = await apiJson<unknown>(
    `/admin/reservations/${encodeURIComponent(reservationId)}/tab-payment-verified`,
    { json: body },
  );
  if (!isRecord(value) || value["ok"] !== true) throw invalidResponse();
  return value;
}

export async function apiPatchPaymentStatus(id: string, status: string): Promise<void> {
  await apiJson<unknown>(`/admin/payments/${encodeURIComponent(id)}`, {
    method: "PATCH",
    json: { status },
  });
}

/**
 * Reservation patch: staff may edit internal notes/assignee only. Room
 * assignment is customer-stay data and the backend accepts it from admins
 * only, with explicit audit detail.
 */
export async function apiPatchAdminReservation(
  id: string,
  body: { notes?: string; assignedTo?: string | null; roomId?: string | null },
): Promise<void> {
  await apiJson<unknown>(`/admin/reservations/${encodeURIComponent(id)}`, {
    method: "PATCH",
    json: body,
  });
}

/**
 * Soft-archive a finished reservation with no payment records. The
 * backend refuses live/confirmed rows and anything with payments, and
 * the row is kept (there is no reservation delete route).
 */
export async function apiArchiveAdminReservation(id: string): Promise<void> {
  await apiJson<unknown>(`/admin/reservations/${encodeURIComponent(id)}/archive`, {
    method: "POST",
    json: {},
  });
}

/** Restore an archived reservation back to the working lists. */
export async function apiRestoreAdminReservation(id: string): Promise<void> {
  await apiJson<unknown>(`/admin/reservations/${encodeURIComponent(id)}/restore`, {
    method: "POST",
    json: {},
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

/** The four dashboard account statuses (#62); exactly one per account. */
export const API_ACCOUNT_STATUSES = [
  "active",
  "disabled",
  "must_change_password",
  "unverified",
] as const;
export type ApiAccountStatus = (typeof API_ACCOUNT_STATUSES)[number];

export function isApiAccountStatus(value: unknown): value is ApiAccountStatus {
  return typeof value === "string" && (API_ACCOUNT_STATUSES as readonly string[]).includes(value);
}

export interface ApiAdminUser {
  id: string;
  name: string;
  email: string;
  username: string | null;
  credentialKind: "username" | "email" | null;
  mustChangePassword: boolean;
  emailVerified: boolean;
  accountStatus: ApiAccountStatus;
  disabledAt: string | null;
  createdAt: string;
  roles: ApiRole[];
  providers: string[];
  fullName: string;
  phone: string;
  country: string;
  avatarUrl: string;
  avatarDisplayUrl: string;
  jobTitle: string;
  department: string;
  bio: string;
  /**
   * Unverified email change awaiting confirmation from the new
   * mailbox (Instinct #68); null when none is pending. Redacted
   * server-side for non-admins viewing someone else.
   */
  pendingEmail?: string | null;
  pendingEmailExpiresAt?: string | null;
}

export type ApiTeamProfile = ApiAdminUser;

export interface ApiTeamProfileInput {
  fullName: string;
  phone: string;
  country: string;
  avatarUrl: string;
  jobTitle: string;
  department: string;
  bio: string;
}

function parseApiAdminUser(row: Record<string, unknown>): ApiAdminUser {
  return {
    id: requireString(row, "id"),
    name: optionalString(row, "name"),
    email: optionalString(row, "email"),
    username: typeof row["username"] === "string" ? row["username"] : null,
    credentialKind:
      row["credential_kind"] === "username" || row["credential_kind"] === "email"
        ? row["credential_kind"]
        : null,
    mustChangePassword: row["must_change_password"] === true,
    emailVerified: row["email_verified"] === true,
    accountStatus: isApiAccountStatus(row["account_status"])
      ? row["account_status"]
      : row["disabled_at"]
        ? "disabled"
        : row["must_change_password"] === true
          ? "must_change_password"
          : row["email_verified"] === true || row["credential_kind"] != null
            ? "active"
            : "unverified",
    disabledAt: typeof row["disabled_at"] === "string" ? row["disabled_at"] : null,
    createdAt: optionalString(row, "created_at"),
    roles: Array.isArray(row["roles"]) ? row["roles"].filter(isApiRole) : [],
    providers: Array.isArray(row["providers"])
      ? row["providers"].filter((provider): provider is string => typeof provider === "string")
      : [],
    fullName: optionalString(row, "full_name"),
    phone: optionalString(row, "phone"),
    country: optionalString(row, "country"),
    avatarUrl: optionalString(row, "avatar_url"),
    avatarDisplayUrl: optionalString(row, "avatar_display_url"),
    jobTitle: optionalString(row, "job_title"),
    department: optionalString(row, "department"),
    bio: optionalString(row, "bio"),
    pendingEmail: typeof row["pending_email"] === "string" ? row["pending_email"] : null,
    pendingEmailExpiresAt:
      typeof row["pending_email_expires_at"] === "string" ? row["pending_email_expires_at"] : null,
  };
}

export interface ApiCreateTeamUserInput {
  name: string;
  role: ApiRole;
  username?: string;
  email?: string;
  password: string;
  mustChangePassword: boolean;
  jobTitle?: string;
  department?: string;
}

export interface ApiCreatedTeamUser {
  id: string;
  name: string;
  email: string;
  username: string | null;
  role: ApiRole;
  credentialKind: "username" | "email";
  emailVerified: boolean;
  mustChangePassword: boolean;
  verificationEmailSent: boolean;
}

/** Create a viewer/staff/admin account directly (admin + reauth grant). */
export async function apiCreateTeamUser(
  input: ApiCreateTeamUserInput,
  grant: string,
): Promise<ApiCreatedTeamUser> {
  const value = await apiJson<unknown>("/admin/users", {
    json: input,
    headers: { "x-reauth-grant": grant },
  });
  if (!isRecord(value) || !isRecord(value["user"])) throw invalidResponse();
  const user = value["user"];
  if (
    !isApiRole(user["role"]) ||
    (user["credentialKind"] !== "username" && user["credentialKind"] !== "email")
  ) {
    throw invalidResponse();
  }
  return {
    id: requireString(user, "id"),
    name: optionalString(user, "name"),
    email: optionalString(user, "email"),
    username: typeof user["username"] === "string" ? user["username"] : null,
    role: user["role"],
    credentialKind: user["credentialKind"],
    emailVerified: user["emailVerified"] === true,
    mustChangePassword: user["mustChangePassword"] === true,
    verificationEmailSent: value["verificationEmailSent"] === true,
  };
}

/** Reset a team account temporary password (admin + reauth grant). */
export async function apiResetTeamPassword(
  userId: string,
  password: string,
  mustChangePassword: boolean,
  grant: string,
): Promise<void> {
  await apiJson<unknown>(`/admin/users/${encodeURIComponent(userId)}/reset-password`, {
    method: "POST",
    json: { password, mustChangePassword },
    headers: { "x-reauth-grant": grant },
  });
}

/**
 * Move a user account to Trash (admin + reauth grant). The account is
 * kept restorable for 30 days, then purged; permanent erasure from
 * Trash is apiPermanentDeleteUser in user-management.ts.
 */
export interface ApiMoveUserToTrashResult {
  ok: true;
  /** Id of the trashed account, when the backend echoes it. */
  trashed: string | null;
  /** When the account will be purged, when the backend reports it. */
  purgeAfter: string | null;
}

export async function apiDeleteUser(
  userId: string,
  grant: string,
): Promise<ApiMoveUserToTrashResult> {
  const value = await apiJson<unknown>(`/admin/users/${encodeURIComponent(userId)}`, {
    method: "DELETE",
    headers: { "x-reauth-grant": grant },
  });
  if (!isRecord(value) || value["ok"] !== true) throw invalidResponse();
  return {
    ok: true,
    trashed:
      typeof value["trashed"] === "string"
        ? value["trashed"]
        : typeof value["deleted"] === "string"
          ? value["deleted"]
          : null,
    purgeAfter: typeof value["purgeAfter"] === "string" ? value["purgeAfter"] : null,
  };
}

export interface ApiAccountStatusChange {
  ok: true;
  id: string;
  accountStatus: ApiAccountStatus;
  changed: boolean;
  revokedSessions: number;
}

async function apiSetAccountDisabled(
  userId: string,
  disabled: boolean,
  grant: string,
): Promise<ApiAccountStatusChange> {
  const value = await apiJson<unknown>(
    `/admin/users/${encodeURIComponent(userId)}/${disabled ? "disable" : "enable"}`,
    {
      method: "POST",
      json: {},
      headers: { "x-reauth-grant": grant },
    },
  );
  if (!isRecord(value) || !isApiAccountStatus(value["accountStatus"])) throw invalidResponse();
  return {
    ok: true,
    id: requireString(value, "id"),
    accountStatus: value["accountStatus"],
    changed: value["changed"] === true,
    revokedSessions: typeof value["revokedSessions"] === "number" ? value["revokedSessions"] : 0,
  };
}

/** Disable an account: login blocked, sessions revoked, history kept. */
export async function apiDisableUser(
  userId: string,
  grant: string,
): Promise<ApiAccountStatusChange> {
  return apiSetAccountDisabled(userId, true, grant);
}

/** Re-enable a disabled account; the person signs in fresh. */
export async function apiEnableUser(
  userId: string,
  grant: string,
): Promise<ApiAccountStatusChange> {
  return apiSetAccountDisabled(userId, false, grant);
}

export async function apiListUsers(status?: ApiAccountStatus): Promise<ApiAdminUser[]> {
  const rows = await apiListAll(status ? `/admin/users?status=${status}` : "/admin/users");
  return rows.map(parseApiAdminUser);
}

export async function apiListTeamProfiles(status?: ApiAccountStatus): Promise<ApiTeamProfile[]> {
  const value = await apiJson<unknown>(
    status ? `/admin/team-profiles?status=${status}` : "/admin/team-profiles",
  );
  if (!isRecord(value) || !Array.isArray(value["items"])) throw invalidResponse();
  return value["items"].map((row) => {
    if (!isRecord(row)) throw invalidResponse();
    return parseApiAdminUser(row);
  });
}

export async function apiUpdateTeamProfile(
  userId: string,
  input: ApiTeamProfileInput,
): Promise<ApiTeamProfile> {
  const value = await apiJson<unknown>(`/admin/users/${encodeURIComponent(userId)}/profile`, {
    method: "PATCH",
    json: input,
  });
  if (!isRecord(value) || !isRecord(value["item"])) throw invalidResponse();
  return parseApiAdminUser(value["item"]);
}

export interface ApiEmailChangeRequest {
  ok: true;
  status: "pending_verification";
  /** The NEW address, not yet applied; verification mail went there. */
  email: string;
  expiresAt: string;
}

/**
 * Request a verified email change for a team account (Instinct #68).
 * Admin: any team account, grant bound change_email+subject minted
 * with purpose "admin". Staff: own account only, purpose "sensitive"
 * (password via apiReauth or Google via apiStartGoogleReauth with
 * purpose "sensitive"). The account email does not change until the
 * new mailbox confirms; username-only accounts are refused with
 * username_account_no_email.
 */
export async function apiRequestEmailChange(
  userId: string,
  email: string,
  grant: string,
): Promise<ApiEmailChangeRequest> {
  const value = await apiJson<unknown>(`/admin/users/${encodeURIComponent(userId)}/email-change`, {
    method: "POST",
    json: { email },
    headers: { "x-reauth-grant": grant },
  });
  if (!isRecord(value) || value["status"] !== "pending_verification") throw invalidResponse();
  return {
    ok: true,
    status: "pending_verification",
    email: requireString(value, "email"),
    expiresAt: requireString(value, "expiresAt"),
  };
}

export interface ApiEmailChangeConfirmation {
  ok: true;
  email: string;
  emailVerified: true;
  /** Target sessions revoked by the change; sign in with the new email. */
  sessionsRevoked: number;
}

/**
 * Confirm an email change from the /auth/email-change landing page.
 * No session is required (token proves the new mailbox); a session
 * for a different account is refused server-side.
 */
export async function apiConfirmEmailChange(token: string): Promise<ApiEmailChangeConfirmation> {
  const value = await apiJson<unknown>("/email-change/confirm", {
    method: "POST",
    json: { token },
  });
  if (!isRecord(value) || value["emailVerified"] !== true) throw invalidResponse();
  return {
    ok: true,
    email: requireString(value, "email"),
    emailVerified: true,
    sessionsRevoked: typeof value["sessionsRevoked"] === "number" ? value["sessionsRevoked"] : 0,
  };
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
    if (!isApiRole(row["role"])) throw invalidResponse();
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

export const UPLOAD_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/avif"] as const;
export const UPLOAD_VIDEO_TYPES = ["video/mp4", "video/webm"] as const;
export const UPLOAD_MAX_IMAGE_BYTES = 10 * 1024 * 1024;
export const UPLOAD_MAX_VIDEO_BYTES = 50 * 1024 * 1024;

/**
 * Distinct client-side upload refusal, mirroring the backend codes, so an
 * empty, unsupported or oversized file is explained before any request.
 * Returns the stable error code, or null when the file may be uploaded.
 */
export function uploadValidationCode(file: Pick<File, "type" | "size">): string | null {
  const isImage = (UPLOAD_IMAGE_TYPES as readonly string[]).includes(file.type);
  const isVideo = (UPLOAD_VIDEO_TYPES as readonly string[]).includes(file.type);
  if (!isImage && !isVideo) return "unsupported_media_type";
  if (file.size === 0) return "empty_file";
  if (file.size > (isVideo ? UPLOAD_MAX_VIDEO_BYTES : UPLOAD_MAX_IMAGE_BYTES)) {
    return "file_too_large";
  }
  return null;
}

/**
 * Upload one image/video. The backend validates magic bytes against the
 * declared type and caps size; the returned storage:// reference is what
 * gallery items and category photos persist (public projections resolve
 * it to a fresh signed URL per response).
 */
export async function apiUploadStorageObject(
  file: File,
  onProgress?: (percent: number) => void,
): Promise<ApiUploadedObject> {
  const invalid = uploadValidationCode(file);
  if (invalid) {
    throw new ApiError(
      invalid === "file_too_large" ? 413 : invalid === "empty_file" ? 400 : 415,
      invalid,
      invalid,
    );
  }
  // XMLHttpRequest is used only here because fetch cannot report upload
  // progress. It stays same-origin with the session cookie, like apiFetch.
  const { status, value } = await new Promise<{ status: number; value: unknown }>(
    (resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open(
        "POST",
        buildApiUrl(`/admin/storage/objects?filename=${encodeURIComponent(file.name)}`),
      );
      xhr.withCredentials = true;
      xhr.timeout = 120_000;
      xhr.setRequestHeader("Accept", "application/json");
      xhr.setRequestHeader("Content-Type", file.type);
      xhr.upload.onprogress = (event) => {
        if (event.lengthComputable && event.total > 0) {
          onProgress?.(Math.min(100, Math.round((event.loaded / event.total) * 100)));
        }
      };
      xhr.onload = () => {
        let parsed: unknown = null;
        try {
          parsed = JSON.parse(xhr.responseText);
        } catch {
          parsed = null;
        }
        resolve({ status: xhr.status, value: parsed });
      };
      xhr.onerror = () => reject(new ApiError(0, "Upload failed", "network_error"));
      xhr.ontimeout = () => reject(new ApiError(0, "Upload timed out", "timeout"));
      onProgress?.(0);
      xhr.send(file);
    },
  );
  if (status < 200 || status >= 300) {
    const code = isRecord(value) && typeof value["error"] === "string" ? value["error"] : undefined;
    throw new ApiError(status, `Upload failed with status ${status}`, code);
  }
  onProgress?.(100);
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

export async function apiSendEmailPreview(to: string): Promise<void> {
  await apiJson<unknown>("/admin/ops/email-preview", {
    method: "POST",
    json: { to, kind: "confirmed" },
  });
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

export interface ApiTabReceipt {
  id: string;
  received_on: string;
  gross_amount_minor: string;
  fee_amount_minor: string;
  net_amount_minor: string;
  currency: "USD";
  external_reference: string;
  note: string;
  recorded_by: string | null;
  voided_at: string | null;
  voided_by: string | null;
  void_reason: string;
  created_at: string;
}
export interface ApiTabReceiptAllocation {
  receipt_id: string;
  payment_id: string;
  amount_minor: string;
  payment_reference: string;
  reservation_reference: string;
  guest_name: string;
}
export interface ApiTabEligiblePayment {
  payment_id: string;
  reservation_id: string;
  reservation_reference: string;
  guest_name: string;
  payment_reference: string;
  amount_minor: string;
  allocated_minor: string;
  remaining_minor: string;
  created_at: string;
}
export interface ApiTabReceiptLedger {
  items: ApiTabReceipt[];
  allocations: ApiTabReceiptAllocation[];
  eligiblePayments: ApiTabEligiblePayment[];
  summary: {
    currency: "USD";
    verifiedMinor: number;
    allocatedMinor: number;
    outstandingMinor: number;
    grossReceivedMinor: number;
    feeMinor: number;
    netReceivedMinor: number;
    unallocatedReceiptMinor: number;
  };
}

export async function apiTabReceipts(): Promise<ApiTabReceiptLedger> {
  let merged: ApiTabReceiptLedger | null = null;
  const seen = new Set<string>();
  for (let page = 0; page < 100; page++) {
    const ledger = await apiTabReceiptsPage(page * 100);
    if (!merged) {
      merged = ledger;
      ledger.items.forEach((item) => seen.add(item.id));
    } else {
      for (const item of ledger.items) {
        if (seen.has(item.id)) continue;
        seen.add(item.id);
        merged.items.push(item);
      }
      const allocSeen = new Set(merged.allocations.map((a) => `${a.receipt_id}|${a.payment_id}`));
      for (const a of ledger.allocations) {
        const key = `${a.receipt_id}|${a.payment_id}`;
        if (!allocSeen.has(key)) merged.allocations.push(a);
      }
    }
    const total = (ledger as { total?: number }).total;
    const hasMore =
      (ledger as { hasMore?: boolean }).hasMore ??
      (typeof total === "number" ? merged.items.length < total : ledger.items.length === 100);
    if (!hasMore || ledger.items.length === 0) return merged;
  }
  throw invalidResponse();
}

async function apiTabReceiptsPage(offset: number): Promise<ApiTabReceiptLedger> {
  const value = await apiJson<unknown>(`/admin/tab-receipts?limit=100&offset=${offset}`);
  if (
    !isRecord(value) ||
    !Array.isArray(value["items"]) ||
    !Array.isArray(value["allocations"]) ||
    !Array.isArray(value["eligiblePayments"]) ||
    !isRecord(value["summary"])
  )
    throw invalidResponse();
  return value as unknown as ApiTabReceiptLedger;
}

export async function apiCreateTabReceipt(body: {
  receivedOn: string;
  grossAmountMinor: number;
  feeAmountMinor: number;
  externalReference: string;
  note: string;
  allocations: { paymentId: string; amountMinor: number }[];
}): Promise<void> {
  const value = await apiJson<unknown>("/admin/tab-receipts", { json: body });
  if (!isRecord(value) || value["ok"] !== true) throw invalidResponse();
}

export async function apiVoidTabReceipt(id: string, reason: string): Promise<void> {
  const value = await apiJson<unknown>(`/admin/tab-receipts/${encodeURIComponent(id)}/void`, {
    json: { reason },
  });
  if (!isRecord(value) || value["ok"] !== true) throw invalidResponse();
}

export interface ApiAuditLogs {
  items: AuditLogRow[];
  total: number;
  limit: number;
  offset: number;
  facets: { actors: string[]; actions: string[]; entities: string[] };
  retention: { days: number; immutable: boolean; oldest: string | null; newest: string | null };
}
export async function apiAuditLogs(
  filters: AuditLogFilters,
  limit = 50,
  offset = 0,
): Promise<ApiAuditLogs> {
  const v = await apiJson<unknown>(`/admin/audit-events?${auditQuery(filters, limit, offset)}`);
  if (!isRecord(v) || !Array.isArray(v["items"])) throw invalidResponse();
  const strings = (x: unknown) => {
    if (!Array.isArray(x)) return [];
    const seen = new Map<string, string>();
    for (const y of x) {
      if (typeof y !== "string") continue;
      const value = y.trim();
      if (value && !seen.has(value.toLowerCase())) seen.set(value.toLowerCase(), value);
    }
    return [...seen.values()].sort((a, b) => a.localeCompare(b));
  };
  const facets = isRecord(v["facets"]) ? v["facets"] : {};
  const retention = isRecord(v["retention"]) ? v["retention"] : {};
  return {
    items: v["items"].map((row) => {
      if (!isRecord(row)) throw invalidResponse();
      return {
        id: requireString(row, "id"),
        actorId: typeof row["actor_id"] === "string" ? row["actor_id"] : null,
        actorEmail: typeof row["actor_email"] === "string" ? row["actor_email"] : null,
        actorName: typeof row["actor_name"] === "string" ? row["actor_name"] : null,
        action: requireString(row, "action"),
        entity: optionalString(row, "entity"),
        subjectId: typeof row["subject_id"] === "string" ? row["subject_id"] : null,
        detail: isRecord(row["detail"]) ? row["detail"] : {},
        createdAt: requireString(row, "created_at"),
      };
    }),
    total: typeof v["total"] === "number" ? v["total"] : 0,
    limit,
    offset,
    facets: {
      actors: strings(facets["actors"]),
      actions: strings(facets["actions"]),
      entities: strings(facets["entities"]),
    },
    retention: {
      days: typeof retention["days"] === "number" ? retention["days"] : 2555,
      immutable: retention["immutable"] !== false,
      oldest: typeof retention["oldest"] === "string" ? retention["oldest"] : null,
      newest: typeof retention["newest"] === "string" ? retention["newest"] : null,
    },
  };
}
export async function apiExportAuditLogs(filters: AuditLogFilters): Promise<Blob> {
  const res = await fetch(`/api/admin/audit-events?${auditQuery(filters, 100, 0, "csv")}`, {
    credentials: "same-origin",
  });
  if (!res.ok) throw new ApiError(res.status, "audit_export_failed", "audit_export_failed");
  return res.blob();
}
