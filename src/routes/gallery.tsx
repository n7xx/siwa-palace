import {
  brandImageMetadata,
  breadcrumbJsonLd,
  canonicalMetadata,
  pageSocialMetadata,
} from "@/lib/social-metadata";
import { useInterfaceCopy } from "@/lib/interface-copy";
import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PageShell, PageIntro } from "@/components/SiteChrome";
import { useCopy } from "@/lib/site-copy";

import { DEST, DEST_LIST } from "@/lib/editorial-media";
import { ROOM_REFERENCES } from "@/lib/room-reference-media";
import { useStore } from "@/lib/store-context";
import { Button } from "@/components/ui/button";
import { Camera, Maximize2, ChevronLeft, ChevronRight, X, Play, Pause } from "lucide-react";
import { useI18n, pick } from "@/lib/i18n";
import { importedText, useListingCopy } from "@/lib/booking-listing-copy";
import { isRenderableMediaUrl } from "@/lib/legacy-media";
import { galleryDisplayUrl, resolveMedia, MEDIA_SLOTS } from "@/lib/media";
import { useGalleryAutoplay } from "@/hooks/use-gallery-autoplay";
import { useFocusTrap } from "@/hooks/use-focus-trap";

export const Route = createFileRoute("/gallery")({
  head: () => ({
    meta: [
      ...brandImageMetadata(),
      ...canonicalMetadata("/gallery").meta,
      { title: "Gallery — Siwa Palace & Siwa Oasis" },
      {
        name: "description",
        content:
          "Illustrative views of Siwa Oasis landscapes for Siwa Palace: palm groves, salt lakes, springs, dunes and kershef architecture. Owner hotel photographs are shown when available.",
      },
      ...pageSocialMetadata(
        "Gallery — Siwa Palace",
        "Illustrative Siwa Oasis landscapes: palm groves, salt lakes, springs and earthen architecture. Owner hotel photographs are shown when available.",
      ),
    ],
    links: canonicalMetadata("/gallery").links,
    scripts: [breadcrumbJsonLd("/gallery", "Gallery")],
  }),
  component: GalleryPage,
});

interface Item {
  id: string;
  src: string;
  srcSet?: string | undefined;
  w?: number | undefined;
  h?: number | undefined;
  alt: string;
  caption: string;
  group: "property" | "oasis" | "reference";
  room?: boolean;
  credit?: string;
  source?: string;
}
type Filter = "all" | "property" | "rooms" | "oasis";

function GalleryPage() {
  const ui = useInterfaceCopy();
  const c = useCopy();
  const l = useListingCopy();
  const { lang } = useI18n();
  const { data, refresh } = useStore();
  const [filter, setFilter] = useState<Filter>("all");
  const [open, setOpen] = useState<number | null>(null);
  const [failedSrcs, setFailedSrcs] = useState<ReadonlySet<string>>(new Set());
  const retriedIds = useRef<ReadonlySet<string>>(new Set());
  // Owner photos use signed URLs that expire in minutes; a lazy image
  // reached late fails with an expired signature, not a missing photo.
  // Refresh public data once per item to mint a fresh link instead of
  // hiding the owner's photograph for the rest of the visit.
  const onImageError = useCallback(
    (item: Item) => {
      if (item.src.startsWith("/api/storage/objects/") && !retriedIds.current.has(item.id)) {
        retriedIds.current = new Set(retriedIds.current).add(item.id);
        void refresh();
        return;
      }
      setFailedSrcs((prev) => new Set(prev).add(item.src));
    },
    [refresh],
  );
  const lightboxRef = useRef<HTMLDivElement>(null);
  // The lightbox is a hand-rolled aria-modal dialog, so it must trap Tab
  // and return focus to the thumbnail on close like the Radix dialogs do.
  useFocusTrap(open !== null, lightboxRef);

  const all = useMemo<Item[]>(() => {
    const owner: Item[] = data.gallery
      .filter(
        (g) =>
          g.visible &&
          isRenderableMediaUrl(galleryDisplayUrl(g)) &&
          !g.isPlaceholder &&
          g.type === "image",
      )
      .sort((a, b) => a.order - b.order)
      .map((g) => ({
        id: g.id,
        src: galleryDisplayUrl(g),
        alt: importedText(g.caption, lang),
        caption: importedText(g.caption, lang),
        group: g.sample ? "reference" : "property",
        room: g.category === "rooms",
      }));
    const roomPhotos: Item[] = data.rooms
      .filter((room) => room.active)
      .flatMap((room) =>
        room.images
          .filter((photo) => isRenderableMediaUrl(photo.url) && !photo.isPlaceholder)
          .map((photo) => ({
            id: `${room.id}-${photo.id}`,
            src: photo.url,
            alt: importedText(room.name, lang),
            caption: importedText(room.name, lang),
            group: room.sample ? ("reference" as const) : ("property" as const),
            room: true,
          })),
      );
    // Temporary licensed room references join the gallery only while no
    // owner room photograph exists, so real owner photos replace them
    // instead of mixing with illustrative stock.
    const references: Item[] =
      roomPhotos.length > 0
        ? []
        : ROOM_REFERENCES.map((photo) => ({
            id: photo.id,
            src: photo.url,
            srcSet: photo.srcSet,
            w: photo.w,
            h: photo.h,
            alt: photo.alt,
            caption: photo.alt,
            group: "reference" as const,
            room: true,
            credit: photo.credit,
            source: photo.source,
          }));
    const dest: Item[] = DEST_LIST.map((d) => ({
      id: d.id,
      src: d.src,
      srcSet: d.srcSet,
      w: d.w,
      h: d.h,
      alt: c(d.caption),
      caption: c(d.caption),
      group: "oasis",
      credit: d.credit,
      ...(d.source ? { source: d.source } : {}),
    }));
    return [...roomPhotos, ...owner, ...references, ...dest].filter(
      (item, index, collection) =>
        collection.findIndex((other) => other.src === item.src) === index,
    );
  }, [data.gallery, data.rooms, lang, c]);
  const visible = all.filter((item) => !failedSrcs.has(item.src));
  const items =
    filter === "all"
      ? visible
      : visible.filter((i) => (filter === "rooms" ? i.room : i.group === filter));
  const hasOwner = visible.some((i) => i.group === "property");
  const hasReferences = visible.some((i) => i.group === "reference" && i.room);
  const photograph = resolveMedia(data, MEDIA_SLOTS.hero);

  const step = useCallback(
    (d: number) =>
      setOpen((o) => (o === null || items.length < 2 ? o : (o + d + items.length) % items.length)),
    [items.length],
  );
  const advance = useCallback(() => step(1), [step]);
  const { playing, toggle, pause } = useGalleryAutoplay({
    open: open !== null,
    index: open,
    count: items.length,
    advance,
  });
  const browse = useCallback(
    (direction: number) => {
      pause();
      step(direction);
    },
    [pause, step],
  );
  useEffect(() => {
    if (open === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(null);
      if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
        e.preventDefault();
        browse(
          e.key === "ArrowRight"
            ? document.dir === "rtl"
              ? -1
              : 1
            : document.dir === "rtl"
              ? 1
              : -1,
        );
      }
    };
    window.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [open, browse]);

  const cur = open !== null ? items[open] : null;
  return (
    <PageShell overlay>
      <PageIntro
        eyebrow={l("name")}
        title={c("gal.title")}
        lead={hasOwner ? c("gal.lead") : c("gal.leadIllustrative").trim() || c("gal.awaiting")}
        image={{
          src: galleryDisplayUrl(photograph) || DEST.salt.src,
          srcSet: photograph ? undefined : DEST.salt.srcSet,
          alt: photograph ? importedText(photograph.caption, lang) : c("img.salt"),
        }}
      />
      <p className="bg-secondary px-5 py-3 text-center text-xs text-muted-foreground">
        {photograph ? l("photos") : c("gal.illustrative")}
      </p>
      <section className="mx-auto max-w-7xl px-5 py-14 lg:px-8">
        <div className="mb-8 flex flex-wrap items-end justify-between gap-6">
          <div>
            <p className="section-eyebrow">{c("home.galleryEyebrow")}</p>
            <h2 className="mt-3 font-display text-4xl">{c("home.galleryTitle")}</h2>
          </div>
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Camera size={20} aria-hidden />
            {visible.length} · {c("nav.gallery")}
          </p>
        </div>
        {hasReferences && (
          <p className="mb-8 border-y border-border py-5 text-sm text-muted-foreground">
            {c("room.photoNote")}
          </p>
        )}
        {
          <div className="mb-8 flex flex-wrap gap-2" role="group">
            {(["all", "rooms", "property", "oasis"] as const).map((k) => (
              <Button
                key={k}
                variant={filter === k ? "default" : "outline"}
                aria-pressed={filter === k}
                onClick={() => {
                  setOpen(null);
                  setFilter(k);
                }}
                className="h-11"
              >
                {c(
                  k === "all"
                    ? "gal.all"
                    : k === "rooms"
                      ? "room.photos"
                      : k === "property"
                        ? "gal.property"
                        : "gal.oasis",
                )}
              </Button>
            ))}
          </div>
        }
        {items.length === 0 && (
          <p className="border-y border-border py-12 text-muted-foreground">{c("gal.awaiting")}</p>
        )}
        <div className="columns-1 gap-4 sm:columns-2 lg:columns-3">
          {items.map((it, i) => (
            <figure key={it.id} className="mb-4 break-inside-avoid">
              <Button
                variant="ghost"
                onClick={() => setOpen(i)}
                className="gallery-photo group relative block h-auto w-full overflow-hidden bg-sand p-0"
                aria-label={`${c("gal.open")}: ${it.alt}`}
              >
                <img
                  src={it.src}
                  srcSet={it.srcSet}
                  sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw"
                  width={it.w}
                  height={it.h}
                  alt={it.alt}
                  // The PageIntro hero is this page's LCP image and the
                  // grid starts below it, so eager grid photos only
                  // compete with the hero for bandwidth on slow links.
                  loading="lazy"
                  decoding="async"
                  onError={() => onImageError(it)}
                  className="w-full transition-transform duration-700 group-hover:scale-[1.03]"
                />
                <span className="absolute bottom-3 end-3 rounded-full bg-ink/70 p-2 text-ink-foreground">
                  <Maximize2 size={18} aria-hidden />
                </span>
              </Button>
              <figcaption className="mt-2 flex justify-between gap-3 text-xs text-muted-foreground">
                <span>{it.caption}</span>
                <span className="text-[10px] leading-relaxed">
                  {it.group === "reference"
                    ? `${c("room.photoBadge")}${it.credit ? ` · ${it.credit}` : ""}`
                    : it.group === "oasis"
                      ? c("gal.illustrative")
                      : ui("Siwa Palace")}
                </span>
              </figcaption>
            </figure>
          ))}
        </div>
      </section>

      {cur && (
        <div
          ref={lightboxRef}
          role="dialog"
          aria-modal="true"
          aria-label={cur.caption}
          className="fixed inset-0 z-[70] flex flex-col bg-ink text-ink-foreground"
          onClick={() => setOpen(null)}
        >
          <div
            className="flex shrink-0 items-center justify-between gap-2 border-b border-ink-foreground/15 px-3 py-3 text-sm sm:px-5"
            onClick={(e) => e.stopPropagation()}
          >
            <span
              className="shrink-0 tabular-nums text-ink-foreground/75"
              aria-live={playing ? "off" : "polite"}
            >
              {(open ?? 0) + 1} / {items.length}
            </span>
            <div className="flex min-w-0 items-center gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={items.length < 2}
                onClick={toggle}
                aria-pressed={playing}
                className="h-auto min-h-11 min-w-0 whitespace-normal border-ink-foreground/25 bg-ink text-ink-foreground hover:bg-ink-foreground/10 hover:text-ink-foreground sm:min-w-40"
              >
                {playing ? (
                  <Pause aria-hidden className="size-4 shrink-0" />
                ) : (
                  <Play aria-hidden className="size-4 shrink-0" />
                )}
                <span>{c(playing ? "gal.pause" : "gal.autoplay")}</span>
              </Button>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => setOpen(null)}
                className="size-11 shrink-0 text-ink-foreground hover:bg-ink-foreground/10 hover:text-ink-foreground"
                aria-label={c("gal.close")}
                data-focus-trap-initial
              >
                <X aria-hidden />
              </Button>
            </div>
          </div>
          <div
            className="relative flex min-h-0 flex-1 items-center justify-center px-14 py-4"
            onClick={(e) => e.stopPropagation()}
          >
            <Button
              variant="ghost"
              size="icon"
              disabled={items.length < 2}
              onClick={() => browse(-1)}
              aria-label={c("gal.prev")}
              className="absolute start-2 size-11 text-ink-foreground hover:bg-ink-foreground/10 hover:text-ink-foreground rtl:rotate-180"
            >
              <ChevronLeft aria-hidden />
            </Button>
            <img
              src={cur.src}
              alt={cur.alt}
              onError={() => {
                onImageError(cur);
                setOpen(null);
              }}
              className="h-full min-h-0 max-h-full max-w-full object-contain"
            />
            <Button
              variant="ghost"
              size="icon"
              disabled={items.length < 2}
              onClick={() => browse(1)}
              aria-label={c("gal.next")}
              className="absolute end-2 size-11 text-ink-foreground hover:bg-ink-foreground/10 hover:text-ink-foreground rtl:rotate-180"
            >
              <ChevronRight aria-hidden />
            </Button>
          </div>
          <p className="shrink-0 px-5 pb-6 text-center text-sm text-ink-foreground/80">
            <span className="line-clamp-3">
              {cur.caption}
              {cur.group !== "property" &&
                ` · ${c(cur.group === "reference" ? "room.photoBadge" : "gal.illustrative")}`}
              {cur.credit && ` · ${cur.credit}`}
            </span>
          </p>
        </div>
      )}
    </PageShell>
  );
}
