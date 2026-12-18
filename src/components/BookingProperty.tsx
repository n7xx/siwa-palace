import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import {
  ArrowUpRight,
  Camera,
  MapPin,
  Waves,
  Utensils,
  Car,
  Leaf,
  Clock,
  PawPrint,
  Bath,
  CigaretteOff,
  Ruler,
  BedDouble,
  Expand,
  LogIn,
  LogOut,
  CalendarDays,
  Users,
  CircleCheck,
  PartyPopper,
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
import { listedRoom, listingPhoto, listingFacilities } from "@/lib/booking-listing";
import type { Room } from "@/lib/types";
import { PlaceholderImage } from "./PlaceholderImage";
import { roomReferencePhotos } from "@/lib/room-reference-media";
import { RoomPhotoLink } from "./RoomPhotoLink";
import { DEST } from "@/lib/editorial-media";

const sectionLinks: { key: ListingCopyKey; hash: string }[] = [
  { key: "overview", hash: "property-overview" },
  { key: "rooms", hash: "property-rooms" },
  { key: "facilities", hash: "property-facilities" },
  { key: "policies", hash: "property-policies" },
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
  const photos = data.gallery
    .filter((photo) => photo.visible && !photo.sample && photo.url && !photo.isPlaceholder)
    .sort((a, b) => a.order - b.order)
    .slice(0, 5);
  const overview = data.content.find(
    (block) => block.key === "home.listing" && block.status === "published",
  );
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
                {data.settings.contact.address === listingRecord("address").en
                  ? l("address")
                  : data.settings.contact.address}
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
                    src={photo.url}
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
                <h3 className="font-display text-3xl">{l("location")}</h3>
              </div>
              {overview && (
                <p className="mt-5 text-base leading-relaxed text-muted-foreground">
                  {importedText(overview.body, lang)}
                </p>
              )}
              <p className="mt-5 flex items-start gap-2 border-t border-border pt-5 text-sm">
                <MapPin className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
                {l("distance")}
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
              {l(spec.beds === 2 ? "twoBeds" : "threeBeds")}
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

function FacilityIcon({ name }: { name: ListingCopyKey }) {
  const Icon = ["pool", "hotTub", "spring"].includes(name)
    ? Waves
    : ["restaurant", "bar", "breakfast"].includes(name)
      ? Utensils
      : ["parking", "transfer"].includes(name)
        ? Car
        : name === "pets"
          ? PawPrint
          : name === "reception"
            ? Clock
            : Leaf;
  return <Icon size={21} strokeWidth={1.5} className="shrink-0 text-primary" aria-hidden />;
}

export function PropertyFacilities() {
  const l = useListingCopy();
  const { data } = useStore();
  const { lang } = useI18n();
  const photo = data.gallery
    .filter(
      (p) => p.visible && !p.sample && p.url && !p.isPlaceholder && p.category === "experience",
    )
    .sort((a, b) => a.order - b.order)[0];
  return (
    <section
      id="property-facilities"
      className="property-section facilities-section border-y border-border bg-secondary/25"
    >
      <div className="mx-auto grid max-w-7xl gap-10 px-5 py-16 lg:grid-cols-12 lg:gap-14 lg:px-8 lg:py-24">
        <div className="lg:col-span-4">
          <p className="section-eyebrow">{l("name")}</p>
          <h2 className="mt-4 font-display text-4xl sm:text-5xl">{l("facilities")}</h2>
          {photo && (
            <figure className="mt-8">
              <Link to="/gallery" className="group block overflow-hidden rounded-lg">
                <img
                  src={photo.url}
                  alt={importedText(photo.caption, lang)}
                  loading="lazy"
                  className="aspect-[4/3] w-full object-cover transition-transform duration-700 motion-safe:group-hover:scale-105"
                />
              </Link>
              <figcaption className="mt-3 text-xs text-muted-foreground">
                {importedText(photo.caption, lang)}
              </figcaption>
            </figure>
          )}
        </div>
        <ul className="grid content-start gap-x-8 sm:grid-cols-2 lg:col-span-8 lg:pt-1">
          {listingFacilities.map((key) => (
            <li
              key={key}
              className="flex min-h-20 items-center gap-4 border-b border-border py-4 text-sm"
            >
              <span className="grid size-11 shrink-0 place-items-center rounded-lg bg-background">
                <FacilityIcon name={key} />
              </span>
              <span className="font-medium">{l(key)}</span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

export function PropertyPolicies() {
  const l = useListingCopy();
  const c = useCopy();
  const rows: { key: ListingCopyKey; body?: ListingCopyKey; icon: typeof Clock }[] = [
    { key: "cancellation", body: "cancellationBody", icon: CalendarDays },
    { key: "children", body: "childrenBody", icon: Users },
    { key: "pets", icon: PawPrint },
    { key: "age", icon: CircleCheck },
    { key: "parties", icon: PartyPopper },
  ];
  return (
    <section id="property-policies" className="property-section border-b border-border">
      <div className="mx-auto grid max-w-7xl gap-10 px-5 py-16 lg:grid-cols-12 lg:gap-14 lg:px-8 lg:py-24">
        <div className="lg:col-span-4">
          <p className="section-eyebrow">{l("name")}</p>
          <h2 className="mt-4 font-display text-4xl sm:text-5xl">{l("policies")}</h2>
          <Button asChild variant="link" className="mt-5 px-0">
            <Link to="/faq">
              {c("nav.faq")}
              <ArrowUpRight aria-hidden className="rtl:-scale-x-100" />
            </Link>
          </Button>
        </div>
        <div className="lg:col-span-8">
          <div className="grid gap-6 border-y border-border py-6 sm:grid-cols-2">
            {(
              [
                { key: "checkIn", body: "checkInWindow", icon: LogIn },
                { key: "checkOut", body: "checkOutWindow", icon: LogOut },
              ] as const
            ).map((row) => (
              <div key={row.key} className="flex items-start gap-4">
                <span className="grid size-11 shrink-0 place-items-center rounded-lg bg-secondary/50 text-primary">
                  <row.icon size={20} aria-hidden />
                </span>
                <div>
                  <p className="text-sm text-muted-foreground">{l(row.key)}</p>
                  <p className="mt-1 text-2xl font-medium">
                    <bdi>{l(row.body)}</bdi>
                  </p>
                </div>
              </div>
            ))}
          </div>
          <div>
            {rows.map((row) => (
              <div
                key={row.key}
                className="grid gap-3 border-b border-border py-6 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.8fr)]"
              >
                <p className="flex items-start gap-3 text-sm font-medium">
                  <row.icon
                    size={19}
                    strokeWidth={1.5}
                    className="mt-0.5 shrink-0 text-primary"
                    aria-hidden
                  />
                  {l(row.key)}
                </p>
                <p
                  className={`text-sm leading-relaxed text-muted-foreground ${row.body ? "" : "hidden"}`}
                >
                  {row.body ? l(row.body) : null}
                </p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

export function PropertyFactsBar({ className = "" }: { className?: string }) {
  const l = useListingCopy();
  const { data } = useStore();
  const address =
    data.settings.contact.address && data.settings.contact.address !== listingRecord("address").en
      ? data.settings.contact.address
      : l("address");
  const facts: { icon: typeof Clock; label: string; value: string }[] = [
    { icon: PawPrint, label: l("petsQuestion"), value: l("pets") },
    { icon: Clock, label: l("checkIn"), value: l("checkInWindow") },
    { icon: Clock, label: l("checkOut"), value: l("checkOutWindow") },
    { icon: MapPin, label: l("location"), value: l("distance") },
  ];
  return (
    <section
      aria-label={l("overview")}
      className={`border-y border-border bg-secondary/20 ${className}`}
    >
      <div className="mx-auto max-w-7xl px-5 py-6 lg:px-8 lg:py-8">
        <div className="property-facts grid gap-x-6 gap-y-5 sm:grid-cols-2 lg:grid-cols-4">
          {facts.map((f) => (
            <div key={f.label} className="flex min-w-0 items-start gap-3">
              <span className="grid size-10 shrink-0 place-items-center rounded-lg border border-border bg-background/70 text-copper">
                <f.icon size={20} strokeWidth={1.5} aria-hidden />
              </span>
              <div className="min-w-0">
                <p className="text-xs leading-relaxed text-muted-foreground">{f.label}</p>
                <p className="mt-1 text-base font-medium leading-snug">{f.value}</p>
              </div>
            </div>
          ))}
        </div>
        <p className="mt-6 flex items-start gap-2 border-t border-border pt-4 text-xs text-muted-foreground">
          <MapPin size={14} className="mt-0.5 shrink-0 text-copper" aria-hidden />
          {address}
        </p>
      </div>
    </section>
  );
}
