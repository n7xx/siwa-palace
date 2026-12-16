import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, rename, stat, unlink } from "node:fs/promises";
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

export class StorageService {
  readonly root: string;
  private readonly signingKey: Buffer;

  constructor(
    private readonly pool: Pool,
    config: BackendConfig,
  ) {
    this.root = resolve(config.storageRoot?.trim() || "storage-data");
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

  /** Replace a storage:// reference with a fresh signed path; pass others through. */
  resolvePublicUrl(value: unknown): unknown {
    const id = parseStorageRef(value);
    return id ? this.signPath(id) : value;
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
        ORDER BY created_at DESC LIMIT $2 OFFSET $3`,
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
      const refs = await client.query<{ gallery: string; categories: string }>(
        `SELECT
           (SELECT count(*)::text FROM gallery_items WHERE storage_object_id = $1) AS gallery,
           (SELECT count(*)::text FROM room_categories
             WHERE photos @> ARRAY[$2]::text[]) AS categories`,
        [id, `storage://${id}`],
      );
      if (Number(refs.rows[0]?.gallery ?? 0) > 0 || Number(refs.rows[0]?.categories ?? 0) > 0) {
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
