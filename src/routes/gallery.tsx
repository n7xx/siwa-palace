import {
  brandImageMetadata,
  headLang,
  breadcrumbJsonLd,
  canonicalMetadata,
  pageSocialMetadata,
} from "@/lib/social-metadata";
import { useInterfaceCopy } from "@/lib/interface-copy";
import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PageShell, PageIntro } from "@/components/SiteChrome";
import { useCopy } from "@/lib/site-copy";

import { useStore } from "@/lib/store-context";
import { Button } from "@/components/ui/button";
import { ChevronLeft, ChevronRight, X, Play, Pause } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { importedText, photoCaptionText, useListingCopy } from "@/lib/booking-listing-copy";
import { isRenderableMediaUrl } from "@/lib/legacy-media";
import { galleryDisplayUrl, gallerySrcSet, resolveMedia, MEDIA_SLOTS } from "@/lib/media";
import { galleryCategoryLabel, galleryItemCategory } from "@/lib/gallery-categories";
import { useGalleryAutoplay } from "@/hooks/use-gallery-autoplay";
import { useFocusTrap } from "@/hooks/use-focus-trap";

export const Route = createFileRoute("/gallery")({
  head: (ctx) => ({
    meta: [
      ...brandImageMetadata(headLang(ctx?.match ?? {})),
      ...canonicalMetadata("/gallery", headLang(ctx?.match ?? {})).meta,
      {
        title:
          headLang(ctx?.match ?? {}) === "ar"
            ? "صور سيوة بالاس | الفندق والغرف وواحة سيوة"
            : "Siwa Palace Photos | Hotel, Pool, Rooms & Siwa Oasis",
      },
      {
        name: "description",
        content:
          headLang(ctx?.match ?? {}) === "ar"
            ? "صور سيوة بالاس وواحة سيوة: الفندق وحمام السباحة والغرف وبساتين النخيل وبحيرات الملح والعيون والكثبان."
            : "Photographs of Siwa Palace and Siwa Oasis: the hotel, pool, rooms, palm groves, salt lakes, springs and dunes.",
      },
      ...pageSocialMetadata(
        headLang(ctx?.match ?? {}) === "ar" ? "معرض صور سيوة بالاس" : "Gallery — Siwa Palace",
        headLang(ctx?.match ?? {}) === "ar"
          ? "صور سيوة بالاس وغرفه وحمام السباحة ومناظر واحة سيوة حوله."
          : "Photographs of Siwa Palace, its rooms and pool, and the Siwa Oasis landscapes around it.",
      ),
    ],
    links: canonicalMetadata("/gallery", headLang(ctx?.match ?? {})).links,
    scripts: [
      breadcrumbJsonLd("/gallery", headLang(ctx?.match ?? {}) === "ar" ? "معرض الصور" : "Gallery"),
    ],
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
  /** Curated owner items carry their dashboard category label. */
  kind: "owner" | "room";
  type?: "image" | "video";
  categoryLabel?: string;
}
interface DisplayGroup {
  key: string;
  title: string;
  description?: string;
  items: Item[];
}

function GalleryPage() {
  const ui = useInterfaceCopy();
  const c = useCopy();
  const l = useListingCopy();
  const { lang } = useI18n();
  const { data, refresh } = useStore();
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

  // The public gallery shows every visible owner photograph in its
  // active dashboard category, grouped by category. Home keeps its
  // curated five; the gallery page is the full set. Duplicate uploads
  // of the same file collapse to one item.
  const ownerGroups = useMemo<DisplayGroup[]>(() => {
    const seen = new Set<string>();
    const groups = new Map<string, DisplayGroup>();
    const items = data.gallery
      .filter((g) => {
        if (!g.visible || g.isPlaceholder || g.sample) return false;
        if (!isRenderableMediaUrl(galleryDisplayUrl(g))) return false;
        const category = galleryItemCategory(data.galleryCategories, g);
        if (category && !category.active) return false;
        const src = galleryDisplayUrl(g);
        if (seen.has(src)) return false;
        seen.add(src);
        return true;
      })
      .sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
    for (const g of items) {
      const category = galleryItemCategory(data.galleryCategories, g);
      const key = category?.slug ?? g.category ?? "uncategorized";
      const title = category ? galleryCategoryLabel(category, lang) : c("home.galleryTitle");
      const fallback = `${title} - ${lang === "ar" ? "سيوة بالاس، واحة سيوة" : "Siwa Palace, Siwa Oasis"}`;
      const caption = photoCaptionText(g.caption, lang, "");
      if (!groups.has(key)) groups.set(key, { key, title, items: [] });
      groups.get(key)!.items.push({
        id: g.id,
        src: galleryDisplayUrl(g),
        srcSet: gallerySrcSet(g),
        alt:
          caption ||
          (lang === "en" && g.alt && !/\b(photo\s+\d+|hero)\s*$/i.test(g.alt) ? g.alt : fallback),
        caption,
        kind: "owner" as const,
        type: g.type,
        categoryLabel: title,
      });
    }
    const all = [...groups.values()];
    const big = all.filter((g) => g.items.length >= 3);
    const small = all.filter((g) => g.items.length < 3);
    const merged: DisplayGroup[] =
      small.length > 1
        ? [
            ...big,
            {
              key: "more-photos",
              title: lang === "ar" ? "صور إضافية من سيوة بالاس" : "More photos of Siwa Palace",
              items: small.flatMap((g) =>
                g.items.map((it) => ({ ...it, caption: it.caption || it.categoryLabel || "" })),
              ),
            },
          ]
        : all;
    for (const group of merged) {
      group.items = group.items.map((it, index) =>
        it.alt.includes(" - ") && group.items.filter((x) => x.alt === it.alt).length > 1
          ? {
              ...it,
              alt:
                lang === "ar"
                  ? `${it.categoryLabel} - صورة ${index + 1} من ${group.items.length} - سيوة بالاس، واحة سيوة`
                  : `${it.categoryLabel} - photo ${index + 1} of ${group.items.length} - Siwa Palace, Siwa Oasis`,
            }
          : it,
      );
    }
    return merged;
  }, [data.gallery, data.galleryCategories, lang, c]);

  const visibleGroups = (groups: DisplayGroup[]) =>
    groups
      .map((group) => ({
        ...group,
        items: group.items.filter((item) => !failedSrcs.has(item.src)),
      }))
      .filter((group) => group.items.length > 0);
  const ownerVisible = visibleGroups(ownerGroups);
  const displayedGroups = ownerVisible;
  const items = displayedGroups.flatMap((group) => group.items);
  const visibleCount = ownerVisible.reduce((sum, group) => sum + group.items.length, 0);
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
        lead={c("gal.lead")}
        hero
        image={
          photograph
            ? {
                src: galleryDisplayUrl(photograph),
                srcSet: gallerySrcSet(photograph),
                alt: photoCaptionText(photograph.caption, lang, c("gal.title")),
              }
            : undefined
        }
      />
      <p className="border-b border-border photo-disclosure-strip px-5 py-3 text-center text-xs">
        {photograph ? l("photos") : ""}
      </p>
      <section className="mx-auto max-w-7xl px-5 py-14 lg:px-8">
        <div className="mb-8 flex flex-wrap items-end justify-between gap-6">
          <div>
            <p className="section-eyebrow">{c("home.galleryEyebrow")}</p>
            <h2 className="mt-3 font-display text-4xl">{c("home.galleryTitle")}</h2>
          </div>
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            {visibleCount} · {c("nav.gallery")}
          </p>
        </div>
        {items.length === 0 && (
          <p className="border-y border-border py-12 text-muted-foreground">{c("gal.awaiting")}</p>
        )}
        {displayedGroups.map((group) => (
          <section key={group.key} aria-label={group.title} className="mb-14 last:mb-0">
            <div className="mb-5 flex flex-wrap items-end justify-between gap-3 border-b border-border pb-4">
              <div>
                <h3 className="font-display text-3xl">{group.title}</h3>
                {group.description && (
                  <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
                    {group.description}
                  </p>
                )}
              </div>
              <p className="text-sm tabular-nums text-muted-foreground">{group.items.length}</p>
            </div>
            <div
              role="group"
              aria-label={group.title}
              className="columns-1 gap-4 sm:columns-2 lg:columns-3"
            >
              {group.items.map((it) => {
                const i = items.indexOf(it);
                return (
                  <figure key={it.id} className="mb-4 break-inside-avoid">
                    <Button
                      variant="ghost"
                      onClick={() => setOpen(i)}
                      className="gallery-photo group relative block h-auto w-full overflow-hidden bg-sand p-0"
                      aria-label={`${c("gal.open")}: ${it.alt}`}
                    >
                      {it.type === "video" ? (
                        <video
                          src={it.src}
                          controls
                          preload="metadata"
                          playsInline
                          className="w-full"
                          aria-label={it.alt}
                        />
                      ) : (
                        <img
                          src={it.src}
                          srcSet={it.srcSet}
                          sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw"
                          width={it.w}
                          height={it.h}
                          alt={it.alt || "Siwa Palace, Siwa Oasis"}
                          // The PageIntro hero is this page's LCP image and the
                          // grid starts below it, so eager grid photos only
                          // compete with the hero for bandwidth on slow links.
                          loading="lazy"
                          decoding="async"
                          onError={() => onImageError(it)}
                          className="w-full transition-transform duration-700 group-hover:scale-[1.03]"
                        />
                      )}
                      <span className="absolute bottom-3 end-3 rounded-full bg-ink/70 p-2 text-ink-foreground"></span>
                    </Button>
                    {it.caption && (
                      <figcaption className="mt-2 text-xs text-muted-foreground">
                        {it.caption}
                      </figcaption>
                    )}
                  </figure>
                );
              })}
            </div>
          </section>
        ))}
      </section>

      {cur && (
        <div
          ref={lightboxRef}
          role="dialog"
          aria-modal="true"
          aria-label={cur.caption || cur.alt}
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
              <span dir="ltr" className="tabular-nums">
                {(open ?? 0) + 1} / {items.length}
              </span>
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
            {cur.type === "video" ? (
              <video
                src={cur.src}
                controls
                autoPlay
                playsInline
                className="h-full min-h-0 max-h-full max-w-full"
                aria-label={cur.alt}
              />
            ) : (
              <img
                src={cur.src}
                alt={cur.alt || "Siwa Palace, Siwa Oasis"}
                onError={() => {
                  onImageError(cur);
                  setOpen(null);
                }}
                className="h-full min-h-0 max-h-full max-w-full object-contain"
              />
            )}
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
              {cur.categoryLabel && ` · ${cur.categoryLabel}`}
            </span>
          </p>
        </div>
      )}
    </PageShell>
  );
}
