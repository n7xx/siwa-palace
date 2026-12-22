import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { Pool } from "pg";
import { buildApp, type BuiltApp } from "../src/app.js";
import type { AuthMail } from "../src/auth.js";
import { loadConfig, loadMigrationConfig } from "../src/config.js";
import { runMigrations } from "../src/db/index.js";
import { sniffContentType } from "../src/storage.js";

/**
 * Storage + SSE + Admin CRUD + DB role separation integration tests on a
 * disposable PostgreSQL 18 cluster (synthetic users/data only).
 */
const ORIGIN = "https://app.siwa.test";
const PW = "Synthetic-Password-123!";
const ROOT = `${process.env.TEST_TMP_ROOT ?? "/tmp"}/siwa-platform-test-runtime-${process.pid}`;
const DATA = join(ROOT, "data");
const SOCK = join(ROOT, "sockets");
const PORT = 20000 + (process.pid % 40000);
let BIN =
  process.env.TEST_PG_BIN ??
  join(homedir(), "workspace/siwa-palace-audit/phase1c4a10b-runtime-18.7/prefix/bin");

let built: BuiltApp;
let baseUrl = "";
let adminCookie = "";
let staffCookie = "";
let guestCookie = "";
let adminId = "";
let staffId = "";
const mails: AuthMail[] = [];
let pgStarted = false;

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
      { stdio: "pipe" },
    );
  } else {
    execFileSync(join(BIN, bin), args, { stdio: "pipe" });
  }
}

before(async () => {
  assert.ok(
    existsSync(join(BIN, "initdb")),
    `PostgreSQL binaries not found in ${BIN}; set TEST_PG_BIN`,
  );
  if (process.getuid?.() === 0 && BIN.startsWith(homedir())) {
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
  asPgUser("createdb", ["-h", SOCK, "-p", String(PORT), "-U", "postgres", "siwa_platform_test"]);
  const databaseUrl = `postgresql://postgres@/siwa_platform_test?host=${SOCK}&port=${PORT}`;
  built = buildApp(
    {
      databaseUrl,
      authSecret: "synthetic-test-secret-at-least-32-characters",
      appOrigin: ORIGIN,
      host: "127.0.0.1",
      port: 3001,
      nodeEnv: "test",
      appEnv: "development" as const,
      secureCookies: true,
      storageRoot: join(ROOT, "storage"),
    },
    {
      mailer: async (mail) => {
        mails.push(mail);
      },
      captchaVerifier: async (token) => token === "valid-captcha",
      sseHeartbeatMs: 200,
      logger: process.env.TEST_LOGGER === "1",
    },
  );
  const first = await runMigrations(built.pool);
  assert.ok(first.applied.includes("0005_storage_events_roles.sql"), first.applied.join(","));
  const second = await runMigrations(built.pool);
  assert.deepEqual(second.applied, []);

  const address = await built.app.listen({ host: "127.0.0.1", port: 0 });
  baseUrl = address;

  adminCookie = await makeUser("admin@platform.test", "admin");
  staffCookie = await makeUser("staff@platform.test", "staff");
  guestCookie = await makeUser("guest@platform.test", null);
  adminId = (await req("GET", "/api/me", { cookie: adminCookie, origin: null })).json.user.id;
  staffId = (await req("GET", "/api/me", { cookie: staffCookie, origin: null })).json.user.id;
});

after(async () => {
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

async function req(
  method: string,
  url: string,
  opts: {
    cookie?: string;
    body?: unknown;
    origin?: string | null;
    headers?: Record<string, string>;
  } = {},
) {
  const headers: Record<string, string> = { ...(opts.headers ?? {}) };
  if (opts.origin !== null) headers.origin = opts.origin ?? ORIGIN;
  if (opts.cookie) headers.cookie = opts.cookie;
  if (opts.body !== undefined) headers["content-type"] = "application/json";
  const res = await built.app.inject({
    method: method as never,
    url,
    headers,
    payload: opts.body as never,
  });
  const setCookie = res.headers["set-cookie"];
  const cookieList = Array.isArray(setCookie) ? setCookie : setCookie ? [setCookie] : [];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- test response shape varies by endpoint
  let json: any = null;
  try {
    json = res.json();
  } catch {
    /* non-JSON */
  }
  return {
    status: res.statusCode,
    json,
    body: res.body,
    rawPayload: res.rawPayload,
    headers: res.headers,
    cookies: cookieList.map((c) => String(c).split(";")[0]).join("; "),
  };
}

async function makeUser(email: string, role: "admin" | "staff" | null): Promise<string> {
  let r = await req("POST", "/api/auth/sign-up/email", {
    body: { email, password: PW, name: "Synthetic" },
  });
  assert.equal(r.status, 200, `signup ${email}`);
  const mail = [...mails].reverse().find((m) => m.kind === "verify-email" && m.to === email);
  assert.ok(mail, `verification mail ${email}`);
  const url = new URL(mail.url);
  r = await req("GET", url.pathname + url.search, { origin: null });
  assert.ok([200, 302].includes(r.status));
  r = await req("POST", "/api/auth/sign-in/email", { body: { email, password: PW } });
  assert.equal(r.status, 200, `signin ${email}`);
  if (role) {
    const row = await built.pool.query(`SELECT id FROM "user" WHERE email = $1`, [email]);
    await built.pool.query(`INSERT INTO user_roles (user_id, role) VALUES ($1, $2)`, [
      row.rows[0].id,
      role,
    ]);
  }
  return r.cookies;
}

let categoryId = "";
let roomId = "";
let planId = "";

test("admin CRUD: authorization, validation, conflicts, audit", async () => {
  // Staff and guests cannot administer catalog/content.
  let r = await req("POST", "/api/admin/room-categories", {
    cookie: staffCookie,
    body: { name: { en: "Nope" } },
  });
  assert.equal(r.status, 403);
  r = await req("GET", "/api/admin/room-categories", { cookie: guestCookie, origin: null });
  assert.equal(r.status, 403);
  r = await req("GET", "/api/admin/room-categories", { origin: null });
  assert.equal(r.status, 401);

  r = await req("POST", "/api/admin/room-categories", {
    cookie: adminCookie,
    body: { name: { en: "Triple", ar: "جناح" }, maxOccupancy: 3, amenities: ["wifi"] },
  });
  assert.equal(r.status, 201, r.body);
  categoryId = r.json.item.id;

  // Unknown fields are rejected, not silently stored.
  r = await req("POST", "/api/admin/room-categories", {
    cookie: adminCookie,
    body: { name: { en: "X" }, isAdmin: true },
  });
  assert.equal(r.status, 400);

  // Duplicate category names blame the exact language field.
  r = await req("POST", "/api/admin/room-categories", {
    cookie: adminCookie,
    body: { name: { en: "Single", ar: "جناح" }, maxOccupancy: 1 },
  });
  assert.equal(r.status, 409, r.body);
  assert.equal(r.json.error, "duplicate_category_name");
  assert.deepEqual(r.json.fields, [{ path: "name.ar", code: "duplicate" }]);

  r = await req("POST", "/api/admin/physical-rooms", {
    cookie: adminCookie,
    body: { categoryId, label: "101" },
  });
  assert.equal(r.status, 201, r.body);
  roomId = r.json.item.id;

  r = await req("POST", "/api/admin/physical-rooms", {
    cookie: adminCookie,
    body: { categoryId, label: " 101 " },
  });
  assert.equal(r.status, 409, r.body);
  assert.equal(r.json.error, "duplicate_room_label");
  assert.deepEqual(r.json.fields, [{ path: "label", code: "duplicate" }]);

  // Category with physical rooms cannot be deleted, with a clear code.
  r = await req("DELETE", `/api/admin/room-categories/${categoryId}`, { cookie: adminCookie });
  assert.equal(r.status, 409);
  assert.equal(r.json.error, "category_has_rooms");

  // Active plan needs a positive rate; seasons must not overlap.
  r = await req("POST", "/api/admin/rate-plans", {
    cookie: adminCookie,
    body: { categoryId, name: { en: "Free" }, nightlyRateMinor: 0, active: true },
  });
  assert.equal(r.status, 400);
  r = await req("POST", "/api/admin/rate-plans", {
    cookie: adminCookie,
    body: {
      categoryId,
      name: { en: "Flex" },
      nightlyRateMinor: 100000,
      seasonalRates: [
        { start: "2027-01-01", end: "2027-02-01", nightlyRateMinor: 120000 },
        { start: "2027-01-15", end: "2027-03-01", nightlyRateMinor: 130000 },
      ],
    },
  });
  assert.equal(r.status, 400, r.body);
  r = await req("POST", "/api/admin/rate-plans", {
    cookie: adminCookie,
    body: { categoryId, name: { en: "Flex" }, nightlyRateMinor: 100000 },
  });
  assert.equal(r.status, 201, r.body);
  planId = r.json.item.id;

  // Staff read the catalog (categories, rooms, rate plans) list + detail,
  // but writes stay admin-only and guests stay out.
  for (const [resource, id] of [
    ["room-categories", categoryId],
    ["physical-rooms", roomId],
    ["rate-plans", planId],
  ] as const) {
    r = await req("GET", `/api/admin/${resource}`, { cookie: staffCookie, origin: null });
    assert.equal(r.status, 200, `staff list ${resource}`);
    assert.ok(r.json.items.some((item: { id: string }) => item.id === id));
    r = await req("GET", `/api/admin/${resource}/${id}`, { cookie: staffCookie, origin: null });
    assert.equal(r.status, 200, `staff detail ${resource}`);
    assert.equal(r.json.item.id, id);
    r = await req("GET", `/api/admin/${resource}`, { cookie: guestCookie, origin: null });
    assert.equal(r.status, 403, `guest list ${resource}`);
    r = await req("PATCH", `/api/admin/${resource}/${id}`, {
      cookie: staffCookie,
      body: {},
    });
    assert.equal(r.status, 403, `staff patch ${resource}`);
    r = await req("DELETE", `/api/admin/${resource}/${id}`, { cookie: staffCookie });
    assert.equal(r.status, 403, `staff delete ${resource}`);
  }
  r = await req("POST", "/api/admin/physical-rooms", {
    cookie: staffCookie,
    body: { categoryId, label: "102" },
  });
  assert.equal(r.status, 403, "staff create room");
  r = await req("POST", "/api/admin/rate-plans", {
    cookie: staffCookie,
    body: { categoryId, name: { en: "Nope" }, nightlyRateMinor: 1 },
  });
  assert.equal(r.status, 403, "staff create rate plan");

  r = await req("PATCH", `/api/admin/room-categories/${categoryId}`, {
    cookie: adminCookie,
    body: { beds: "1 king" },
  });
  assert.equal(r.status, 200);
  assert.equal(r.json.item.beds, "1 king");
  assert.equal(r.json.item.max_occupancy, 3, "patch keeps other fields");

  // Content/FAQ lifecycle + public projection.
  r = await req("POST", "/api/admin/site-content", {
    cookie: adminCookie,
    body: { key: "hero", title: { en: "Welcome" }, status: "draft" },
  });
  assert.equal(r.status, 201);
  const contentId = r.json.item.id;
  r = await req("GET", "/api/public/site", { origin: null });
  assert.equal(r.json.content.length, 0, "draft hidden");
  r = await req("PATCH", `/api/admin/site-content/${contentId}`, {
    cookie: adminCookie,
    body: { status: "published" },
  });
  assert.equal(r.status, 200);
  r = await req("GET", "/api/public/site", { origin: null });
  assert.deepEqual(
    r.json.content.map((c: { key: string }) => c.key),
    ["hero"],
  );
  r = await req("POST", "/api/admin/site-content", {
    cookie: adminCookie,
    body: { key: "hero", status: "draft" },
  });
  assert.equal(r.status, 409, "duplicate key");

  r = await req("POST", "/api/admin/faqs", {
    cookie: adminCookie,
    body: { question: { en: "Pets?" }, answer: { en: "Ask us" }, status: "published" },
  });
  assert.equal(r.status, 201);
  const faqId = r.json.item.id;
  r = await req("DELETE", `/api/admin/faqs/${faqId}`, { cookie: adminCookie });
  assert.equal(r.status, 204);
  r = await req("GET", `/api/admin/faqs/${faqId}`, { cookie: adminCookie, origin: null });
  assert.equal(r.status, 404);

  // Settings: admin only, singleton patch.
  r = await req("PATCH", "/api/admin/booking-settings", {
    cookie: staffCookie,
    body: { holdMinutes: 45 },
  });
  assert.equal(r.status, 403);
  r = await req("PATCH", "/api/admin/booking-settings", {
    cookie: adminCookie,
    body: { holdMinutes: 45, checkInTime: "15:00" },
  });
  assert.equal(r.status, 200, r.body);
  assert.equal(r.json.item.hold_minutes, 45);
  r = await req("PATCH", "/api/admin/site-settings", {
    cookie: adminCookie,
    body: { contactMapUrl: "http://insecure.example" },
  });
  assert.equal(r.status, 400);
  // Display rates were removed: operational money is USD only.
  r = await req("PATCH", "/api/admin/site-settings", {
    cookie: adminCookie,
    body: { depositPercent: 25 },
  });
  assert.equal(r.status, 200, r.body);
  assert.equal("display_rates" in r.json.item, false);
  assert.equal(Number(r.json.item.deposit_percent), 25);
  r = await req("PATCH", "/api/admin/site-settings", {
    cookie: adminCookie,
    body: { displayRates: { USD: 1 } },
  });
  assert.equal(r.status, 400, r.body);
  r = await req("PATCH", "/api/admin/notification-settings", {
    cookie: adminCookie,
    body: { staffAlertEmail: "desk@platform.test" },
  });
  assert.equal(r.status, 200);

  // Inventory blocks are a staff surface; overlaps conflict.
  r = await req("POST", "/api/admin/inventory-blocks", {
    cookie: staffCookie,
    body: { roomId, startDate: "2027-02-01", endDate: "2027-02-05", reason: "maintenance" },
  });
  assert.equal(r.status, 201, r.body);
  r = await req("POST", "/api/admin/inventory-blocks", {
    cookie: staffCookie,
    body: { roomId, startDate: "2027-02-04", endDate: "2027-02-08" },
  });
  assert.equal(r.status, 409);
  assert.equal(r.json.error, "inventory_block_overlap");

  // Discount window: percent needs exact inclusive dates; 0 clears them.
  r = await req("PATCH", `/api/admin/room-categories/${categoryId}`, {
    cookie: adminCookie,
    body: { discountPercent: 20 },
  });
  assert.equal(r.status, 400, r.body);
  r = await req("PATCH", `/api/admin/room-categories/${categoryId}`, {
    cookie: adminCookie,
    body: {
      discountPercent: 20,
      discountStartDate: "2027-02-10",
      discountEndDate: "2027-02-01",
    },
  });
  assert.equal(r.status, 400, r.body);
  r = await req("PATCH", `/api/admin/room-categories/${categoryId}`, {
    cookie: adminCookie,
    body: {
      discountPercent: 20,
      discountStartDate: "2027-02-01",
      discountEndDate: "2027-02-10",
    },
  });
  assert.equal(r.status, 200, r.body);
  assert.equal(Number(r.json.item.discount_percent), 20);
  r = await req("GET", "/api/public/rooms", { origin: null });
  const publicCategory = r.json.categories.find((c: { id: string }) => c.id === categoryId);
  assert.equal(Number(publicCategory.discount_percent), 20);
  assert.equal(String(publicCategory.discount_start_date).slice(0, 10), "2027-02-01");
  r = await req("PATCH", `/api/admin/room-categories/${categoryId}`, {
    cookie: adminCookie,
    body: { discountPercent: 0 },
  });
  assert.equal(r.status, 200, r.body);
  assert.equal(r.json.item.discount_start_date, null);
  assert.equal(r.json.item.discount_end_date, null);

  // Scoped closures: category/all overlap a room closure covering the same
  // room, and a closure needs its exact target.
  r = await req("POST", "/api/admin/inventory-blocks", {
    cookie: staffCookie,
    body: {
      scope: "category",
      categoryId,
      startDate: "2027-02-03",
      endDate: "2027-02-06",
      reason: "closed",
    },
  });
  assert.equal(r.status, 409, r.body);
  assert.equal(r.json.error, "inventory_block_overlap");
  r = await req("POST", "/api/admin/inventory-blocks", {
    cookie: staffCookie,
    body: { scope: "category", startDate: "2027-03-01", endDate: "2027-03-03" },
  });
  assert.equal(r.status, 400, r.body);
  r = await req("POST", "/api/admin/inventory-blocks", {
    cookie: staffCookie,
    body: {
      scope: "category",
      categoryId: "missing-category",
      startDate: "2027-03-01",
      endDate: "2027-03-03",
    },
  });
  assert.equal(r.status, 409, r.body);
  assert.equal(r.json.error, "closure_category_not_found");
  r = await req("POST", "/api/admin/inventory-blocks", {
    cookie: staffCookie,
    body: {
      scope: "category",
      categoryId,
      startDate: "2027-03-01",
      endDate: "2027-03-03",
      reason: "category closed",
    },
  });
  assert.equal(r.status, 201, r.body);
  const categoryBlockId = r.json.item.id;
  assert.equal(r.json.item.room_id, null);
  r = await req("POST", "/api/admin/inventory-blocks", {
    cookie: staffCookie,
    body: { scope: "all", startDate: "2027-03-02", endDate: "2027-03-04", reason: "all closed" },
  });
  assert.equal(r.status, 409, r.body);
  r = await req("DELETE", `/api/admin/inventory-blocks/${categoryBlockId}`, {
    cookie: staffCookie,
  });
  assert.equal(r.status, 204);
  r = await req("POST", "/api/admin/inventory-blocks", {
    cookie: staffCookie,
    body: { scope: "all", startDate: "2027-03-01", endDate: "2027-03-03", reason: "all closed" },
  });
  assert.equal(r.status, 201, r.body);
  const allBlockId = r.json.item.id;
  r = await req("DELETE", `/api/admin/inventory-blocks/${allBlockId}`, { cookie: staffCookie });
  assert.equal(r.status, 204);

  // Physical room delete works; category delete works once its rooms are gone.
  r = await req("POST", "/api/admin/room-categories", {
    cookie: adminCookie,
    body: { name: { en: "Single" }, maxOccupancy: 1 },
  });
  assert.equal(r.status, 201, r.body);
  const deleteCategoryId = r.json.item.id;
  r = await req("POST", "/api/admin/physical-rooms", {
    cookie: adminCookie,
    body: { categoryId: deleteCategoryId, label: "999" },
  });
  assert.equal(r.status, 201, r.body);
  const deleteRoomId = r.json.item.id;
  r = await req("DELETE", `/api/admin/room-categories/${deleteCategoryId}`, {
    cookie: adminCookie,
  });
  assert.equal(r.status, 409);
  assert.equal(r.json.error, "category_has_rooms");
  r = await req("DELETE", `/api/admin/physical-rooms/${deleteRoomId}`, { cookie: adminCookie });
  assert.equal(r.status, 204, r.body);
  r = await req("DELETE", `/api/admin/room-categories/${deleteCategoryId}`, {
    cookie: adminCookie,
  });
  assert.equal(r.status, 204, r.body);

  // Empty archived categories can be deleted from the archive. With
  // historical references the row is soft-deleted (hidden everywhere,
  // history preserved); with no references it is hard-deleted. A category
  // that still has physical rooms is always refused.
  await built.pool.query(
    `INSERT INTO room_categories (id, name, max_occupancy, active, archived)
     VALUES ('cat-archive-history', '{"en":"magy"}', 2, false, true),
            ('cat-archive-empty', '{"en":"empty-legacy"}', 2, false, true),
            ('cat-archive-rooms', '{"en":"rooms-legacy"}', 2, false, true)`,
  );
  await built.pool.query(
    `INSERT INTO rate_plans (id, category_id, name, nightly_rate_minor, active, archived)
     VALUES ('plan-archive-history', 'cat-archive-history', '{"en":"Old"}', 10000, false, true)`,
  );
  await built.pool.query(
    `INSERT INTO reservations (id, reference, category_id, rate_plan_id,
       check_in, check_out, nights, rooms, adults, guest_name, guest_email,
       price, rate_plan_snapshot)
     VALUES ('res-archive-history', 'SP-ARCH01', 'cat-archive-history',
       'plan-archive-history', '2026-01-01', '2026-01-02', 1, 1, 2,
       'Guest', 'archive@platform.test', '{"totalMinor":10000}', '{}')`,
  );
  await built.pool.query(
    `INSERT INTO inventory_blocks (id, scope, category_id, start_date, end_date, reason)
     VALUES ('block-archive-history', 'category', 'cat-archive-history',
       '2026-02-01', '2026-02-02', 'old closure')`,
  );
  await built.pool.query(
    `INSERT INTO physical_rooms (id, category_id, label, active)
     VALUES ('room-archive-rooms', 'cat-archive-rooms', 'legacy-1', false)`,
  );
  r = await req("DELETE", "/api/admin/room-categories/cat-archive-rooms", {
    cookie: adminCookie,
  });
  assert.equal(r.status, 409, r.body);
  assert.equal(r.json.error, "category_has_rooms");
  r = await req("DELETE", "/api/admin/room-categories/cat-archive-history", {
    cookie: staffCookie,
  });
  assert.equal(r.status, 403, r.body);
  r = await req("DELETE", "/api/admin/room-categories/cat-archive-history", {
    cookie: adminCookie,
  });
  assert.equal(r.status, 204, r.body);
  const softDeleted = await built.pool.query(
    `SELECT deleted_at, deleted_by FROM room_categories WHERE id = 'cat-archive-history'`,
  );
  assert.ok(softDeleted.rows[0].deleted_at);
  assert.equal(softDeleted.rows[0].deleted_by, adminId);
  const preserved = await built.pool.query(
    `SELECT
       (SELECT count(*)::int FROM reservations WHERE category_id = 'cat-archive-history') AS reservations,
       (SELECT count(*)::int FROM rate_plans WHERE category_id = 'cat-archive-history') AS plans,
       (SELECT count(*)::int FROM inventory_blocks WHERE category_id = 'cat-archive-history') AS closures`,
  );
  assert.deepEqual(preserved.rows[0], { reservations: 1, plans: 1, closures: 1 });
  r = await req("GET", "/api/admin/room-categories/cat-archive-history", {
    cookie: adminCookie,
    origin: null,
  });
  assert.equal(r.status, 404, r.body);
  r = await req("PATCH", "/api/admin/room-categories/cat-archive-history", {
    cookie: adminCookie,
    body: { archived: false, active: true },
  });
  assert.equal(r.status, 404, r.body);
  r = await req("GET", "/api/admin/room-categories?limit=100", {
    cookie: adminCookie,
    origin: null,
  });
  assert.equal(r.status, 200, r.body);
  assert.ok(!r.json.items.some((item: { id: string }) => item.id === "cat-archive-history"));
  const softAudit = await built.pool.query(
    `SELECT detail FROM audit_events
      WHERE action = 'room_category.deleted' AND subject_id = 'cat-archive-history'
      ORDER BY id DESC LIMIT 1`,
  );
  assert.equal(softAudit.rows[0].detail.mode, "soft");
  assert.deepEqual(softAudit.rows[0].detail.references, {
    reservations: 1,
    holds: 0,
    ratePlans: 1,
    closures: 1,
  });
  r = await req("DELETE", "/api/admin/room-categories/cat-archive-empty", {
    cookie: adminCookie,
  });
  assert.equal(r.status, 204, r.body);
  const hardDeleted = await built.pool.query(
    `SELECT 1 FROM room_categories WHERE id = 'cat-archive-empty'`,
  );
  assert.equal(hardDeleted.rowCount, 0);
  const hardAudit = await built.pool.query(
    `SELECT detail FROM audit_events
      WHERE action = 'room_category.deleted' AND subject_id = 'cat-archive-empty'
      ORDER BY id DESC LIMIT 1`,
  );
  assert.equal(hardAudit.rows[0].detail.mode, "hard");

  // A room with an active booking cannot be deleted.
  await built.pool.query(
    `INSERT INTO reservations (id, reference, category_id, rate_plan_id, room_id,
       check_in, check_out, nights, rooms, adults, guest_name, guest_email,
       price, rate_plan_snapshot)
     VALUES ('res-delete-guard', 'SP-DEL001', $1, $2, $3, '2027-05-01', '2027-05-03', 2, 1, 2,
       'Guest', 'guard@platform.test', '{"totalMinor":200000}', '{}')`,
    [categoryId, planId, roomId],
  );
  r = await req("DELETE", `/api/admin/physical-rooms/${roomId}`, { cookie: adminCookie });
  assert.equal(r.status, 409, r.body);
  assert.equal(r.json.error, "room_has_active_bookings");
  await built.pool.query(`DELETE FROM reservations WHERE id = 'res-delete-guard'`);

  // Dashboard/users/invitations/audit reads.
  r = await req("GET", "/api/admin/dashboard", { cookie: staffCookie, origin: null });
  assert.equal(r.status, 200);
  assert.equal(r.json.adminCounts, undefined);
  // Counts are for the Africa/Cairo hotel business date, never the DB
  // session zone (UTC showed yesterday between midnight and 02:00 Cairo).
  assert.equal(
    r.json.businessDate,
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "Africa/Cairo",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date()),
  );
  r = await req("GET", "/api/admin/dashboard", { cookie: adminCookie, origin: null });
  assert.ok(r.json.adminCounts.active_categories >= 1);
  r = await req("GET", "/api/admin/users", { cookie: staffCookie, origin: null });
  assert.equal(r.status, 403);
  r = await req("GET", "/api/admin/users", { cookie: adminCookie, origin: null });
  assert.ok(
    r.json.items.some(
      (u: { id: string; roles: string[] }) => u.id === adminId && u.roles.includes("admin"),
    ),
  );
  r = await req("GET", "/api/admin/audit-events", { cookie: adminCookie, origin: null });
  assert.ok(r.json.items.some((e: { action: string }) => e.action === "room_category.created"));
});

test("payments: recording, refund ceiling, no delete", async () => {
  await built.pool.query(
    `INSERT INTO reservations (id, reference, category_id, rate_plan_id, room_id,
       check_in, check_out, nights, rooms, adults, guest_name, guest_email,
       price, rate_plan_snapshot)
     VALUES ('res-pay', 'SP-PAY001', $1, $2, $3, '2027-03-01', '2027-03-03', 2, 1, 2,
       'Guest', 'guest@platform.test', '{"totalMinor":200000}', '{}')`,
    [categoryId, planId, roomId],
  );
  let r = await req("POST", "/api/admin/payments", {
    cookie: staffCookie,
    body: {
      reservationId: "res-pay",
      kind: "payment",
      amountMinor: 200000,
      currency: "USD",
      baseAmountMinor: 200000,
      exchangeRate: 1,
    },
  });
  assert.equal(r.status, 403, "payment writes are admin-only");
  r = await req("POST", "/api/admin/payments", {
    cookie: adminCookie,
    body: {
      reservationId: "res-pay",
      kind: "payment",
      amountMinor: 200000,
      currency: "USD",
      baseAmountMinor: 200000,
      exchangeRate: 1,
    },
  });
  assert.equal(r.status, 201, r.body);
  const paymentId = r.json.item.id;
  assert.equal(r.json.item.recorded_by, adminId);

  r = await req("POST", "/api/admin/payments", {
    cookie: adminCookie,
    body: {
      reservationId: "res-pay",
      kind: "refund",
      amountMinor: 200001,
      currency: "USD",
      baseAmountMinor: 200001,
      exchangeRate: 1,
      originalPaymentId: paymentId,
    },
  });
  assert.equal(r.status, 409);
  assert.equal(r.json.error, "refund_exceeds_payment");

  r = await req("POST", "/api/admin/payments", {
    cookie: adminCookie,
    body: {
      reservationId: "res-pay",
      kind: "refund",
      amountMinor: 50000,
      currency: "USD",
      baseAmountMinor: 50000,
      exchangeRate: 1,
      originalPaymentId: paymentId,
    },
  });
  assert.equal(r.status, 201, r.body);
  assert.equal(r.json.item.status, "refund_completed");

  r = await req("GET", "/api/admin/payments?reservationId=res-pay", {
    cookie: adminCookie,
    origin: null,
  });
  assert.equal(r.json.items.length, 2);

  // Staff read payments (list + detail) but cannot record or mutate them.
  r = await req("GET", "/api/admin/payments?reservationId=res-pay", {
    cookie: staffCookie,
    origin: null,
  });
  assert.equal(r.status, 200, "staff list payments");
  assert.equal(r.json.items.length, 2);
  r = await req("GET", `/api/admin/payments/${paymentId}`, {
    cookie: staffCookie,
    origin: null,
  });
  assert.equal(r.status, 200, "staff payment detail");
  assert.equal(r.json.item.id, paymentId);
  r = await req("GET", "/api/admin/payments", { cookie: guestCookie, origin: null });
  assert.equal(r.status, 403, "guest list payments");
  r = await req("PATCH", `/api/admin/payments/${paymentId}`, {
    cookie: staffCookie,
    body: { status: "failed" },
  });
  assert.equal(r.status, 403, "staff patch payment");
  r = await req("DELETE", `/api/admin/payments/${paymentId}`, { cookie: adminCookie });
  assert.equal(r.status, 404, "financial records have no delete route");

  // Staff reservation detail/patch.
  r = await req("PATCH", "/api/admin/reservations/res-pay", {
    cookie: staffCookie,
    body: { notes: "late arrival", assignedTo: staffId },
  });
  assert.equal(r.status, 200, r.body);
  assert.equal(r.json.item.assigned_to, staffId);
});

test("deposits: staff collect the deposit and remaining balance until paid in full", async () => {
  await built.pool.query(
    `INSERT INTO reservations (id, reference, category_id, rate_plan_id, room_id,
       check_in, check_out, nights, rooms, adults, guest_name, guest_email,
       status, price, rate_plan_snapshot)
     VALUES ('res-deposit-balance', 'SP-DEP001', $1, $2, $3, '2027-03-10', '2027-03-12', 2, 1, 2,
       'Guest', 'deposit@platform.test', 'confirmed',
       '{"totalMinor":10000,"depositMinor":2500,"balanceMinor":7500}',
       '{"payment":"deposit","depositPercent":25}')`,
    [categoryId, planId, roomId],
  );
  let r = await req("POST", "/api/admin/reservations/res-deposit-balance/collect-balance", {
    cookie: staffCookie,
    body: { amountMinor: 2500, method: "cash", idempotencyKey: "collect-deposit" },
  });
  assert.equal(r.status, 201, r.body);
  assert.equal(r.json.remainingMinor, 7500);
  assert.equal(r.json.paidInFull, false);
  assert.equal(r.json.item.recorded_by, staffId);
  const legacyStatus = await built.pool.query(
    `SELECT status FROM reservations WHERE id = 'res-deposit-balance'`,
  );
  assert.equal(
    legacyStatus.rows[0].status,
    "confirmed",
    "existing confirmed balance is reported/collected, not auto-rewritten",
  );

  r = await req("POST", "/api/admin/reservations/res-deposit-balance/collect-balance", {
    cookie: guestCookie,
    body: { amountMinor: 7500, method: "cash", idempotencyKey: "collect-guest" },
  });
  assert.equal(r.status, 403, "guests cannot collect balances");
  r = await req("POST", "/api/admin/reservations/res-deposit-balance/collect-balance", {
    cookie: staffCookie,
    body: { amountMinor: 7501, method: "cash", idempotencyKey: "collect-overpay" },
  });
  assert.equal(r.status, 409, "staff cannot collect more than the remaining balance");

  r = await req("POST", "/api/admin/reservations/res-deposit-balance/collect-balance", {
    cookie: staffCookie,
    body: {
      amountMinor: 5000,
      method: "cash",
      note: "At check-in",
      idempotencyKey: "collect-partial",
    },
  });
  assert.equal(r.status, 201, r.body);
  assert.equal(r.json.remainingMinor, 2500);
  assert.equal(r.json.paidInFull, false);
  assert.equal(r.json.item.recorded_by, staffId);

  r = await req("POST", "/api/admin/reservations/res-deposit-balance/collect-balance", {
    cookie: staffCookie,
    body: {
      amountMinor: 5000,
      method: "cash",
      note: "At check-in",
      idempotencyKey: "collect-partial",
    },
  });
  assert.equal(r.status, 200, "exact retry replays instead of double-collecting");
  assert.equal(r.json.replay, true);
  assert.equal(r.json.remainingMinor, 2500);

  r = await req("POST", "/api/admin/reservations/res-deposit-balance/collect-balance", {
    cookie: staffCookie,
    body: { amountMinor: 2500, method: "card_terminal", idempotencyKey: "collect-final" },
  });
  assert.equal(r.status, 201, r.body);
  assert.equal(r.json.remainingMinor, 0);
  assert.equal(r.json.paidInFull, true);

  r = await req("POST", "/api/admin/reservations/res-deposit-balance/collect-balance", {
    cookie: staffCookie,
    body: { amountMinor: 1, method: "cash", idempotencyKey: "collect-after-full" },
  });
  assert.equal(r.status, 409, "paid-in-full guests leave the collectable balance list");
});

test("payment ledger invariants, status gates, uuid/boolean filters, partial patch", async () => {
  const insertReservation = async (id: string, status: string, price: string, snapshot: string) => {
    await built.pool.query(
      `INSERT INTO reservations (id, reference, category_id, rate_plan_id,
         check_in, check_out, nights, rooms, adults, guest_name, guest_email,
         status, price, rate_plan_snapshot)
       VALUES ($1, $2, $3, $4, '2027-05-01', '2027-05-03', 2, 1, 2,
         'Guest', 'guest@platform.test', $5, $6, $7)`,
      [
        id,
        `SP-${id.replace("res-", "").toUpperCase().padEnd(6, "0").slice(0, 6)}`,
        categoryId,
        planId,
        status,
        price,
        snapshot,
      ],
    );
  };
  const pay = (body: Record<string, unknown>) =>
    req("POST", "/api/admin/payments", { cookie: adminCookie, body });

  await insertReservation(
    "res-ledger",
    "pending",
    '{"totalMinor":200000,"depositMinor":50000}',
    '{"payment":"deposit"}',
  );
  // Deposit plan cannot be confirmed before the deposit is settled.
  let r = await req("PATCH", "/api/admin/reservations/res-ledger/status", {
    cookie: staffCookie,
    body: { status: "confirmed" },
  });
  assert.equal(r.status, 409, r.body);
  assert.equal(r.json.error, "payment_required_before_confirmation");
  // Over-total and conversion-inconsistent records are refused.
  r = await pay({
    reservationId: "res-ledger",
    kind: "payment",
    amountMinor: 200001,
    currency: "USD",
    baseAmountMinor: 200001,
    exchangeRate: 1,
  });
  assert.equal(r.status, 409);
  assert.equal(r.json.error, "payment_amount_exceeds_total");
  r = await pay({
    reservationId: "res-ledger",
    kind: "payment",
    amountMinor: 200000,
    currency: "USD",
    baseAmountMinor: 100000,
    exchangeRate: 1,
  });
  assert.equal(r.status, 400);
  assert.equal(r.json.error, "invalid_payment_conversion");
  r = await pay({
    reservationId: "res-ledger",
    kind: "payment",
    amountMinor: 1000,
    currency: "USD",
    baseAmountMinor: 1000,
    exchangeRate: 0.02,
  });
  assert.equal(r.status, 400);
  assert.equal(r.json.error, "invalid_payment_conversion");
  r = await pay({
    reservationId: "res-ledger",
    kind: "payment",
    amountMinor: 50000,
    currency: "EGP",
    baseAmountMinor: 50000,
    exchangeRate: 1,
  });
  assert.equal(r.status, 400, r.body);
  // Exact USD deposit is recorded and confirmation opens with the
  // remainder due at the property.
  r = await pay({
    reservationId: "res-ledger",
    kind: "payment",
    amountMinor: 50000,
    currency: "USD",
    baseAmountMinor: 50000,
    exchangeRate: 1,
  });
  assert.equal(r.status, 201, r.body);
  const usdPaymentId = r.json.item.id;
  r = await req("PATCH", "/api/admin/reservations/res-ledger/status", {
    cookie: staffCookie,
    body: { status: "confirmed" },
  });
  assert.equal(r.status, 200, r.body);

  // Pending money does not count toward the deposit target.
  await insertReservation(
    "res-pending-deposit",
    "pending",
    '{"totalMinor":200000,"depositMinor":50000}',
    '{"payment":"deposit"}',
  );
  r = await pay({
    reservationId: "res-pending-deposit",
    kind: "payment",
    amountMinor: 40000,
    currency: "USD",
    baseAmountMinor: 40000,
    exchangeRate: 1,
  });
  assert.equal(r.status, 201, r.body);
  r = await pay({
    reservationId: "res-pending-deposit",
    kind: "payment",
    amountMinor: 10000,
    currency: "USD",
    baseAmountMinor: 10000,
    exchangeRate: 1,
    status: "pending",
  });
  assert.equal(r.status, 201, r.body);
  const pendingDepositId = r.json.item.id;
  r = await req("PATCH", "/api/admin/reservations/res-pending-deposit/status", {
    cookie: staffCookie,
    body: { status: "confirmed" },
  });
  assert.equal(r.status, 409, "pending money is not settled");
  assert.equal(r.json.error, "payment_required_before_confirmation");
  r = await req("PATCH", `/api/admin/payments/${pendingDepositId}`, {
    cookie: adminCookie,
    body: { status: "succeeded" },
  });
  assert.equal(r.status, 200, r.body);
  r = await req("PATCH", "/api/admin/reservations/res-pending-deposit/status", {
    cookie: staffCookie,
    body: { status: "confirmed" },
  });
  assert.equal(r.status, 200, r.body);

  // externalReference is an idempotency key for duplicate retries.
  const cashBody = {
    reservationId: "res-ledger",
    kind: "payment",
    amountMinor: 10000,
    currency: "USD",
    baseAmountMinor: 10000,
    exchangeRate: 1,
    externalReference: "CASH-LEDGER-1",
  };
  r = await pay(cashBody);
  assert.equal(r.status, 201, r.body);
  const cashId = r.json.item.id;
  r = await pay(cashBody);
  assert.equal(r.status, 200, r.body);
  assert.equal(r.json.replay, true);
  assert.equal(r.json.item.id, cashId);
  r = await pay({ ...cashBody, amountMinor: 10001, baseAmountMinor: 10001 });
  assert.equal(r.status, 409);
  assert.equal(r.json.error, "external_reference_conflict");
  r = await pay({ ...cashBody, externalReference: "TAB:FORGED" });
  assert.equal(r.status, 400);
  assert.equal(r.json.error, "external_reference_reserved");

  // Pending payments reserve headroom; PATCH cannot settle past the total
  // or downgrade settled money back to pending.
  r = await pay({
    reservationId: "res-ledger",
    kind: "payment",
    amountMinor: 150000,
    currency: "USD",
    baseAmountMinor: 150000,
    exchangeRate: 1,
    status: "pending",
  });
  assert.equal(r.status, 409);
  assert.equal(r.json.error, "payment_amount_exceeds_total");
  r = await pay({
    reservationId: "res-ledger",
    kind: "payment",
    amountMinor: 140000,
    currency: "USD",
    baseAmountMinor: 140000,
    exchangeRate: 1,
    status: "pending",
  });
  assert.equal(r.status, 201, r.body);
  const pendingId = r.json.item.id;
  r = await req("PATCH", "/api/admin/reservations/res-ledger/status", {
    cookie: adminCookie,
    body: { status: "confirmed" },
  });
  assert.equal(r.status, 200, "already confirmed after settled deposit; replay is a no-op");
  assert.equal(r.json.replay, true);
  r = await req("PATCH", `/api/admin/payments/${pendingId}`, {
    cookie: adminCookie,
    body: { status: "succeeded" },
  });
  assert.equal(r.status, 200, r.body);
  r = await req("PATCH", "/api/admin/reservations/res-ledger/status", {
    cookie: adminCookie,
    body: { status: "confirmed" },
  });
  assert.equal(r.status, 200, r.body);
  r = await req("PATCH", `/api/admin/payments/${pendingId}`, {
    cookie: adminCookie,
    body: { status: "pending" },
  });
  assert.equal(r.status, 409);
  assert.equal(r.json.error, "invalid_payment_transition");
  r = await pay({
    reservationId: "res-ledger",
    kind: "payment",
    amountMinor: 1,
    currency: "USD",
    baseAmountMinor: 1,
    exchangeRate: 1,
  });
  assert.equal(r.status, 409, "fully settled reservation takes no more money");

  // Refund ceilings bind to the exact USD amount of the original payment.
  r = await pay({
    reservationId: "res-ledger",
    kind: "refund",
    amountMinor: 50001,
    currency: "USD",
    baseAmountMinor: 50001,
    exchangeRate: 1,
    originalPaymentId: usdPaymentId,
  });
  assert.equal(r.status, 409, r.body);
  assert.equal(r.json.error, "refund_exceeds_payment");
  r = await pay({
    reservationId: "res-ledger",
    kind: "refund",
    amountMinor: 25000,
    currency: "USD",
    baseAmountMinor: 25000,
    exchangeRate: 1,
    originalPaymentId: usdPaymentId,
  });
  assert.equal(r.status, 201, r.body);
  // A payment with refunds cannot be erased by patching it to failed.
  r = await req("PATCH", `/api/admin/payments/${usdPaymentId}`, {
    cookie: adminCookie,
    body: { status: "failed" },
  });
  assert.equal(r.status, 409);
  assert.equal(r.json.error, "payment_has_refunds");

  // New money is refused on cancelled/expired stays, but a refund of money
  // taken before cancellation still goes through within its ceiling.
  await insertReservation(
    "res-cancelled",
    "cancelled",
    '{"totalMinor":100000}',
    '{"payment":"pay_at_property"}',
  );
  r = await pay({
    reservationId: "res-cancelled",
    kind: "payment",
    amountMinor: 50000,
    currency: "USD",
    baseAmountMinor: 50000,
    exchangeRate: 1,
  });
  assert.equal(r.status, 409);
  assert.equal(r.json.error, "reservation_not_payable");
  const seeded = await built.pool.query<{ id: string }>(
    `INSERT INTO payments (reservation_id, kind, amount_minor, currency, status,
                           base_amount_minor, exchange_rate)
     VALUES ('res-cancelled', 'payment', 50000, 'USD', 'succeeded', 50000, 1)
     RETURNING id`,
  );
  r = await pay({
    reservationId: "res-cancelled",
    kind: "refund",
    amountMinor: 50000,
    currency: "USD",
    baseAmountMinor: 50000,
    exchangeRate: 1,
    originalPaymentId: seeded.rows[0]?.id,
  });
  assert.equal(r.status, 201, r.body);
  await insertReservation(
    "res-expired",
    "expired",
    '{"totalMinor":100000}',
    '{"payment":"pay_at_property"}',
  );
  r = await pay({
    reservationId: "res-expired",
    kind: "payment",
    amountMinor: 1000,
    currency: "USD",
    baseAmountMinor: 1000,
    exchangeRate: 1,
  });
  assert.equal(r.status, 409);
  assert.equal(r.json.error, "reservation_not_payable");

  // refund_pending/refunded require a real refund ledger.
  await insertReservation(
    "res-refund",
    "confirmed",
    '{"totalMinor":100000}',
    '{"payment":"pay_at_property"}',
  );
  r = await req("PATCH", "/api/admin/reservations/res-refund/status", {
    cookie: staffCookie,
    body: { status: "refund_pending" },
  });
  assert.equal(r.status, 409);
  assert.equal(r.json.error, "refund_ledger_required");
  r = await pay({
    reservationId: "res-refund",
    kind: "payment",
    amountMinor: 100000,
    currency: "USD",
    baseAmountMinor: 100000,
    exchangeRate: 1,
  });
  assert.equal(r.status, 201, r.body);
  const refundOriginalId = r.json.item.id;
  r = await req("PATCH", "/api/admin/reservations/res-refund/status", {
    cookie: staffCookie,
    body: { status: "refund_pending" },
  });
  assert.equal(r.status, 200, r.body);
  r = await req("PATCH", "/api/admin/reservations/res-refund/status", {
    cookie: staffCookie,
    body: { status: "refunded" },
  });
  assert.equal(r.status, 409);
  assert.equal(r.json.error, "refund_not_completed");
  r = await pay({
    reservationId: "res-refund",
    kind: "refund",
    amountMinor: 40000,
    currency: "USD",
    baseAmountMinor: 40000,
    exchangeRate: 1,
    status: "refund_pending",
    originalPaymentId: refundOriginalId,
  });
  assert.equal(r.status, 201, r.body);
  const refundId = r.json.item.id;
  r = await req("PATCH", "/api/admin/reservations/res-refund/status", {
    cookie: staffCookie,
    body: { status: "refunded" },
  });
  assert.equal(r.status, 409, "pending refund is not a completed refund");
  r = await req("PATCH", `/api/admin/payments/${refundId}`, {
    cookie: adminCookie,
    body: { status: "refund_completed" },
  });
  assert.equal(r.status, 200, r.body);
  r = await req("PATCH", `/api/admin/payments/${refundId}`, {
    cookie: adminCookie,
    body: { status: "refund_pending" },
  });
  assert.equal(r.status, 409);
  assert.equal(r.json.error, "invalid_payment_transition");
  r = await req("PATCH", "/api/admin/reservations/res-refund/status", {
    cookie: staffCookie,
    body: { status: "refunded" },
  });
  assert.equal(r.status, 200, r.body);

  // Malformed boolean filters and UUID params are 400, never 500.
  r = await req("GET", "/api/admin/rate-plans?active=yes", {
    cookie: adminCookie,
    origin: null,
  });
  assert.equal(r.status, 400);
  assert.equal(r.json.error, "invalid_filter");
  r = await req("GET", "/api/admin/rate-plans?active=true&active=false", {
    cookie: adminCookie,
    origin: null,
  });
  assert.equal(r.status, 400);
  r = await req("GET", "/api/admin/rate-plans?active=true", {
    cookie: adminCookie,
    origin: null,
  });
  assert.equal(r.status, 200);
  r = await req("GET", "/api/admin/gallery-items?visible=banana", {
    cookie: adminCookie,
    origin: null,
  });
  assert.equal(r.status, 400);
  r = await req("PATCH", "/api/admin/contact-messages/not-a-uuid/status", {
    cookie: staffCookie,
    body: { status: "read" },
  });
  assert.equal(r.status, 400);
  assert.equal(r.json.error, "invalid_id");
  r = await req("DELETE", "/api/admin/contact-messages/not-a-uuid", { cookie: staffCookie });
  assert.equal(r.status, 400);
  r = await req("POST", "/api/admin/invitations/not-a-uuid/revoke", {
    cookie: adminCookie,
    body: {},
  });
  assert.equal(r.status, 400);
  assert.equal(r.json.error, "invalid_id");

  // Partial PATCH: stored bigint/numeric/date values must not break the
  // merged validation when the client sends only one field.
  r = await req("PATCH", `/api/admin/rate-plans/${planId}`, {
    cookie: adminCookie,
    body: { active: false },
  });
  assert.equal(r.status, 200, r.body);
  assert.equal(r.json.item.active, false);
  r = await req("PATCH", `/api/admin/rate-plans/${planId}`, {
    cookie: adminCookie,
    body: { active: true },
  });
  assert.equal(r.status, 200, r.body);
  r = await req("POST", "/api/admin/inventory-blocks", {
    cookie: staffCookie,
    body: { roomId, startDate: "2027-04-01", endDate: "2027-04-03", reason: "hold" },
  });
  assert.equal(r.status, 201, r.body);
  const blockId = r.json.item.id;
  r = await req("PATCH", `/api/admin/inventory-blocks/${blockId}`, {
    cookie: staffCookie,
    body: { reason: "paint" },
  });
  assert.equal(r.status, 200, r.body);
  assert.equal(r.json.item.reason, "paint");
});

const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(64, 7),
]);

test("storage: admin upload, magic bytes, short signed URLs, references", async () => {
  assert.equal(sniffContentType(PNG), "image/png");
  assert.equal(sniffContentType(Buffer.from("not an image")), null);

  let res = await built.app.inject({
    method: "POST",
    url: "/api/admin/storage/objects?filename=room.png",
    headers: { origin: ORIGIN, cookie: staffCookie, "content-type": "image/png" },
    payload: PNG,
  });
  assert.equal(res.statusCode, 201, "staff can upload an avatar image");
  res = await built.app.inject({
    method: "POST",
    url: "/api/admin/storage/objects?filename=clip.mp4",
    headers: { origin: ORIGIN, cookie: staffCookie, "content-type": "video/mp4" },
    payload: Buffer.from("not a video"),
  });
  assert.equal(res.statusCode, 403, "staff cannot upload video or manage media");

  res = await built.app.inject({
    method: "POST",
    url: "/api/admin/storage/objects?filename=fake.png",
    headers: { origin: ORIGIN, cookie: adminCookie, "content-type": "image/png" },
    payload: Buffer.from("plain text pretending to be a png"),
  });
  assert.equal(res.statusCode, 415, "magic bytes must match declared type");

  res = await built.app.inject({
    method: "POST",
    url: "/api/admin/storage/objects?filename=../room.png",
    headers: { origin: ORIGIN, cookie: adminCookie, "content-type": "image/png" },
    payload: PNG,
  });
  assert.equal(res.statusCode, 201, res.body);
  const uploaded = res.json();
  const objectId = uploaded.object.id;
  assert.equal(uploaded.object.originalFilename, "room.png");
  assert.equal(uploaded.expiresInSeconds, 300);
  assert.match(uploaded.signedUrl, /^\/api\/storage\/objects\/.+\/download\?exp=\d+&sig=/);

  // Signed download works without a session; tampering and expiry do not.
  let r = await req("GET", uploaded.signedUrl, { origin: null });
  assert.equal(r.status, 200);
  assert.equal(r.headers["content-type"], "image/png");
  assert.ok(r.rawPayload.equals(PNG));
  r = await req("GET", uploaded.signedUrl.replace(/sig=.+$/, "sig=forged"), { origin: null });
  assert.equal(r.status, 403);
  r = await req("GET", `/api/storage/objects/${objectId}/download`, { origin: null });
  assert.equal(r.status, 403, "no signature, no download");
  const farFuture = Math.floor(Date.now() / 1000) + 86400;
  r = await req(
    "GET",
    `/api/storage/objects/${objectId}/download?exp=${farFuture}&sig=${uploaded.signedUrl.split("sig=")[1]}`,
    { origin: null },
  );
  assert.equal(r.status, 403, "over-long expiry rejected");

  // Signing is capped at 5 minutes.
  r = await req("POST", `/api/admin/storage/objects/${objectId}/sign`, {
    cookie: adminCookie,
    body: { expiresInSeconds: 3600 },
  });
  assert.equal(r.status, 400);
  r = await req("POST", `/api/admin/storage/objects/${objectId}/sign`, {
    cookie: staffCookie,
    body: { expiresInSeconds: 60 },
  });
  assert.equal(r.status, 403);

  // Gallery reference: public projection mints a fresh signed URL and the
  // object cannot be deleted while referenced.
  r = await req("POST", "/api/admin/gallery-items", {
    cookie: adminCookie,
    body: { storageObjectId: objectId, alt: "Room", visible: true },
  });
  assert.equal(r.status, 201, r.body);
  const galleryId = r.json.item.id;
  assert.equal(r.json.item.url, `storage://${objectId}`);
  r = await req("GET", "/api/public/site", { origin: null });
  const item = r.json.gallery.find((g: { id: string }) => g.id === galleryId);
  assert.match(item.url, /^\/api\/storage\/objects\/.+\/download\?exp=\d+&sig=/);
  const download = await req("GET", item.url, { origin: null });
  assert.equal(download.status, 200);

  r = await req("DELETE", `/api/admin/storage/objects/${objectId}`, { cookie: adminCookie });
  assert.equal(r.status, 409);
  assert.equal(r.json.error, "object_in_use");
  r = await req("DELETE", `/api/admin/gallery-items/${galleryId}`, { cookie: adminCookie });
  assert.equal(r.status, 204);
  r = await req("DELETE", `/api/admin/storage/objects/${objectId}`, { cookie: adminCookie });
  assert.equal(r.status, 204);
  r = await req("GET", uploaded.signedUrl, { origin: null });
  assert.equal(r.status, 404, "deleted object stays deleted");
});

test("gallery categories: CRUD, assignment, ordering, active, public projection", async () => {
  // Admin-only, like the rest of website content management.
  let r = await req("GET", "/api/admin/gallery-categories", {
    cookie: staffCookie,
    origin: null,
  });
  assert.equal(r.status, 403);
  r = await req("POST", "/api/admin/gallery-categories", {
    cookie: staffCookie,
    body: { name: { en: "Staff category" } },
  });
  assert.equal(r.status, 403);

  // Migration 0025 seeds the historical dashboard categories in order.
  r = await req("GET", "/api/admin/gallery-categories?limit=100", {
    cookie: adminCookie,
    origin: null,
  });
  assert.equal(r.status, 200, r.body);
  const seededSlugs = r.json.items.map((c: { slug: string }) => c.slug);
  assert.deepEqual(seededSlugs.slice(0, 7), [
    "hero",
    "experience",
    "about-story",
    "architecture",
    "rooms",
    "grounds",
    "surroundings",
  ]);
  const rooms = r.json.items.find((c: { slug: string }) => c.slug === "rooms");
  assert.equal(rooms.name.ar, "الغرف");

  // Create with a derived slug, localized name/description, ordering.
  r = await req("POST", "/api/admin/gallery-categories", {
    cookie: adminCookie,
    body: {
      name: { en: "Salt Lakes", ar: "البحيرات المالحة" },
      description: { en: "Salt lake photographs", ar: "صور البحيرات المالحة" },
      active: true,
      sortOrder: 5,
    },
  });
  assert.equal(r.status, 201, r.body);
  const categoryId = r.json.item.id;
  assert.equal(r.json.item.slug, "salt-lakes");

  // Duplicate slug and duplicate localized name are exact conflicts.
  r = await req("POST", "/api/admin/gallery-categories", {
    cookie: adminCookie,
    body: { slug: "salt-lakes", name: { en: "Other lakes" } },
  });
  assert.equal(r.status, 409);
  assert.equal(r.json.error, "duplicate_gallery_category_slug");
  r = await req("POST", "/api/admin/gallery-categories", {
    cookie: adminCookie,
    body: { slug: "brine-pools", name: { en: "Brine pools", ar: "البحيرات المالحة" } },
  });
  assert.equal(r.status, 409);
  assert.equal(r.json.error, "duplicate_gallery_category_name");

  // The slug is immutable; name, order and active are editable.
  r = await req("PATCH", `/api/admin/gallery-categories/${categoryId}`, {
    cookie: adminCookie,
    body: { slug: "renamed-lakes" },
  });
  assert.equal(r.status, 409);
  assert.equal(r.json.error, "gallery_category_slug_immutable");
  r = await req("PATCH", `/api/admin/gallery-categories/${categoryId}`, {
    cookie: adminCookie,
    body: { sortOrder: 15 },
  });
  assert.equal(r.status, 200, r.body);
  assert.equal(r.json.item.sort_order, 15);

  // Assign by id: the legacy slug mirror stays in sync.
  r = await req("POST", "/api/admin/gallery-items", {
    cookie: adminCookie,
    body: {
      url: "https://example.invalid/salt-lake.jpg",
      categoryId,
      caption: { en: "Salt lake" },
      visible: true,
      sortOrder: 1,
    },
  });
  assert.equal(r.status, 201, r.body);
  const itemId = r.json.item.id;
  assert.equal(r.json.item.category_id, categoryId);
  assert.equal(r.json.item.category, "salt-lakes");

  // Legacy slug-only writes resolve through the category table; unknown
  // slugs and ids are refused instead of inventing a group.
  r = await req("POST", "/api/admin/gallery-items", {
    cookie: adminCookie,
    body: { url: "https://example.invalid/grounds.jpg", category: "grounds", visible: true },
  });
  assert.equal(r.status, 201, r.body);
  const legacyItemId = r.json.item.id;
  assert.ok(r.json.item.category_id);
  r = await req("POST", "/api/admin/gallery-items", {
    cookie: adminCookie,
    body: { url: "https://example.invalid/x.jpg", category: "no-such-group" },
  });
  assert.equal(r.status, 409);
  assert.equal(r.json.error, "gallery_category_not_found");
  r = await req("POST", "/api/admin/gallery-items", {
    cookie: adminCookie,
    body: { url: "https://example.invalid/x.jpg", categoryId: "missing-category" },
  });
  assert.equal(r.status, 409);
  assert.equal(r.json.error, "gallery_category_not_found");

  // Public projection: active categories in dashboard order, items assigned.
  r = await req("GET", "/api/public/site", { origin: null });
  assert.equal(r.status, 200);
  const publicCategory = r.json.galleryCategories.find((c: { id: string }) => c.id === categoryId);
  assert.ok(publicCategory, "active category is public");
  assert.equal(publicCategory.name.ar, "البحيرات المالحة");
  const publicItem = r.json.gallery.find((g: { id: string }) => g.id === itemId);
  assert.equal(publicItem.category_id, categoryId);
  assert.equal(publicItem.category_slug, "salt-lakes");

  // Deactivating hides the category and its items publicly, not in admin.
  r = await req("PATCH", `/api/admin/gallery-categories/${categoryId}`, {
    cookie: adminCookie,
    body: { active: false },
  });
  assert.equal(r.status, 200, r.body);
  r = await req("GET", "/api/public/site", { origin: null });
  assert.ok(!r.json.galleryCategories.some((c: { id: string }) => c.id === categoryId));
  assert.ok(!r.json.gallery.some((g: { id: string }) => g.id === itemId));
  r = await req("GET", "/api/admin/gallery-categories?active=false", {
    cookie: adminCookie,
    origin: null,
  });
  assert.ok(r.json.items.some((c: { id: string }) => c.id === categoryId));

  // Deleting a category unassigns its items and clears the legacy slug.
  r = await req("DELETE", `/api/admin/gallery-categories/${categoryId}`, {
    cookie: adminCookie,
  });
  assert.equal(r.status, 204);
  r = await req("GET", `/api/admin/gallery-items/${itemId}`, {
    cookie: adminCookie,
    origin: null,
  });
  assert.equal(r.status, 200, r.body);
  assert.equal(r.json.item.category_id, null);
  assert.equal(r.json.item.category, "");

  // Uncategorized items remain public once visible.
  r = await req("GET", "/api/public/site", { origin: null });
  assert.ok(r.json.gallery.some((g: { id: string }) => g.id === itemId));

  await req("DELETE", `/api/admin/gallery-items/${itemId}`, { cookie: adminCookie });
  await req("DELETE", `/api/admin/gallery-items/${legacyItemId}`, { cookie: adminCookie });
});

async function readStream(
  url: string,
  headers: Record<string, string>,
  until: (text: string) => boolean,
  timeoutMs = 5000,
): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${baseUrl}${url}`, { headers, signal: controller.signal });
    assert.equal(res.status, 200, `${url} status`);
    assert.match(res.headers.get("content-type") ?? "", /text\/event-stream/);
    const reader = res.body!.getReader();
    const decoder = new TextDecoder();
    let text = "";
    while (!until(text)) {
      const { done, value } = await reader.read();
      if (done) break;
      text += decoder.decode(value, { stream: true });
    }
    controller.abort();
    return text;
  } finally {
    clearTimeout(timer);
  }
}

test("SSE: audience filtering, replay, occupancy without PII, revocation", async () => {
  const before = await built.pool.query<{ id: string }>(
    `SELECT COALESCE(max(id),0)::text AS id FROM domain_events`,
  );
  const cursor = before.rows[0]!.id;

  // Draft change must not reach the public stream; published must.
  let r = await req("POST", "/api/admin/site-content", {
    cookie: adminCookie,
    body: { key: "secret-draft", title: { en: "Draft" }, status: "draft" },
  });
  const draftId = r.json.item.id;
  r = await req("POST", "/api/admin/site-content", {
    cookie: adminCookie,
    body: { key: "live-note", title: { en: "Live" }, status: "published" },
  });
  const liveId = r.json.item.id;

  // Reservation change: staff event + subject-free public occupancy event.
  await built.pool.query(
    `INSERT INTO reservations (id, reference, category_id, rate_plan_id,
       check_in, check_out, nights, rooms, adults, guest_name, guest_email,
       price, rate_plan_snapshot)
     VALUES ('res-sse', 'SP-SSE001', $1, $2, '2027-04-01', '2027-04-02', 1, 1, 2,
       'Private Guest', 'private@platform.test', '{}', '{}')`,
    [categoryId, planId],
  );

  const publicText = await readStream(
    `/api/public/events?lastEventId=${cursor}`,
    { origin: ORIGIN },
    (text) => text.includes("occupancy.changed") && text.includes(liveId),
  );
  assert.ok(publicText.includes("event: ready"));
  assert.ok(publicText.includes("site_content.created"));
  assert.ok(!publicText.includes(draftId), "draft id must not leak");
  assert.ok(!publicText.includes("res-sse"), "reservation id must not leak");
  assert.ok(!publicText.includes("private@platform.test"), "guest PII must not leak");

  // Guests cannot open the staff stream.
  const denied = await fetch(`${baseUrl}/api/admin/events`, {
    headers: { cookie: guestCookie, origin: ORIGIN },
  });
  assert.equal(denied.status, 403);
  await denied.body?.cancel();

  const staffText = await readStream(
    `/api/admin/events?lastEventId=${cursor}`,
    { cookie: staffCookie, origin: ORIGIN },
    (text) => text.includes("res-sse"),
  );
  assert.ok(staffText.includes("reservations.created"));
  assert.ok(!staffText.includes("payments."), "staff stream excludes admin audience");

  // Live delivery + revocation closes the stream on heartbeat revalidation.
  const livePromise = readStream(
    "/api/admin/events",
    { cookie: staffCookie, origin: ORIGIN },
    (text) => text.includes("event: revoked"),
    8000,
  );
  await new Promise((resolve) => setTimeout(resolve, 300));
  await built.pool.query(`DELETE FROM user_roles WHERE user_id = $1 AND role = 'staff'`, [staffId]);
  const liveText = await livePromise;
  assert.ok(liveText.includes("event: ready"));
  assert.ok(liveText.includes("event: revoked"));
  await built.pool.query(`INSERT INTO user_roles (user_id, role) VALUES ($1, 'staff')`, [staffId]);
});

test("DB roles: runtime DML-only, backup read-only, PUBLIC revoked", async () => {
  const roles = await built.pool.query(
    `SELECT rolname, rolsuper, rolcreatedb, rolcreaterole, rolreplication, rolbypassrls
       FROM pg_roles WHERE rolname LIKE 'siwa_%' ORDER BY rolname`,
  );
  assert.deepEqual(
    roles.rows.map((r: { rolname: string }) => r.rolname),
    ["siwa_backup", "siwa_migrator", "siwa_runtime"],
  );
  for (const role of roles.rows) {
    assert.equal(role.rolsuper, false);
    assert.equal(role.rolcreatedb, false);
    assert.equal(role.rolcreaterole, false);
    assert.equal(role.rolreplication, false);
    assert.equal(role.rolbypassrls, false);
  }
  const publicPrivs = await built.pool.query(
    `SELECT has_table_privilege('public', 'room_categories', 'SELECT') AS tbl,
            has_database_privilege('public', current_database(), 'CONNECT') AS db,
            has_schema_privilege('public', 'public', 'USAGE') AS sch,
            has_schema_privilege('public', 'public', 'CREATE') AS crt`,
  );
  assert.deepEqual(publicPrivs.rows[0], { tbl: false, db: false, sch: false, crt: false });

  await built.pool.query(`ALTER ROLE siwa_runtime LOGIN`);
  await built.pool.query(`ALTER ROLE siwa_backup LOGIN`);
  const urlFor = (user: string) =>
    `postgresql://${user}@/siwa_platform_test?host=${SOCK}&port=${PORT}`;
  const runtime = new Pool({ connectionString: urlFor("siwa_runtime"), max: 2 });
  const backup = new Pool({ connectionString: urlFor("siwa_backup"), max: 2 });
  try {
    // Runtime: normal DML + trigger-driven event emission works.
    await runtime.query(
      `INSERT INTO room_categories (id, name, active) VALUES ('cat-runtime', '{"en":"RT"}', true)`,
    );
    const events = await runtime.query(
      `SELECT count(*)::int AS n FROM domain_events WHERE subject_id = 'cat-runtime'`,
    );
    assert.equal(events.rows[0].n, 1);
    await runtime.query(`DELETE FROM room_categories WHERE id = 'cat-runtime'`);
    // Runtime: no DDL, no history rewrite, no fake migrations.
    await assert.rejects(runtime.query(`CREATE TABLE runtime_ddl_probe (id int)`), /permission/);
    await assert.rejects(runtime.query(`DROP TABLE room_categories`), /must be owner|permission/);
    await assert.rejects(runtime.query(`UPDATE audit_events SET action = 'forged'`), /permission/);
    await assert.rejects(
      runtime.query(`INSERT INTO schema_migrations (name, checksum) VALUES ('x', 'y')`),
      /permission/,
    );
    await assert.rejects(runtime.query(`DELETE FROM domain_events`), /permission/);
    const ready = await runtime.query(`SELECT count(*) FROM schema_migrations`);
    assert.ok(Number(ready.rows[0].count) >= 5);

    // Backup: SELECT everywhere, writes nowhere.
    const dump = await backup.query(`SELECT count(*) FROM reservations`);
    assert.ok(Number(dump.rows[0].count) >= 1);
    await assert.rejects(
      backup.query(`INSERT INTO room_categories (id) VALUES ('cat-backup')`),
      /permission/,
    );
    await assert.rejects(backup.query(`DELETE FROM reservations`), /permission/);
  } finally {
    await runtime.end();
    await backup.end();
  }

  // A brand-new role (PUBLIC only) cannot even connect.
  await built.pool.query(`DROP ROLE IF EXISTS siwa_public_probe`);
  await built.pool.query(`CREATE ROLE siwa_public_probe LOGIN`);
  const probe = new Pool({ connectionString: urlFor("siwa_public_probe"), max: 1 });
  await assert.rejects(probe.query(`SELECT 1`), /permission denied/);
  await probe.end();
  await built.pool.query(`DROP ROLE siwa_public_probe`);
});

test("config: production role enforcement", () => {
  const base = {
    BETTER_AUTH_SECRET: "synthetic-test-secret-at-least-32-characters",
    APP_ORIGIN: "https://siwapalace.com",
    NODE_ENV: "production",
  } as NodeJS.ProcessEnv;
  assert.throws(
    () =>
      loadConfig({
        ...base,
        DATABASE_URL: "postgresql://postgres:secret@db:5432/siwa",
      }),
    /siwa_runtime/,
  );
  const ok = loadConfig({
    ...base,
    DATABASE_URL: "postgresql://siwa_runtime:secret@db:5432/siwa",
  });
  assert.equal(ok.storageRoot, "storage-data");
  assert.throws(
    () =>
      loadMigrationConfig({
        ...base,
        MIGRATION_DATABASE_URL: "postgresql://siwa_runtime:secret@db:5432/siwa",
      }),
    /siwa_migrator|must not run/,
  );
  assert.equal(
    loadMigrationConfig({
      ...base,
      MIGRATION_DATABASE_URL: "postgresql://siwa_migrator:secret@db:5432/siwa",
    }).databaseUrl.includes("siwa_migrator"),
    true,
  );
});
