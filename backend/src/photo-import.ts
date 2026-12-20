import { createPool } from "./db/index.js";
import { importPhotos } from "./ops/photo-import.js";
const args = process.argv.slice(2);
const get = (n: string) => {
  const i = args.indexOf(n);
  return i >= 0 ? args[i + 1] : undefined;
};
const manifestDir = get("--manifest-dir");
const storageRoot = get("--storage-root") || process.env.STORAGE_ROOT || "/var/lib/siwa/storage";
const url = process.env.PHOTO_IMPORT_DATABASE_URL || process.env.MIGRATION_DATABASE_URL || "";
if (!manifestDir || !url) {
  console.error("Usage: photo-import --manifest-dir <dir> [--storage-root <dir>] [--dry-run]");
  process.exit(2);
}
const pool = createPool(url, { max: 2 });
try {
  console.log(
    JSON.stringify(
      await importPhotos(pool, manifestDir, storageRoot, args.includes("--dry-run")),
      null,
      2,
    ),
  );
} finally {
  await pool.end();
}
