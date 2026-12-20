import {
  bigint,
  boolean,
  check,
  date,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

const ts = (name: string) => timestamp(name, { withTimezone: true }).notNull().defaultNow();
const tsOpt = (name: string) => timestamp(name, { withTimezone: true });

// --- Better Auth identity tables (names/shapes proven in U03-U06 spikes) ---
export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  createdAt: ts("created_at"),
  updatedAt: ts("updated_at"),
  // Reversible account disable (#61, migration 0031). Mapped here so the
  // Better Auth session-create hook can read it through the internal
  // adapter on the sign-in transaction's own connection.
  disabledAt: tsOpt("disabled_at"),
  disabledBy: text("disabled_by"),
  // 30-day trash (0042). Mapped for the same session-hook reason as
  // disabledAt: a trashed account must never mint a session.
  deletedAt: tsOpt("deleted_at"),
  deletedBy: text("deleted_by"),
  purgeAfter: tsOpt("purge_after"),
  preTrashDisabledAt: tsOpt("pre_trash_disabled_at"),
  preTrashDisabledBy: text("pre_trash_disabled_by"),
});

export const session = pgTable("session", {
  id: text("id").primaryKey(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  token: text("token").notNull().unique(),
  createdAt: ts("created_at"),
  updatedAt: ts("updated_at"),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
});

export const account = pgTable(
  "account",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: tsOpt("access_token_expires_at"),
    refreshTokenExpiresAt: tsOpt("refresh_token_expires_at"),
    scope: text("scope"),
    password: text("password"),
    createdAt: ts("created_at"),
    // Better Auth updates account tokens on OAuth sign-in without
    // setting updatedAt itself; stamp it here so Google reauth can
    // prove the account row moved after the challenge started.
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    unique("account_provider_account_unique").on(t.providerId, t.accountId),
    unique("account_user_provider_unique").on(t.userId, t.providerId),
  ],
);

export const verification = pgTable("verification", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: ts("created_at"),
  updatedAt: ts("updated_at"),
});

// --- Authorization: roles live ONLY here, never in provider claims (U04/U07) ---
export const userRoles = pgTable(
  "user_roles",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    role: text("role").notNull(),
    grantedBy: text("granted_by").references(() => user.id, { onDelete: "set null" }),
    createdAt: ts("created_at"),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.role] }),
    check("user_roles_role_check", sql`${t.role} in ('admin', 'staff', 'viewer')`),
  ],
);

export const profiles = pgTable("profiles", {
  id: text("id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  email: text("email").notNull().default(""),
  fullName: text("full_name").notNull().default(""),
  phone: text("phone").notNull().default(""),
  country: text("country").notNull().default(""),
  avatarUrl: text("avatar_url").notNull().default(""),
  jobTitle: text("job_title").notNull().default(""),
  department: text("department").notNull().default(""),
  bio: text("bio").notNull().default(""),
  preferredLanguage: text("preferred_language").notNull().default("en"),
  createdAt: ts("created_at"),
  updatedAt: ts("updated_at"),
});

// Hashed, single-use, expiring invitations (U06). Raw tokens are never stored.
export const invitations = pgTable("invitations", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull(),
  role: text("role").notNull(),
  tokenHash: text("token_hash").notNull().unique(),
  invitedBy: text("invited_by")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  intendedUserId: text("intended_user_id").references(() => user.id, { onDelete: "set null" }),
  status: text("status").notNull().default("pending"),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  acceptedBy: text("accepted_by").references(() => user.id, { onDelete: "set null" }),
  acceptedAt: tsOpt("accepted_at"),
  reissuedFrom: uuid("reissued_from"),
  approvedBy: text("approved_by").references(() => user.id, { onDelete: "set null" }),
  createdAt: ts("created_at"),
  updatedAt: ts("updated_at"),
});

// Hashed single-use reauthentication grants (U03/U04).
export const reauthGrants = pgTable("reauth_grants", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  tokenHash: text("token_hash").notNull().unique(),
  purpose: text("purpose").notNull(),
  providerId: text("provider_id"),
  // Operation binding (0034): the one admin action + subject this
  // grant may be spent on; NULL for generic sensitive/link grants.
  action: text("action"),
  subjectId: text("subject_id"),
  createdAt: ts("created_at"),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  usedAt: tsOpt("used_at"),
});

export const googleReauthChallenges = pgTable("google_reauth_challenges", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  tokenHash: text("token_hash").notNull().unique(),
  purpose: text("purpose").notNull(),
  providerId: text("provider_id").notNull(),
  action: text("action"),
  subjectId: text("subject_id"),
  sessionIdAtStart: text("session_id_at_start").notNull(),
  createdAt: ts("created_at"),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  usedAt: tsOpt("used_at"),
});

// Better Auth passkey plugin credential table (0041). Field names match
// the plugin model exactly (credentialID, publicKey, ...); the plugin
// server API writes it during registration behind our admin-only
// routes, and step-up verification reads it. publicKey is a public key,
// never a secret, but it is still never returned by our list route.
export const passkey = pgTable("passkey", {
  id: text("id").primaryKey(),
  name: text("name"),
  publicKey: text("public_key").notNull(),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  credentialID: text("credential_id").notNull().unique(),
  counter: bigint("counter", { mode: "number" }).notNull().default(0),
  deviceType: text("device_type").notNull(),
  backedUp: boolean("backed_up").notNull().default(false),
  transports: text("transports"),
  createdAt: tsOpt("created_at"),
  aaguid: text("aaguid"),
});

// Purpose-bound passkey step-up challenges (0041): one assertion, one
// admin, one session, one action/subject, two minutes, single attempt.
export const passkeyStepupChallenges = pgTable("passkey_stepup_challenges", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  sessionId: text("session_id").notNull(),
  purpose: text("purpose").notNull(),
  action: text("action").notNull(),
  subjectId: text("subject_id"),
  challenge: text("challenge").notNull(),
  createdAt: ts("created_at"),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  usedAt: tsOpt("used_at"),
});

// Pending verified email changes (0036, Instinct #68): only the token
// hash is stored; the account email changes solely on confirmation
// from the new mailbox.
export const emailChangeRequests = pgTable("email_change_requests", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  requestedBy: text("requested_by").references(() => user.id, { onDelete: "set null" }),
  previousEmail: text("previous_email").notNull(),
  newEmail: text("new_email").notNull(),
  tokenHash: text("token_hash").notNull().unique(),
  status: text("status").notNull().default("pending"),
  createdAt: ts("created_at"),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  confirmedAt: tsOpt("confirmed_at"),
});

// Session-bound Sudo Mode elevation (0042): one scope, ten minutes,
// cascades away with its Better Auth session.
export const sudoSessions = pgTable("sudo_sessions", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  sessionId: text("session_id")
    .notNull()
    .references(() => session.id, { onDelete: "cascade" }),
  scope: text("scope").notNull(),
  authMethod: text("auth_method").notNull(),
  openedAt: ts("opened_at"),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  lastUsedAt: tsOpt("last_used_at"),
  closedAt: tsOpt("closed_at"),
  closedReason: text("closed_reason"),
});

export const auditEvents = pgTable("audit_events", {
  id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
  actorId: text("actor_id"),
  action: text("action").notNull(),
  subjectId: text("subject_id"),
  detail: jsonb("detail").notNull().default({}),
  createdAt: ts("created_at"),
});

// --- Domain tables ported from the existing schema (see migrations/0002) ---
export const roomCategories = pgTable("room_categories", {
  id: text("id").primaryKey(),
  name: jsonb("name").notNull().default({}),
  description: jsonb("description").notNull().default({}),
  maxOccupancy: integer("max_occupancy").notNull().default(2),
  beds: text("beds").notNull().default(""),
  amenities: text("amenities").array().notNull().default([]),
  photos: text("photos").array().notNull().default([]),
  depositPercent: numeric("deposit_percent").notNull().default("0"),
  discountPercent: numeric("discount_percent").notNull().default("0"),
  discountStartDate: date("discount_start_date"),
  discountEndDate: date("discount_end_date"),
  active: boolean("active").notNull().default(true),
  // Only Single/Double/Triple stay unarchived (0039); historical rows keep
  // their references but leave every working/public surface.
  archived: boolean("archived").notNull().default(false),
  // Soft delete (0041): an empty archived category can leave the archive
  // while historical reservations/plans/closures keep their reference.
  deletedAt: tsOpt("deleted_at"),
  deletedBy: text("deleted_by").references(() => user.id, { onDelete: "set null" }),
  // Test/sample inventory (0032): dashboard-visible, never public.
  isTest: boolean("is_test").notNull().default(false),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: ts("created_at"),
  updatedAt: ts("updated_at"),
});

export const physicalRooms = pgTable("physical_rooms", {
  id: text("id").primaryKey(),
  categoryId: text("category_id")
    .notNull()
    .references(() => roomCategories.id, { onDelete: "restrict" }),
  label: text("label").notNull().default(""),
  description: jsonb("description").notNull().default({}),
  amenities: text("amenities").array().notNull().default([]),
  photos: text("photos").array().notNull().default([]),
  photoAlts: text("photo_alts").array().notNull().default([]),
  beds: text("beds").notNull().default(""),
  sizeSqm: numeric("size_sqm"),
  floorLabel: text("floor_label").notNull().default(""),
  viewLabel: text("view_label").notNull().default(""),
  status: text("status").notNull().default("in_service"),
  notes: text("notes").notNull().default(""),
  active: boolean("active").notNull().default(true),
  createdAt: ts("created_at"),
  updatedAt: ts("updated_at"),
});

export const ratePlans = pgTable("rate_plans", {
  id: text("id").primaryKey(),
  categoryId: text("category_id")
    .notNull()
    .references(() => roomCategories.id, { onDelete: "restrict" }),
  name: jsonb("name").notNull().default({}),
  nightlyRateMinor: bigint("nightly_rate_minor", { mode: "number" }).notNull().default(0),
  cancellation: text("cancellation").notNull().default("flexible"),
  payment: text("payment").notNull().default("pay_at_property"),
  depositPercent: numeric("deposit_percent").notNull().default("0"),
  minNights: integer("min_nights").notNull().default(1),
  maxNights: integer("max_nights").notNull().default(60),
  seasonalRates: jsonb("seasonal_rates").notNull().default([]),
  active: boolean("active").notNull().default(true),
  archived: boolean("archived").notNull().default(false),
  // Test/sample inventory (0032): dashboard-visible, never public.
  isTest: boolean("is_test").notNull().default(false),
  createdAt: ts("created_at"),
  updatedAt: ts("updated_at"),
});

export const reservations = pgTable("reservations", {
  id: text("id").primaryKey(),
  reference: text("reference").notNull().unique(),
  categoryId: text("category_id")
    .notNull()
    .references(() => roomCategories.id, { onDelete: "restrict" }),
  roomId: text("room_id").references(() => physicalRooms.id, { onDelete: "set null" }),
  ratePlanId: text("rate_plan_id")
    .notNull()
    .references(() => ratePlans.id, { onDelete: "restrict" }),
  checkIn: date("check_in").notNull(),
  checkOut: date("check_out").notNull(),
  nights: integer("nights").notNull(),
  rooms: integer("rooms").notNull(),
  adults: integer("adults").notNull(),
  children: integer("children").notNull().default(0),
  guestName: text("guest_name").notNull(),
  guestEmail: text("guest_email"),
  guestLastReadSeq: bigint("guest_last_read_seq", { mode: "number" }).notNull().default(0),
  guestPhone: text("guest_phone").notNull().default(""),
  guestCountry: text("guest_country").notNull().default(""),
  guestArrivalTime: text("guest_arrival_time").notNull().default(""),
  guestRequests: text("guest_requests").notNull().default(""),
  guestLanguage: text("guest_language").notNull().default("en"),
  guestUserId: text("guest_user_id").references(() => user.id, { onDelete: "set null" }),
  paymentDueAt: timestamp("payment_due_at", { withTimezone: true }),
  status: text("status").notNull().default("pending"),
  price: jsonb("price").notNull(),
  ratePlanSnapshot: jsonb("rate_plan_snapshot").notNull(),
  notes: text("notes").notNull().default(""),
  assignedTo: text("assigned_to").references(() => user.id, { onDelete: "set null" }),
  source: text("source").notNull().default("website"),
  sourceChannel: text("source_channel").notNull().default("website"),
  externalReference: text("external_reference"),
  commissionMinor: bigint("commission_minor", { mode: "number" }).notNull().default(0),
  archivedAt: timestamp("archived_at", { withTimezone: true }),
  archivedBy: text("archived_by").references(() => user.id, { onDelete: "set null" }),
  clientRequestId: uuid("client_request_id").unique(),
  requestFingerprint: text("request_fingerprint"),
  createdAt: ts("created_at"),
  updatedAt: ts("updated_at"),
});

// Persistent inventory holds (0004): token stored only as SHA-256 hash,
// price/terms frozen at hold creation, consumed by reservation creation.
export const inventoryHolds = pgTable("inventory_holds", {
  id: uuid("id").primaryKey().defaultRandom(),
  categoryId: text("category_id")
    .notNull()
    .references(() => roomCategories.id, { onDelete: "restrict" }),
  ratePlanId: text("rate_plan_id")
    .notNull()
    .references(() => ratePlans.id, { onDelete: "restrict" }),
  checkIn: date("check_in").notNull(),
  checkOut: date("check_out").notNull(),
  nights: integer("nights").notNull(),
  rooms: integer("rooms").notNull(),
  adults: integer("adults").notNull(),
  children: integer("children").notNull().default(0),
  guestEmail: text("guest_email").notNull(),
  guestUserId: text("guest_user_id").references(() => user.id, { onDelete: "set null" }),
  status: text("status").notNull().default("active"),
  tokenHash: text("token_hash").notNull().unique(),
  clientRequestId: uuid("client_request_id").notNull().unique(),
  requestFingerprint: text("request_fingerprint").notNull(),
  price: jsonb("price").notNull(),
  ratePlanSnapshot: jsonb("rate_plan_snapshot").notNull(),
  reservationId: text("reservation_id").references(() => reservations.id, {
    onDelete: "set null",
  }),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: ts("created_at"),
  updatedAt: ts("updated_at"),
});

export const siteContent = pgTable("site_content", {
  id: text("id").primaryKey(),
  key: text("key").notNull().unique(),
  title: jsonb("title").notNull().default({}),
  body: jsonb("body").notNull().default({}),
  status: text("status").notNull().default("draft"),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: ts("created_at"),
  updatedAt: ts("updated_at"),
});

export const faqs = pgTable("faqs", {
  id: text("id").primaryKey(),
  question: jsonb("question").notNull().default({}),
  answer: jsonb("answer").notNull().default({}),
  status: text("status").notNull().default("draft"),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: ts("created_at"),
  updatedAt: ts("updated_at"),
});

// Dashboard-managed gallery categories (0025). The slug is the stable
// identifier media slots resolve through; names/descriptions are localized
// owner text. Deleting a category unassigns its items (SET NULL).
export const galleryCategories = pgTable("gallery_categories", {
  id: text("id").primaryKey(),
  slug: text("slug").notNull().unique(),
  name: jsonb("name").notNull().default({}),
  description: jsonb("description").notNull().default({}),
  active: boolean("active").notNull().default(true),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: ts("created_at"),
  updatedAt: ts("updated_at"),
});

export const galleryItems = pgTable("gallery_items", {
  id: text("id").primaryKey(),
  url: text("url").notNull(),
  storageObjectId: uuid("storage_object_id"),
  type: text("type").notNull().default("image"),
  categoryId: text("category_id").references(() => galleryCategories.id, {
    onDelete: "set null",
  }),
  // Legacy slug mirror of categoryId, kept in sync by the API for rollback
  // compatibility until a later contract migration drops it.
  category: text("category").notNull().default("property"),
  caption: jsonb("caption").notNull().default({}),
  alt: text("alt").notNull().default(""),
  visible: boolean("visible").notNull().default(true),
  sortOrder: integer("sort_order").notNull().default(0),
  isPlaceholder: boolean("is_placeholder").notNull().default(false),
  createdAt: ts("created_at"),
  updatedAt: ts("updated_at"),
});

export const contactMessages = pgTable("contact_messages", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  email: text("email").notNull(),
  phone: text("phone").notNull().default(""),
  subject: text("subject").notNull(),
  message: text("message").notNull(),
  status: text("status").notNull().default("new"),
  clientRequestId: uuid("client_request_id").unique(),
  createdAt: ts("created_at"),
  updatedAt: ts("updated_at"),
});

// Private storage metadata (0003/0005): binaries live on a private volume,
// downloads only via short-lived signed URLs. No public bucket semantics.
export const storageObjects = pgTable("storage_objects", {
  id: uuid("id").primaryKey().defaultRandom(),
  bucket: text("bucket").notNull(),
  objectKey: text("object_key").notNull(),
  contentType: text("content_type").notNull().default("application/octet-stream"),
  sizeBytes: bigint("size_bytes", { mode: "number" }).notNull().default(0),
  sha256: text("sha256"),
  originalFilename: text("original_filename").notNull().default(""),
  uploadedBy: text("uploaded_by").references(() => user.id, { onDelete: "set null" }),
  createdAt: ts("created_at"),
  updatedAt: ts("updated_at"),
});

// SSE invalidation log (0005): resource/action/subject only, never payloads.
export const domainEvents = pgTable("domain_events", {
  id: bigint("id", { mode: "number" }).generatedAlwaysAsIdentity().primaryKey(),
  audience: text("audience").notNull(),
  resource: text("resource").notNull(),
  action: text("action").notNull(),
  subjectId: text("subject_id"),
  createdAt: ts("created_at"),
});

export const inventoryBlocks = pgTable("inventory_blocks", {
  id: text("id").primaryKey(),
  scope: text("scope").notNull().default("room"),
  roomId: text("room_id").references(() => physicalRooms.id, { onDelete: "cascade" }),
  categoryId: text("category_id").references(() => roomCategories.id, {
    onDelete: "cascade",
  }),
  startDate: date("start_date").notNull(),
  endDate: date("end_date").notNull(),
  reason: text("reason").notNull().default(""),
  createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
  createdAt: ts("created_at"),
});

export const payments = pgTable("payments", {
  id: text("id").primaryKey(),
  reservationId: text("reservation_id")
    .notNull()
    .references(() => reservations.id, { onDelete: "restrict" }),
  kind: text("kind").notNull(),
  amountMinor: bigint("amount_minor", { mode: "number" }).notNull(),
  currency: text("currency").notNull(),
  status: text("status").notNull(),
  method: text("method").notNull().default("cash"),
  baseAmountMinor: bigint("base_amount_minor", { mode: "number" }).notNull(),
  exchangeRate: numeric("exchange_rate").notNull(),
  originalPaymentId: text("original_payment_id"),
  note: text("note").notNull().default(""),
  externalReference: text("external_reference"),
  recordedBy: text("recorded_by").references(() => user.id, { onDelete: "set null" }),
  createdAt: ts("created_at"),
});

// Text-only support chat (0025): one conversation per verified customer,
// per-user read cursors so staff unread counts stay individual.
export const supportConversations = pgTable("support_conversations", {
  id: uuid("id").primaryKey().defaultRandom(),
  customerUserId: text("customer_user_id").references(() => user.id, {
    onDelete: "cascade",
  }),
  guestTokenHash: text("guest_token_hash"),
  guestName: text("guest_name"),
  guestEmail: text("guest_email"),
  guestLastReadSeq: bigint("guest_last_read_seq", { mode: "number" }).notNull().default(0),
  status: text("status").notNull().default("open"),
  lastMessageAt: tsOpt("last_message_at"),
  lastMessageSeq: bigint("last_message_seq", { mode: "number" }).notNull().default(0),
  deletedAt: tsOpt("deleted_at"),
  deletedBy: text("deleted_by").references(() => user.id, { onDelete: "set null" }),
  createdAt: ts("created_at"),
  updatedAt: ts("updated_at"),
});

export const supportMessages = pgTable("support_messages", {
  id: uuid("id").primaryKey().defaultRandom(),
  seq: bigint("seq", { mode: "number" }).generatedAlwaysAsIdentity().unique(),
  conversationId: uuid("conversation_id")
    .notNull()
    .references(() => supportConversations.id, { onDelete: "cascade" }),
  senderUserId: text("sender_user_id").references(() => user.id, { onDelete: "cascade" }),
  senderRole: text("sender_role").notNull(),
  body: text("body").notNull(),
  clientRequestId: uuid("client_request_id"),
  createdAt: ts("created_at"),
});

export const supportConversationReads = pgTable(
  "support_conversation_reads",
  {
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => supportConversations.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    lastReadSeq: bigint("last_read_seq", { mode: "number" }).notNull().default(0),
    updatedAt: ts("updated_at"),
  },
  (table) => [primaryKey({ columns: [table.conversationId, table.userId] })],
);

// Guest cancellation / date-change requests (0033): a request never
// changes the reservation itself; management reviews it first.
export const reservationChangeRequests = pgTable("reservation_change_requests", {
  id: uuid("id").primaryKey().defaultRandom(),
  reservationId: text("reservation_id")
    .notNull()
    .references(() => reservations.id, { onDelete: "restrict" }),
  kind: text("kind").notNull(),
  status: text("status").notNull().default("pending"),
  proofKind: text("proof_kind").notNull(),
  clientRequestId: uuid("client_request_id").notNull().unique(),
  requestedCheckIn: date("requested_check_in"),
  requestedCheckOut: date("requested_check_out"),
  available: boolean("available"),
  oldTotalMinor: bigint("old_total_minor", { mode: "number" }),
  newTotalMinor: bigint("new_total_minor", { mode: "number" }),
  priceDifferenceMinor: bigint("price_difference_minor", { mode: "number" }),
  contactMessageId: uuid("contact_message_id").references(() => contactMessages.id, {
    onDelete: "set null",
  }),
  createdAt: ts("created_at"),
  updatedAt: ts("updated_at"),
});

export const schema = {
  user,
  session,
  account,
  verification,
  userRoles,
  profiles,
  invitations,
  reauthGrants,
  googleReauthChallenges,
  passkey,
  passkeyStepupChallenges,
  emailChangeRequests,
  sudoSessions,
  auditEvents,
  roomCategories,
  physicalRooms,
  ratePlans,
  reservations,
  inventoryHolds,
  siteContent,
  faqs,
  galleryCategories,
  galleryItems,
  contactMessages,
  storageObjects,
  domainEvents,
  inventoryBlocks,
  payments,
  supportConversations,
  supportMessages,
  supportConversationReads,
  reservationChangeRequests,
};
