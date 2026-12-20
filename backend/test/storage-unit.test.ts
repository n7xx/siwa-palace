import assert from "node:assert/strict";
import { test } from "node:test";
import type { Pool } from "pg";
import type { BackendConfig } from "../src/config.js";
import { parseSignedDownloadRef, StorageService } from "../src/storage.js";

const objectId = "123e4567-e89b-12d3-a456-426614174000";
const storage = new StorageService(
  {} as Pool,
  {
    authSecret: "test-auth-secret-at-least-32-characters",
    storageRoot: "/tmp/siwa-storage-unit",
  } as BackendConfig,
);

test("resolvePublicUrl signs storage references for public gallery rows", () => {
  const resolved = storage.resolvePublicUrl(`storage://${objectId}`);
  assert.equal(typeof resolved, "string");
  assert.match(
    resolved as string,
    new RegExp(`^/api/storage/objects/${objectId}/download\\?exp=\\d+&sig=[\\w-]+$`),
  );
});

test("resolvePublicUrl re-signs a stale signed download URL instead of serving it expired", () => {
  const stale = `/api/storage/objects/${objectId}/download?exp=1&sig=expired`;
  const resolved = storage.resolvePublicUrl(stale) as string;
  assert.notEqual(resolved, stale);
  const exp = Number(new URL(resolved, "https://siwapalace.com").searchParams.get("exp"));
  assert.ok(exp > Math.floor(Date.now() / 1000), "fresh expiry");
  assert.match(
    storage.resolvePublicUrl(`https://siwapalace.com${stale}`) as string,
    new RegExp(`^/api/storage/objects/${objectId}/download\\?exp=\\d+&sig=[\\w-]+$`),
  );
});

test("resolvePublicUrl passes ordinary https media through unchanged", () => {
  assert.equal(
    storage.resolvePublicUrl("https://images.example.com/pool.jpg"),
    "https://images.example.com/pool.jpg",
  );
  assert.equal(parseSignedDownloadRef("https://images.example.com/pool.jpg"), null);
  assert.equal(parseSignedDownloadRef(`/api/storage/objects/not-a-uuid/download`), null);
});
test("legacy storage paths resolve by object key and never leak unresolved", async () => {
  const pool = {
    query: async () => ({ rows: [{ id: objectId, object_key: "import-abc.webp" }] }),
  } as unknown as Pool;
  const svc = new StorageService(pool, {
    authSecret: "test-auth-secret-at-least-32-characters",
    storageRoot: "/tmp/siwa-storage-unit",
  } as BackendConfig);
  const [resolved] = await svc.resolvePublicUrls(["storage://site-media/rooms/import-abc.webp"]);
  assert.match(String(resolved), new RegExp(`^/api/storage/objects/${objectId}/download`));
  assert.equal(svc.resolvePublicUrl("storage://site-media/rooms/missing.webp"), "");
});
