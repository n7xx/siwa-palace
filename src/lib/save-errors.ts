import { toast } from "sonner";
import { dashboardCopyFor, type DashboardKey } from "./dashboard-copy";
import { intlLocale, type SiteLang } from "./locales";

/**
 * One exact, localized explanation for every dashboard save failure.
 *
 * The backend already returns a stable error code plus field details
 * ({ path, code }). This module is the only place that turns those
 * details into user copy, so a page, a provider and a modal can never
 * describe the same refusal three different ways, and a generic
 * "could not save" toast cannot creep back in. Every message names
 * the field when one is known, states the cause, and says what to do.
 */

export interface SaveFieldDetail {
  path: string;
  code: string;
}

export interface SaveErrorInfo {
  /** Stable backend or client code, e.g. duplicate_category_name. */
  code: string;
  status?: number;
  fields: SaveFieldDetail[];
  /** Localized cause per field path, ready to render under the input. */
  fieldErrors: Record<string, string>;
  /** Localized one-toast explanation: field, cause and action. */
  message: string;
  context?: string;
}

export type SaveResult =
  { ok: true; recovered?: boolean } | { ok: false; reason: string; error: SaveErrorInfo };

export interface SaveErrorOptions {
  /** Surface that attempted the save, e.g. "inventory-category". */
  context?: string;
  /** Field to blame when the error itself carries none. */
  fieldPath?: string;
  fieldCode?: string;
}

const FIELD_LABELS: Record<string, DashboardKey> = {
  name: "saveFieldName",
  description: "saveFieldDescription",
  maxOccupancy: "saveFieldMaxOccupancy",
  capacity: "saveFieldCapacity",
  beds: "saveFieldBeds",
  amenities: "saveFieldAmenities",
  photos: "saveFieldPhotos",
  images: "saveFieldPhotos",
  active: "saveFieldActive",
  sortOrder: "saveFieldSortOrder",
  order: "saveFieldSortOrder",
  label: "saveFieldLabel",
  categoryId: "saveFieldCategory",
  category: "saveFieldCategory",
  slug: "saveFieldSlug",
  status: "saveFieldStatus",
  notes: "saveFieldNotes",
  note: "saveFieldNotes",
  roomId: "saveFieldRoom",
  startDate: "saveFieldStartDate",
  start: "saveFieldStartDate",
  endDate: "saveFieldEndDate",
  end: "saveFieldEndDate",
  checkIn: "saveFieldCheckIn",
  checkOut: "saveFieldCheckOut",
  reason: "saveFieldReason",
  nightlyRateMinor: "saveFieldNightlyRate",
  pricingMode: "saveFieldNightlyRate",
  perPersonRateMinor: "saveFieldNightlyRate",
  occupancyRates: "saveFieldNightlyRate",
  minOccupancy: "saveFieldMaxOccupancy",
  baseRateUSD: "saveFieldBaseRate",
  inventory: "saveFieldInventory",
  cancellation: "saveFieldCancellation",
  cancellationPolicy: "saveFieldCancellation",
  payment: "saveFieldPayment",
  depositPercent: "saveFieldDepositPercent",
  discountPercent: "saveFieldDiscountPercent",
  discountStartDate: "saveFieldDiscountStart",
  discountEndDate: "saveFieldDiscountEnd",
  scope: "saveFieldScope",
  minNights: "saveFieldMinNights",
  maxNights: "saveFieldMaxNights",
  seasonalRates: "saveFieldSeasonalRates",
  taxPercent: "saveFieldTaxPercent",
  serviceFeeMinor: "saveFieldServiceFee",
  holdMinutes: "saveFieldHoldMinutes",
  offlinePendingHoldHours: "saveFieldOfflinePendingHoldHours",
  contactEmail: "saveFieldContactEmail",
  contactPhone: "saveFieldContactPhone",
  checkInTime: "saveFieldCheckInTime",
  checkOutTime: "saveFieldCheckOutTime",
  childrenEnabled: "saveFieldChildrenEnabled",
  contactAddress: "saveFieldContactAddress",
  address: "saveFieldContactAddress",
  contactMapUrl: "saveFieldMapUrl",
  mapUrl: "saveFieldMapUrl",
  senderName: "saveFieldSenderName",
  replyTo: "saveFieldReplyTo",
  staffAlertEmail: "saveFieldStaffAlertEmail",
  email: "saveFieldEmail",
  username: "username",
  identifier: "username",
  role: "saveFieldRole",
  password: "saveFieldPassword",
  amountMinor: "saveFieldAmount",
  amount: "saveFieldAmount",
  baseAmountMinor: "saveFieldBaseAmount",
  exchangeRate: "saveFieldExchangeRate",
  currency: "saveFieldCurrency",
  method: "saveFieldMethod",
  tabReference: "saveFieldTabReference",
  externalReference: "saveFieldExternalReference",
  originalPaymentId: "saveFieldOriginalPayment",
  title: "saveFieldTitle",
  body: "saveFieldBody",
  question: "saveFieldQuestion",
  answer: "saveFieldAnswer",
  url: "saveFieldMedia",
  storageObjectId: "saveFieldMedia",
  caption: "saveFieldCaption",
  alt: "saveFieldAlt",
  visible: "saveFieldVisible",
  key: "saveFieldKey",
  guestName: "saveFieldGuestName",
  guestEmail: "saveFieldGuestEmail",
  guestPhone: "saveFieldGuestPhone",
  country: "saveFieldCountry",
  arrivalTime: "saveFieldArrivalTime",
  requests: "saveFieldRequests",
  specialRequests: "saveFieldRequests",
  assignedTo: "saveFieldAssigneeId",
  assignee: "saveFieldAssignee",
  reservationId: "saveFieldReservation",
  adults: "saveFieldAdults",
  children: "saveFieldChildren",
  rooms: "saveFieldRooms",
  type: "saveFieldType",
  id: "saveFieldId",
  file: "saveFieldFile",
};

function languageName(lang: SiteLang, code: string): string {
  try {
    return new Intl.DisplayNames([intlLocale(lang)], { type: "language" }).of(code) ?? code;
  } catch {
    return code;
  }
}

/** Localized label for a backend field path such as name.ar. */
export function saveFieldLabel(lang: SiteLang, path: string): string {
  const parts = path.split(".").filter(Boolean);
  const root = parts[0] ?? "body";
  const rootKey = FIELD_LABELS[root];
  const rootLabel = rootKey ? dashboardCopyFor(lang, rootKey) : root;
  if (parts.length === 1) return rootLabel;
  const second = parts[1] ?? "";
  // Localized text fields: name.ar, description.fr, cancellationPolicy.de.
  if (/^[a-z]{2}(-[A-Za-z]{2})?$/.test(second) && rootKey) {
    return `${rootLabel} (${languageName(lang, second)})`;
  }
  // Seasonal rows: seasonalRates.0.start, seasonalRates.0.nightlyRateMinor.
  if (/^\d+$/.test(second)) {
    const leaf = parts[2] ?? "";
    const leafKey = FIELD_LABELS[leaf];
    const leafLabel = leafKey ? dashboardCopyFor(lang, leafKey) : leaf;
    return leaf
      ? `${rootLabel} ${Number(second) + 1}: ${leafLabel}`
      : `${rootLabel} ${Number(second) + 1}`;
  }
  // Contact block: contact.email, contact.mapUrl.
  const leafKey = FIELD_LABELS[second];
  if (leafKey) return dashboardCopyFor(lang, leafKey);
  return `${rootLabel} (${second})`;
}

function fill(template: string, values: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (match, name: string) => values[name] ?? match);
}

function cause(lang: SiteLang, key: DashboardKey): string {
  return dashboardCopyFor(lang, key);
}

function withField(lang: SiteLang, path: string, causeText: string): string {
  return fill(cause(lang, "saveErrorField"), {
    field: saveFieldLabel(lang, path),
    cause: causeText,
  });
}

/**
 * Cause for one field detail. The field path decides first for the
 * settings fields whose rules are field-specific (rates, percents,
 * times, email, URL), then the zod-style detail code.
 */
function fieldCause(lang: SiteLang, detail: SaveFieldDetail, topCode: string): string {
  const { path, code } = detail;
  const root = path.split(".")[0] ?? "";
  if (topCode === "duplicate_gallery_category_name") {
    return cause(lang, "saveErrorGalleryCategoryNameDuplicate");
  }
  if (topCode === "duplicate_gallery_category_slug" || (code === "duplicate" && root === "slug")) {
    return cause(lang, "saveErrorGalleryCategorySlugDuplicate");
  }
  if (topCode === "gallery_category_slug_immutable") {
    return cause(lang, "saveErrorGalleryCategorySlugImmutable");
  }
  if (topCode === "duplicate_category_name" || (code === "duplicate" && root === "name")) {
    return cause(lang, "saveErrorDuplicateCategory");
  }
  if (topCode === "duplicate_room_label" || (code === "duplicate" && root === "label")) {
    return cause(lang, "saveErrorDuplicateRoom");
  }
  if (topCode === "closure_booking_conflict") {
    return cause(lang, "saveErrorClosureBookingConflict");
  }
  if (topCode === "inventory_block_overlap") {
    return cause(lang, "saveErrorInventoryOverlap");
  }
  if (code === "duplicate") return cause(lang, "saveErrorDuplicate");
  if (root === "username") {
    if (code === "reserved_username") return cause(lang, "usernameErrorReserved");
    if (code === "too_small" || code === "too_big") return cause(lang, "usernameErrorLength");
    if (code === "username_must_start_with_letter") return cause(lang, "usernameErrorStart");
    if (code === "username_spaces") return cause(lang, "usernameErrorSpaces");
    return cause(lang, "usernameErrorCharacters");
  }
  if (root === "nightlyRateMinor" || root === "perPersonRateMinor" || root === "occupancyRates")
    return cause(lang, "saveErrorRateRequired");
  if (root === "minNights") return cause(lang, "saveErrorMinNights");
  if (root === "maxNights") return cause(lang, "saveErrorMaxNights");
  if (root === "seasonalRates") return cause(lang, "saveErrorInvalidSeasons");
  if (root === "taxPercent" || root === "depositPercent") {
    return cause(lang, "saveErrorPercentRange");
  }
  if (topCode === "closure_room_not_found" || topCode === "closure_category_not_found") {
    return cause(lang, "saveErrorClosureTarget");
  }
  if (root === "discountPercent" || root === "discountStartDate" || root === "discountEndDate") {
    return cause(lang, "saveErrorDiscountWindow");
  }
  if (root === "holdMinutes") return cause(lang, "saveErrorHoldRange");
  if (root === "offlinePendingHoldHours") return cause(lang, "saveErrorOfflinePendingHoldRange");
  if (root === "checkInTime" || root === "checkOutTime") return cause(lang, "saveErrorTimeInvalid");
  if (root === "maxOccupancy" || root === "minOccupancy" || root === "capacity")
    return cause(lang, "saveErrorOccupancyRange");
  if (root === "label") return cause(lang, "saveErrorRoomLabelRequired");
  if (root === "name" && (code === "too_small" || code === "required" || code === "custom")) {
    return cause(lang, "saveErrorCategoryNameRequired");
  }
  if (root === "reason") return cause(lang, "saveErrorBlockReason");
  if (root === "startDate" || root === "endDate" || root === "start" || root === "end") {
    return cause(lang, "saveErrorBlockDates");
  }
  if (root === "url" || root === "storageObjectId")
    return cause(lang, "saveErrorGalleryUrlInvalid");
  if (/email/i.test(root)) return cause(lang, "saveErrorEmailInvalid");
  if (/url/i.test(root)) return cause(lang, "saveErrorUrlInvalid");
  if (root === "amountMinor" || root === "baseAmountMinor" || root === "serviceFeeMinor") {
    return cause(lang, "saveErrorMoneyNegative");
  }
  switch (code) {
    case "required":
    case "invalid_type":
      return cause(lang, "saveErrorRequired");
    case "too_small":
      return cause(lang, "saveErrorTooSmall");
    case "too_big":
      return cause(lang, "saveErrorTooBig");
    case "too_long":
    case "max_length":
      return cause(lang, "saveErrorTooLong");
    case "unrecognized_key":
      return cause(lang, "saveErrorUnrecognized");
    case "invalid_string":
    case "invalid_format":
    case "invalid_email":
      return /email/i.test(root)
        ? cause(lang, "saveErrorEmailInvalid")
        : cause(lang, "saveErrorInvalid");
    case "invalid_url":
      return cause(lang, "saveErrorUrlInvalid");
    case "invalid_enum_value":
    case "invalid_value":
    case "custom":
    case "invalid":
    default:
      return cause(lang, "saveErrorInvalid");
  }
}

const CODE_CAUSES: Record<string, DashboardKey> = {
  duplicate_category_name: "saveErrorDuplicateCategory",
  duplicate_gallery_category_name: "saveErrorGalleryCategoryNameDuplicate",
  duplicate_gallery_category_slug: "saveErrorGalleryCategorySlugDuplicate",
  gallery_category_not_found: "saveErrorGalleryCategoryNotFound",
  gallery_category_slug_immutable: "saveErrorGalleryCategorySlugImmutable",
  duplicate_room_label: "saveErrorDuplicateRoom",
  conflict_unique: "saveErrorDuplicate",
  conflict_reference: "saveErrorReference",
  conflict_constraint: "saveErrorConstraint",
  invalid_discount_window: "saveErrorDiscountWindow",
  invalid_deposit_percent: "saveErrorPercentRange",
  invalid_closure_scope: "saveErrorClosureTarget",
  google_account_not_linked: "saveErrorReauthGeneric",
  google_reauth_required: "saveErrorReauthGeneric",
  invalid_google_reauth: "saveErrorReauthGeneric",
  passkey_not_registered: "saveErrorReauthGeneric",
  passkey_stepup_failed: "saveErrorReauthGeneric",
  passkey_registration_failed: "saveErrorReauthGeneric",
  session_not_fresh: "saveErrorSessionNotFresh",
  password_not_set: "saveErrorPasswordNotSet",
  bootstrap_already_claimed: "saveErrorDuplicate",
  client_request_id_reused: "saveErrorDuplicate",
  idempotency_conflict: "saveErrorDuplicate",
  deposit_balance_not_available: "saveErrorReservationNotPayable",
  registered_customer_required: "saveErrorEmailUnverified",
  tab_allocation_exceeds_payment: "saveErrorPaymentExceeds",
  tab_receipt_already_voided: "saveErrorPaymentImmutable",
  tab_receipt_reference_conflict: "saveErrorTabReference",
  sold_out: "saveErrorDoubleRoom",
  room_unavailable: "saveErrorDoubleRoom",
  category_unavailable: "saveErrorDoubleRoom",
  rate_unavailable: "saveErrorRateRequired",
  inventory_block_overlap: "saveErrorInventoryOverlap",
  closure_booking_conflict: "saveErrorClosureBookingConflict",
  category_has_rooms: "saveErrorCategoryHasRooms",
  category_has_bookings: "saveErrorCategoryHasBookings",
  category_has_rate_plans: "saveErrorCategoryHasRatePlans",
  category_has_closures: "saveErrorCategoryHasClosures",
  room_has_active_bookings: "saveErrorRoomHasActiveBookings",
  room_has_booking_history: "saveErrorRoomHasHistory",
  closure_room_not_found: "saveErrorClosureTarget",
  closure_category_not_found: "saveErrorClosureTarget",
  invalid_seasons: "saveErrorInvalidSeasons",
  rate_required: "saveErrorRateRequired",
  deposit_required: "saveErrorDepositRequired",
  overlapping_seasons: "saveErrorInvalidSeasons",
  rate_plans_nights_order: "saveErrorNightsOrder",
  admin_required: "saveErrorAdminRequired",
  staff_required: "saveErrorStaffRequired",
  viewer_read_only: "saveErrorViewerReadOnly",
  dashboard_access_required: "saveErrorDashboardAccessRequired",
  customer_room_locked: "saveErrorCustomerRoomLocked",
  customer_data_admin_only: "saveErrorCustomerDataAdminOnly",
  email_unverified: "saveErrorEmailUnverified",
  local_email_unverified: "saveErrorEmailUnverified",
  provider_email_unverified: "saveErrorEmailUnverified",
  unauthenticated: "saveErrorUnauthenticated",
  not_found: "saveErrorNotFound",
  message_not_found: "saveErrorNotFound",
  user_not_found: "saveErrorNotFound",
  role_not_found: "saveErrorNotFound",
  reservation_not_found: "saveErrorNotFound",
  link_target_not_found: "saveErrorNotFound",
  object_not_found: "saveErrorStorageObject",
  storage_object_not_found: "saveErrorStorageObject",
  outbox_row_not_found: "saveErrorOutboxNotFound",
  rate_limited: "saveErrorRateLimited",
  untrusted_origin: "saveErrorOrigin",
  unsupported_media_type: "saveErrorMediaType",
  file_too_large: "saveErrorFileTooLarge",
  payload_too_large: "saveErrorFileTooLarge",
  content_type_mismatch: "saveErrorMediaMismatch",
  empty_file: "saveErrorMediaEmpty",
  media_size: "saveErrorMediaSize",
  media_type: "saveErrorMediaType",
  media_backend_not_configured: "saveErrorMediaBackend",
  last_admin: "saveErrorLastAdmin",
  last_admin_protected: "saveErrorLastAdmin",
  cannot_delete_self: "saveErrorCannotDeleteSelf",
  cannot_disable_self: "saveErrorCannotDisableSelf",
  account_disabled: "saveErrorAccountDisabled",
  ACCOUNT_DISABLED: "saveErrorAccountDisabled",
  invitation_expired: "saveErrorInvitation",
  invitation_not_revocable: "saveErrorInvitation",
  invitation_not_pending: "saveErrorInvitation",
  invitation_resend_in_progress: "saveErrorInvitation",
  invalid_invitation: "saveErrorInvitation",
  username_taken: "saveErrorDuplicate",
  user_exists: "saveErrorDuplicate",
  invalid_team_user: "saveErrorInvalid",
  password_too_short: "saveErrorTooSmall",
  password_too_long: "saveErrorTooLong",
  password_too_common: "saveErrorInvalid",
  password_matches_identifier: "saveErrorInvalid",
  password_change_required: "saveErrorReauth",
  profile_field_admin_only: "saveErrorAdminRequired",
  profile_edit_forbidden: "saveErrorProfileEditForbidden",
  email_in_use: "saveErrorDuplicate",
  email_unchanged: "saveErrorInvalid",
  username_account_no_email: "saveErrorInvalid",
  email_delivery_failed: "saveErrorEmailProvider",
  email_change_not_found: "saveErrorNotFound",
  email_change_expired: "saveErrorInvitation",
  email_change_not_pending: "saveErrorInvitation",
  email_change_already_confirmed: "saveErrorDuplicate",
  email_change_stale: "saveErrorInvitation",
  email_change_session_mismatch: "saveErrorPermission",
  invalid_email_change_token: "saveErrorInvalid",
  invalid_reauth_binding: "saveErrorReauthGeneric",
  team_user_not_found: "saveErrorNotFound",
  cannot_reset_self: "saveErrorInvalid",
  current_password_incorrect: "saveErrorReauth",
  password_unchanged: "saveErrorInvalid",
  invalid_status: "saveErrorMessageStatus",
  email_provider_not_configured: "saveErrorEmailProvider",
  invalid_email_preview_request: "saveErrorEmailPreview",
  invalid_payment_conversion: "saveErrorPaymentConversion",
  payment_amount_exceeds_total: "saveErrorPaymentExceeds",
  refund_exceeds_payment: "saveErrorRefundExceeds",
  invalid_refund_source: "saveErrorRefundSource",
  invalid_refund_original: "saveErrorRefundSource",
  payment_immutable: "saveErrorPaymentImmutable",
  invalid_payment_transition: "saveErrorPaymentTransition",
  invalid_status_transition: "saveErrorReservationTransition",
  reservation_not_payable: "saveErrorReservationNotPayable",
  room_category_mismatch: "saveErrorRoomMismatch",
  reservations_no_double_room: "saveErrorDoubleRoom",
  assignee_not_staff: "saveErrorAssignee",
  tab_reference_conflict: "saveErrorTabReference",
  external_reference_conflict: "saveErrorTabReference",
  payment_deadline_passed: "saveErrorTabDeadline",
  reservation_price_invalid: "saveErrorReservationPrice",
  payment_required_before_confirmation: "saveErrorPaymentRequired",
  refund_ledger_required: "saveErrorRefundLedger",
  gateway_only: "saveErrorGatewayOnly",
  independent_api_disabled: "saveErrorApiDisabled",
  api_gallery_url_not_persistable: "saveErrorGalleryUrlInvalid",
  api_reservation_patch_not_implemented: "saveErrorReservationPatchUnsupported",
  invalid_id: "saveErrorInvalidId",
  invalid_filter: "saveErrorInvalidFilter",
  payment_has_refunds: "saveErrorPaymentHasRefunds",
  refund_not_completed: "saveErrorRefundNotCompleted",
  external_reference_reserved: "saveErrorExternalReferenceReserved",
  invalid_payment_status: "saveErrorInvalidPaymentStatus",
  invalid_role_revoke: "saveErrorInvalidRoleRevoke",
  invalid_guest_details: "saveErrorInvalidGuestDetails",
  invalid_reschedule_request: "saveErrorInvalidReschedule",
  invalid_tab_payment: "saveErrorInvalidTabPayment",
  invalid_flush_request: "saveErrorInvalidFlush",
  invitation_insert_failed: "saveErrorServerInsert",
  tab_payment_insert_failed: "saveErrorServerInsert",
  captcha_failed: "saveErrorCaptcha",
  captcha_required: "saveErrorCaptcha",
  captcha_reused: "saveErrorCaptcha",
  sudo_required: "saveErrorReauthGeneric",
  sudo_mode_required: "saveErrorReauthGeneric",
  user_management_sudo_required: "saveErrorReauthGeneric",
  sudo_expired: "saveErrorReauthGeneric",
  reauth_failed: "saveErrorReauth",
  reauth_required: "saveErrorReauthGeneric",
  admin_reauth_required: "saveErrorReauthGeneric",
  reauth_grant_required: "saveErrorReauthGeneric",
  invalid_reauth_request: "saveErrorReauthGeneric",
  "violates foreign key": "saveErrorReference",
  "row-level security": "saveErrorPermission",
};

/** Field a code blames when the backend sent no field detail. */
const CODE_FIELDS: Record<string, string> = {
  duplicate_category_name: "name.en",
  duplicate_room_label: "label",
  inventory_block_overlap: "startDate",
  closure_booking_conflict: "startDate",
  invalid_seasons: "seasonalRates",
  overlapping_seasons: "seasonalRates",
  rate_plans_nights_order: "maxNights",
  tab_reference_conflict: "tabReference",
  external_reference_conflict: "externalReference",
  external_reference_reserved: "externalReference",
  invalid_payment_conversion: "amountMinor",
  payment_amount_exceeds_total: "amountMinor",
  refund_exceeds_payment: "amountMinor",
  invalid_refund_source: "originalPaymentId",
  invalid_refund_original: "originalPaymentId",
  room_category_mismatch: "roomId",
  reservations_no_double_room: "roomId",
  assignee_not_staff: "assignedTo",
  api_gallery_url_not_persistable: "url",
  media_size: "file",
  media_type: "file",
  file_too_large: "file",
  payload_too_large: "file",
  content_type_mismatch: "file",
  empty_file: "file",
  unsupported_media_type: "file",
  storage_object_not_found: "url",
  object_not_found: "url",
};

interface RawError {
  code: string;
  status?: number;
  fields: SaveFieldDetail[];
  message: string;
  network: boolean;
}

function rawError(error: unknown): RawError {
  if (error && typeof error === "object") {
    const record = error as Record<string, unknown>;
    const info = record["error"];
    // A SaveResult failure or a previously built SaveErrorInfo.
    if (info && typeof info === "object" && "fieldErrors" in (info as Record<string, unknown>)) {
      const saved = info as SaveErrorInfo;
      return {
        code: saved.code,
        ...(saved.status !== undefined ? { status: saved.status } : {}),
        fields: saved.fields,
        message: saved.message,
        network: saved.code === "network_error",
      };
    }
    if ("fieldErrors" in record && typeof record["code"] === "string") {
      const saved = record as unknown as SaveErrorInfo;
      return {
        code: saved.code,
        ...(saved.status !== undefined ? { status: saved.status } : {}),
        fields: saved.fields ?? [],
        message: saved.message ?? "",
        network: saved.code === "network_error",
      };
    }
    const message = error instanceof Error ? error.message : String(record["message"] ?? "");
    const status = typeof record["status"] === "number" ? record["status"] : undefined;
    const fields = Array.isArray(record["fields"])
      ? (record["fields"] as unknown[])
          .filter(
            (field): field is Record<string, unknown> =>
              typeof field === "object" && field !== null && !Array.isArray(field),
          )
          .map((field) => ({
            path: typeof field["path"] === "string" && field["path"] ? field["path"] : "body",
            code: typeof field["code"] === "string" && field["code"] ? field["code"] : "invalid",
          }))
          .slice(0, 50)
      : [];
    let code = typeof record["code"] === "string" && record["code"] ? record["code"] : "";
    if (!code) {
      // Client-side throws carry the stable code as the message.
      const known = Object.keys(CODE_CAUSES).find((key) => message.includes(key));
      code = known ?? (message && /^[a-z][a-z0-9_]+$/.test(message) ? message : "");
    }
    const network =
      !status &&
      (error instanceof TypeError ||
        /failed to fetch|network|load failed|timed out|timeout|aborted/i.test(message));
    return {
      code: code || (network ? "network_error" : "unknown"),
      ...(status !== undefined ? { status } : {}),
      fields,
      message,
      network,
    };
  }
  const message = String(error ?? "");
  return { code: "unknown", fields: [], message, network: false };
}

export function saveErrorInfo(
  error: unknown,
  lang: SiteLang,
  options: SaveErrorOptions = {},
): SaveErrorInfo {
  const raw = rawError(error);
  const fields = [...raw.fields];
  if (fields.length === 0 && options.fieldPath) {
    fields.push({ path: options.fieldPath, code: options.fieldCode ?? "invalid" });
  }
  if (fields.length === 0 && CODE_FIELDS[raw.code]) {
    fields.push({ path: CODE_FIELDS[raw.code] as string, code: "duplicate" });
  }

  const fieldErrors: Record<string, string> = {};
  for (const detail of fields) {
    if (!fieldErrors[detail.path]) {
      fieldErrors[detail.path] = withField(lang, detail.path, fieldCause(lang, detail, raw.code));
    }
  }

  let message: string;
  const codeKey = CODE_CAUSES[raw.code];
  if (
    fields.length > 0 &&
    (codeKey || raw.code === "invalid_body" || raw.code.startsWith("invalid_"))
  ) {
    // Field-first explanation; extra fields are named so nothing hides.
    const first = fields[0] as SaveFieldDetail;
    const firstCause = codeKey ? cause(lang, codeKey) : fieldCause(lang, first, raw.code);
    message = withField(lang, first.path, firstCause);
    const extra = fields.slice(1).map((detail) => saveFieldLabel(lang, detail.path));
    if (extra.length) message = `${message} (${extra.join(", ")})`;
  } else if (codeKey) {
    message = cause(lang, codeKey);
    // Causes are written as field continuations; capitalize for a toast.
    message = message.charAt(0).toUpperCase() + message.slice(1);
  } else if (raw.network) {
    message = cause(lang, "saveErrorNetwork");
  } else if (raw.status === 401) {
    message = cause(lang, "saveErrorUnauthenticated");
    message = message.charAt(0).toUpperCase() + message.slice(1);
  } else if (raw.status === 403) {
    message = cause(lang, "saveErrorPermission");
    message = message.charAt(0).toUpperCase() + message.slice(1);
  } else if (raw.status === 404) {
    message = cause(lang, "saveErrorNotFound");
    message = message.charAt(0).toUpperCase() + message.slice(1);
  } else if (raw.status === 409) {
    message = fill(cause(lang, "saveErrorUnknown"), {
      status: String(raw.status),
      code: raw.code,
    });
    message = message.charAt(0).toUpperCase() + message.slice(1);
  } else if (raw.status === 413) {
    message = cause(lang, "saveErrorPayloadTooLarge");
    message = message.charAt(0).toUpperCase() + message.slice(1);
  } else if (raw.status === 415) {
    message = cause(lang, "saveErrorUnsupportedMedia");
    message = message.charAt(0).toUpperCase() + message.slice(1);
  } else if (raw.status === 429) {
    message = cause(lang, "saveErrorRateLimited");
    message = message.charAt(0).toUpperCase() + message.slice(1);
  } else if (fields.length > 0) {
    const first = fields[0] as SaveFieldDetail;
    message = withField(lang, first.path, fieldCause(lang, first, raw.code));
  } else {
    message = fill(cause(lang, "saveErrorUnknown"), {
      status: raw.status !== undefined ? String(raw.status) : "-",
      code: raw.code,
    });
  }

  return {
    code: raw.code,
    ...(raw.status !== undefined ? { status: raw.status } : {}),
    fields,
    fieldErrors,
    message,
    ...(options.context ? { context: options.context } : {}),
  };
}

export function localizedSaveError(
  error: unknown,
  lang: SiteLang,
  options: SaveErrorOptions = {},
): string {
  return saveErrorInfo(error, lang, options).message;
}

/** Build a client-side validation failure with the same shape as a server one. */
export function clientSaveError(
  lang: SiteLang,
  code: string,
  fieldPath: string,
  context?: string,
): SaveErrorInfo {
  return saveErrorInfo(
    { code, fields: [{ path: fieldPath, code: "invalid" }] },
    lang,
    context ? { context } : {},
  );
}

/**
 * Show the one error toast for a failed save. The deterministic id
 * means a provider and a page reporting the same refusal replace the
 * same toast instead of stacking two.
 */
export function showSaveErrorToast(
  error: unknown,
  lang: SiteLang,
  options: SaveErrorOptions = {},
): SaveErrorInfo {
  const info = saveErrorInfo(error, lang, options);
  const firstField = info.fields[0]?.path ?? "";
  toast.error(info.message, {
    id: `save-error:${options.context ?? info.context ?? "dashboard"}:${info.code}:${firstField}`,
    duration: 9000,
  });
  return info;
}
