import { useStore } from "@/lib/store-context";
import { galleryDisplayUrl, resolveMedia, MEDIA_SLOTS } from "@/lib/media";
import { useI18n } from "@/lib/i18n";
import { photoCaptionText } from "@/lib/booking-listing-copy";

/** Shared owner-managed photography for guest sign-in and account surfaces. */
export function GuestPropertyBackdrop() {
  const { data } = useStore();
  const { lang } = useI18n();
  const photo = resolveMedia(data, MEDIA_SLOTS.hero);
  return (
    <>
      {photo && (
        <img
          src={galleryDisplayUrl(photo)}
          alt={photoCaptionText(photo.caption, lang, "Siwa Palace, Siwa Oasis")}
          className="absolute inset-0 h-full w-full object-cover"
          fetchPriority="high"
        />
      )}
      <div className="guest-photo-scrim absolute inset-0" aria-hidden />
    </>
  );
}
