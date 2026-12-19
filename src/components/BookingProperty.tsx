import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import {
  ArrowUpRight,
  Camera,
  MapPin,
  Leaf,
  Bath,
  CigaretteOff,
  Ruler,
  BedDouble,
  Expand,
} from "lucide-react";
import { Button } from "./ui/button";
import { useStore } from "@/lib/store-context";
import { useI18n } from "@/lib/i18n";
import { useCopy } from "@/lib/site-copy";
import {
  importedText,
  listingRecord,
  useListingCopy,
  type ListingCopyKey,
} from "@/lib/booking-listing-copy";
import { listedRoom, listingPhoto } from "@/lib/booking-listing";
import type { Room } from "@/lib/types";
import { PlaceholderImage } from "./PlaceholderImage";
import { roomReferencePhotos } from "@/lib/room-reference-media";
import { RoomPhotoLink } from "./RoomPhotoLink";
import { DEST } from "@/lib/editorial-media";
import { galleryDisplayUrl } from "@/lib/media";
import { isGalleryItemPublic, sortGalleryItemsForDisplay } from "@/lib/gallery-categories";
import { DiscountBadge } from "./DiscountBadge";

const sectionLinks: { key: ListingCopyKey; hash: string }[] = [
  { key: "overview", hash: "property-overview" },
  { key: "rooms", hash: "property-rooms" },
];

function PropertySectionNav() {
  const l = useListingCopy();
  const c = useCopy();
  const [active, setActive] = useState("property-overview");
  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.find((entry) => entry.isIntersecting);
        if (visible) setActive(visible.target.id);
      },
      { rootMargin: "-150px 0px -55% 0px", threshold: 0 },
    );
    sectionLinks.forEach((section) => {
      const element = document.getElementById(section.hash);
      if (element) observer.observe(element);
    });
    return () => observer.disconnect();
  }, []);
  return (
    <nav
      aria-label={l("overview")}
      className="property-section-nav sticky z-40 border-b border-border bg-background/95 backdrop-blur-xl"
    >
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-6 px-5 lg:px-8">
        <div className="flex min-w-0 gap-4 overflow-x-auto sm:gap-8">
          {sectionLinks.map((section) => (
            <Button
              asChild
              key={section.hash}
              variant="ghost"
              className="property-section-link h-16 shrink-0 rounded-none px-0 hover:bg-transparent"
            >
              <a
                href={`#${section.hash}`}
                aria-current={active === section.hash ? "location" : undefined}
              >
                {l(section.key)}
              </a>
            </Button>
          ))}
        </div>
        <Button asChild variant="link" className="hidden shrink-0 px-0 sm:inline-flex">
          <Link to="/book">
            {c("nav.enquire")}
            <ArrowUpRight aria-hidden className="rtl:-scale-x-100" />
          </Link>
        </Button>
      </div>
    </nav>
  );
}

export function PropertyOverview() {
  const l = useListingCopy();
  const c = useCopy();
  const { data } = useStore();
  const { lang } = useI18n();
  const photos = sortGalleryItemsForDisplay(
    data.galleryCategories,
    data.gallery.filter(
      (photo) =>
        isGalleryItemPublic(data.galleryCategories, photo) &&
        !photo.sample &&
        galleryDisplayUrl(photo) &&
        !photo.isPlaceholder,
    ),
  ).slice(0, 5);
  return (
    <>
      <PropertySectionNav />
      <section id="property-overview" className="property-section border-b border-border">
        <div className="mx-auto max-w-7xl px-5 py-14 lg:px-8 lg:py-20">
          <div className="flex flex-wrap items-start justify-between gap-6">
            <div>
              <p className="section-eyebrow">{l("overview")}</p>
              <h2 className="mt-3 font-display text-4xl sm:text-5xl">{l("name")}</h2>
              <p className="mt-4 flex items-start gap-2 text-sm text-muted-foreground">
                <MapPin className="mt-0.5 shrink-0 text-copper" size={17} aria-hidden />
                {data.settings.contact.address &&
                data.settings.contact.address !== listingRecord("address").en
                  ? data.settings.contact.address
                  : c("contact.locationBody")}
              </p>
            </div>
          </div>
          <div className="mt-9 grid items-start gap-8 lg:grid-cols-12 lg:gap-12">
            <div className="property-photo-grid relative grid grid-cols-2 gap-2 lg:col-span-8 sm:grid-cols-4">
              {photos.length === 0 &&
                [DEST.zeitoun, DEST.reflection, DEST.dakrourDusk, DEST.palms, DEST.dunes].map(
                  (photo, i) => (
                    <Link
                      key={photo.id}
                      to="/gallery"
                      aria-label={`${c(photo.caption)} — ${c("gal.illustrative")}`}
                      className={`group relative overflow-hidden rounded-lg bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-copper ${i === 0 ? "col-span-2 row-span-2" : ""}`}
                    >
                      <img
                        src={photo.src}
                        srcSet={photo.srcSet}
                        sizes={
                          i === 0
                            ? "(max-width: 640px) calc(100vw - 2.5rem), (max-width: 1024px) 50vw, 42vw"
                            : "(max-width: 640px) 50vw, (max-width: 1024px) 25vw, 21vw"
                        }
                        alt={c(photo.caption)}
                        width={photo.w}
                        height={photo.h}
                        loading="lazy"
                        decoding="async"
                        fetchPriority="low"
                        className="h-full w-full object-cover transition-transform duration-700 motion-safe:group-hover:scale-105"
                      />
                      <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-ink/85 via-ink/35 to-transparent px-3 pb-3 pt-10 text-ink-foreground">
                        <span className="block text-xs font-medium leading-snug">
                          {c(photo.caption)}
                        </span>
                        <span className="mt-1 block text-[10px] leading-snug opacity-80">
                          {photo.credit}
                        </span>
                      </span>
                      {i === 0 && (
                        <span className="absolute start-3 top-3 rounded-full bg-ink/75 px-3 py-1.5 text-[11px] font-medium text-ink-foreground backdrop-blur">
                          {c("gal.illustrative")}
                        </span>
                      )}
                    </Link>
                  ),
                )}
              {photos.map((photo, i) => (
                <Link
                  key={photo.id}
                  to="/gallery"
                  aria-label={l("allPhotos")}
                  className={`group relative overflow-hidden rounded-lg bg-secondary ${i === 0 ? "col-span-2 row-span-2" : ""}`}
                >
                  <img
                    src={galleryDisplayUrl(photo)}
                    alt={importedText(photo.caption, lang)}
                    loading="lazy"
                    className="h-full w-full object-cover transition-transform duration-500 motion-safe:group-hover:scale-105"
                  />
                  <span className="photo-expand absolute end-3 top-3 grid size-8 place-items-center rounded-full bg-ink/50 text-ink-foreground opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
                    <Expand size={16} aria-hidden />
                  </span>
                  {i === 4 && (
                    <span className="absolute inset-x-0 bottom-0 flex items-center justify-center gap-2 bg-ink/80 px-3 py-3 text-sm text-ink-foreground">
                      <Camera size={16} aria-hidden />
                      {l("allPhotos")}
                    </span>
                  )}
                </Link>
              ))}
            </div>
            <div className="flex min-w-0 flex-col lg:col-span-4">
              <div className="flex items-center gap-3">
                <MapPin className="shrink-0 text-copper" size={24} strokeWidth={1.4} aria-hidden />
                <h3 className="font-display text-3xl">{c("contact.location")}</h3>
              </div>
              <p className="mt-5 text-base leading-relaxed text-muted-foreground">
                {c("stay.lead")}
              </p>
              <p className="mt-5 flex items-start gap-2 border-t border-border pt-5 text-sm">
                <MapPin className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
                {c("contact.locationBody")}
              </p>
              <Button
                asChild
                variant="hospitality"
                className="mt-6 h-auto min-h-12 justify-between whitespace-normal px-5 py-3"
              >
                <Link to="/book">
                  {c("nav.enquire")}
                  <ArrowUpRight className="shrink-0 rtl:-scale-x-100" aria-hidden />
                </Link>
              </Button>
              <p className="mt-4 text-xs leading-relaxed text-muted-foreground">{l("ratesNote")}</p>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}

export function ListedRoomCard({ room }: { room: Room }) {
  const l = useListingCopy();
  const c = useCopy();
  const { lang } = useI18n();
  const spec = listedRoom(room.id);
  if (!spec) return null;
  const cover = listingPhoto(spec.coverId);
  const realPhotos = room.images.filter((photo) => photo.url && !photo.isPlaceholder);
  const url = realPhotos.find((photo) => photo.url === cover)?.url ?? realPhotos[0]?.url;
  const reference = url ? null : roomReferencePhotos(room.category)[0];
  return (
    <article className="room-card listed-room-card flex h-full min-w-0 flex-col">
      <RoomPhotoLink
        to="/rooms/$roomId"
        params={{ roomId: room.id }}
        className="group relative block min-w-0 overflow-hidden bg-secondary"
        name={importedText(room.name, lang)}
        hasRealPhoto={!!url}
      >
        {url ? (
          <img
            src={url}
            alt={importedText(room.name, lang)}
            loading="lazy"
            className="aspect-[16/10] w-full object-cover transition-transform duration-500 motion-safe:group-hover:scale-105"
          />
        ) : reference ? (
          <>
            <img
              src={reference.url}
              srcSet={reference.srcSet}
              sizes="(max-width: 768px) 100vw, 33vw"
              width={reference.w}
              height={reference.h}
              alt=""
              loading="lazy"
              decoding="async"
              className="aspect-[16/10] w-full object-cover transition-transform duration-500 motion-safe:group-hover:scale-105"
            />
            <span className="absolute start-3 top-3 rounded-full bg-ink/75 px-2.5 py-1 text-[11px] font-medium text-ink-foreground">
              {c("room.photoBadge")}
            </span>
          </>
        ) : (
          <PlaceholderImage className="aspect-[16/10] w-full" />
        )}
        {realPhotos.length > 0 && (
          <span className="absolute bottom-4 end-4 flex items-center gap-2 rounded-md bg-ink/80 px-3 py-2 text-xs text-ink-foreground">
            <Camera size={15} aria-hidden />
            {realPhotos.length}
          </span>
        )}
      </RoomPhotoLink>
      <div className="flex min-w-0 flex-col p-5 sm:p-6">
        <h3 className="font-display text-3xl leading-tight">
          <Link
            to="/rooms/$roomId"
            params={{ roomId: room.id }}
            className="transition-colors hover:text-copper"
          >
            {importedText(room.name, lang)}
          </Link>
        </h3>
        <div className="mt-4 grid grid-cols-2 gap-3 rounded-md bg-secondary/20 p-3">
          <div className="min-w-0">
            <p className="flex items-center gap-2 text-xs text-muted-foreground">
              <BedDouble size={16} className="shrink-0 text-copper" aria-hidden />
              {l("rooms")}
            </p>
            <p className="mt-2 text-sm font-medium">
              {l(spec.beds === 1 ? "oneBed" : spec.beds === 2 ? "twoBeds" : "threeBeds")}
            </p>
          </div>
          <div className="min-w-0 border-s border-border ps-3">
            <p className="flex items-center gap-2 text-xs text-muted-foreground">
              <Ruler size={16} className="shrink-0 text-copper" aria-hidden />
              {l("area")}
            </p>
            <p className="mt-2 text-sm font-medium">
              {spec.areaM2 ? (
                <bdi>{spec.areaM2} m²</bdi>
              ) : (
                <span className="text-muted-foreground">{l("areaUnknown")}</span>
              )}
            </p>
          </div>
        </div>
        <DiscountBadge
          category={room}
          originalNightlyMinor={
            room.baseRateUSD > 0 ? Math.round(room.baseRateUSD * 100) : undefined
          }
          className="mt-4 self-start"
        />
        <p className="mt-5 text-sm leading-relaxed text-muted-foreground">
          {importedText(room.description, lang)}
        </p>
        <ul className="mt-4 grid gap-2 text-xs">
          {spec.amenities
            .filter((key) => ["privateBathroom", "gardenView", "nonSmoking"].includes(key))
            .map((key) => {
              const Icon =
                key === "privateBathroom" ? Bath : key === "gardenView" ? Leaf : CigaretteOff;
              return (
                <li key={key} className="flex items-center gap-2">
                  <Icon size={16} strokeWidth={1.6} className="shrink-0 text-copper" aria-hidden />
                  {l(key)}
                </li>
              );
            })}
        </ul>
        <div className="mt-auto pt-5">
          <p className="border-t border-border pt-4 text-xs leading-relaxed text-muted-foreground">
            {l("roomNote")}
          </p>
          <div className="mt-5 grid gap-2">
            <Button
              asChild
              variant="hospitality"
              className="h-auto min-h-12 w-full justify-between whitespace-normal px-4 py-3"
            >
              <Link to="/book">
                {c("nav.enquire")}
                <ArrowUpRight className="shrink-0 rtl:-scale-x-100" aria-hidden />
              </Link>
            </Button>
            <Button
              asChild
              variant="ghost"
              className="h-auto min-h-10 w-full justify-between whitespace-normal px-4 py-2 text-primary"
            >
              <Link to="/rooms/$roomId" params={{ roomId: room.id }}>
                {c("stay.details")}
                <ArrowUpRight aria-hidden className="shrink-0 rtl:-scale-x-100" />
              </Link>
            </Button>
          </div>
        </div>
      </div>
    </article>
  );
}
