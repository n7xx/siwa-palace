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
    updatedAt: ts("updated_at"),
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
    check("user_roles_role_check", sql`${t.role} in ('admin', 'staff')`),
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
  createdAt: ts("created_at"),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  usedAt: tsOpt("used_at"),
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
  active: boolean("active").notNull().default(true),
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
  guestEmail: text("guest_email").notNull(),
  guestPhone: text("guest_phone").notNull().default(""),
  guestCountry: text("guest_country").notNull().default(""),
  guestArrivalTime: text("guest_arrival_time").notNull().default(""),
  guestRequests: text("guest_requests").notNull().default(""),
  guestUserId: text("guest_user_id").references(() => user.id, { onDelete: "set null" }),
  status: text("status").notNull().default("pending"),
  price: jsonb("price").notNull(),
  ratePlanSnapshot: jsonb("rate_plan_snapshot").notNull(),
  notes: text("notes").notNull().default(""),
  assignedTo: text("assigned_to").references(() => user.id, { onDelete: "set null" }),
  source: text("source").notNull().default("website"),
  clientRequestId: uuid("client_request_id").unique(),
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

export const galleryItems = pgTable("gallery_items", {
  id: text("id").primaryKey(),
  url: text("url").notNull(),
  type: text("type").notNull().default("image"),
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

export const schema = {
  user,
  session,
  account,
  verification,
  userRoles,
  profiles,
  invitations,
  reauthGrants,
  auditEvents,
  roomCategories,
  physicalRooms,
  ratePlans,
  reservations,
  siteContent,
  faqs,
  galleryItems,
  contactMessages,
};
