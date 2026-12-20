import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { lstat, mkdir, readdir, rename, stat, unlink } from "node:fs/promises";
import { basename, join, resolve, sep } from "node:path";
import { Transform, type Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { Pool } from "pg";
import type { BackendConfig } from "./config.js";
import { audit } from "./identity.js";

/**
 * Private file storage (U10). Binaries live on a private filesystem volume
 * that is never served directly; PostgreSQL holds the metadata and the only
 * download path is a short-lived HMAC-signed URL minted by this backend
 * (admin sign endpoint, or the public projection for visible gallery /
 * active category photos). There is no public bucket and no permanent URL.
 */

export const STORAGE_BUCKET = "site-media";
export const MAX_SIGNED_URL_TTL_SECONDS = 300;
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
export const MAX_VIDEO_BYTES = 50 * 1024 * 1024;

export const STORAGE_CONTENT_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/avif",
  "video/mp4",
  "video/webm",
] as const;
export type StorageContentType = (typeof STORAGE_CONTENT_TYPES)[number];

const EXTENSIONS: Record<StorageContentType, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/avif": "avif",
  "video/mp4": "mp4",
  "video/webm": "webm",
};

export interface StorageObjectRow {
  id: string;
  bucket: string;
  object_key: string;
  content_type: string;
  size_bytes: string;
  sha256: string | null;
  original_filename: string;
  uploaded_by: string | null;
  created_at: Date;
  updated_at: Date;
}

export class StorageError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code);
  }
}

/** Sniff the real type from magic bytes; the declared type is never trusted. */
export function sniffContentType(head: Buffer): StorageContentType | null {
  if (head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) {
    return "image/jpeg";
  }
  if (
    head.length >= 8 &&
    head.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  ) {
    return "image/png";
  }
  if (
    head.length >= 12 &&
    head.subarray(0, 4).toString("ascii") === "RIFF" &&
    head.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return "image/webp";
  }
  if (head.length >= 12 && head.subarray(4, 8).toString("ascii") === "ftyp") {
    const brand = head.subarray(8, 12).toString("ascii");
    if (brand === "avif" || brand === "avis") return "image/avif";
    if (["isom", "iso2", "mp41", "mp42", "avc1", "M4V "].includes(brand)) return "video/mp4";
    return null;
  }
  if (
    head.length >= 4 &&
    head[0] === 0x1a &&
    head[1] === 0x45 &&
    head[2] === 0xdf &&
    head[3] === 0xa3
  ) {
    return "video/webm";
  }
  return null;
}

export function sanitizeFilename(raw: string): string {
  const name = basename(raw.replace(/\\/g, "/"))
    .replace(/[^\w.\- ]+/g, "_")
    .trim()
    .slice(0, 255);
  return name || "upload";
}

const STORAGE_REF = /^storage:\/\/([0-9a-fA-F-]{36})$/;
export function parseStorageRef(value: unknown): string | null {
  if (typeof value !== "string") return null;
  return STORAGE_REF.exec(value)?.[1]?.toLowerCase() ?? null;
}

const SIGNED_DOWNLOAD_PATH =
  /^(?:https?:\/\/[^/?#]+)?\/api\/storage\/objects\/([0-9a-fA-F-]{36})\/download(?:[?#].*)?$/;
/**
 * Object id inside a previously minted signed download URL, or null.
 * Signed links expire in minutes, so one persisted by mistake (pasted
 * into a gallery/category row) must be re-signed by the public
 * projection instead of being served expired forever.
 */
export function parseLegacyStoragePath(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const match = /^storage:\/\/site-media\/(?:[^/?#]+\/)*([^/?#]+)$/.exec(value.trim());
  return match?.[1] ? decodeURIComponent(match[1]) : null;
}
export function parseSignedDownloadRef(value: unknown): string | null {
  if (typeof value !== "string") return null;
  return SIGNED_DOWNLOAD_PATH.exec(value.trim())?.[1]?.toLowerCase() ?? null;
}

export interface StorageSweepOptions {
  /** Default true. Deletion additionally requires the config master switch. */
  dryRun?: boolean;
  orphanMinAgeHours?: number;
  tempMinAgeHours?: number;
  unreferencedRetentionDays?: number;
  /** Per-category cap on listed/deleted candidates (default 100, max 500). */
  limit?: number;
  /** Required for a non-dry-run sweep; recorded in the audit log. */
  actorId?: string;
  now?: Date;
}

export interface SweepFileCandidate {
  name: string;
  sizeBytes: number;
  modifiedAt: string;
}

export interface SweepObjectCandidate {
  id: string;
  objectKey: string;
  sizeBytes: number;
  createdAt: string;
}

export interface StorageSweepPlan {
  dryRun: boolean;
  deleteEnabled: boolean;
  bucket: string;
  bucketMissing: boolean;
  scannedFiles: number;
  scannedObjects: number;
  referencedObjects: number;
  /** On-disk files with no metadata row, older than the orphan age floor. */
  orphanFiles: SweepFileCandidate[];
  /** Abandoned `.tmp-*` upload fragments older than the temp age floor. */
  tempFiles: SweepFileCandidate[];
  /** Orphans younger than the age floor; counted, never candidates. */
  youngOrphanFiles: number;
  /** Metadata rows past retention with no gallery/category reference. */
  unreferencedObjects: SweepObjectCandidate[];
  /** Metadata rows whose binary is absent. Report-only, never auto-deleted:
   *  a missing volume must not turn into metadata loss. */
  missingFiles: { id: string; objectKey: string }[];
  /** Directories/symlinks/other entries: never touched by the sweep. */
  skippedEntries: number;
  truncated: boolean;
}

export interface StorageSweepResult extends StorageSweepPlan {
  deletedOrphanFiles: number;
  deletedTempFiles: number;
  deletedUnreferencedObjects: number;
  errors: { target: string; code: string }[];
}

export class StorageService {
  readonly root: string;
  readonly sweepDeleteEnabled: boolean;
  private readonly signingKey: Buffer;
  private readonly orphanMinAgeHours: number;
  private readonly unreferencedRetentionDays: number;

  constructor(
    private readonly pool: Pool,
    config: BackendConfig,
  ) {
    this.root = resolve(config.storageRoot?.trim() || "storage-data");
    this.sweepDeleteEnabled = config.storageSweepDeleteEnabled ?? false;
    this.orphanMinAgeHours = config.storageOrphanMinAgeHours ?? 24;
    this.unreferencedRetentionDays = config.storageUnreferencedRetentionDays ?? 30;
    // Domain-separated key: a dedicated secret when provided, otherwise
    // derived from the auth secret so the two uses never share raw key bytes.
    this.signingKey = createHmac("sha256", config.storageSigningSecret ?? config.authSecret)
      .update("siwa-palace/storage-signed-url/v1")
      .digest();
  }

  async init(): Promise<void> {
    await mkdir(join(this.root, STORAGE_BUCKET), { recursive: true, mode: 0o750 });
  }

  private objectPath(objectKey: string): string {
    const path = resolve(join(this.root, STORAGE_BUCKET, objectKey));
    const bucketRoot = resolve(join(this.root, STORAGE_BUCKET));
    if (!path.startsWith(bucketRoot + sep)) {
      throw new StorageError(400, "invalid_object_key");
    }
    return path;
  }

  /** Mint a signed download path. TTL is clamped to at most 5 minutes. */
  signPath(objectId: string, ttlSeconds = MAX_SIGNED_URL_TTL_SECONDS): string {
    const ttl = Math.min(Math.max(Math.floor(ttlSeconds) || 0, 1), MAX_SIGNED_URL_TTL_SECONDS);
    const exp = Math.floor(Date.now() / 1000) + ttl;
    const sig = this.signature(objectId, exp);
    return `/api/storage/objects/${objectId}/download?exp=${exp}&sig=${sig}`;
  }

  private signature(objectId: string, exp: number): string {
    return createHmac("sha256", this.signingKey)
      .update(`download\n${objectId}\n${exp}`)
      .digest("base64url");
  }

  /**
   * Verify a signed download. Expired, over-long (forged far-future), or
   * mismatched signatures are all the same denial; the caller must not learn
   * which part failed.
   */
  verifySignature(objectId: string, expRaw: unknown, sigRaw: unknown): boolean {
    const exp = Number(expRaw);
    if (!Number.isInteger(exp) || typeof sigRaw !== "string" || !sigRaw) return false;
    const now = Math.floor(Date.now() / 1000);
    if (exp <= now || exp > now + MAX_SIGNED_URL_TTL_SECONDS + 30) return false;
    const expected = Buffer.from(this.signature(objectId, exp));
    const given = Buffer.from(sigRaw);
    return expected.length === given.length && timingSafeEqual(expected, given);
  }

  /**
   * Replace a storage:// reference (or a stale signed download URL that
   * was persisted by mistake) with a fresh signed path; pass others
   * through. Only called by public projections for rows already deemed
   * public (visible gallery, active category photos).
   */
  resolvePublicUrl(value: unknown): unknown {
    const id = parseStorageRef(value) ?? parseSignedDownloadRef(value);
    if (id) return this.signPath(id);
    // Never leak an unresolved durable/legacy storage reference publicly.
    return typeof value === "string" && value.startsWith("storage://") ? "" : value;
  }
  async resolvePublicUrls(values: unknown[]): Promise<unknown[]> {
    const keys = [...new Set(values.map(parseLegacyStoragePath).filter(Boolean) as string[])];
    const byKey = new Map<string, string>();
    if (keys.length) {
      const rows = await this.pool.query<{ id: string; object_key: string }>(
        `SELECT id, object_key FROM storage_objects WHERE bucket=$1 AND object_key = ANY($2::text[])`,
        [STORAGE_BUCKET, keys],
      );
      for (const row of rows.rows) byKey.set(row.object_key, row.id);
    }
    return values.map((value) => {
      const key = parseLegacyStoragePath(value);
      const id = key ? byKey.get(key) : undefined;
      return id ? this.signPath(id) : this.resolvePublicUrl(value);
    });
  }

  async getObject(id: string): Promise<StorageObjectRow | null> {
    const result = await this.pool.query<StorageObjectRow>(
      `SELECT * FROM storage_objects WHERE id = $1 AND bucket = $2`,
      [id, STORAGE_BUCKET],
    );
    return result.rows[0] ?? null;
  }

  async listObjects(limit: number, offset: number): Promise<StorageObjectRow[]> {
    const result = await this.pool.query<StorageObjectRow>(
      `SELECT * FROM storage_objects WHERE bucket = $1
        ORDER BY created_at DESC, id LIMIT $2 OFFSET $3`,
      [STORAGE_BUCKET, limit, offset],
    );
    return result.rows;
  }

  /**
   * Stream an upload to disk (never buffered whole in memory), enforcing the
   * size cap and magic-byte type while writing to a temp name, then rename
   * atomically and record metadata. Any failure removes the partial file.
   */
  async upload(
    body: Readable,
    declaredType: string,
    filename: string,
    uploadedBy: string,
  ): Promise<StorageObjectRow> {
    if (!(STORAGE_CONTENT_TYPES as readonly string[]).includes(declaredType)) {
      body.destroy();
      throw new StorageError(415, "unsupported_media_type");
    }
    const contentType = declaredType as StorageContentType;
    const maxBytes = contentType.startsWith("video/") ? MAX_VIDEO_BYTES : MAX_IMAGE_BYTES;
    await this.init();
    const id = randomUUID();
    const objectKey = `${id}.${EXTENSIONS[contentType]}`;
    const tempPath = this.objectPath(`.tmp-${id}`);
    const finalPath = this.objectPath(objectKey);
    const hash = createHash("sha256");
    let size = 0;
    let head = Buffer.alloc(0);
    const meter = new Transform({
      transform(chunk: Buffer, _encoding, callback) {
        size += chunk.length;
        if (size > maxBytes) {
          callback(new StorageError(413, "file_too_large"));
          return;
        }
        if (head.length < 16) head = Buffer.concat([head, chunk]).subarray(0, 16);
        hash.update(chunk);
        callback(null, chunk);
      },
    });
    try {
      await pipeline(body, meter, createWriteStream(tempPath, { mode: 0o640 }));
      if (size === 0) throw new StorageError(400, "empty_file");
      if (sniffContentType(head) !== contentType) {
        throw new StorageError(415, "content_type_mismatch");
      }
      await rename(tempPath, finalPath);
    } catch (error) {
      await unlink(tempPath).catch(() => undefined);
      throw error;
    }
    try {
      const inserted = await this.pool.query<StorageObjectRow>(
        `INSERT INTO storage_objects
           (id, bucket, object_key, content_type, size_bytes, sha256,
            original_filename, uploaded_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
        [
          id,
          STORAGE_BUCKET,
          objectKey,
          contentType,
          size,
          hash.digest("hex"),
          sanitizeFilename(filename),
          uploadedBy,
        ],
      );
      await audit(this.pool, uploadedBy, "storage.uploaded", id, {
        contentType,
        sizeBytes: size,
      });
      return inserted.rows[0] as StorageObjectRow;
    } catch (error) {
      await unlink(finalPath).catch(() => undefined);
      throw error;
    }
  }

  /** Open a verified object for download; metadata and file must both exist. */
  async openDownload(
    id: string,
  ): Promise<{ row: StorageObjectRow; stream: Readable; size: number }> {
    const row = await this.getObject(id);
    if (!row) throw new StorageError(404, "object_not_found");
    const path = this.objectPath(row.object_key);
    const info = await stat(path).catch(() => null);
    if (!info?.isFile()) throw new StorageError(404, "object_not_found");
    return { row, stream: createReadStream(path), size: info.size };
  }

  /**
   * Delete metadata (audited, reference-checked) then the binary. Referenced
   * objects (gallery row or category photo) are a 409, never silently broken.
   */
  async deleteObject(id: string, actorId: string): Promise<void> {
    const client = await this.pool.connect();
    let objectKey: string;
    try {
      await client.query("BEGIN");
      const row = await client.query<{ object_key: string }>(
        `SELECT object_key FROM storage_objects WHERE id = $1 FOR UPDATE`,
        [id],
      );
      if (!row.rows[0]) {
        await client.query("ROLLBACK");
        throw new StorageError(404, "object_not_found");
      }
      objectKey = row.rows[0].object_key;
      const refs = await client.query<{ gallery: string; categories: string; rooms: string }>(
        `SELECT
           (SELECT count(*)::text FROM gallery_items WHERE storage_object_id = $1) AS gallery,
           (SELECT count(*)::text FROM room_categories
             WHERE photos @> ARRAY[$2]::text[]) AS categories,
           (SELECT count(*)::text FROM physical_rooms
             WHERE photos @> ARRAY[$2]::text[]) AS rooms`,
        [id, `storage://${id}`],
      );
      if (
        Number(refs.rows[0]?.gallery ?? 0) > 0 ||
        Number(refs.rows[0]?.categories ?? 0) > 0 ||
        Number(refs.rows[0]?.rooms ?? 0) > 0
      ) {
        await client.query("ROLLBACK");
        throw new StorageError(409, "object_in_use");
      }
      await client.query(`DELETE FROM storage_objects WHERE id = $1`, [id]);
      await audit(client, actorId, "storage.deleted", id);
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
    await unlink(this.objectPath(objectKey)).catch(() => undefined);
  }

  /**
   * Retention/orphan sweep plan (read-only). Candidates are:
   *  - orphan files: binaries on disk with no metadata row, past the age
   *    floor (a just-finished upload whose metadata insert is in flight is
   *    younger than the floor and only counted);
   *  - temp fragments from interrupted uploads, past a shorter age floor;
   *  - unreferenced objects: metadata past the retention window that no
   *    gallery item or category photo references.
   * Referenced objects, young files, directories, and symlinks are never
   * candidates. Missing binaries are reported only.
   */
  async planSweep(options: StorageSweepOptions = {}): Promise<StorageSweepPlan> {
    const now = options.now ?? new Date();
    const orphanMinAgeMs = (options.orphanMinAgeHours ?? this.orphanMinAgeHours) * 3600_000;
    const tempMinAgeMs = (options.tempMinAgeHours ?? 1) * 3600_000;
    const retentionMs =
      (options.unreferencedRetentionDays ?? this.unreferencedRetentionDays) * 86_400_000;
    const limit = Math.min(Math.max(Math.floor(options.limit ?? 100) || 100, 1), 500);

    const objects = await this.pool.query<{
      id: string;
      object_key: string;
      size_bytes: string;
      created_at: Date;
    }>(`SELECT id, object_key, size_bytes, created_at FROM storage_objects WHERE bucket = $1`, [
      STORAGE_BUCKET,
    ]);
    const galleryRefs = await this.pool.query<{ id: string }>(
      `SELECT storage_object_id::text AS id FROM gallery_items
        WHERE storage_object_id IS NOT NULL`,
    );
    const categoryRefs = await this.pool.query<{ ref: string }>(
      `SELECT unnest(photos) AS ref FROM room_categories
       UNION ALL
       SELECT unnest(photos) AS ref FROM physical_rooms`,
    );
    const referenced = new Set<string>(galleryRefs.rows.map((r) => r.id.toLowerCase()));
    for (const row of categoryRefs.rows) {
      const id = parseStorageRef(row.ref);
      if (id) referenced.add(id);
    }
    const knownKeys = new Set(objects.rows.map((r) => r.object_key));

    const bucketRoot = join(this.root, STORAGE_BUCKET);
    let entries: import("node:fs").Dirent[] | null = null;
    try {
      entries = await readdir(bucketRoot, { withFileTypes: true });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }

    const orphanFiles: SweepFileCandidate[] = [];
    const tempFiles: SweepFileCandidate[] = [];
    let youngOrphanFiles = 0;
    let skippedEntries = 0;
    let scannedFiles = 0;
    const presentNames = new Set<string>();
    for (const entry of entries ?? []) {
      presentNames.add(entry.name);
      if (!entry.isFile()) {
        skippedEntries += 1;
        continue;
      }
      scannedFiles += 1;
      const info = await lstat(join(bucketRoot, entry.name)).catch(() => null);
      if (!info?.isFile()) {
        skippedEntries += 1;
        continue;
      }
      const ageMs = now.getTime() - info.mtimeMs;
      const candidate: SweepFileCandidate = {
        name: entry.name,
        sizeBytes: info.size,
        modifiedAt: info.mtime.toISOString(),
      };
      if (entry.name.startsWith(".tmp-")) {
        if (ageMs >= tempMinAgeMs) tempFiles.push(candidate);
      } else if (!knownKeys.has(entry.name)) {
        if (ageMs >= orphanMinAgeMs) orphanFiles.push(candidate);
        else youngOrphanFiles += 1;
      }
    }
    const byAge = (a: SweepFileCandidate, b: SweepFileCandidate) =>
      a.modifiedAt.localeCompare(b.modifiedAt);
    orphanFiles.sort(byAge);
    tempFiles.sort(byAge);

    const unreferencedObjects: SweepObjectCandidate[] = [];
    const missingFiles: { id: string; objectKey: string }[] = [];
    let referencedObjects = 0;
    for (const row of objects.rows) {
      if (referenced.has(row.id.toLowerCase())) referencedObjects += 1;
      else if (now.getTime() - new Date(row.created_at).getTime() >= retentionMs) {
        unreferencedObjects.push({
          id: row.id,
          objectKey: row.object_key,
          sizeBytes: Number(row.size_bytes),
          createdAt: new Date(row.created_at).toISOString(),
        });
      }
      if (!presentNames.has(row.object_key)) {
        missingFiles.push({ id: row.id, objectKey: row.object_key });
      }
    }
    unreferencedObjects.sort((a, b) => a.createdAt.localeCompare(b.createdAt));

    const truncated =
      orphanFiles.length > limit ||
      tempFiles.length > limit ||
      unreferencedObjects.length > limit ||
      missingFiles.length > limit;
    return {
      dryRun: options.dryRun ?? true,
      deleteEnabled: this.sweepDeleteEnabled,
      bucket: STORAGE_BUCKET,
      bucketMissing: entries === null,
      scannedFiles,
      scannedObjects: objects.rows.length,
      referencedObjects,
      orphanFiles: orphanFiles.slice(0, limit),
      tempFiles: tempFiles.slice(0, limit),
      youngOrphanFiles,
      unreferencedObjects: unreferencedObjects.slice(0, limit),
      missingFiles: missingFiles.slice(0, limit),
      skippedEntries,
      truncated,
    };
  }

  /**
   * Run the sweep. Dry-run is the default and mutates nothing. A real run
   * requires STORAGE_SWEEP_DELETE_ENABLED=true plus an actor, refuses to
   * act when the bucket directory is missing or suspiciously empty (volume
   * not mounted), and rechecks every candidate immediately before deleting
   * it: orphan files must still have no metadata row, unreferenced objects
   * go through deleteObject's reference recheck.
   */
  async runSweep(options: StorageSweepOptions = {}): Promise<StorageSweepResult> {
    const dryRun = options.dryRun ?? true;
    const plan = await this.planSweep({ ...options, dryRun });
    const result: StorageSweepResult = {
      ...plan,
      deletedOrphanFiles: 0,
      deletedTempFiles: 0,
      deletedUnreferencedObjects: 0,
      errors: [],
    };
    if (dryRun) return result;
    if (!this.sweepDeleteEnabled) {
      throw new StorageError(403, "storage_sweep_delete_disabled");
    }
    if (!options.actorId) throw new StorageError(400, "actor_required");
    if (plan.bucketMissing) throw new StorageError(409, "storage_bucket_missing");
    if (plan.scannedObjects > 0 && plan.scannedFiles === 0) {
      throw new StorageError(409, "storage_volume_suspect_empty");
    }

    const orphanMinAgeMs = (options.orphanMinAgeHours ?? this.orphanMinAgeHours) * 3600_000;
    const tempMinAgeMs = (options.tempMinAgeHours ?? 1) * 3600_000;
    const nowMs = (options.now ?? new Date()).getTime();

    const deleteFile = async (
      candidate: SweepFileCandidate,
      minAgeMs: number,
      requireNoMetadata: boolean,
    ): Promise<boolean> => {
      if (candidate.name.includes("/") || candidate.name.includes("\\")) return false;
      const path = this.objectPath(candidate.name);
      const info = await lstat(path).catch(() => null);
      if (!info?.isFile() || nowMs - info.mtimeMs < minAgeMs) return false;
      if (requireNoMetadata) {
        const row = await this.pool.query(
          `SELECT 1 FROM storage_objects WHERE bucket = $1 AND object_key = $2`,
          [STORAGE_BUCKET, candidate.name],
        );
        if (row.rowCount) return false;
      }
      await unlink(path);
      return true;
    };

    for (const candidate of plan.orphanFiles) {
      try {
        if (await deleteFile(candidate, orphanMinAgeMs, true)) {
          result.deletedOrphanFiles += 1;
        }
      } catch {
        result.errors.push({ target: candidate.name, code: "orphan_delete_failed" });
      }
    }
    for (const candidate of plan.tempFiles) {
      try {
        if (await deleteFile(candidate, tempMinAgeMs, false)) {
          result.deletedTempFiles += 1;
        }
      } catch {
        result.errors.push({ target: candidate.name, code: "temp_delete_failed" });
      }
    }
    for (const candidate of plan.unreferencedObjects) {
      try {
        await this.deleteObject(candidate.id, options.actorId);
        result.deletedUnreferencedObjects += 1;
      } catch (error) {
        result.errors.push({
          target: candidate.id,
          code: error instanceof StorageError ? error.code : "object_delete_failed",
        });
      }
    }
    await audit(this.pool, options.actorId, "storage.sweep_completed", null, {
      deletedOrphanFiles: result.deletedOrphanFiles,
      deletedTempFiles: result.deletedTempFiles,
      deletedUnreferencedObjects: result.deletedUnreferencedObjects,
      errors: result.errors.length,
    });
    return result;
  }
}

export function publicStorageObject(row: StorageObjectRow) {
  return {
    id: row.id,
    bucket: row.bucket,
    contentType: row.content_type,
    sizeBytes: Number(row.size_bytes),
    sha256: row.sha256,
    originalFilename: row.original_filename,
    uploadedBy: row.uploaded_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    ref: `storage://${row.id}`,
  };
}
