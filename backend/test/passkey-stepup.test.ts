import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import {
  createHash,
  createSign,
  generateKeyPairSync,
  randomBytes,
  type KeyObject,
} from "node:crypto";
import { buildApp, type BuiltApp } from "../src/app.js";
import { runMigrations } from "../src/db/index.js";
import { consumeReauthGrant } from "../src/identity.js";

/**
 * Passkey step-up integration over a real PostgreSQL and a synthetic
 * ES256 authenticator built in this file. No real credential exists:
 * the keypair is generated per run and discarded with the test DB.
 */

const ORIGIN = "https://app.siwa.test";
const RP_ID = "app.siwa.test";
const PW = "Synthetic-Password-123!";
const ROOT = `${process.env.TEST_TMP_ROOT ?? "/tmp"}/siwa-passkey-test-runtime-${process.pid}`;
const DATA = join(ROOT, "data");
const SOCK = join(ROOT, "sockets");
const PORT = 24000 + (process.pid % 30000);
let BIN =
  process.env.TEST_PG_BIN ??
  join(homedir(), "workspace/siwa-palace-audit/phase1c4a10b-runtime-18.7/prefix/bin");

let built: BuiltApp;
let pgStarted = false;
const suffix = `${process.pid}-${Date.now()}`;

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
  let databaseUrl = process.env.TEST_DATABASE_URL;
  if (!databaseUrl) {
    if (!existsSync(join(BIN, "initdb")) && existsSync("/tmp/siwa-backend-pgprefix/bin/initdb")) {
      BIN = "/tmp/siwa-backend-pgprefix/bin";
    }
    assert.ok(existsSync(join(BIN, "initdb")), `PostgreSQL binaries not found in ${BIN}`);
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
    asPgUser("createdb", ["-h", SOCK, "-p", String(PORT), "-U", "postgres", "siwa_passkey_test"]);
    databaseUrl = `postgresql://postgres@/siwa_passkey_test?host=${SOCK}&port=${PORT}`;
  }
  built = buildApp(
    {
      databaseUrl,
      authSecret: "synthetic-test-secret-at-least-32-characters",
      appOrigin: ORIGIN,
      host: "127.0.0.1",
      port: 3001,
      nodeEnv: "test",
      appEnv: "development",
      secureCookies: true,
    },
    { mailer: async () => undefined },
  );
  await runMigrations(built.pool);
});

after(async () => {
  await built?.close();
  if (pgStarted) asPgUser("pg_ctl", ["-D", DATA, "stop", "-m", "immediate"]);
});

// ---------- HTTP helper with a cookie jar ----------
type Jar = Map<string, string>;
function jarHeader(jar: Jar): string {
  return [...jar.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
}
async function req(
  method: string,
  url: string,
  opts: { jar?: Jar; body?: unknown; headers?: Record<string, string> } = {},
): Promise<{ status: number; json: Record<string, unknown>; setCookie: string }> {
  const headers: Record<string, string> = { origin: ORIGIN, ...opts.headers };
  if (opts.jar?.size) headers.cookie = jarHeader(opts.jar);
  if (opts.body !== undefined) headers["content-type"] = "application/json";
  const res = await built.app.inject({
    method: method as never,
    url,
    headers,
    payload: opts.body as never,
  });
  const raw = res.headers["set-cookie"];
  const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
  if (opts.jar) {
    for (const cookie of list) {
      const pair = String(cookie).split(";")[0] ?? "";
      const eq = pair.indexOf("=");
      if (eq > 0) opts.jar.set(pair.slice(0, eq), pair.slice(eq + 1));
    }
  }
  let json: Record<string, unknown> = {};
  try {
    json = res.json() as Record<string, unknown>;
  } catch {
    /* non-JSON */
  }
  return { status: res.statusCode, json, setCookie: list.join(" ") };
}

async function makeUser(
  label: string,
  admin: boolean,
): Promise<{ id: string; jar: Jar; email: string }> {
  const email = `passkey-${label}-${suffix}@example.test`;
  const jar: Jar = new Map();
  const res = await req("POST", "/api/auth/sign-up/email", {
    jar,
    body: { email, password: PW, name: `Synthetic ${label}` },
  });
  assert.equal(res.status, 200, `signup ${label}: ${JSON.stringify(res.json)}`);
  const id = (res.json["user"] as { id: string }).id;
  await built.pool.query(`UPDATE "user" SET email_verified = true WHERE id = $1`, [id]);
  if (admin) {
    await built.pool.query(
      `INSERT INTO user_roles (user_id, role, granted_by) VALUES ($1, 'admin', $1)`,
      [id],
    );
  }
  return { id, jar, email };
}

// ---------- Synthetic ES256 authenticator (test only) ----------
function cborHead(major: number, value: number): Buffer {
  if (value < 24) return Buffer.from([(major << 5) | value]);
  if (value < 256) return Buffer.from([(major << 5) | 24, value]);
  if (value < 65536) {
    const buf = Buffer.alloc(3);
    buf[0] = (major << 5) | 25;
    buf.writeUInt16BE(value, 1);
    return buf;
  }
  const buf = Buffer.alloc(5);
  buf[0] = (major << 5) | 26;
  buf.writeUInt32BE(value, 1);
  return buf;
}
function cbor(value: unknown): Buffer {
  if (typeof value === "number") {
    return value >= 0 ? cborHead(0, value) : cborHead(1, -1 - value);
  }
  if (typeof value === "string") {
    const bytes = Buffer.from(value, "utf8");
    return Buffer.concat([cborHead(3, bytes.length), bytes]);
  }
  if (Buffer.isBuffer(value)) return Buffer.concat([cborHead(2, value.length), value]);
  if (value instanceof Map) {
    return Buffer.concat([
      cborHead(5, value.size),
      ...[...value.entries()].flatMap(([k, v]) => [cbor(k), cbor(v)]),
    ]);
  }
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>);
    return Buffer.concat([
      cborHead(5, entries.length),
      ...entries.flatMap(([k, v]) => [cbor(k), cbor(v)]),
    ]);
  }
  throw new Error("unsupported cbor value");
}
const b64url = (bytes: Buffer | Uint8Array): string => Buffer.from(bytes).toString("base64url");
const sha256 = (data: Buffer | string): Buffer => createHash("sha256").update(data).digest();

class SyntheticAuthenticator {
  credentialId = randomBytes(32);
  counter = 0;
  privateKey: KeyObject;
  cosePublicKey: Buffer;
  constructor() {
    const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
    this.privateKey = privateKey;
    const jwk = publicKey.export({ format: "jwk" }) as { x: string; y: string };
    this.cosePublicKey = cbor(
      new Map<number, unknown>([
        [1, 2],
        [3, -7],
        [-1, 1],
        [-2, Buffer.from(jwk.x, "base64url")],
        [-3, Buffer.from(jwk.y, "base64url")],
      ]),
    );
  }
  get id(): string {
    return b64url(this.credentialId);
  }
  registrationResponse(challenge: string) {
    const credIdLen = Buffer.alloc(2);
    credIdLen.writeUInt16BE(this.credentialId.length);
    const counter = Buffer.alloc(4);
    const authData = Buffer.concat([
      sha256(RP_ID),
      Buffer.from([0x01 | 0x04 | 0x40]), // UP + UV + attested credential data
      counter,
      Buffer.alloc(16), // zero AAGUID, attestation none
      credIdLen,
      this.credentialId,
      this.cosePublicKey,
    ]);
    const attestationObject = cbor(
      new Map<string, unknown>([
        ["fmt", "none"],
        ["attStmt", {}],
        ["authData", authData],
      ]),
    );
    const clientDataJSON = Buffer.from(
      JSON.stringify({ type: "webauthn.create", challenge, origin: ORIGIN, crossOrigin: false }),
    );
    return {
      id: this.id,
      rawId: this.id,
      type: "public-key",
      response: {
        clientDataJSON: b64url(clientDataJSON),
        attestationObject: b64url(attestationObject),
        transports: ["internal"],
      },
      clientExtensionResults: {},
      authenticatorAttachment: "platform",
    };
  }
  assertionResponse(challenge: string) {
    this.counter += 1;
    const counter = Buffer.alloc(4);
    counter.writeUInt32BE(this.counter);
    const authData = Buffer.concat([sha256(RP_ID), Buffer.from([0x01 | 0x04]), counter]);
    const clientDataJSON = Buffer.from(
      JSON.stringify({ type: "webauthn.get", challenge, origin: ORIGIN, crossOrigin: false }),
    );
    const signature = createSign("SHA256")
      .update(authData)
      .update(sha256(clientDataJSON))
      .sign({ key: this.privateKey, dsaEncoding: "der" });
    return {
      id: this.id,
      rawId: this.id,
      type: "public-key",
      response: {
        clientDataJSON: b64url(clientDataJSON),
        authenticatorData: b64url(authData),
        signature: b64url(signature),
      },
      clientExtensionResults: {},
      authenticatorAttachment: "platform",
    };
  }
}

test("passkey step-up: enrollment, binding, replay, cross-user/session, sudo, delete", async () => {
  const tables = await built.pool.query(
    `SELECT table_name FROM information_schema.tables
      WHERE table_name IN ('passkey', 'passkey_stepup_challenges')`,
  );
  assert.equal(tables.rowCount, 2);

  const admin = await makeUser("admin", true);
  const admin2 = await makeUser("admin2", true);
  const staff = await makeUser("staff", false);
  const target = await makeUser("target", false);
  const authenticator = new SyntheticAuthenticator();

  // The plugin sign-in surface stays unreachable.
  for (const [method, url] of [
    ["GET", "/api/auth/passkey/list-user-passkeys"],
    ["GET", "/api/auth/passkey/generate-authenticate-options"],
    ["POST", "/api/auth/passkey/verify-authentication"],
    ["POST", "/api/auth/passkey/delete-passkey"],
  ] as const) {
    const res = await req(method, url, {
      jar: admin.jar,
      body: method === "POST" ? {} : undefined,
    });
    assert.equal(res.status, 404, `${method} ${url}`);
  }

  // Non-admins get nothing.
  for (const [method, url, body] of [
    ["GET", "/api/me/passkeys", undefined],
    ["POST", "/api/me/passkeys/register/options", {}],
    ["POST", "/api/reauth/passkey/start", { purpose: "admin", action: "open_sudo" }],
  ] as const) {
    const res = await req(method, url, { jar: staff.jar, body });
    assert.equal(res.status, 403, `${method} ${url}`);
    assert.equal(res.json["error"], "admin_required");
  }

  // Admin without a passkey cannot start step-up.
  const noKey = await req("POST", "/api/reauth/passkey/start", {
    jar: admin2.jar,
    body: { purpose: "admin", action: "open_sudo" },
  });
  assert.equal(noKey.status, 409);
  assert.equal(noKey.json["error"], "passkey_not_registered");

  // Enrollment through the official plugin, behind our admin route.
  const optionsRes = await req("POST", "/api/me/passkeys/register/options", {
    jar: admin.jar,
    body: {},
  });
  assert.equal(optionsRes.status, 200, JSON.stringify(optionsRes.json));
  const regOptions = optionsRes.json["options"] as {
    challenge: string;
    rp: { id: string };
    attestation: string;
    authenticatorSelection: { userVerification: string; residentKey: string };
  };
  assert.equal(regOptions.rp.id, RP_ID);
  assert.equal(regOptions.attestation, "none");
  assert.equal(regOptions.authenticatorSelection.userVerification, "required");
  assert.equal(regOptions.authenticatorSelection.residentKey, "preferred");
  // Challenge cookie must survive the web proxy cookie filter (siwa.*).
  assert.match(optionsRes.setCookie, /(?:__Secure-)?siwa\./);

  const verifyRes = await req("POST", "/api/me/passkeys/register/verify", {
    jar: admin.jar,
    body: { response: authenticator.registrationResponse(regOptions.challenge), name: "Test key" },
  });
  assert.equal(verifyRes.status, 201, JSON.stringify(verifyRes.json));
  const created = verifyRes.json["passkey"] as { id: string; name: string };
  assert.equal(created.name, "Test key");
  assert.equal(JSON.stringify(verifyRes.json).includes("publicKey"), false);
  assert.equal(JSON.stringify(verifyRes.json).includes(authenticator.id), false);

  const list = await req("GET", "/api/me/passkeys", { jar: admin.jar });
  assert.equal(list.status, 200);
  assert.equal((list.json["passkeys"] as unknown[]).length, 1);
  assert.equal(list.json["stepUpAvailable"], true);
  assert.equal(JSON.stringify(list.json).includes("publicKey"), false);

  const start = async (jar: Jar, body: unknown) =>
    req("POST", "/api/reauth/passkey/start", { jar, body });
  const complete = async (jar: Jar, challengeId: string, challenge: string) =>
    req("POST", "/api/reauth/passkey/complete", {
      jar,
      body: { challengeId, response: authenticator.assertionResponse(challenge) },
    });

  // Invalid bindings refuse before any ceremony.
  // The retired sudo purpose is not a contract anymore.
  assert.equal((await start(admin.jar, { purpose: "sudo" })).status, 400);
  assert.equal((await start(admin.jar, { purpose: "admin", action: "delete_user" })).status, 403);
  assert.equal(
    (await start(admin.jar, { purpose: "admin", action: "open_sudo", subjectId: target.id }))
      .status,
    403,
  );
  assert.equal(
    (await start(admin.jar, { purpose: "admin", action: "delete_admin_user" })).status,
    403,
  );

  // Bound delete step-up mints a grant only that delete can spend.
  const s1 = await start(admin.jar, {
    purpose: "admin",
    action: "delete_user",
    subjectId: target.id,
  });
  assert.equal(s1.status, 200, JSON.stringify(s1.json));
  const o1 = s1.json["options"] as {
    challenge: string;
    userVerification: string;
    allowCredentials: Array<{ id: string }>;
  };
  assert.equal(o1.userVerification, "required");
  assert.deepEqual(
    o1.allowCredentials.map((c) => c.id),
    [authenticator.id],
  );
  const c1 = await complete(admin.jar, s1.json["challengeId"] as string, o1.challenge);
  assert.equal(c1.status, 200, JSON.stringify(c1.json));
  assert.equal(c1.json["providerId"], "passkey");
  assert.equal(c1.json["action"], "delete_user");
  assert.equal(c1.json["subjectId"], target.id);
  const grant1 = c1.json["grant"] as string;
  // Replay of the same challenge fails even with a fresh assertion.
  const replay = await complete(admin.jar, s1.json["challengeId"] as string, o1.challenge);
  assert.equal(replay.status, 403);
  // Cross-target and cross-action spends fail; the bound spend works once.
  assert.equal(
    await consumeReauthGrant(built.pool, admin.id, grant1, "admin", 120, undefined, {
      action: "delete_user",
      subjectId: admin2.id,
    }),
    false,
  );
  assert.equal(
    await consumeReauthGrant(built.pool, admin.id, grant1, "admin", 120, undefined, {
      action: "disable_user",
      subjectId: target.id,
    }),
    false,
  );
  assert.equal(
    await consumeReauthGrant(built.pool, admin.id, grant1, "admin", 120, "passkey", {
      action: "open_sudo",
    }),
    false,
  );
  assert.equal(
    await consumeReauthGrant(built.pool, admin.id, grant1, "admin", 120, undefined, {
      action: "delete_user",
      subjectId: target.id,
    }),
    true,
  );
  assert.equal(
    await consumeReauthGrant(built.pool, admin.id, grant1, "admin", 120, undefined, {
      action: "delete_user",
      subjectId: target.id,
    }),
    false,
  );

  // Cross-user completion fails and does not burn the challenge.
  const s2 = await start(admin.jar, {
    purpose: "admin",
    action: "delete_user",
    subjectId: target.id,
  });
  const o2 = (s2.json["options"] as { challenge: string }).challenge;
  const crossUser = await complete(admin2.jar, s2.json["challengeId"] as string, o2);
  assert.equal(crossUser.status, 403);
  const c2 = await complete(admin.jar, s2.json["challengeId"] as string, o2);
  assert.equal(c2.status, 200, JSON.stringify(c2.json));

  // Cross-session completion fails and does not burn the challenge.
  const secondJar: Jar = new Map();
  const signin = await req("POST", "/api/auth/sign-in/email", {
    jar: secondJar,
    body: { email: admin.email, password: PW },
  });
  assert.equal(signin.status, 200);
  const s3 = await start(admin.jar, {
    purpose: "admin",
    action: "disable_user",
    subjectId: target.id,
  });
  const o3 = (s3.json["options"] as { challenge: string }).challenge;
  assert.equal((await complete(secondJar, s3.json["challengeId"] as string, o3)).status, 403);
  assert.equal((await complete(admin.jar, s3.json["challengeId"] as string, o3)).status, 200);

  // Expired challenge fails.
  const s4 = await start(admin.jar, { purpose: "admin", action: "open_sudo" });
  const o4 = (s4.json["options"] as { challenge: string }).challenge;
  await built.pool.query(
    `UPDATE passkey_stepup_challenges SET expires_at = now() - interval '1 second' WHERE id = $1`,
    [s4.json["challengeId"]],
  );
  assert.equal((await complete(admin.jar, s4.json["challengeId"] as string, o4)).status, 403);

  // A failed assertion burns the challenge: the correct retry fails too.
  const s5 = await start(admin.jar, { purpose: "admin", action: "open_sudo" });
  const o5 = (s5.json["options"] as { challenge: string }).challenge;
  const wrong = await req("POST", "/api/reauth/passkey/complete", {
    jar: admin.jar,
    body: {
      challengeId: s5.json["challengeId"],
      response: authenticator.assertionResponse("AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"),
    },
  });
  assert.equal(wrong.status, 403);
  assert.equal((await complete(admin.jar, s5.json["challengeId"] as string, o5)).status, 403);

  // Passkey step-up opens Sudo Mode through the same open_sudo grant
  // password/Google mint, spent once on POST /api/admin/sudo/open.
  const statusBefore = await req("GET", "/api/admin/sudo/status", { jar: admin.jar });
  assert.equal(statusBefore.status, 200);
  assert.equal(
    (statusBefore.json["methods"] as { passkey: boolean }).passkey,
    true,
    "methods.passkey reflects the registered passkey",
  );
  const s6 = await start(admin.jar, { purpose: "admin", action: "open_sudo" });
  const o6 = (s6.json["options"] as { challenge: string }).challenge;
  const c6 = await complete(admin.jar, s6.json["challengeId"] as string, o6);
  assert.equal(c6.status, 200, JSON.stringify(c6.json));
  assert.equal(c6.json["purpose"], "admin");
  assert.equal(c6.json["action"], "open_sudo");
  assert.equal(c6.json["subjectId"], null);
  const openWithPasskey = await req("POST", "/api/admin/sudo/open", {
    jar: admin.jar,
    body: { scope: "user-management" },
    headers: { "x-reauth-grant": c6.json["grant"] as string },
  });
  assert.equal(openWithPasskey.status, 200, JSON.stringify(openWithPasskey.json));
  assert.equal(openWithPasskey.json["active"], true);
  assert.equal(openWithPasskey.json["authMethod"], "passkey");
  assert.equal(openWithPasskey.json["ttlSeconds"], 600);
  // Replay of the spent grant cannot reopen or extend the window.
  const replayOpen = await req("POST", "/api/admin/sudo/open", {
    jar: admin.jar,
    body: { scope: "user-management" },
    headers: { "x-reauth-grant": c6.json["grant"] as string },
  });
  assert.equal(replayOpen.status, 403);
  const closeSudo = await req("POST", "/api/admin/sudo/close", {
    jar: admin.jar,
    body: { scope: "user-management" },
  });
  assert.equal(closeSudo.status, 200);
  assert.equal(closeSudo.json["active"], false);
  assert.equal((closeSudo.json["methods"] as { passkey: boolean }).passkey, true);

  // delete_admin_user binds to the target admin exactly.
  const s7 = await start(admin.jar, {
    purpose: "admin",
    action: "delete_admin_user",
    subjectId: admin2.id,
  });
  assert.equal(s7.status, 200, JSON.stringify(s7.json));
  const o7 = (s7.json["options"] as { challenge: string }).challenge;
  const c7 = await complete(admin.jar, s7.json["challengeId"] as string, o7);
  assert.equal(c7.status, 200, JSON.stringify(c7.json));
  assert.equal(c7.json["action"], "delete_admin_user");
  assert.equal(c7.json["subjectId"], admin2.id);
  assert.equal(
    await consumeReauthGrant(
      built.pool,
      admin.id,
      c7.json["grant"] as string,
      "admin",
      120,
      undefined,
      {
        action: "delete_user",
        subjectId: admin2.id,
      },
    ),
    false,
    "an admin-delete grant cannot be spent as delete_user",
  );

  // Deletion is own-only and audited; afterwards step-up is unavailable.
  const foreignDelete = await req("DELETE", `/api/me/passkeys/${created.id}`, { jar: admin2.jar });
  assert.equal(foreignDelete.status, 404);
  const deleted = await req("DELETE", `/api/me/passkeys/${created.id}`, { jar: admin.jar });
  assert.equal(deleted.status, 200);
  const afterDelete = await start(admin.jar, { purpose: "admin", action: "open_sudo" });
  assert.equal(afterDelete.status, 409);

  // Audit covers register/delete/step-up success and failure, with no
  // credential material in any detail.
  const audits = await built.pool.query<{ action: string; detail: Record<string, unknown> }>(
    `SELECT action, detail FROM audit_events WHERE actor_id = $1 AND action LIKE 'passkey.%' ORDER BY id`,
    [admin.id],
  );
  const actions = audits.rows.map((r) => r.action);
  for (const expected of [
    "passkey.registered",
    "passkey.stepup_started",
    "passkey.stepup_completed",
    "passkey.stepup_failed",
    "passkey.deleted",
  ]) {
    assert.ok(actions.includes(expected), `audit ${expected} in ${actions.join(",")}`);
  }
  const detailText = JSON.stringify(audits.rows.map((r) => r.detail));
  assert.equal(detailText.includes(authenticator.id), false);
  assert.equal(detailText.includes("publicKey"), false);
  assert.equal(detailText.includes("signature"), false);
});
