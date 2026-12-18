import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { PlaceholderImage } from "@/components/PlaceholderImage";
import { independentApiEnabled } from "@/lib/api/config";
import { apiSignStorageObject, storageObjectIdFromRef } from "@/lib/api/contracts";
import { isRenderableMediaUrl } from "@/lib/legacy-media";

/**
 * Admin gallery preview. Persisted gallery rows keep the durable
 * storage:// reference; a browser cannot render that, so in cutover
 * mode the reference is exchanged for a fresh signed download path
 * (admin-only endpoint, 5-minute TTL). The signed path is cached for
 * 4 minutes per object and never written back into the gallery model,
 * so saving the item keeps the storage:// reference unchanged.
 * Non-storage URLs (https, local placeholder) render as before, and a
 * failed or pending sign shows the placeholder instead of a broken
 * image.
 */
export function GalleryMediaPreview({
  url,
  type,
  alt,
  placeholderLabel,
  className = "h-full w-full object-cover",
  placeholderClassName = "h-full w-full",
}: {
  url: string;
  type: "image" | "video";
  alt: string;
  placeholderLabel?: string;
  className?: string;
  placeholderClassName?: string;
}) {
  const objectId = storageObjectIdFromRef(url);
  const signed = useQuery({
    queryKey: ["admin-storage-sign", objectId],
    queryFn: () => apiSignStorageObject(objectId as string),
    enabled: objectId !== null && independentApiEnabled(),
    staleTime: 4 * 60 * 1000,
    gcTime: 4 * 60 * 1000,
    retry: 1,
  });

  const src = objectId !== null ? signed.data : url;
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  useEffect(() => setFailedSrc(null), [src]);
  if (!src || !isRenderableMediaUrl(src) || failedSrc === src) {
    return (
      <PlaceholderImage
        className={placeholderClassName}
        {...(placeholderLabel !== undefined ? { label: placeholderLabel } : {})}
      />
    );
  }
  if (type === "video") {
    return (
      <video
        src={src}
        className={className}
        preload="metadata"
        muted
        onError={() => setFailedSrc(src)}
      />
    );
  }
  return (
    <img
      src={src}
      alt={alt}
      className={className}
      loading="lazy"
      decoding="async"
      onError={() => setFailedSrc(src)}
    />
  );
}
