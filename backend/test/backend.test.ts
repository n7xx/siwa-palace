import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { Pool } from "pg";
import { buildApp, type BuiltApp } from "../src/app.js";
import type { AuthMail } from "../src/auth.js";
import { runMigrations } from "../src/db/index.js";
import { hashToken } from "../src/identity.js";
import { createHash } from "node:crypto";
import { MockOutboxMailer, parseProviderEmailEvent } from "../src/email.js";

const ORIGIN = "https://app.siwa.test";
const PW = "Synthetic-Password-123!";
const ROOT = `${process.env.TEST_TMP_ROOT ?? "/tmp"}/siwa-backend-test-runtime-${process.pid}`;
const DATA = join(ROOT, "data");
const SOCK = join(ROOT, "sockets");
const PORT = 20000 + (process.pid % 40000);
let BIN =
  process.env.TEST_PG_BIN ??
  join(homedir(), "workspace/siwa-palace-audit/phase1c4a10b-runtime-18.7/prefix/bin");

let built: BuiltApp;
let noCaptcha: BuiltApp;
const mails: AuthMail[] = [];
let pgStarted = false;
let testDatabaseUrl = "";

function asPgUser(bin: string, args: string[]): void {
  if (process.getuid?.() === 0) {
    execFileSync(
      "runuser",
      [
        "-u",
        "nobody",
        "--",
        "env",
        "HOME=/tmp",
        `LD_LIBRARY_PATH=${join(BIN, "..", "lib")}`,
        join(BIN, bin),
        ...args,
      ],
      {
        stdio: "pipe",
      },
    );
  } else {
    execFileSync(join(BIN, bin), args, { stdio: "pipe" });
  }
}

before(async () => {
  let databaseUrl = process.env.TEST_DATABASE_URL;
  if (!databaseUrl) {
    assert.ok(
      existsSync(join(BIN, "initdb")),
      `PostgreSQL binaries not found in ${BIN}; set TEST_PG_BIN or TEST_DATABASE_URL`,
    );
    if (process.getuid?.() === 0 && BIN.startsWith(homedir())) {
      // The home directory is not traversable by nobody; run PostgreSQL from
      // a /tmp copy of the prefix instead (same approach as the U12 spike).
      const copied = `${process.env.TEST_TMP_ROOT ?? "/tmp"}/siwa-backend-pgprefix`;
      if (!existsSync(join(copied, "bin", "initdb"))) {
        rmSync(copied, { recursive: true, force: true });
        execFileSync("cp", ["-a", join(BIN, ".."), copied]);
        execFileSync("chown", ["-R", "nobody:nogroup", copied]);
      }
      BIN = join(copied, "bin");
    }
    rmSync(ROOT, { recursive: true, force: true });
    mkdirSync(SOCK, { recursive: true });
    if (process.getuid?.() === 0) execFileSync("chown", ["-R", "nobody:nogroup", ROOT]);
    asPgUser("initdb", ["-D", DATA, "-U", "postgres", "--auth=trust"]);
    asPgUser("pg_ctl", [
      "-D",
      DATA,
      "-l",
      join(ROOT, "pg.log"),
      "-o",
      `-k ${SOCK} -p ${PORT} -c listen_addresses=''`,
      "start",
    ]);
    pgStarted = true;
    asPgUser("createdb", ["-h", SOCK, "-p", String(PORT), "-U", "postgres", "siwa_backend_test"]);
    databaseUrl = `postgresql://postgres@/siwa_backend_test?host=${SOCK}&port=${PORT}`;
  }
  testDatabaseUrl = databaseUrl;
  const config = {
    databaseUrl,
    authSecret: "synthetic-test-secret-at-least-32-characters",
    appOrigin: ORIGIN,
    host: "127.0.0.1",
    port: 3001,
    nodeEnv: "test",
    appEnv: "development" as const,
    secureCookies: true,
  };
  built = buildApp(config, {
    mailer: async (mail) => {
      mails.push(mail);
    },
    captchaVerifier: async (token) => token === "valid-captcha",
  });
  const first = await runMigrations(built.pool);
  assert.deepEqual(first.applied, [
    "0001_identity.sql",
    "0002_domain.sql",
    "0003_ops.sql",
    "0004_booking.sql",
    "0005_storage_events_roles.sql",
    "0006_u15a_inventory_validation.sql",
    "0007_query_indexes.sql",
    "0008_maintenance_pruning.sql",
    "0009_admin_reservation_list_indexes.sql",
    "0010_contact_user_list_indexes.sql",
    "0011_email_language.sql",
    "0012_tab_manual_payments.sql",
    "0013_dashboard_realtime.sql",
    "0014_audit_logs.sql",
    "0015_room_deposit_percent.sql",
    "0016_tab_receipts.sql",
    "0017_usd_only.sql",
    "0018_exact_room_assignments.sql",
    "0019_tab_payment_link_notifications.sql",
    "0020_tab_payment_link_delivery.sql",
    "0021_offline_manual_booking.sql",
    "0022_room_allocation_guard.sql",
    "0023_team_profiles_google_reauth.sql",
    "0024_support_chat.sql",
    "0025_gallery_categories.sql",
    "0026_team_credentials.sql",
    "0027_room_discounts_closures.sql",
    "0028_reservation_archive.sql",
    "0029_viewer_role.sql",
    "0030_rate_plan_archive.sql",
    "0031_account_disabled.sql",
    "0032_test_data_flag.sql",
    "0033_reservation_change_requests.sql",
    "0034_reauth_operation_binding.sql",
    "0035_offline_pending_hold.sql",
    "0036_guest_support_chat.sql",
    "0037_email_change_requests.sql",
    "0038_support_conversation_soft_delete.sql",
    "0039_room_details_three_categories.sql",
    "0040_room_photo_alts.sql",
    "0041_room_category_soft_delete.sql",
    "0042_sudo_mode_user_trash.sql",
    "0043_passkey_stepup.sql",
    "0044_password_only_reauth.sql",
    "0045_per_person_occupancy_pricing.sql",
    "0046_placeholder_room_pricing.sql",
    "0047_placeholder_pricing_consistency.sql",
    "0048_channel_accounts.sql",
    "0049_guest_nationality.sql",
    "0050_support_guest_nationality.sql",
    "0051_reservation_calendar_color.sql",
    "0052_calendar_color_labels.sql",
    "0053_booking_support_messages.sql",
    "0054_contact_message_replies.sql",
  ]);
  const second = await runMigrations(built.pool);
  assert.deepEqual(second.applied, []);
  assert.equal(second.alreadyApplied.length, 54);
  noCaptcha = buildApp(config, { pool: built.pool, mailer: async () => undefined });
});

after(async () => {
  await noCaptcha?.app.close();
  await built?.close();
  if (pgStarted) {
    const args = ["-D", DATA, "-m", "immediate", "stop"];
    if (process.getuid?.() === 0) {
      spawnSync(
        "runuser",
        [
          "-u",
          "nobody",
          "--",
          "env",
          "HOME=/tmp",
          `LD_LIBRARY_PATH=${join(BIN, "..", "lib")}`,
          join(BIN, "pg_ctl"),
          ...args,
        ],
        { stdio: "pipe" },
      );
    } else {
      spawnSync(join(BIN, "pg_ctl"), args, { stdio: "pipe" });
    }
  }
  rmSync(ROOT, { recursive: true, force: true });
});

// The fields these tests read from JSON responses. Declaring the shape keeps
// the helper typed without `any`; assertions still verify the real payloads.
interface TestJson {
  categories: [{ inventory: number; ratePlans: unknown[] }];
  content: Array<{ key: string }>;
  error: string;
  fields: Array<{ path: string; code: string }>;
  gallery: unknown[];
  grant: string;
  action: string;
  subjectId: string;
  challenge: string;
  items: Array<Record<string, unknown>>;
  item: Record<string, unknown>;
  messages: unknown[];
  migrationsApplied: number;
  pool: { total: number; idle: number; waiting: number };
  postgresMajor: number;
  replay: boolean;
  reservations: unknown[];
  revoked: number;
  role: string;
  roles: string[];
  token: string;
  id: string;
  delivery: { status: string; reason?: string };
  expiresAt: string;
  origin: string;
  totalPending: number;
  resent: number;
  sent: number;
  manual: number;
  remaining: number;
  skippedAdmin: number;
  user: {
    emailVerified: boolean;
    id: string;
    email?: string;
    username?: string | null;
    credentialKind?: string | null;
    mustChangePassword?: boolean;
    role?: string;
  };
  verificationEmailSent?: boolean;
  facets: { actors: string[]; actions: string[]; entities: string[] };
  conversation: { id: string; status: string; customerEmail?: string } | null;
  conversations: Array<Record<string, unknown>>;
  message: {
    id: string;
    seq: number;
    body: string;
    senderRole: string;
    reservationId?: string | null;
  };
  accountLinked: boolean;
  reference: string;
  conversationId: string;
  deleted: boolean;
  unreadCount: number;
  hasMore: boolean;
  ok: boolean;
  status: string;
  code?: string;
  accountStatus?: string;
  changed?: boolean;
  revokedSessions?: number;
}

async function req(
  method: string,
  url: string,
  opts: {
    cookie?: string;
    body?: unknown;
    origin?: string | null;
    headers?: Record<string, string>;
    app?: BuiltApp;
  } = {},
) {
  const headers: Record<string, string> = { ...(opts.headers ?? {}) };
  if (opts.origin !== null) headers.origin = opts.origin ?? ORIGIN;
  if (opts.cookie) headers.cookie = opts.cookie;
  if (opts.body !== undefined) headers["content-type"] = "application/json";
  const res = await (opts.app ?? built).app.inject({
    method: method as never,
    url,
    headers,
    payload: opts.body as never,
  });
  const setCookie = res.headers["set-cookie"];
  const cookieList = Array.isArray(setCookie) ? setCookie : setCookie ? [setCookie] : [];
  const cookies = cookieList.map((c) => String(c).split(";")[0]).join("; ");
  let json: TestJson | null = null;
  try {
    json = res.json() as TestJson;
  } catch {
    /* non-JSON */
  }
  return {
    status: res.statusCode,
    json: json as TestJson,
    cookies,
    headers: res.headers,
    setCookie: cookieList.join(" "),
  };
}

async function signup(email: string) {
  return req("POST", "/api/auth/sign-up/email", {
    body: { email, password: PW, name: "Synthetic" },
  });
}

async function verifyEmail(email: string) {
  const mail = [...mails].reverse().find((m) => m.kind === "verify-email" && m.to === email);
  assert.ok(mail, `verification mail for ${email}`);
  const url = new URL(mail.url);
  const res = await req("GET", url.pathname + url.search, { origin: null });
  assert.ok([200, 302].includes(res.status), `verify status ${res.status}`);
}

async function signin(email: string) {
  const res = await req("POST", "/api/auth/sign-in/email", { body: { email, password: PW } });
  assert.equal(res.status, 200, `signin ${email}: ${res.status}`);
  assert.ok(res.cookies);
  return res.cookies;
}

/** Fresh create_user grant (admin invitation / team creation, 0044). */
async function createUserGrant(cookie: string): Promise<string> {
  await built.pool.query(`DELETE FROM rate_limits`);
  const res = await req("POST", "/api/reauth", {
    cookie,
    body: { password: PW, purpose: "admin", action: "create_user" },
  });
  assert.equal(res.status, 200, `create_user grant: ${JSON.stringify(res.json)}`);
  return res.json.grant;
}

test("migration 0025 backfills legacy gallery category strings safely", async () => {
  const dbName = `siwa_gallery_migration_${process.pid}`;
  // CI passes a TCP URL; the local socket URL (empty host) is not
  // URL-parseable, so swap the database name textually there.
  let migrationConnectionString: string;
  try {
    const migrationUrl = new URL(testDatabaseUrl);
    migrationUrl.pathname = `/${dbName}`;
    migrationConnectionString = migrationUrl.toString();
  } catch {
    migrationConnectionString = testDatabaseUrl.replace(/\/[^/?]+(\?|$)/, `/${dbName}$1`);
  }
  const dir = mkdtempSync(join(process.env.TEST_TMP_ROOT ?? "/tmp", "siwa-migrations-"));
  const sourceDir = join(process.cwd(), "migrations");
  const files = readdirSync(sourceDir)
    .filter((file) => file.endsWith(".sql"))
    .sort();
  await built.pool.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
  await built.pool.query(`CREATE DATABASE ${dbName}`);
  const pool = new Pool({ connectionString: migrationConnectionString });
  try {
    // Apply everything before 0025, seed legacy free-text categories, then
    // upgrade: no photograph may change group or disappear.
    for (const file of files.filter((file) => file < "0025")) {
      copyFileSync(join(sourceDir, file), join(dir, file));
    }
    await runMigrations(pool, dir);
    const legacy: Array<[string, string]> = [
      ["legacy-rooms-a", "Rooms"],
      ["legacy-rooms-b", "rooms!"],
      ["legacy-property", "property"],
      ["legacy-salt", "Salt Lakes"],
      ["legacy-hero", "Main image"],
      ["legacy-arabic", "البحيرات"],
      ["legacy-empty", ""],
      ["legacy-custom", "Custom Group"],
    ];
    for (const [id, category] of legacy) {
      await pool.query(
        "INSERT INTO gallery_items (id, url, category, visible) VALUES ($1, $2, $3, true)",
        [id, `https://example.invalid/${id}.jpg`, category],
      );
    }
    copyFileSync(
      join(sourceDir, "0025_gallery_categories.sql"),
      join(dir, "0025_gallery_categories.sql"),
    );
    const applied = await runMigrations(pool, dir);
    assert.deepEqual(applied.applied, ["0025_gallery_categories.sql"]);

    const assigned = await pool.query<{ id: string; slug: string | null; category: string }>(
      `SELECT item.id, category.slug, item.category
         FROM gallery_items item
         LEFT JOIN gallery_categories category ON category.id = item.category_id
        ORDER BY item.id`,
    );
    const byId = new Map(assigned.rows.map((row) => [row.id, row]));
    assert.equal(byId.get("legacy-rooms-a")?.slug, "rooms");
    assert.equal(byId.get("legacy-rooms-b")?.slug, "rooms", "slug variants merge");
    assert.equal(byId.get("legacy-property")?.slug, "property");
    assert.equal(byId.get("legacy-salt")?.slug, "salt-lakes");
    assert.equal(byId.get("legacy-hero")?.slug, "hero", "English label maps to the seeded slot");
    assert.match(byId.get("legacy-arabic")?.slug ?? "", /^category-[0-9a-f]{8}$/);
    assert.equal(byId.get("legacy-empty")?.slug, null);
    assert.equal(byId.get("legacy-custom")?.slug, "custom-group");
    for (const row of assigned.rows) {
      assert.equal(row.category, row.slug ?? "", "legacy mirror stays in sync");
    }
    const categories = await pool.query<{ slug: string; name: Record<string, string> }>(
      "SELECT slug, name FROM gallery_categories ORDER BY sort_order, id",
    );
    assert.deepEqual(
      categories.rows.slice(0, 7).map((row) => row.slug),
      ["hero", "experience", "about-story", "architecture", "rooms", "grounds", "surroundings"],
    );
    assert.equal(categories.rows.find((row) => row.slug === "rooms")?.name.ar, "الغرف");
    assert.equal(categories.rows.find((row) => row.slug === "property")?.name.en, "The lodge");
    assert.equal(categories.rows.find((row) => row.slug === "salt-lakes")?.name.ar, "Salt Lakes");

    // Deleting a category unassigns its items and clears the legacy slug.
    await pool.query("DELETE FROM gallery_categories WHERE slug = 'salt-lakes'");
    const orphaned = await pool.query<{ category_id: string | null; category: string }>(
      "SELECT category_id, category FROM gallery_items WHERE id = 'legacy-salt'",
    );
    assert.equal(orphaned.rows[0]?.category_id, null);
    assert.equal(orphaned.rows[0]?.category, "");
  } finally {
    await pool.end();
    await built.pool.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
    rmSync(dir, { recursive: true, force: true });
  }
});

test("health, readiness, default deny, origin guard", async () => {
  let r = await req("GET", "/healthz", { origin: null });
  assert.equal(r.status, 200);
  r = await req("GET", "/readyz", { origin: null });
  assert.equal(r.status, 200);
  assert.equal(r.json.postgresMajor, 18);
  assert.equal(r.json.migrationsApplied, 54);
  assert.equal(typeof r.json.pool.total, "number");
  assert.equal(typeof r.json.pool.waiting, "number");
  const indexes = await built.pool.query<{ indexname: string }>(
    `SELECT indexname FROM pg_indexes WHERE schemaname = 'public'
      AND indexname IN ('site_content_published_idx','gallery_items_visible_idx',
        'reservations_guest_checkin_idx','email_outbox_created_idx',
        'used_captcha_tokens_used_idx','reservations_admin_list_idx',
        'reservations_status_admin_list_idx')`,
  );
  assert.equal(indexes.rows.length, 7, "migration 0007/0009 indexes must exist");
  r = await req("GET", "/api/unknown-resource", { origin: null });
  assert.equal(r.status, 404);
  assert.equal(r.json.error, "not_found");
  r = await req("POST", "/api/public/contact", { origin: "https://evil.example", body: {} });
  assert.equal(r.status, 403);
  assert.equal(r.json.error, "untrusted_origin");
  r = await req("POST", "/api/public/reservations", { body: {} });
  assert.equal(r.status, 400);
  assert.equal(r.json.error, "invalid_reservation_request");
  assert.ok(Array.isArray(r.json.fields));
  assert.ok(r.json.fields.some((field: { path: string }) => field.path === "guest"));
  assert.match(String(r.headers["content-security-policy"]), /frame-ancestors 'none'/);
  assert.equal(r.headers["x-frame-options"], "DENY");
  assert.equal(r.headers["x-content-type-options"], "nosniff");
  assert.match(String(r.headers["permissions-policy"]), /camera=\(\)/);
  assert.equal(r.headers["referrer-policy"], "no-referrer");
  assert.match(String(r.headers["strict-transport-security"]), /max-age=31536000/);
});

test("public projections hide drafts and inactive rows", async () => {
  await built.pool.query(
    `INSERT INTO room_categories (id, name, active, sort_order) VALUES
       ('cat-active', '{"en":"Double"}', true, 1), ('cat-hidden', '{"en":"Triple"}', false, 2)`,
  );
  await built.pool.query(
    `INSERT INTO rate_plans (id, category_id, name, nightly_rate_minor, active) VALUES
       ('plan-active', 'cat-active', '{"en":"Flex"}', 100000, true),
       ('plan-hidden', 'cat-active', '{"en":"Off"}', 1, false)`,
  );
  await built.pool.query(
    `INSERT INTO site_content (key, title, status) VALUES
       ('hero', '{"en":"Published"}', 'published'), ('secret-draft', '{"en":"Draft"}', 'draft')`,
  );
  await built.pool.query(
    `INSERT INTO gallery_items (url, visible) VALUES ('https://example.invalid/a.jpg', true),
       ('https://example.invalid/b.jpg', false)`,
  );
  await built.pool.query(
    `INSERT INTO physical_rooms (id, category_id, label, status, active) VALUES
       ('room-active-1', 'cat-active', 'A1', 'in_service', true),
       ('room-active-2', 'cat-active', 'A2', 'in_service', true),
       ('room-active-maint', 'cat-active', 'A3', 'maintenance', true)`,
  );
  await assert.rejects(
    built.pool.query(
      `INSERT INTO physical_rooms (id, category_id, label, status, active)
       VALUES ('room-duplicate-label', 'cat-active', ' a1 ', 'in_service', true)`,
    ),
    /physical_rooms_label_normalized_unique/,
  );
  await assert.rejects(
    built.pool.query(
      `INSERT INTO room_categories (id, name, active)
       VALUES ('cat-duplicate-name', '{"en":" double "}', true)`,
    ),
    /room_categories_name_en_active_unique/,
  );
  let r = await req("GET", "/api/public/rooms", { origin: null });
  assert.equal(r.status, 200);
  assert.equal(r.json.categories.length, 1);
  assert.equal(r.json.categories[0].inventory, 2);
  assert.equal(r.json.categories[0].ratePlans.length, 1);
  r = await req("GET", "/api/public/site", { origin: null });
  assert.deepEqual(
    r.json.content.map((c) => c.key),
    ["hero"],
  );
  assert.equal(r.json.gallery.length, 1);
});

test("guest lifecycle, bootstrap admin, invitation staff, guards", async () => {
  // Unverified guest: session exists, privileged endpoints deny.
  let r = await signup("admin@siwa.test");
  assert.equal(r.status, 200);
  assert.match(r.setCookie, /HttpOnly/i);
  assert.match(r.setCookie, /Secure/i);
  assert.match(r.setCookie, /SameSite=Lax/i);
  assert.doesNotMatch(r.setCookie, /session_data/i);
  const unverifiedCookie = r.cookies;
  r = await req("GET", "/api/me", { cookie: unverifiedCookie, origin: null });
  assert.equal(r.json.user.emailVerified, false);
  assert.deepEqual(r.json.roles, []);
  r = await req("GET", "/api/admin/reservations", { cookie: unverifiedCookie, origin: null });
  assert.equal(r.status, 403);

  await verifyEmail("admin@siwa.test");
  const adminCookie = await signin("admin@siwa.test");

  // Bootstrap: disabled until seeded, then one-time claim with replay.
  r = await req("POST", "/api/bootstrap/claim", {
    cookie: adminCookie,
    headers: { "idempotency-key": "boot-1" },
    body: { token: "synthetic-bootstrap-token" },
  });
  assert.equal(r.status, 404);
  await built.pool.query(
    `INSERT INTO bootstrap_state (id, status, token_hash) VALUES (1, 'unclaimed', $1)`,
    [hashToken("synthetic-bootstrap-token")],
  );
  r = await req("POST", "/api/bootstrap/claim", {
    cookie: adminCookie,
    headers: { "idempotency-key": "boot-1" },
    body: { token: "wrong" },
  });
  assert.equal(r.status, 403);
  r = await req("POST", "/api/bootstrap/claim", {
    cookie: adminCookie,
    headers: { "idempotency-key": "boot-1" },
    body: { token: "synthetic-bootstrap-token" },
  });
  assert.equal(r.status, 201);
  r = await req("POST", "/api/bootstrap/claim", {
    cookie: adminCookie,
    headers: { "idempotency-key": "boot-1" },
    body: { token: "synthetic-bootstrap-token" },
  });
  assert.equal(r.json.replay, true);
  r = await req("GET", "/api/me", { cookie: adminCookie, origin: null });
  assert.deepEqual(r.json.roles, ["admin"]);
  const adminId = r.json.user.id;

  // Invitation flow for staff.
  r = await req("POST", "/api/admin/invitations", {
    cookie: adminCookie,
    body: { email: "staff@siwa.test", role: "staff" },
  });
  assert.equal(r.status, 201);
  assert.deepEqual(r.json.delivery, { status: "manual", reason: "not_configured" });
  const inviteToken = r.json.token;
  assert.ok(inviteToken);
  const stored = await built.pool.query(
    `SELECT token_hash FROM invitations WHERE email = 'staff@siwa.test'`,
  );
  assert.equal(stored.rows[0].token_hash, hashToken(inviteToken));
  // No provider configured: an audit-only staff_invitation outbox row
  // records the skipped delivery, with no token or link stored.
  const skippedInviteId = r.json.id;
  const skippedRow = await built.pool.query(
    `SELECT id, kind, dedupe_key, to_email, payload, status, attempts,
            last_error, provider_message_id, sent_at
       FROM email_outbox WHERE dedupe_key = $1`,
    [`staff_invitation:${skippedInviteId}`],
  );
  assert.equal(skippedRow.rows.length, 1);
  assert.equal(skippedRow.rows[0].kind, "staff_invitation");
  assert.equal(skippedRow.rows[0].to_email, "staff@siwa.test");
  assert.equal(skippedRow.rows[0].status, "skipped");
  assert.equal(skippedRow.rows[0].attempts, 0);
  assert.equal(skippedRow.rows[0].last_error, "email_provider_not_configured");
  assert.equal(skippedRow.rows[0].provider_message_id, null);
  assert.equal(skippedRow.rows[0].sent_at, null);
  assert.deepEqual(skippedRow.rows[0].payload, {
    note: "direct_provider_token_not_stored",
    invitation_id: skippedInviteId,
    role: "staff",
    environment: "development",
    origin: ORIGIN,
    resent: false,
  });
  assert.ok(!JSON.stringify(skippedRow.rows[0]).includes(inviteToken));
  assert.ok(!JSON.stringify(skippedRow.rows[0]).includes("/auth/invite"));
  const skippedOutboxId = skippedRow.rows[0].id;

  await signup("staff@siwa.test");
  let staffCookie = await signin("staff@siwa.test");
  r = await req("POST", "/api/invitations/accept", {
    cookie: staffCookie,
    body: { token: inviteToken, accept: true },
  });
  assert.equal(r.status, 403, "unverified email must not accept");
  await verifyEmail("staff@siwa.test");
  staffCookie = await signin("staff@siwa.test");
  r = await req("POST", "/api/invitations/accept", {
    cookie: staffCookie,
    body: { token: inviteToken, accept: true },
  });
  assert.equal(r.status, 200);
  assert.equal(r.json.role, "staff");
  // Re-accepting by the same account heals an accepted-but-guest state:
  // delete the granted role, accept again, and the role must come back.
  const staffUserRow = await built.pool.query(
    `SELECT id FROM "user" WHERE email = 'staff@siwa.test'`,
  );
  await built.pool.query(`DELETE FROM user_roles WHERE user_id = $1`, [staffUserRow.rows[0].id]);
  r = await req("POST", "/api/invitations/accept", {
    cookie: staffCookie,
    body: { token: inviteToken, accept: true },
  });
  assert.equal(r.status, 200, "same-account re-accept restores the role");
  assert.equal(r.json.role, "staff");
  r = await req("GET", "/api/me", { cookie: staffCookie, origin: null });
  assert.deepEqual(r.json.roles, ["staff"]);

  // Regression: a pre-existing verified guest invited to admin with a
  // legacy unbound invitation row must become admin on acceptance,
  // never stay a guest.
  await signup("existing-guest@siwa.test");
  await verifyEmail("existing-guest@siwa.test");
  r = await req("POST", "/api/admin/invitations", {
    cookie: adminCookie,
    headers: { "x-reauth-grant": await createUserGrant(adminCookie) },
    body: { email: "existing-guest@siwa.test", role: "admin" },
  });
  assert.equal(r.status, 201);
  const guestInviteToken = r.json.token;
  await built.pool.query(`UPDATE invitations SET intended_user_id = NULL WHERE id = $1`, [
    r.json.id,
  ]);
  const guestCookie = await signin("existing-guest@siwa.test");
  r = await req("GET", "/api/me", { cookie: guestCookie, origin: null });
  assert.deepEqual(r.json.roles, [], "starts as guest");
  r = await req("POST", "/api/invitations/accept", {
    cookie: guestCookie,
    body: { token: guestInviteToken, accept: true },
  });
  assert.equal(r.status, 200, `pre-existing guest accepts admin invite: ${JSON.stringify(r.json)}`);
  assert.equal(r.json.role, "admin");
  r = await req("GET", "/api/me", { cookie: guestCookie, origin: null });
  assert.deepEqual(r.json.roles, ["admin"], "invited guest is now admin");
  // Restore single-admin state for the last-admin protection checks below.
  await built.pool.query(
    `DELETE FROM user_roles WHERE role = 'admin'
      AND user_id = (SELECT id FROM "user" WHERE email = 'existing-guest@siwa.test')`,
  );

  // Staff can read staff queues, cannot administer invitations.
  r = await req("GET", "/api/admin/contact-messages", { cookie: staffCookie, origin: null });
  assert.equal(r.status, 200);
  r = await req("POST", "/api/admin/invitations", {
    cookie: staffCookie,
    body: { email: "x@siwa.test", role: "staff" },
  });
  assert.equal(r.status, 403);

  // Unverified user with an admin role row is still denied (U07).
  await signup("unverified-admin@siwa.test");
  const ua = await built.pool.query(
    `SELECT id FROM "user" WHERE email = 'unverified-admin@siwa.test'`,
  );
  await built.pool.query(`INSERT INTO user_roles (user_id, role) VALUES ($1, 'admin')`, [
    ua.rows[0].id,
  ]);
  const uaCookie = await signin("unverified-admin@siwa.test");
  r = await req("POST", "/api/admin/invitations", {
    cookie: uaCookie,
    body: { email: "y@siwa.test", role: "staff" },
  });
  assert.equal(r.status, 403);
  await built.pool.query(`DELETE FROM user_roles WHERE user_id = $1`, [ua.rows[0].id]);

  // Direct invitation email through the configured provider: exactly one
  // send, token only inside that email, never in DB/audit/outbox/response.
  const inviteMailer = new MockOutboxMailer();
  const inviteApp = buildApp(
    { ...built.config, email: { provider: "mock", from: "Siwa Palace <stay@siwa.test>" } },
    {
      pool: built.pool,
      mailer: async (mail) => {
        mails.push(mail);
      },
      outboxMailer: inviteMailer,
    },
  );
  try {
    r = await req("POST", "/api/admin/invitations", {
      cookie: adminCookie,
      headers: { "x-reauth-grant": await createUserGrant(adminCookie) },
      body: { email: "emailed@siwa.test", role: "admin" },
      app: inviteApp,
    });
    assert.equal(r.status, 201);
    assert.deepEqual(r.json.delivery, { status: "sent" });
    assert.equal(r.json.token, undefined, "raw token must not reach the admin after a send");
    assert.equal(inviteMailer.sent.length, 1, "exactly one invitation email");
    const sentMail = inviteMailer.sent[0] as (typeof inviteMailer.sent)[number];
    assert.equal(sentMail.id, r.json.id, "invitation id is the provider idempotency key");
    assert.equal(sentMail.kind, "staff_invitation");
    assert.equal(sentMail.to, "emailed@siwa.test");
    assert.equal(sentMail.from, "Siwa Palace <stay@siwa.test>");
    assert.match(sentMail.subject, /admin/);
    const link = sentMail.text.match(/https:\/\/[^\s]+/)?.[0] ?? "";
    const linkUrl = new URL(link);
    assert.equal(linkUrl.origin, ORIGIN);
    assert.equal(linkUrl.pathname, "/auth/invite");
    const emailedToken = linkUrl.searchParams.get("token") ?? "";
    assert.ok(emailedToken);
    assert.ok(sentMail.text.includes("admin"));
    assert.ok(sentMail.text.includes(new Date(r.json.expiresAt).toISOString()));
    assert.ok(sentMail.html.includes("/auth/invite?token="));
    const emailedRow = await built.pool.query(
      `SELECT token_hash, status, intended_user_id FROM invitations WHERE id = $1`,
      [r.json.id],
    );
    assert.equal(emailedRow.rows[0].token_hash, hashToken(emailedToken));
    assert.equal(emailedRow.rows[0].status, "pending");
    const leaked = await built.pool.query<{ found: boolean }>(
      `SELECT (
         EXISTS (SELECT 1 FROM invitations WHERE row_to_json(invitations)::text LIKE '%' || $1 || '%')
         OR EXISTS (SELECT 1 FROM audit_events WHERE row_to_json(audit_events)::text LIKE '%' || $1 || '%')
         OR EXISTS (SELECT 1 FROM email_outbox WHERE row_to_json(email_outbox)::text LIKE '%' || $1 || '%')
       ) AS found`,
      [emailedToken],
    );
    assert.equal(leaked.rows[0]?.found, false, "raw token stored nowhere");
    const sentAudit = await built.pool.query(
      `SELECT detail FROM audit_events WHERE action = 'invitation.email_sent' AND subject_id = $1`,
      [r.json.id],
    );
    assert.equal(sentAudit.rows.length, 1);
    assert.deepEqual(sentAudit.rows[0].detail, {
      email: "emailed@siwa.test",
      role: "admin",
      environment: "development",
      origin: ORIGIN,
      // Provider id is audited for bounce correlation; the token never is.
      providerMessageId: `mock-${r.json.id}`,
    });

    // Audit-only outbox row: sent outcome + provider id for bounce
    // lookup, still no token or link anywhere in the row.
    const sentOutbox = await built.pool.query(
      `SELECT id, kind, to_email, payload, status, attempts, last_error,
              provider_message_id, sent_at
         FROM email_outbox WHERE dedupe_key = $1`,
      [`staff_invitation:${r.json.id}`],
    );
    assert.equal(sentOutbox.rows.length, 1);
    assert.equal(sentOutbox.rows[0].kind, "staff_invitation");
    assert.equal(sentOutbox.rows[0].to_email, "emailed@siwa.test");
    assert.equal(sentOutbox.rows[0].status, "sent");
    assert.equal(sentOutbox.rows[0].attempts, 1);
    assert.equal(sentOutbox.rows[0].last_error, "");
    assert.equal(sentOutbox.rows[0].provider_message_id, `mock-${r.json.id}`);
    assert.ok(sentOutbox.rows[0].sent_at);
    assert.deepEqual(sentOutbox.rows[0].payload, {
      note: "direct_provider_token_not_stored",
      invitation_id: r.json.id,
      role: "admin",
      environment: "development",
      origin: ORIGIN,
      resent: false,
    });
    assert.ok(!JSON.stringify(sentOutbox.rows[0]).includes(emailedToken));
    assert.ok(!JSON.stringify(sentOutbox.rows[0]).includes("/auth/invite"));

    // Re-inviting supersedes the emailed invitation and sends one new email.
    const firstId = r.json.id;
    r = await req("POST", "/api/admin/invitations", {
      cookie: adminCookie,
      headers: { "x-reauth-grant": await createUserGrant(adminCookie) },
      body: { email: "emailed@siwa.test", role: "admin" },
      app: inviteApp,
    });
    assert.equal(r.status, 201);
    assert.equal(inviteMailer.sent.length, 2);
    const statuses = await built.pool.query<{ id: string; status: string }>(
      `SELECT id, status FROM invitations WHERE email = 'emailed@siwa.test' ORDER BY created_at`,
    );
    assert.deepEqual(
      statuses.rows.map((row) => [row.id === firstId, row.status]),
      [
        [true, "superseded"],
        [false, "pending"],
      ],
    );

    const emailedOutbox = await built.pool.query(
      `SELECT status, provider_message_id FROM email_outbox
        WHERE kind = 'staff_invitation' AND to_email = 'emailed@siwa.test'
        ORDER BY created_at`,
    );
    assert.deepEqual(
      emailedOutbox.rows.map((row) => [row.status, row.provider_message_id]),
      [
        ["sent", `mock-${firstId}`],
        ["sent", `mock-${r.json.id}`],
      ],
      "one audit row per invitation, superseded send kept as history",
    );
    const secondOutboxId = (
      await built.pool.query(`SELECT id FROM email_outbox WHERE dedupe_key = $1`, [
        `staff_invitation:${r.json.id}`,
      ])
    ).rows[0].id;

    // Provider failure: honest manual fallback, same token stays valid,
    // no provider internals in the response or audit.
    inviteMailer.failNext(1);
    r = await req("POST", "/api/admin/invitations", {
      cookie: adminCookie,
      body: { email: "fallback@siwa.test", role: "staff" },
      app: inviteApp,
    });
    assert.equal(r.status, 201);
    assert.deepEqual(r.json.delivery, { status: "manual", reason: "send_failed" });
    assert.ok(r.json.token);
    assert.equal(inviteMailer.sent.length, 2, "failed send recorded no email");
    const fallbackRow = await built.pool.query(
      `SELECT token_hash, status FROM invitations WHERE id = $1`,
      [r.json.id],
    );
    assert.equal(fallbackRow.rows[0].token_hash, hashToken(r.json.token));
    assert.equal(fallbackRow.rows[0].status, "pending");
    const fallbackAudit = await built.pool.query(
      `SELECT detail FROM audit_events
        WHERE action = 'invitation.email_manual_fallback' AND subject_id = $1`,
      [r.json.id],
    );
    assert.deepEqual(fallbackAudit.rows[0].detail, {
      email: "fallback@siwa.test",
      role: "staff",
      environment: "development",
      origin: ORIGIN,
      reason: "send_failed",
    });
    assert.ok(!JSON.stringify(fallbackAudit.rows[0].detail).includes(r.json.token));
    const fallbackOutbox = await built.pool.query(
      `SELECT id, payload, status, attempts, last_error, provider_message_id, sent_at
         FROM email_outbox WHERE dedupe_key = $1`,
      [`staff_invitation:${r.json.id}`],
    );
    assert.equal(fallbackOutbox.rows.length, 1);
    assert.equal(fallbackOutbox.rows[0].status, "failed");
    assert.equal(fallbackOutbox.rows[0].attempts, 1);
    assert.equal(fallbackOutbox.rows[0].last_error, "mock_provider_failure");
    assert.equal(fallbackOutbox.rows[0].provider_message_id, null);
    assert.equal(fallbackOutbox.rows[0].sent_at, null);
    assert.ok(!JSON.stringify(fallbackOutbox.rows[0]).includes(r.json.token));
    assert.ok(!JSON.stringify(fallbackOutbox.rows[0]).includes("/auth/invite"));
    const fallbackOutboxId = fallbackOutbox.rows[0].id;

    // Audit rows are never dispatchable: even forced back to pending, a
    // flush must not claim or resend a staff_invitation row (no token is
    // stored to send), and retry refuses every audit-row state.
    await built.pool.query(
      `UPDATE email_outbox SET status = 'pending', next_attempt_at = now() WHERE id = $1`,
      [fallbackOutboxId],
    );
    const flushSummary = await inviteApp.emailOutbox.flush({ limit: 50 });
    assert.equal(inviteMailer.sent.length, 2, "flush sent no invitation mail");
    assert.equal(flushSummary.sent, 0);
    const afterFlush = await built.pool.query(
      `SELECT status, attempts FROM email_outbox WHERE id = $1`,
      [fallbackOutboxId],
    );
    assert.equal(afterFlush.rows[0].status, "pending", "flush never claims audit rows");
    assert.equal(afterFlush.rows[0].attempts, 1);
    await built.pool.query(`UPDATE email_outbox SET status = 'failed' WHERE id = $1`, [
      fallbackOutboxId,
    ]);
    for (const [rowId, code] of [
      [fallbackOutboxId, "outbox_kind_not_dispatchable"],
      [skippedOutboxId, "outbox_kind_not_dispatchable"],
      [secondOutboxId, "outbox_row_not_retryable"],
    ] as const) {
      await assert.rejects(
        inviteApp.emailOutbox.retry(rowId, adminId),
        (error: unknown) => {
          const e = error as { status?: number; code?: string };
          return e.status === 409 && e.code === code;
        },
        `retry refuses audit row with ${code}`,
      );
    }

    // Bounce lookup now matches invitation mail by provider message id:
    // the (superseded) first send transitions sent -> failed exactly once.
    const bounce = parseProviderEmailEvent({
      type: "email.bounced",
      data: { email_id: `mock-${firstId}`, bounce: { type: "Permanent" } },
    });
    assert.ok(bounce);
    assert.deepEqual(await inviteApp.emailOutbox.recordProviderEvent(bounce), {
      matched: true,
      transitioned: true,
      duplicate: false,
    });
    assert.deepEqual(await inviteApp.emailOutbox.recordProviderEvent(bounce), {
      matched: true,
      transitioned: false,
      duplicate: true,
    });
    const bouncedRow = await built.pool.query(
      `SELECT status, last_error FROM email_outbox WHERE dedupe_key = $1`,
      [`staff_invitation:${firstId}`],
    );
    assert.equal(bouncedRow.rows[0].status, "failed");
    assert.equal(bouncedRow.rows[0].last_error, "provider_bounced");

    // Bulk resend: fresh tokens/emails for non-admin invitations;
    // the pending ADMIN invitation is skipped (0044: re-issuing it
    // needs its own create_user grant via the single resend).
    const pendingBeforeResend = await built.pool.query<{ id: string; email: string }>(
      `SELECT id, email FROM invitations WHERE status = 'pending' ORDER BY created_at, id`,
    );
    assert.deepEqual(
      pendingBeforeResend.rows.map((row) => row.email),
      ["emailed@siwa.test", "fallback@siwa.test"],
    );
    const fallbackId = pendingBeforeResend.rows[1]!.id;
    const mailBeforeResendAll = inviteMailer.sent.length;
    r = await req("POST", "/api/admin/invitations/resend-pending", {
      cookie: adminCookie,
      body: {},
      app: inviteApp,
    });
    assert.equal(r.status, 200);
    assert.equal(r.json.origin, ORIGIN);
    assert.equal(r.json.totalPending, 2);
    assert.equal(r.json.resent, 1);
    assert.equal(r.json.sent, 1);
    assert.equal(r.json.manual, 0);
    assert.equal(r.json.skippedAdmin, 1);
    assert.equal(r.json.remaining, 1);
    assert.equal(inviteMailer.sent.length, mailBeforeResendAll + 1);
    for (const mail of inviteMailer.sent.slice(mailBeforeResendAll)) {
      const resentLink = new URL(mail.text.match(/https:\/\/[^\s]+/)?.[0] ?? "");
      assert.equal(resentLink.origin, ORIGIN);
      assert.equal(resentLink.pathname, "/auth/invite");
      const resentToken = resentLink.searchParams.get("token") ?? "";
      assert.ok(resentToken);
      const storedResent = await built.pool.query(
        `SELECT token_hash FROM invitations WHERE email = $1 AND status = 'pending'`,
        [mail.to],
      );
      assert.equal(storedResent.rows[0].token_hash, hashToken(resentToken));
    }
    const fallbackAfterResend = await built.pool.query(
      `SELECT token_hash FROM invitations WHERE id = $1`,
      [fallbackId],
    );
    assert.notEqual(fallbackAfterResend.rows[0].token_hash, hashToken("placeholder-never-issued"));

    // Individual resend rotates again and returns no token after a send.
    const mailBeforeResendOne = inviteMailer.sent.length;
    r = await req("POST", `/api/admin/invitations/${fallbackId}/resend`, {
      cookie: adminCookie,
      body: {},
      app: inviteApp,
    });
    assert.equal(r.status, 200);
    assert.equal(r.json.origin, ORIGIN);
    assert.deepEqual(r.json.delivery, { status: "sent" });
    assert.equal(r.json.token, undefined);
    assert.equal(inviteMailer.sent.length, mailBeforeResendOne + 1);
    assert.equal(inviteMailer.sent.at(-1)?.to, "fallback@siwa.test");

    // Staff still cannot invite, and no email is attempted for them.
    r = await req("POST", "/api/admin/invitations", {
      cookie: staffCookie,
      body: { email: "nope@siwa.test", role: "staff" },
      app: inviteApp,
    });
    assert.equal(r.status, 403);
    assert.equal(inviteMailer.sent.length, mailBeforeResendOne + 1);

    // Rate limit still applies before any send is attempted.
    await built.pool.query(
      `INSERT INTO rate_limits (bucket_key, count, window_started_at) VALUES ($1, 20, now())
       ON CONFLICT (bucket_key) DO UPDATE SET count = 20, window_started_at = now()`,
      [hashToken(`invite-create:${adminId}`)],
    );
    r = await req("POST", "/api/admin/invitations", {
      cookie: adminCookie,
      body: { email: "limited@siwa.test", role: "staff" },
      app: inviteApp,
    });
    assert.equal(r.status, 429);
    assert.equal(inviteMailer.sent.length, mailBeforeResendOne + 1);
    await built.pool.query(`DELETE FROM rate_limits WHERE bucket_key = $1`, [
      hashToken(`invite-create:${adminId}`),
    ]);
  } finally {
    await inviteApp.app.close();
  }

  // Contact: fail-closed without verifier, captcha enforced with one.
  const contact = {
    name: "Guest",
    email: "guest@siwa.test",
    subject: "Hello there",
    message: "A sufficiently long message.",
    captchaToken: "valid-captcha",
  };
  r = await req("POST", "/api/public/contact", { body: contact, app: noCaptcha });
  assert.equal(r.status, 503);
  r = await req("POST", "/api/public/contact", { body: { ...contact, captchaToken: "bad" } });
  assert.equal(r.status, 403);
  r = await req("POST", "/api/public/contact", { body: contact });
  assert.equal(r.status, 201);
  r = await req("GET", "/api/admin/contact-messages", { cookie: staffCookie, origin: null });
  assert.equal(r.json.messages.length, 1);

  // Reservation ownership and staff transitions.
  const staffRow = await built.pool.query(`SELECT id FROM "user" WHERE email = 'staff@siwa.test'`);
  await built.pool.query(
    `INSERT INTO reservations (id, reference, category_id, rate_plan_id, check_in, check_out,
       nights, rooms, adults, guest_name, guest_email, guest_user_id, price, rate_plan_snapshot)
     VALUES ('res-1', 'SP-ABC123', 'cat-active', 'plan-active', '2027-01-10', '2027-01-12',
       2, 1, 2, 'Staff Guest', 'staff@siwa.test', $1, '{"totalMinor":200000}', '{}')`,
    [staffRow.rows[0].id],
  );
  r = await req("GET", "/api/me/reservations", { cookie: staffCookie, origin: null });
  assert.equal(r.json.reservations.length, 1);
  r = await req("GET", "/api/me/reservations", { cookie: adminCookie, origin: null });
  assert.equal(r.json.reservations.length, 0, "email/role never implies ownership");
  r = await req("PATCH", "/api/admin/reservations/res-1/status", {
    cookie: staffCookie,
    body: { status: "refunded" },
  });
  assert.equal(r.status, 409);
  r = await req("PATCH", "/api/admin/reservations/res-1/status", {
    cookie: staffCookie,
    body: { status: "confirmed" },
  });
  assert.equal(r.status, 409, "unpaid reservation cannot be confirmed");
  assert.equal(r.json.error, "payment_required_before_confirmation");
  await built.pool.query(
    `INSERT INTO payments (reservation_id, kind, amount_minor, currency, status,
                           base_amount_minor, exchange_rate)
     VALUES ('res-1', 'payment', 200000, 'USD', 'succeeded', 200000, 1)`,
  );
  r = await req("PATCH", "/api/admin/reservations/res-1/status", {
    cookie: staffCookie,
    body: { status: "confirmed" },
  });
  assert.equal(r.status, 200);
  // Legacy confirmed row with a balance: re-setting confirmed is refused
  // and the existing row is left exactly as it was.
  await built.pool.query(
    `INSERT INTO reservations (id, reference, category_id, rate_plan_id, check_in, check_out,
       nights, rooms, adults, guest_name, guest_email, guest_user_id, status, price,
       rate_plan_snapshot)
     VALUES ('res-legacy-confirmed', 'SP-LEGACY', 'cat-active', 'plan-active',
       '2027-02-10', '2027-02-12', 2, 1, 2, 'Legacy Guest', 'legacy@siwa.test', $1,
       'confirmed', '{"totalMinor":200000}', '{}')`,
    [staffRow.rows[0].id],
  );
  r = await req("PATCH", "/api/admin/reservations/res-legacy-confirmed/status", {
    cookie: staffCookie,
    body: { status: "confirmed" },
  });
  assert.equal(r.status, 409);
  assert.equal(r.json.error, "payment_required_before_confirmation");
  const legacy = await built.pool.query(
    `SELECT status FROM reservations WHERE id = 'res-legacy-confirmed'`,
  );
  assert.equal(legacy.rows[0].status, "confirmed");

  // Reauth grant: required, single-use, protects session revocation.
  r = await req("POST", `/api/admin/users/${staffRow.rows[0].id}/revoke-sessions`, {
    cookie: adminCookie,
    body: {},
  });
  assert.equal(r.status, 403);
  r = await req("POST", "/api/reauth", {
    cookie: adminCookie,
    body: { password: "wrong-password-123", purpose: "admin" },
  });
  assert.equal(r.status, 403);
  r = await req("POST", "/api/reauth", {
    cookie: adminCookie,
    body: {
      password: PW,
      purpose: "admin",
      action: "revoke_sessions",
      subjectId: staffRow.rows[0].id,
    },
  });
  assert.equal(r.status, 200);
  const grant = r.json.grant;
  r = await req("POST", `/api/admin/users/${staffRow.rows[0].id}/revoke-sessions`, {
    cookie: adminCookie,
    headers: { "x-reauth-grant": grant },
    body: {},
  });
  assert.equal(r.status, 200);
  assert.ok(r.json.revoked >= 1);
  r = await req("GET", "/api/me", { cookie: staffCookie, origin: null });
  assert.equal(r.status, 200);
  assert.equal(r.json.user, null, "revoked session denied immediately (no cookie cache)");
  assert.deepEqual(r.json.roles, []);
  r = await req("POST", `/api/admin/users/${staffRow.rows[0].id}/revoke-sessions`, {
    cookie: adminCookie,
    headers: { "x-reauth-grant": grant },
    body: {},
  });
  assert.equal(r.status, 403, "grant is single-use");

  // Last admin cannot be revoked.
  r = await req("POST", "/api/reauth", {
    cookie: adminCookie,
    body: { password: PW, purpose: "admin", action: "revoke_role", subjectId: adminId },
  });
  const grant2 = r.json.grant;
  r = await req("POST", "/api/admin/roles/revoke", {
    cookie: adminCookie,
    headers: { "x-reauth-grant": grant2 },
    body: { userId: adminId, role: "admin" },
  });
  assert.equal(r.status, 409);
  assert.equal(r.json.error, "last_admin_protected");

  // Role revocation is immediate on the next request.
  staffCookie = await signin("staff@siwa.test");
  r = await req("GET", "/api/admin/reservations", { cookie: staffCookie, origin: null });
  assert.equal(r.status, 200);
  await built.pool.query(`DELETE FROM user_roles WHERE user_id = $1 AND role = 'staff'`, [
    staffRow.rows[0].id,
  ]);
  r = await req("GET", "/api/admin/reservations", { cookie: staffCookie, origin: null });
  assert.equal(r.status, 403);

  // Admin delete user: reauth-gated soft delete into trash, no self-delete.
  await built.pool.query(
    'INSERT INTO "user" (id, name, email, email_verified) VALUES ($1,$2,$3,true)',
    ["delete-me", "Delete Me", "delete-me@siwa.test"],
  );
  await built.pool.query("INSERT INTO user_roles (user_id, role) VALUES ($1,$2)", [
    "delete-me",
    "staff",
  ]);
  let del = await req("DELETE", "/api/admin/users/delete-me", { cookie: adminCookie });
  assert.equal(del.status, 403);
  del = await req("DELETE", "/api/admin/users/delete-me", {
    cookie: staffCookie,
    headers: { "x-reauth-grant": "x" },
  });
  assert.equal(del.status, 403);
  const grantRes = await req("POST", "/api/reauth", {
    cookie: adminCookie,
    body: { password: PW, purpose: "admin", action: "delete_user", subjectId: "delete-me" },
  });
  assert.equal(grantRes.status, 200);
  assert.equal(grantRes.json.action, "delete_user");
  assert.equal(grantRes.json.subjectId, "delete-me");
  const { grant: delGrant } = grantRes.json;
  del = await req("DELETE", `/api/admin/users/${adminId}`, {
    cookie: adminCookie,
    headers: { "x-reauth-grant": delGrant },
  });
  assert.equal(del.status, 409);
  del = await req("DELETE", "/api/admin/users/delete-me", {
    cookie: adminCookie,
    headers: { "x-reauth-grant": delGrant },
  });
  assert.equal(del.status, 200);
  assert.equal((del.json as unknown as { trashed: boolean }).trashed, true);
  const trashed = await built.pool.query(
    'SELECT deleted_at, disabled_at, purge_after FROM "user" WHERE id = $1',
    ["delete-me"],
  );
  assert.equal(trashed.rowCount, 1, "soft delete keeps the row in trash");
  assert.ok(trashed.rows[0].deleted_at && trashed.rows[0].disabled_at);
  assert.ok(new Date(trashed.rows[0].purge_after) > new Date(trashed.rows[0].deleted_at));
  const keptRoles = await built.pool.query("SELECT user_id FROM user_roles WHERE user_id = $1", [
    "delete-me",
  ]);
  assert.equal(keptRoles.rowCount, 1, "roles survive trash for restore");

  // Google reauth is retired (0044): the endpoints 404 even for an
  // admin with a linked Google account, and trashing another admin
  // needs a password-minted delete_admin_user grant bound to them.
  await built.pool.query(
    `INSERT INTO account (id, account_id, provider_id, user_id)
     VALUES ('google-admin-account', 'google-admin-subject', 'google', $1)
     ON CONFLICT (user_id, provider_id) DO UPDATE SET updated_at = now()`,
    [adminId],
  );
  r = await req("POST", "/api/reauth/google/start", {
    cookie: adminCookie,
    body: { purpose: "admin", action: "delete_admin_user", subjectId: "delete-google" },
  });
  assert.equal(r.status, 404, "Google reauth start retired");
  r = await req("POST", "/api/reauth/google/complete", {
    cookie: adminCookie,
    body: { challenge: "x".repeat(40) },
  });
  assert.equal(r.status, 404, "Google reauth complete retired");
  await built.pool.query(
    'INSERT INTO "user" (id, name, email, email_verified) VALUES ($1,$2,$3,true)',
    ["delete-google", "Delete Google", "delete-google@siwa.test"],
  );
  await built.pool.query("INSERT INTO user_roles (user_id, role) VALUES ($1,$2)", [
    "delete-google",
    "admin",
  ]);
  await built.pool.query(
    'INSERT INTO "user" (id, name, email, email_verified) VALUES ($1,$2,$3,true)',
    ["delete-other", "Delete Other", "delete-other@siwa.test"],
  );
  await built.pool.query(`DELETE FROM rate_limits`);
  const adminDeleteGrant = await req("POST", "/api/reauth", {
    cookie: adminCookie,
    body: {
      password: PW,
      purpose: "admin",
      action: "delete_admin_user",
      subjectId: "delete-google",
    },
  });
  assert.equal(adminDeleteGrant.status, 200);
  assert.equal(adminDeleteGrant.json.action, "delete_admin_user");
  assert.equal(adminDeleteGrant.json.subjectId, "delete-google");
  del = await req("DELETE", "/api/admin/users/delete-other", {
    cookie: adminCookie,
    headers: { "x-reauth-grant": adminDeleteGrant.json.grant },
  });
  assert.equal(del.status, 403, "bound grant refuses a different delete target");
  del = await req("DELETE", "/api/admin/users/delete-google", {
    cookie: adminCookie,
    headers: { "x-reauth-grant": adminDeleteGrant.json.grant },
  });
  assert.equal(del.status, 200, "password grant trashes another admin");
  const otherGone = await built.pool.query('SELECT id FROM "user" WHERE id = $1', ["delete-other"]);
  assert.equal(otherGone.rowCount, 1, "the mismatched target was never deleted");
  await built.pool.query('DELETE FROM "user" WHERE id = $1', ["delete-other"]);

  // Team profiles (#58 split): staff reads the directory with sign-in
  // state redacted, edits only themselves, and user administration
  // stays admin-only.
  await built.pool.query(
    `INSERT INTO user_roles (user_id, role) VALUES ($1, 'staff') ON CONFLICT DO NOTHING`,
    [staffRow.rows[0].id],
  );
  staffCookie = await signin("staff@siwa.test");
  r = await req("GET", "/api/admin/team-profiles", { cookie: staffCookie, origin: null });
  assert.equal(r.status, 200, "staff can open team profiles");
  const staffViewOfAdmin = r.json.items.find((item) => item.id === adminId);
  assert.ok(staffViewOfAdmin);
  assert.deepEqual(staffViewOfAdmin.providers, [], "sign-in methods redacted for staff");
  assert.equal(staffViewOfAdmin.credential_kind, null);
  r = await req("GET", "/api/admin/team-profiles", { cookie: adminCookie, origin: null });
  assert.equal(r.status, 200);
  assert.ok(r.json.items.some((item) => item.id === adminId));
  assert.ok(r.json.items.some((item) => item.id === staffRow.rows[0].id));
  r = await req("PATCH", `/api/admin/users/${staffRow.rows[0].id}/profile`, {
    cookie: staffCookie,
    body: {
      fullName: "Staff Profile",
      phone: "+201000000000",
      country: "Egypt",
      avatarUrl: "https://example.invalid/staff.jpg",
      bio: "Synthetic staff profile",
    },
  });
  assert.equal(r.status, 200);
  r = await req("PATCH", `/api/admin/users/${staffRow.rows[0].id}/profile`, {
    cookie: staffCookie,
    body: { jobTitle: "Owner", department: "Executive" },
  });
  assert.equal(r.status, 403, "staff cannot retitle themselves");
  assert.equal(r.json.error, "profile_field_admin_only");
  r = await req("PATCH", `/api/admin/users/${staffRow.rows[0].id}/profile`, {
    cookie: adminCookie,
    body: { jobTitle: "Front desk", department: "Reception" },
  });
  assert.equal(r.status, 200, "admin sets organizational profile fields");
  assert.equal(r.json.item.job_title, "Front desk");
  assert.equal(r.json.item.avatar_display_url, "https://example.invalid/staff.jpg");
  r = await req("PATCH", `/api/admin/users/${adminId}/profile`, {
    cookie: staffCookie,
    body: { jobTitle: "Not allowed" },
  });
  assert.equal(r.status, 403, "staff cannot edit another profile");
  r = await req("PATCH", `/api/admin/users/${staffRow.rows[0].id}/profile`, {
    cookie: adminCookie,
    body: { department: "Guest relations" },
  });
  assert.equal(r.status, 200, "admin can edit a staff profile");
  assert.equal(r.json.item.department, "Guest relations");
  await built.pool.query(
    'INSERT INTO "user" (id, name, email, email_verified) VALUES ($1,$2,$3,true)',
    ["guest-profile", "Guest Profile", "guest-profile@siwa.test"],
  );
  r = await req("PATCH", "/api/admin/users/guest-profile/profile", {
    cookie: adminCookie,
    body: { jobTitle: "Guest" },
  });
  assert.equal(r.status, 404, "guest accounts are not team profiles");

  // ---- Admin-created team credentials + permission matrix (tasks 9/10) ----
  const adminGrant = async (action = "create_user", subjectId?: string) => {
    // Synthetic fixture only: earlier sections already spent part of the
    // reauth rate-limit window this section legitimately needs.
    await built.pool.query(`DELETE FROM rate_limits WHERE bucket_key = $1`, [
      hashToken(`reauth:${adminId}`),
    ]);
    const grantRes = await req("POST", "/api/reauth", {
      cookie: adminCookie,
      body: { password: PW, purpose: "admin", action, ...(subjectId ? { subjectId } : {}) },
    });
    assert.equal(grantRes.status, 200);
    return grantRes.json.grant;
  };
  const createTeamUser = async (body: Record<string, unknown>, cookie = adminCookie) =>
    req("POST", "/api/admin/users", {
      cookie,
      headers: { "x-reauth-grant": await adminGrant() },
      body,
    });

  // Only an admin may create accounts; customers and staff cannot, and an
  // admin still needs a fresh reauth grant.
  const customerCookie = await signin("existing-guest@siwa.test");
  for (const cookie of [staffCookie, customerCookie]) {
    r = await req("POST", "/api/admin/users", {
      cookie,
      body: {
        name: "Nope",
        role: "admin",
        username: "nope.user",
        password: "Synthetic-Team-123!",
      },
    });
    assert.equal(r.status, 403, "non-admin cannot create team users");
  }
  r = await req("POST", "/api/admin/users", {
    body: { name: "Anon", role: "staff", username: "anon.user", password: "Synthetic-Team-123!" },
  });
  assert.equal(r.status, 401, "anonymous cannot create team users");
  r = await req("POST", "/api/admin/users", {
    cookie: adminCookie,
    body: {
      name: "No Grant",
      role: "staff",
      username: "nogrant.user",
      password: "Synthetic-Team-123!",
    },
  });
  assert.equal(r.status, 403);
  assert.equal(r.json.error, "admin_reauth_required");

  // Validation: exactly one identifier, reserved/invalid usernames, weak
  // or identifier-equal passwords, and existing accounts are never taken
  // over.
  r = await createTeamUser({
    name: "Both",
    role: "staff",
    username: "both.user",
    email: "both@siwa.test",
    password: "Synthetic-Team-123!",
  });
  assert.equal(r.status, 400);
  r = await createTeamUser({
    name: "Reserved",
    role: "staff",
    username: "admin",
    password: "Synthetic-Team-123!",
  });
  assert.equal(r.status, 400);
  assert.equal(r.json.error, "invalid_username");
  assert.deepEqual(r.json.fields, [{ path: "username", code: "reserved_username" }]);
  r = await createTeamUser({
    name: "Short",
    role: "staff",
    username: "ab",
    password: "Synthetic-Team-123!",
  });
  assert.equal(r.status, 400);
  assert.equal(r.json.error, "invalid_username");
  assert.ok(
    r.json.fields.some(
      (field: { path: string; code: string }) =>
        field.path === "username" && field.code === "too_small",
    ),
  );
  r = await createTeamUser({
    name: "Weak",
    role: "staff",
    username: "weak.user",
    password: "password1234",
  });
  assert.equal(r.status, 400);
  r = await createTeamUser({
    name: "Existing",
    role: "admin",
    email: "staff@siwa.test",
    password: "Synthetic-Team-123!",
  });
  assert.equal(r.status, 409);
  assert.equal(r.json.error, "user_exists");
  r = await req("POST", "/api/auth/sign-up/email", {
    body: {
      name: "Squatter",
      email: "squat.user@team.siwapalace.invalid",
      password: PW,
    },
  });
  assert.equal(r.status, 400, "public sign-up cannot squat reserved team identifiers");
  r = await req("POST", "/api/admin/invitations", {
    cookie: adminCookie,
    body: { email: "desk.user@team.siwapalace.invalid", role: "admin" },
  });
  assert.equal(r.status, 400, "invitations cannot target reserved team identifiers");

  // Username staff account with a forced first password change.
  const tempPassword = "Synthetic-Temp-123!";
  r = await createTeamUser({
    name: "Desk Staff",
    role: "staff",
    username: "Desk.User",
    password: tempPassword,
    jobTitle: "Front desk",
    department: "Reception",
  });
  assert.equal(r.status, 201, `create username staff: ${JSON.stringify(r.json)}`);
  assert.equal(r.json.user.username, "desk.user");
  assert.equal(r.json.user.email, "");
  assert.equal(r.json.user.emailVerified, false);
  assert.equal(r.json.user.mustChangePassword, true);
  const deskId = r.json.user.id;
  const deskRow = await built.pool.query(
    `SELECT u.email, u.email_verified, a.password, tc.credential_kind, tc.must_change_password,
            p.job_title, (SELECT role FROM user_roles WHERE user_id = u.id) AS role
       FROM "user" u
       JOIN account a ON a.user_id = u.id AND a.provider_id = 'credential'
       JOIN team_credentials tc ON tc.user_id = u.id
       JOIN profiles p ON p.id = u.id
      WHERE u.id = $1`,
    [deskId],
  );
  assert.equal(deskRow.rows[0].email, "desk.user@team.siwapalace.invalid");
  assert.equal(deskRow.rows[0].email_verified, false);
  assert.notEqual(deskRow.rows[0].password, tempPassword, "password is hashed, never stored raw");
  assert.ok(String(deskRow.rows[0].password).length > 40);
  assert.equal(deskRow.rows[0].role, "staff");
  assert.equal(deskRow.rows[0].job_title, "Front desk");
  const createAudit = await built.pool.query(
    `SELECT detail FROM audit_events WHERE action = 'team_user.created' AND subject_id = $1`,
    [deskId],
  );
  assert.equal(createAudit.rows.length, 1);
  assert.ok(!JSON.stringify(createAudit.rows[0].detail).includes(tempPassword));
  r = await createTeamUser({
    name: "Duplicate",
    role: "staff",
    username: "desk.user",
    password: "Synthetic-Team-123!",
  });
  assert.equal(r.status, 409);
  assert.equal(r.json.error, "username_taken");

  // Login: wrong password and unknown username are indistinguishable.
  for (const body of [
    { identifier: "desk.user", password: "Wrong-Password-123!" },
    { identifier: "nobody.user", password: tempPassword },
    { identifier: "staff@siwa.test", password: PW },
  ]) {
    r = await req("POST", "/api/auth/team/sign-in", { body });
    assert.equal(r.status, 401);
    assert.equal(r.json.error, "invalid_credentials");
  }
  r = await req("POST", "/api/auth/team/sign-in", {
    body: { identifier: "DESK.USER", password: tempPassword },
  });
  assert.equal(r.status, 200, "username login works immediately");
  assert.deepEqual(r.json.roles, ["staff"]);
  let deskCookie = r.cookies;
  assert.ok(deskCookie);
  r = await req("GET", "/api/me", { cookie: deskCookie, origin: null });
  assert.equal(r.json.user.username, "desk.user");
  assert.equal(r.json.user.email, "");
  assert.equal(r.json.user.mustChangePassword, true);
  r = await req("GET", "/api/admin/reservations", { cookie: deskCookie, origin: null });
  assert.equal(r.status, 403);
  assert.equal(r.json.error, "password_change_required");
  r = await req("POST", "/api/me/change-password", {
    cookie: deskCookie,
    body: { currentPassword: "Wrong-Password-123!", newPassword: "Synthetic-Own-123!" },
  });
  assert.equal(r.status, 403);
  r = await req("POST", "/api/me/change-password", {
    cookie: deskCookie,
    body: { currentPassword: tempPassword, newPassword: tempPassword },
  });
  assert.equal(r.status, 400);
  assert.equal(r.json.error, "password_unchanged");
  r = await req("POST", "/api/me/change-password", {
    cookie: deskCookie,
    body: { currentPassword: tempPassword, newPassword: "Synthetic-Own-123!" },
  });
  assert.equal(r.status, 200);
  r = await req("GET", "/api/admin/reservations", { cookie: deskCookie, origin: null });
  assert.equal(r.status, 200, "dashboard opens after forced password change");

  // Permission matrix: staff operations yes, administration no.
  for (const [method, url] of [
    ["GET", "/api/admin/dashboard"],
    ["GET", "/api/admin/reservations"],
    ["GET", "/api/admin/contact-messages"],
    ["GET", "/api/admin/payments"],
    ["GET", "/api/admin/room-categories"],
    ["GET", "/api/admin/physical-rooms"],
    ["GET", "/api/admin/rate-plans"],
    ["GET", "/api/admin/inventory-blocks"],
    ["GET", "/api/admin/exchange-rates"],
  ] as const) {
    r = await req(method, url, { cookie: deskCookie, origin: null });
    assert.equal(r.status, 200, `staff may ${method} ${url}`);
  }
  for (const [method, url, body] of [
    ["GET", "/api/admin/users", undefined],
    ["GET", "/api/admin/invitations", undefined],
    ["GET", "/api/admin/audit-events", undefined],
    ["GET", "/api/admin/ops/status", undefined],
    ["GET", "/api/admin/booking-settings", undefined],
    ["GET", "/api/admin/site-content", undefined],
    ["GET", "/api/admin/gallery-items", undefined],
    ["GET", "/api/admin/tab-receipts", undefined],
    ["GET", "/api/admin/storage/objects", undefined],
    ["POST", "/api/admin/room-categories", { name: { en: "Nope" } }],
    ["POST", "/api/admin/payments", {}],
    ["POST", "/api/admin/tab-receipts", {}],
    ["POST", "/api/admin/invitations", { email: "nope@siwa.test", role: "staff" }],
    ["PATCH", "/api/admin/booking-settings", {}],
  ] as const) {
    r = await req(method, url, {
      cookie: deskCookie,
      ...(body === undefined ? { origin: null } : { body }),
    });
    assert.equal(r.status, 403, `staff may not ${method} ${url}`);
  }
  // Staff profile: own contact fields yes, organizational fields and
  // other people no, through either profile endpoint.
  r = await req("PATCH", `/api/admin/users/${deskId}/profile`, {
    cookie: deskCookie,
    body: { phone: "+201111111111" },
  });
  assert.equal(r.status, 200);
  r = await req("PATCH", `/api/admin/users/${deskId}/profile`, {
    cookie: deskCookie,
    body: { jobTitle: "Owner" },
  });
  assert.equal(r.status, 403);
  r = await req("PATCH", "/api/me/profile", {
    cookie: deskCookie,
    body: { department: "Executive" },
  });
  assert.equal(r.status, 403, "/me/profile cannot bypass team profile rules");
  r = await req("PATCH", `/api/admin/users/${adminId}/profile`, {
    cookie: deskCookie,
    body: { phone: "+201222222222" },
  });
  assert.equal(r.status, 403);
  // Assignees must be team members, never customers.
  const customerRow = await built.pool.query(
    `SELECT id FROM "user" WHERE email = 'existing-guest@siwa.test'`,
  );
  r = await req("PATCH", "/api/admin/reservations/nonexistent", {
    cookie: deskCookie,
    body: { assignedTo: customerRow.rows[0].id },
  });
  assert.equal(r.status, 400);
  assert.equal(r.json.error, "assignee_not_staff");

  // Viewer role: operational reads yes, every write refused with the
  // specific viewer_read_only code, administration admin_required.
  const viewerPassword = "Synthetic-Viewer-123!";
  r = await createTeamUser({
    name: "Viewer User",
    role: "viewer",
    username: "viewer.user",
    password: viewerPassword,
    mustChangePassword: false,
  });
  assert.equal(r.status, 201, `create viewer: ${JSON.stringify(r.json)}`);
  assert.equal(r.json.user.role, "viewer");
  const viewerId = r.json.user.id;
  r = await req("POST", "/api/auth/team/sign-in", {
    body: { identifier: "viewer.user", password: viewerPassword },
  });
  assert.equal(r.status, 200);
  const viewerCookie = r.cookies;
  r = await req("GET", "/api/me", { cookie: viewerCookie, origin: null });
  assert.deepEqual(r.json.roles, ["viewer"]);
  for (const url of [
    "/api/admin/dashboard",
    "/api/admin/reservations",
    "/api/admin/contact-messages",
    "/api/admin/payments",
    "/api/admin/room-categories",
    "/api/admin/physical-rooms",
    "/api/admin/rate-plans",
    "/api/admin/inventory-blocks",
    "/api/admin/exchange-rates",
    "/api/admin/support-chat/conversations",
    "/api/admin/support-chat/unread-count",
  ]) {
    r = await req("GET", url, { cookie: viewerCookie, origin: null });
    assert.equal(r.status, 200, `viewer may GET ${url}`);
  }
  for (const [method, url, body] of [
    ["POST", "/api/admin/reservations", {}],
    ["PATCH", "/api/admin/reservations/nonexistent/status", { status: "confirmed" }],
    ["POST", "/api/admin/reservations/nonexistent/collect-balance", {}],
    ["POST", "/api/admin/inventory-blocks", {}],
    ["DELETE", "/api/admin/inventory-blocks/nonexistent", undefined],
    ["PATCH", "/api/admin/contact-messages/nonexistent/status", { status: "read" }],
    ["DELETE", "/api/admin/contact-messages/nonexistent", undefined],
    ["POST", "/api/admin/support-chat/conversations/nonexistent/messages", { body: "hi" }],
    ["POST", "/api/admin/support-chat/conversations/nonexistent/read", {}],
    ["DELETE", "/api/admin/support-chat/conversations/nonexistent", undefined],
    ["POST", "/api/admin/translate", { text: "hi", source: "en", targets: ["ar"] }],
    ["PATCH", `/api/admin/users/${viewerId}/profile`, { phone: "+201333333333" }],
  ] as const) {
    r = await req(method, url, {
      cookie: viewerCookie,
      ...(body === undefined ? {} : { body }),
    });
    assert.equal(r.status, 403, `viewer may not ${method} ${url}`);
    assert.equal(r.json.error, "viewer_read_only", `viewer ${method} ${url} is specific`);
  }
  for (const url of [
    "/api/admin/users",
    "/api/admin/invitations",
    "/api/admin/audit-events",
    "/api/admin/booking-settings",
    "/api/admin/tab-receipts",
  ]) {
    r = await req("GET", url, { cookie: viewerCookie, origin: null });
    assert.equal(r.status, 403, `viewer may not GET ${url}`);
    assert.equal(r.json.error, "admin_required", `viewer GET ${url} is specific`);
  }
  // Inviting a viewer works, and revoking the viewer role works.
  r = await req("POST", "/api/admin/invitations", {
    cookie: adminCookie,
    body: { email: "viewer-invite@siwa.test", role: "viewer" },
  });
  assert.equal(r.status, 201, `invite viewer: ${JSON.stringify(r.json)}`);
  assert.equal(r.json.role, "viewer");
  r = await req("POST", "/api/admin/roles/revoke", {
    cookie: adminCookie,
    headers: { "x-reauth-grant": await adminGrant("revoke_role", viewerId) },
    body: { userId: viewerId, role: "viewer" },
  });
  assert.equal(r.status, 200, "admin can revoke the viewer role");
  r = await req("GET", "/api/admin/reservations", { cookie: viewerCookie, origin: null });
  assert.equal(r.status, 403);
  assert.equal(r.json.error, "dashboard_access_required");

  // Email admin account: dashboard immediately, mailbox NOT verified.
  const emailAdminPassword = "Synthetic-Email-Admin-123!";
  r = await createTeamUser({
    name: "Email Admin",
    role: "admin",
    email: "email-admin@siwa.test",
    password: emailAdminPassword,
    mustChangePassword: false,
  });
  assert.equal(r.status, 201, `create email admin: ${JSON.stringify(r.json)}`);
  assert.equal(r.json.user.emailVerified, false);
  assert.equal(r.json.verificationEmailSent, true);
  const emailAdminId = r.json.user.id;
  r = await req("POST", "/api/auth/team/sign-in", {
    body: { identifier: "email-admin@siwa.test", password: emailAdminPassword },
  });
  assert.equal(r.status, 200);
  const emailAdminCookie = r.cookies;
  r = await req("GET", "/api/admin/users", { cookie: emailAdminCookie, origin: null });
  assert.equal(r.status, 200, "email admin reaches dashboard before mailbox verification");
  const teamProfile = r.json.items.find((item) => item.id === deskId);
  assert.ok(teamProfile);
  assert.equal(teamProfile.username, "desk.user");
  assert.equal(teamProfile.email, "", "synthetic email is never displayed");
  // But unverified mailbox ownership still gates customer/invitation/
  // bootstrap flows for that same account.
  r = await req("POST", "/api/public/holds", {
    cookie: emailAdminCookie,
    body: {
      categoryId: "missing",
      ratePlanId: "missing",
      checkIn: "2027-01-10",
      checkOut: "2027-01-12",
      rooms: 1,
      adults: 2,
      children: 0,
      clientRequestId: "11111111-1111-4111-8111-111111111111",
      guestEmail: "email-admin@siwa.test",
      captchaToken: "valid-captcha",
    },
  });
  assert.equal(r.status, 403);
  assert.equal(r.json.error, "email_unverified");
  r = await req("POST", "/api/bootstrap/claim", {
    cookie: emailAdminCookie,
    headers: { "idempotency-key": "team-admin-boot" },
    body: { token: "synthetic-bootstrap-token" },
  });
  assert.equal(r.status, 403);
  assert.equal(r.json.error, "email_unverified");
  // Normal email sign-in also works for the email-kind account.
  r = await req("POST", "/api/auth/sign-in/email", {
    body: { email: "email-admin@siwa.test", password: emailAdminPassword },
  });
  assert.equal(r.status, 200);
  // Verifying the mailbox flips only email_verified.
  await verifyEmail("email-admin@siwa.test");
  const verifiedRow = await built.pool.query(`SELECT email_verified FROM "user" WHERE id = $1`, [
    emailAdminId,
  ]);
  assert.equal(verifiedRow.rows[0].email_verified, true);

  // Customer and anonymous matrix.
  for (const url of ["/api/admin/reservations", "/api/admin/users", "/api/admin/team-profiles"]) {
    r = await req("GET", url, { cookie: customerCookie, origin: null });
    assert.equal(r.status, 403, `customer may not GET ${url}`);
    r = await req("GET", url, { origin: null });
    assert.equal(r.status, 401, `anonymous may not GET ${url}`);
  }
  r = await req("GET", "/api/me/reservations", { cookie: customerCookie, origin: null });
  assert.equal(r.status, 200, "customer keeps own account access");

  // Admin password reset for a username account: sessions die, the old
  // password dies, the temporary one forces a change again.
  r = await req("POST", `/api/admin/users/${deskId}/reset-password`, {
    cookie: deskCookie,
    body: { password: "Synthetic-Reset-123!" },
  });
  assert.equal(r.status, 403, "staff cannot reset passwords");
  r = await req("POST", `/api/admin/users/${deskId}/reset-password`, {
    cookie: adminCookie,
    headers: { "x-reauth-grant": await adminGrant("reset_password", deskId) },
    body: { password: "Synthetic-Reset-123!" },
  });
  assert.equal(r.status, 200);
  r = await req("GET", "/api/me", { cookie: deskCookie, origin: null });
  assert.equal(r.json.user, null, "reset revokes target sessions");
  r = await req("POST", "/api/auth/team/sign-in", {
    body: { identifier: "desk.user", password: "Synthetic-Own-123!" },
  });
  assert.equal(r.status, 401, "old password no longer works");
  r = await req("POST", "/api/auth/team/sign-in", {
    body: { identifier: "desk.user", password: "Synthetic-Reset-123!" },
  });
  assert.equal(r.status, 200);
  deskCookie = r.cookies;
  r = await req("POST", "/api/me/change-password", {
    cookie: deskCookie,
    body: { currentPassword: "Synthetic-Reset-123!", newPassword: "Synthetic-Final-123!" },
  });
  assert.equal(r.status, 200);

  // Role revocation beats the credential: login still works, dashboard
  // does not.
  await built.pool.query(`DELETE FROM user_roles WHERE user_id = $1`, [deskId]);
  r = await req("GET", "/api/admin/reservations", { cookie: deskCookie, origin: null });
  assert.equal(r.status, 403);
  assert.equal(r.json.error, "dashboard_access_required");
  const teamAudit = await built.pool.query(
    `SELECT action FROM audit_events WHERE action IN
       ('team_user.created', 'team_user.password_reset', 'auth.team_login', 'auth.password_changed')`,
  );
  assert.ok(teamAudit.rows.length >= 6, "team credential actions are audited");
  r = await req("GET", "/api/admin/audit-events?actor=%40desk.user", {
    cookie: adminCookie,
    origin: null,
  });
  assert.equal(r.status, 200, "audit actor search accepts username accounts");
  assert.ok(r.json.items.length > 0);
  assert.ok(
    r.json.items.every((item) => item["actor_email"] === "@desk.user"),
    "audit actor display hides the synthetic email",
  );
  assert.ok(r.json.facets.actors.includes("@desk.user"));
  assert.ok(!JSON.stringify(r.json).includes("team.siwapalace.invalid"));

  // Account status (#62): four clear values, filterable on the list.
  // A team credential back on a temporary password reads as
  // must_change_password, ahead of active/unverified.
  await built.pool.query(
    `UPDATE team_credentials SET must_change_password = true WHERE user_id = $1`,
    [deskId],
  );
  const unverifiedRow = await built.pool.query(
    `SELECT id FROM "user" WHERE email = 'unverified-admin@siwa.test'`,
  );
  r = await req("GET", "/api/admin/users?status=active&limit=100", {
    cookie: adminCookie,
    origin: null,
  });
  assert.equal(r.status, 200);
  assert.ok(r.json.items.some((item) => item.id === adminId && item.account_status === "active"));
  assert.ok(r.json.items.every((item) => item.account_status === "active"));
  r = await req("GET", "/api/admin/users?status=must_change_password&limit=100", {
    cookie: adminCookie,
    origin: null,
  });
  assert.ok(
    r.json.items.some(
      (item) => item.id === deskId && item.account_status === "must_change_password",
    ),
    "temporary team password reads as must_change_password",
  );
  assert.ok(
    r.json.items.every((item) => item.account_status === "must_change_password"),
    "status filter returns only matching accounts",
  );
  await built.pool.query(
    `UPDATE team_credentials SET must_change_password = false WHERE user_id = $1`,
    [deskId],
  );
  r = await req("GET", "/api/admin/users?status=unverified&limit=100", {
    cookie: adminCookie,
    origin: null,
  });
  assert.ok(
    r.json.items.some(
      (item) => item.id === unverifiedRow.rows[0].id && item.account_status === "unverified",
    ),
    "unconfirmed registration reads as unverified",
  );
  r = await req("GET", "/api/admin/users?status=banned", { cookie: adminCookie, origin: null });
  assert.equal(r.status, 400, "unknown status filter is refused");
  assert.equal(r.json.error, "invalid_filter");

  // Disable account (#61): admin + reauth, sessions revoked, login
  // refused, history preserved, re-enable restores sign-in only.
  const staffId = staffRow.rows[0].id as string;
  staffCookie = await signin("staff@siwa.test");
  r = await req("POST", `/api/admin/users/${staffId}/disable`, {
    cookie: adminCookie,
    body: {},
  });
  assert.equal(r.status, 403, "disable needs a reauth grant");
  assert.equal(r.json.error, "admin_reauth_required");
  const disableGrant = await adminGrant("disable_user", staffId);
  r = await req("POST", `/api/admin/users/${adminId}/disable`, {
    cookie: adminCookie,
    headers: { "x-reauth-grant": disableGrant },
    body: {},
  });
  assert.equal(r.status, 409, "an admin cannot disable their own account");
  assert.equal(r.json.error, "cannot_disable_self");
  r = await req("POST", `/api/admin/users/${staffId}/disable`, {
    cookie: adminCookie,
    headers: { "x-reauth-grant": disableGrant },
    body: {},
  });
  assert.equal(r.status, 200, `disable staff: ${JSON.stringify(r.json)}`);
  assert.equal(r.json.accountStatus, "disabled");
  assert.equal(r.json.changed, true);
  assert.ok((r.json.revokedSessions ?? 0) >= 1, "disable revokes live sessions");
  r = await req("GET", "/api/me", { cookie: staffCookie, origin: null });
  assert.equal(r.json.user, null, "disabled session is dead immediately");
  r = await req("POST", "/api/auth/sign-in/email", {
    body: { email: "staff@siwa.test", password: PW },
  });
  assert.equal(r.status, 403, "disabled account cannot sign in with the right password");
  assert.equal(r.json.code, "ACCOUNT_DISABLED");
  r = await req("POST", "/api/auth/sign-in/email", {
    body: { email: "staff@siwa.test", password: "wrong-password-123" },
  });
  assert.equal(r.status, 401, "wrong password stays generic, disabled state is not leaked");
  const preserved = await built.pool.query(
    `SELECT
       (SELECT guest_user_id FROM reservations WHERE id = 'res-1') AS reservation_owner,
       (SELECT count(*)::int FROM user_roles WHERE user_id = $1 AND role = 'staff') AS staff_roles,
       (SELECT full_name FROM profiles WHERE id = $1) AS profile_name,
       (SELECT disabled_at IS NOT NULL FROM "user" WHERE id = $1) AS disabled`,
    [staffId],
  );
  assert.equal(preserved.rows[0].reservation_owner, staffId, "reservation history is kept");
  assert.equal(preserved.rows[0].staff_roles, 1, "roles are kept while disabled");
  assert.equal(preserved.rows[0].profile_name, "Staff Profile", "profile is kept");
  assert.equal(preserved.rows[0].disabled, true);
  r = await req("GET", "/api/admin/users?status=disabled&limit=100", {
    cookie: adminCookie,
    origin: null,
  });
  assert.ok(r.json.items.some((item) => item.id === staffId && item.account_status === "disabled"));
  r = await req("GET", "/api/admin/team-profiles?status=disabled", {
    cookie: adminCookie,
    origin: null,
  });
  assert.ok(
    r.json.items.some((item) => item.id === staffId),
    "team directory filters disabled",
  );
  // Disabling again is an idempotent no-op that still revokes sessions.
  r = await req("POST", `/api/admin/users/${staffId}/disable`, {
    cookie: adminCookie,
    headers: { "x-reauth-grant": await adminGrant("disable_user", staffId) },
    body: {},
  });
  assert.equal(r.status, 200);
  assert.equal(r.json.changed, false);
  r = await req("POST", `/api/admin/users/${staffId}/enable`, {
    cookie: adminCookie,
    headers: { "x-reauth-grant": await adminGrant("enable_user", staffId) },
    body: {},
  });
  assert.equal(r.status, 200, "re-enable succeeds");
  assert.equal(r.json.accountStatus, "active");
  assert.equal(r.json.changed, true);
  staffCookie = await signin("staff@siwa.test");
  r = await req("GET", "/api/admin/reservations", { cookie: staffCookie, origin: null });
  assert.equal(r.status, 200, "re-enabled staff signs in fresh with the same role");

  // Team username accounts: disabled blocks the team sign-in route too.
  r = await req("POST", `/api/admin/users/${deskId}/disable`, {
    cookie: adminCookie,
    headers: { "x-reauth-grant": await adminGrant("disable_user", deskId) },
    body: {},
  });
  assert.equal(r.status, 200);
  r = await req("POST", "/api/auth/team/sign-in", {
    body: { identifier: "desk.user", password: "Synthetic-Final-123!" },
  });
  assert.equal(r.status, 403, "disabled team account cannot sign in by username");
  assert.equal(r.json.error, "account_disabled");
  r = await req("POST", "/api/auth/team/sign-in", {
    body: { identifier: "desk.user", password: "wrong-password-123" },
  });
  assert.equal(r.status, 401, "team wrong password stays generic");
  r = await req("POST", `/api/admin/users/${deskId}/enable`, {
    cookie: adminCookie,
    headers: { "x-reauth-grant": await adminGrant("enable_user", deskId) },
    body: {},
  });
  assert.equal(r.status, 200);
  r = await req("POST", "/api/auth/team/sign-in", {
    body: { identifier: "desk.user", password: "Synthetic-Final-123!" },
  });
  assert.equal(r.status, 200, "re-enabled team account signs in again");

  // One of two admins can be disabled by the other; the disabled admin
  // cannot sign in until re-enabled. (Self-disable is refused above, so
  // the last enabled admin can never be switched off through the API.)
  r = await req("POST", "/api/auth/sign-in/email", {
    body: { email: "email-admin@siwa.test", password: emailAdminPassword },
  });
  assert.equal(r.status, 200);
  const emailAdminCookie2 = r.cookies;
  const emailAdminGrant = async (action: string, subjectId: string) => {
    const grantRes2 = await req("POST", "/api/reauth", {
      cookie: emailAdminCookie2,
      body: { password: emailAdminPassword, purpose: "admin", action, subjectId },
    });
    assert.equal(grantRes2.status, 200, "email admin reauth");
    return grantRes2.json.grant;
  };
  r = await req("POST", `/api/admin/users/${adminId}/disable`, {
    cookie: emailAdminCookie2,
    headers: { "x-reauth-grant": await emailAdminGrant("disable_user", adminId) },
    body: {},
  });
  assert.equal(r.status, 200, "second admin can disable the first");
  r = await req("POST", "/api/auth/sign-in/email", {
    body: { email: "admin@siwa.test", password: PW },
  });
  assert.equal(r.status, 403, "disabled admin cannot sign in");
  assert.equal(r.json.code, "ACCOUNT_DISABLED");
  r = await req("POST", `/api/admin/users/${adminId}/enable`, {
    cookie: emailAdminCookie2,
    headers: { "x-reauth-grant": await emailAdminGrant("enable_user", adminId) },
    body: {},
  });
  assert.equal(r.status, 200, "second admin re-enables the first");
  const restoredAdminCookie = await signin("admin@siwa.test");
  r = await req("GET", "/api/me", { cookie: restoredAdminCookie, origin: null });
  assert.equal(r.json.user.id, adminId, "re-enabled admin signs in fresh");
  const disableAudit = await built.pool.query(
    `SELECT action, count(*)::int AS n FROM audit_events
      WHERE action IN ('admin.disable_user', 'admin.enable_user')
      GROUP BY action`,
  );
  assert.ok(
    disableAudit.rows.every((row) => row.n >= 3),
    "every disable and re-enable is audited",
  );

  // Audit trail exists for privileged actions.
  const auditRows = await built.pool.query(
    `SELECT action FROM audit_events WHERE action IN
       ('bootstrap.claimed', 'invitation.created', 'invitation.accepted', 'admin.revoke_user_sessions')`,
  );
  assert.ok(auditRows.rows.length >= 4);
});

test("staging dashboard username login is staging-only and audited", async () => {
  let r = await req("POST", "/api/auth/staging-dashboard/sign-in", {
    body: { username: "staging", password: PW },
  });
  assert.equal(r.status, 404, "development/production-shaped app must not expose staging login");

  const stagingApp = buildApp(
    {
      ...built.config,
      appEnv: "staging",
      appOrigin: "https://staging.siwapalace.com",
      stagingAccessPasswordSha256: createHash("sha256").update(PW).digest("hex"),
    },
    { pool: built.pool, mailer: async () => undefined },
  );
  try {
    r = await req("POST", "/api/auth/staging-dashboard/sign-in", {
      app: stagingApp,
      origin: "https://staging.siwapalace.com",
      body: { username: "staging", password: "wrong-password" },
    });
    assert.equal(r.status, 401);
    r = await req("POST", "/api/auth/staging-dashboard/sign-in", {
      app: stagingApp,
      origin: "https://staging.siwapalace.com",
      body: { username: "staging", password: PW },
    });
    assert.equal(r.status, 200, `staging dashboard login: ${r.status}`);
    assert.ok(r.cookies);
    assert.match(r.setCookie, /HttpOnly/i);
    assert.match(r.setCookie, /Secure/i);
    assert.match(r.setCookie, /SameSite=Lax/i);
    const cookie = r.cookies;
    r = await req("GET", "/api/me", { app: stagingApp, cookie, origin: null });
    assert.equal(r.status, 200);
    assert.deepEqual(r.json.roles, ["admin"]);
    r = await req("GET", "/api/admin/reservations", { app: stagingApp, cookie, origin: null });
    assert.equal(r.status, 200);
    r = await req("POST", "/api/auth/sign-out", {
      app: stagingApp,
      cookie,
      origin: "https://staging.siwapalace.com",
      body: {},
    });
    assert.equal(r.status, 200);
    r = await req("GET", "/api/me", { app: stagingApp, cookie, origin: null });
    assert.equal(r.json.user, null);

    // Two attempts above plus eight more reach the 10-per-15-minutes cap;
    // the next attempt is refused before credentials are checked.
    for (let attempt = 0; attempt < 8; attempt += 1) {
      r = await req("POST", "/api/auth/staging-dashboard/sign-in", {
        app: stagingApp,
        origin: "https://staging.siwapalace.com",
        body: { username: "staging", password: "wrong-password" },
      });
      assert.equal(r.status, 401);
    }
    r = await req("POST", "/api/auth/staging-dashboard/sign-in", {
      app: stagingApp,
      origin: "https://staging.siwapalace.com",
      body: { username: "staging", password: PW },
    });
    assert.equal(r.status, 429);

    const audits = await built.pool.query(
      `SELECT action, detail FROM audit_events
        WHERE action LIKE 'auth.staging_dashboard%'
        ORDER BY id`,
    );
    const actions = audits.rows.map((row: { action: string }) => row.action);
    assert.equal(actions.filter((a: string) => a === "auth.staging_dashboard_login").length, 1);
    assert.equal(
      actions.filter((a: string) => a === "auth.staging_dashboard_login_failed").length,
      9,
    );
    assert.equal(actions.at(-1), "auth.staging_dashboard_rate_limited");
    assert.equal(JSON.stringify(audits.rows).includes(PW), false);
  } finally {
    await stagingApp.app.close();
    // This suite shares one database across sequential tests. This test runs
    // after the guest lifecycle, so its bootstrapped admin remains and the
    // database last-admin guard allows removing the dedicated staging admin.
    await built.pool.query(`DELETE FROM "user" WHERE id = 'staging-dashboard-admin'`);
    await built.pool.query(`DELETE FROM audit_events WHERE action LIKE 'auth.staging_dashboard%'`);
  }
});

test("support chat: verified customer, staff inbox, unread, permissions, rate limit", async () => {
  const { randomUUID } = await import("node:crypto");
  // Anonymous and unverified customers are refused before any row exists.
  let r = await req("GET", "/api/me/support-chat", { origin: null });
  assert.equal(r.status, 401);
  await signup("chat-unverified@siwa.test");
  const unverifiedCookie = await signin("chat-unverified@siwa.test");
  r = await req("POST", "/api/me/support-chat/messages", {
    cookie: unverifiedCookie,
    body: { body: "hello" },
  });
  assert.equal(r.status, 403);
  assert.equal(r.json.error, "email_unverified");

  // Verified customer starts a text-only conversation.
  await signup("chat-customer@siwa.test");
  await verifyEmail("chat-customer@siwa.test");
  const customerCookie = await signin("chat-customer@siwa.test");
  r = await req("GET", "/api/me/support-chat", { cookie: customerCookie, origin: null });
  assert.equal(r.status, 200);
  assert.equal(r.json.conversation, null);
  assert.equal(r.json.unreadCount, 0);

  // Attachments and oversized/control text are refused by the strict schema.
  r = await req("POST", "/api/me/support-chat/messages", {
    cookie: customerCookie,
    body: { body: "hi", attachmentUrl: "https://example.invalid/x.png" },
  });
  assert.equal(r.status, 400);
  r = await req("POST", "/api/me/support-chat/messages", {
    cookie: customerCookie,
    body: { body: "x".repeat(2001) },
  });
  assert.equal(r.status, 400);
  r = await req("POST", "/api/me/support-chat/messages", {
    cookie: customerCookie,
    body: { body: "bad\u0007bell" },
  });
  assert.equal(r.status, 400);

  const requestId = randomUUID();
  r = await req("POST", "/api/me/support-chat/messages", {
    cookie: customerCookie,
    body: { body: "  Hello, is late check-in possible?  ", clientRequestId: requestId },
  });
  assert.equal(r.status, 201);
  assert.equal(r.json.message.body, "Hello, is late check-in possible?");
  assert.equal(r.json.message.senderRole, "customer");
  const conversationId = r.json.conversationId;
  assert.ok(conversationId);
  // Idempotent replay: same request id, no duplicate row, no new event.
  const eventsBefore = await built.pool.query(
    `SELECT count(*)::int AS count FROM domain_events WHERE resource = 'support_inbox'`,
  );
  r = await req("POST", "/api/me/support-chat/messages", {
    cookie: customerCookie,
    body: { body: "Hello, is late check-in possible?", clientRequestId: requestId },
  });
  assert.equal(r.status, 200);
  assert.equal(r.json.replay, true);
  const eventsAfter = await built.pool.query(
    `SELECT count(*)::int AS count FROM domain_events WHERE resource = 'support_inbox'`,
  );
  assert.equal(eventsAfter.rows[0].count, eventsBefore.rows[0].count);
  const staffEvent = await built.pool.query(
    `SELECT audience, action, recipient_user_id FROM domain_events
      WHERE resource = 'support_inbox' AND subject_id = $1 ORDER BY id DESC LIMIT 1`,
    [conversationId],
  );
  assert.deepEqual(
    [staffEvent.rows[0].audience, staffEvent.rows[0].action, staffEvent.rows[0].recipient_user_id],
    ["staff", "created", null],
  );

  // A second verified customer sees only their own (empty) chat and cannot
  // reach the staff inbox.
  await signup("chat-other@siwa.test");
  await verifyEmail("chat-other@siwa.test");
  const otherCookie = await signin("chat-other@siwa.test");
  r = await req("GET", "/api/me/support-chat", { cookie: otherCookie, origin: null });
  assert.equal(r.json.conversation, null);
  r = await req("GET", "/api/admin/support-chat/conversations", {
    cookie: otherCookie,
    origin: null,
  });
  assert.equal(r.status, 403);

  // Staff inbox: unread is per staff member.
  const staffCookie = await signin("staff@siwa.test");
  r = await req("GET", "/api/admin/support-chat/unread-count", {
    cookie: staffCookie,
    origin: null,
  });
  assert.equal(r.json.unreadCount, 1);
  r = await req("GET", "/api/admin/support-chat/conversations", {
    cookie: staffCookie,
    origin: null,
  });
  assert.equal(r.status, 200);
  const listed = r.json.conversations.find((c) => c.id === conversationId);
  assert.ok(listed);
  assert.equal(listed.customerEmail, "chat-customer@siwa.test");
  assert.equal(listed.unreadCount, 1);
  r = await req("GET", `/api/admin/support-chat/conversations/${conversationId}/messages`, {
    cookie: staffCookie,
    origin: null,
  });
  assert.equal(r.status, 200);
  assert.equal(r.json.messages.length, 1);
  assert.equal(r.json.unreadCount, 1);
  r = await req("POST", `/api/admin/support-chat/conversations/${conversationId}/read`, {
    cookie: staffCookie,
    body: {},
  });
  assert.equal(r.json.unreadCount, 0);
  const adminCookie = await signin("admin@siwa.test");
  r = await req("GET", "/api/admin/support-chat/unread-count", {
    cookie: adminCookie,
    origin: null,
  });
  assert.equal(r.json.unreadCount, 1, "admin unread survives staff reading");

  // Staff reply lands in the customer's chat as unread + recipient event.
  r = await req("POST", `/api/admin/support-chat/conversations/${conversationId}/messages`, {
    cookie: staffCookie,
    body: { body: "Yes, late check-in is fine.", clientRequestId: randomUUID() },
  });
  assert.equal(r.status, 201);
  assert.equal(r.json.message.senderRole, "staff");
  const customerEvent = await built.pool.query(
    `SELECT audience, action, recipient_user_id FROM domain_events
      WHERE resource = 'support_chat' AND subject_id = $1 AND action = 'created'
      ORDER BY id DESC LIMIT 1`,
    [conversationId],
  );
  assert.equal(customerEvent.rows[0].audience, "customer");
  assert.ok(customerEvent.rows[0].recipient_user_id);
  r = await req("GET", "/api/me/support-chat/unread-count", {
    cookie: customerCookie,
    origin: null,
  });
  assert.equal(r.json.unreadCount, 1);
  r = await req("GET", "/api/me/support-chat", { cookie: customerCookie, origin: null });
  assert.equal(r.json.messages.length, 2);
  assert.equal(r.json.unreadCount, 1);
  r = await req("POST", "/api/me/support-chat/read", { cookie: customerCookie, body: {} });
  assert.equal(r.json.unreadCount, 0);

  // Close then customer message reopens; malformed ids are a clean 404.
  r = await req("PATCH", `/api/admin/support-chat/conversations/${conversationId}/status`, {
    cookie: staffCookie,
    body: { status: "closed" },
  });
  assert.equal(r.json.status, "closed");
  r = await req("POST", "/api/me/support-chat/messages", {
    cookie: customerCookie,
    body: { body: "One more question", clientRequestId: randomUUID() },
  });
  assert.equal(r.status, 201);
  r = await req("GET", "/api/me/support-chat", { cookie: customerCookie, origin: null });
  assert.equal(r.json.conversation?.status, "open");
  r = await req("GET", "/api/admin/support-chat/conversations/not-a-uuid/messages", {
    cookie: staffCookie,
    origin: null,
  });
  assert.equal(r.status, 404);

  // Soft delete: customers cannot delete, staff can, and the retained row
  // disappears from customer/inbox reads while audit keeps only metadata.
  r = await req("DELETE", `/api/admin/support-chat/conversations/${conversationId}`, {
    cookie: customerCookie,
  });
  assert.equal(r.status, 403);
  r = await req("DELETE", `/api/admin/support-chat/conversations/${conversationId}`, {
    cookie: staffCookie,
  });
  assert.equal(r.status, 200);
  assert.equal(r.json.deleted, true);
  r = await req("DELETE", `/api/admin/support-chat/conversations/${conversationId}`, {
    cookie: staffCookie,
  });
  assert.equal(r.status, 404);
  r = await req("GET", "/api/me/support-chat", { cookie: customerCookie, origin: null });
  assert.equal(r.json.conversation, null);
  assert.equal(r.json.messages.length, 0);
  r = await req("GET", "/api/admin/support-chat/conversations", {
    cookie: staffCookie,
    origin: null,
  });
  assert.equal(
    r.json.conversations.some((c) => c.id === conversationId),
    false,
  );
  const deletedRow = await built.pool.query(
    `SELECT deleted_at, deleted_by, guest_token_hash, guest_name, guest_email
       FROM support_conversations WHERE id = $1`,
    [conversationId],
  );
  assert.ok(deletedRow.rows[0].deleted_at);
  assert.ok(deletedRow.rows[0].deleted_by);
  assert.equal(deletedRow.rows[0].guest_token_hash, null);
  const deleteAudit = await built.pool.query(
    `SELECT detail AS metadata FROM audit_events
      WHERE action = 'support_chat.conversation_deleted' AND subject_id = $1`,
    [conversationId],
  );
  assert.equal(deleteAudit.rows.length, 1);
  assert.equal(deleteAudit.rows[0].metadata.softDelete, true);
  assert.equal(JSON.stringify(deleteAudit.rows[0].metadata).includes("late check-in"), false);
  // The same account can start a fresh active conversation after deletion.
  r = await req("POST", "/api/me/support-chat/messages", {
    cookie: customerCookie,
    body: { body: "Starting again", clientRequestId: randomUUID() },
  });
  assert.equal(r.status, 201);
  assert.notEqual(r.json.conversationId, conversationId);

  // Guest deletion scrubs the bearer token and optional contact details;
  // the old token can no longer read the retained soft-deleted thread.
  const { createHash, randomBytes } = await import("node:crypto");
  const guestToken = randomBytes(32).toString("base64url");
  const guestConversation = await built.pool.query<{ id: string }>(
    `INSERT INTO support_conversations
       (guest_token_hash, guest_name, guest_email, status, last_message_seq)
     VALUES ($1, 'Guest Delete', 'guest-delete@example.com', 'open', 0)
     RETURNING id`,
    [createHash("sha256").update(guestToken).digest("hex")],
  );
  const guestConversationId = guestConversation.rows[0]?.id as string;
  r = await req("GET", "/api/support-chat/guest", {
    origin: null,
    headers: { "x-support-guest-token": guestToken },
  });
  assert.equal(r.status, 200);
  r = await req("DELETE", `/api/admin/support-chat/conversations/${guestConversationId}`, {
    cookie: staffCookie,
  });
  assert.equal(r.status, 200);
  r = await req("GET", "/api/support-chat/guest", {
    origin: null,
    headers: { "x-support-guest-token": guestToken },
  });
  assert.equal(r.status, 404);
  const guestDeletedRow = await built.pool.query(
    `SELECT guest_token_hash, guest_name, guest_email, deleted_at
       FROM support_conversations WHERE id = $1`,
    [guestConversationId],
  );
  assert.deepEqual(
    [
      guestDeletedRow.rows[0].guest_token_hash,
      guestDeletedRow.rows[0].guest_name,
      guestDeletedRow.rows[0].guest_email,
    ],
    [null, null, null],
  );
  assert.ok(guestDeletedRow.rows[0].deleted_at);

  // Booking message: staff start a thread from the reservation even
  // though the guest never opened chat for this booking. The account is
  // resolved by verified email when guest_user_id is missing.
  await built.pool.query(
    `INSERT INTO reservations (id, reference, category_id, rate_plan_id, check_in, check_out,
       nights, rooms, adults, guest_name, guest_email, guest_user_id, status, price,
       rate_plan_snapshot)
     VALUES ('res-booking-msg', 'SP-BKMSG1', 'cat-active', 'plan-active', '2027-07-31',
       '2027-08-03', 3, 1, 2, 'Booking Guest', 'chat-customer@siwa.test', NULL, 'cancelled',
       '{"totalMinor":15390}', '{}')`,
  );
  r = await req("GET", "/api/admin/reservations/SP-BKMSG1/messages", {
    cookie: staffCookie,
    origin: null,
  });
  assert.equal(r.status, 200);
  assert.equal(r.json.accountLinked, true);
  assert.equal(r.json.messages.length, 0);
  const bookingRequestId = randomUUID();
  r = await req("POST", "/api/admin/reservations/res-booking-msg/messages", {
    cookie: staffCookie,
    body: { body: "Sorry, those dates are unavailable.", clientRequestId: bookingRequestId },
  });
  assert.equal(r.status, 201);
  assert.equal(r.json.message.reservationId, "res-booking-msg");
  assert.equal(r.json.reference, "SP-BKMSG1");
  r = await req("POST", "/api/admin/reservations/res-booking-msg/messages", {
    cookie: staffCookie,
    body: { body: "Sorry, those dates are unavailable.", clientRequestId: bookingRequestId },
  });
  assert.equal(r.status, 200);
  assert.equal(r.json.replay, true);
  r = await req("GET", "/api/admin/reservations/SP-BKMSG1/messages", {
    cookie: staffCookie,
    origin: null,
  });
  assert.equal(r.json.messages.length, 1);
  r = await req("GET", "/api/me/support-chat/unread-count", {
    cookie: customerCookie,
    origin: null,
  });
  assert.equal(r.json.unreadCount, 1);
  r = await req("GET", "/api/me/support-chat", { cookie: customerCookie, origin: null });
  assert.ok(
    (r.json.messages as Array<{ body: string }>).some(
      (m) => m.body === "Sorry, those dates are unavailable.",
    ),
  );
  const bookingAudit = await built.pool.query(
    `SELECT detail AS metadata FROM audit_events
      WHERE action = 'support_chat.booking_message_sent'`,
  );
  assert.equal(bookingAudit.rows.length, 1);
  assert.equal(bookingAudit.rows[0].metadata.reservationReference, "SP-BKMSG1");
  // Customers cannot use the staff booking endpoint; unknown bookings 404;
  // a guest with no verified account is a clear 422, never a silent drop.
  r = await req("POST", "/api/admin/reservations/res-booking-msg/messages", {
    cookie: customerCookie,
    body: { body: "hi" },
  });
  assert.equal(r.status, 403);
  r = await req("POST", "/api/admin/reservations/SP-NOPE99/messages", {
    cookie: staffCookie,
    body: { body: "hi" },
  });
  assert.equal(r.status, 404);
  await built.pool.query(
    `INSERT INTO reservations (id, reference, category_id, rate_plan_id, check_in, check_out,
       nights, rooms, adults, guest_name, guest_email, guest_user_id, status, price,
       rate_plan_snapshot)
     VALUES ('res-no-account', 'SP-NOAC01', 'cat-active', 'plan-active', '2027-07-31',
       '2027-08-03', 3, 1, 2, 'No Account', 'no-account@siwa.test', NULL, 'cancelled',
       '{"totalMinor":15390}', '{}')`,
  );
  r = await req("POST", "/api/admin/reservations/res-no-account/messages", {
    cookie: staffCookie,
    body: { body: "hi" },
  });
  assert.equal(r.status, 422);
  assert.equal(r.json.error, "guest_account_not_found");

  // Rate limit: 30 customer sends per 5 minutes, then 429.
  await signup("chat-flood@siwa.test");
  await verifyEmail("chat-flood@siwa.test");
  const floodCookie = await signin("chat-flood@siwa.test");
  for (let i = 0; i < 30; i += 1) {
    r = await req("POST", "/api/me/support-chat/messages", {
      cookie: floodCookie,
      body: { body: `message ${i}`, clientRequestId: randomUUID() },
    });
    assert.equal(r.status, 201, `send ${i}`);
  }
  r = await req("POST", "/api/me/support-chat/messages", {
    cookie: floodCookie,
    body: { body: "one too many", clientRequestId: randomUUID() },
  });
  assert.equal(r.status, 429);
  assert.equal(r.json.error, "rate_limited");
});
