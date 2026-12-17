import { loadLegacySupabase } from "./supabase-config";
import { independentApiEnabled } from "@/lib/api/config";

export const MEDIA_BUCKET = "site-media";
export const MAX_MEDIA_BYTES = 10 * 1024 * 1024;
const ALLOWED = ["image/jpeg", "image/png", "image/webp", "image/avif", "video/mp4", "video/webm"];
/** Ten years: website photos are long-lived; the bucket stays private and only admins can write. */
const LINK_SECONDS = 60 * 60 * 24 * 365 * 10;

export function mediaFileProblem(file: { type: string; size: number }): "type" | "size" | null {
  if (!ALLOWED.includes(file.type)) return "type";
  if (file.size <= 0 || file.size > MAX_MEDIA_BYTES) return "size";
  return null;
}

/**
 * Uploads an admin-chosen photo/video.
 * Legacy mode returns a long-lived signed link. Independent API mode
 * returns the durable storage:// reference: gallery/category rows
 * persist it and public projections resolve a fresh short-lived
 * signed URL per response (signed links themselves expire in minutes
 * and must never be stored).
 */
export async function uploadSiteMedia(file: File): Promise<string> {
  const problem = mediaFileProblem(file);
  if (problem) throw new Error(`media_${problem}`);
  if (independentApiEnabled()) {
    const { apiUploadStorageObject } = await import("@/lib/api/contracts");
    return (await apiUploadStorageObject(file)).ref;
  }
  const ext =
    file.name
      .split(".")
      .pop()
      ?.toLowerCase()
      .replace(/[^a-z0-9]/g, "") || "bin";
  const path = `gallery/${crypto.randomUUID()}.${ext}`;
  const supabase = await loadLegacySupabase();
  const up = await supabase.storage
    .from(MEDIA_BUCKET)
    .upload(path, file, { contentType: file.type, upsert: false });
  if (up.error) throw up.error;
  const signed = await supabase.storage.from(MEDIA_BUCKET).createSignedUrl(path, LINK_SECONDS);
  if (signed.error || !signed.data) throw signed.error ?? new Error("media_link");
  return signed.data.signedUrl;
}
