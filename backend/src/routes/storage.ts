import type { Readable } from "node:stream";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { clientIp, consumeRateLimit, deny, requireAdmin, requireStaff } from "../identity.js";
import {
  MAX_SIGNED_URL_TTL_SECONDS,
  MAX_VIDEO_BYTES,
  StorageError,
  publicStorageObject,
  sanitizeFilename,
} from "../storage.js";
import type { RouteContext } from "./context.js";
import { parsePagination } from "../pagination.js";

const signSchema = z
  .object({
    expiresInSeconds: z.number().int().min(1).max(MAX_SIGNED_URL_TTL_SECONDS).optional(),
  })
  .strict();

const UUID = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

function storageFailure(reply: Parameters<typeof deny>[0], error: unknown) {
  if (error instanceof StorageError) return deny(reply, error.status, error.code);
  throw error;
}

/**
 * Storage authorization: list/sign/delete are admin-only. Staff may upload
 * an image for their own team-profile avatar; video and media management
 * remain admin-only. Downloads
 * require a valid short-lived signature and nothing else, so a signed URL
 * works in an <img> tag but expires within 5 minutes and cannot be extended.
 */
export function registerStorageRoutes(app: FastifyInstance, ctx: RouteContext): void {
  app.post("/api/admin/storage/objects", { bodyLimit: MAX_VIDEO_BYTES }, async (req, reply) => {
    const body = req.body as Readable | undefined;
    const identity = await requireStaff(ctx.auth, ctx.pool, req, reply);
    if (!identity) {
      body?.destroy();
      return;
    }
    const allowed = await consumeRateLimit(ctx.pool, `storage-upload:${identity.userId}`, 60, 600);
    if (!allowed) {
      body?.destroy();
      return deny(reply, 429, "rate_limited");
    }
    if (!body || typeof body.pipe !== "function") {
      return deny(reply, 415, "unsupported_media_type");
    }
    const declaredForStaff = String(req.headers["content-type"] ?? "")
      .split(";")[0]
      ?.trim()
      .toLowerCase();
    if (
      !identity.roles.includes("admin") &&
      !["image/jpeg", "image/png", "image/webp", "image/avif"].includes(declaredForStaff ?? "")
    ) {
      body.destroy();
      return deny(reply, 403, "admin_required");
    }
    const query = req.query as { filename?: string };
    const declaredType = String(req.headers["content-type"] ?? "")
      .split(";")[0]
      ?.trim()
      .toLowerCase();
    try {
      const row = await ctx.storage.upload(
        body,
        declaredType ?? "",
        query.filename ?? "upload",
        identity.userId,
      );
      return reply.code(201).send({
        object: publicStorageObject(row),
        signedUrl: ctx.storage.signPath(row.id),
        expiresInSeconds: MAX_SIGNED_URL_TTL_SECONDS,
      });
    } catch (error) {
      return storageFailure(reply, error);
    }
  });

  app.get("/api/admin/storage/objects", async (req, reply) => {
    const identity = await requireAdmin(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    const { limit, offset } = parsePagination(req.query as { limit?: string; offset?: string }, 50);
    const rows = await ctx.storage.listObjects(limit, offset);
    return { objects: rows.map(publicStorageObject), limit, offset };
  });

  app.get("/api/admin/storage/objects/:id", async (req, reply) => {
    const identity = await requireAdmin(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    const { id } = req.params as { id: string };
    if (!UUID.test(id)) return deny(reply, 404, "object_not_found");
    const row = await ctx.storage.getObject(id.toLowerCase());
    if (!row) return deny(reply, 404, "object_not_found");
    return { object: publicStorageObject(row) };
  });

  app.post("/api/admin/storage/objects/:id/sign", async (req, reply) => {
    const identity = await requireAdmin(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    const { id } = req.params as { id: string };
    const parsed = signSchema.safeParse(req.body ?? {});
    if (!parsed.success) return deny(reply, 400, "invalid_sign_request");
    if (!UUID.test(id)) return deny(reply, 404, "object_not_found");
    const row = await ctx.storage.getObject(id.toLowerCase());
    if (!row) return deny(reply, 404, "object_not_found");
    const ttl = parsed.data.expiresInSeconds ?? MAX_SIGNED_URL_TTL_SECONDS;
    return {
      signedUrl: ctx.storage.signPath(row.id, ttl),
      expiresInSeconds: ttl,
    };
  });

  app.delete("/api/admin/storage/objects/:id", async (req, reply) => {
    const identity = await requireAdmin(ctx.auth, ctx.pool, req, reply);
    if (!identity) return;
    const { id } = req.params as { id: string };
    if (!UUID.test(id)) return deny(reply, 404, "object_not_found");
    try {
      await ctx.storage.deleteObject(id.toLowerCase(), identity.userId);
      return reply.code(204).send();
    } catch (error) {
      return storageFailure(reply, error);
    }
  });

  app.get("/api/storage/objects/:id/download", async (req, reply) => {
    const { id } = req.params as { id: string };
    const query = req.query as { exp?: string; sig?: string };
    if (!UUID.test(id) || !ctx.storage.verifySignature(id.toLowerCase(), query.exp, query.sig)) {
      return deny(reply, 403, "invalid_or_expired_signature");
    }
    const allowed = await consumeRateLimit(ctx.pool, `storage-download:${clientIp(req)}`, 600, 60);
    if (!allowed) return deny(reply, 429, "rate_limited");
    try {
      const { row, stream, size } = await ctx.storage.openDownload(id.toLowerCase());
      const filename = sanitizeFilename(row.original_filename || `${row.id}`);
      return reply
        .header("content-type", row.content_type)
        .header("content-length", size)
        .header("content-disposition", `inline; filename="${filename.replace(/"/g, "_")}"`)
        .header("cache-control", "private, max-age=60")
        .send(stream);
    } catch (error) {
      return storageFailure(reply, error);
    }
  });
}
