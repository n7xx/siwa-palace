import { independentApiEnabled } from "@/lib/api/config";

export const MAX_MEDIA_BYTES = 10 * 1024 * 1024;
const ALLOWED = ["image/jpeg", "image/png", "image/webp", "image/avif", "video/mp4", "video/webm"];

export function mediaFileProblem(file: { type: string; size: number }): "type" | "size" | null {
  if (!ALLOWED.includes(file.type)) return "type";
  if (file.size <= 0 || file.size > MAX_MEDIA_BYTES) return "size";
  return null;
}

/**
 * Uploads an admin-chosen photo/video through the independent API and
 * returns the durable storage:// reference: gallery/category rows persist
 * it and public projections resolve a fresh short-lived signed URL per
 * response (signed links themselves expire in minutes and must never be
 * stored). With the cutover flag off there is no media backend, so the
 * upload fails closed instead of falling back to the legacy client.
 */
export async function uploadSiteMedia(
  file: File,
  onProgress?: (percent: number) => void,
): Promise<string> {
  const problem = mediaFileProblem(file);
  if (problem) throw new Error(`media_${problem}`);
  if (!independentApiEnabled()) throw new Error("media_backend_not_configured");
  const { apiUploadStorageObject } = await import("@/lib/api/contracts");
  return (await apiUploadStorageObject(file, onProgress)).ref;
}
