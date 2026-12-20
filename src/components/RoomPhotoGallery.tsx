import { useEffect, useState } from "react";
import { ArrowLeft, ArrowRight, Expand } from "lucide-react";
import {
  Carousel,
  CarouselContent,
  CarouselItem,
  type CarouselApi,
} from "@/components/ui/carousel";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { useCopy } from "@/lib/site-copy";
import { useI18n } from "@/lib/i18n";
import { localizePhotoCredit } from "@/lib/photo-credit";
import { PlaceholderImage } from "./PlaceholderImage";

export interface RoomPhoto {
  url: string;
  srcSet?: string;
  alt: string;
  credit?: string;
  source?: string;
}

function PhotoSlider({
  photos,
  start = 0,
  enlarged = false,
  illustrative = false,
  onSelect,
  onEnlarge,
}: {
  photos: RoomPhoto[];
  start?: number;
  enlarged?: boolean;
  illustrative?: boolean;
  onSelect?: (index: number) => void;
  onEnlarge?: () => void;
}) {
  const c = useCopy();
  const { lang } = useI18n();
  const [api, setApi] = useState<CarouselApi>();
  const [index, setIndex] = useState(start);
  useEffect(() => {
    if (!api) return;
    const select = () => {
      const next = api.selectedScrollSnap();
      setIndex(next);
      onSelect?.(next);
    };
    select();
    api.on("select", select);
    return () => {
      api.off("select", select);
    };
  }, [api, onSelect]);
  const current = photos[index];
  return (
    <div>
      <Carousel
        setApi={setApi}
        opts={{
          loop: photos.length > 1,
          startIndex: start,
          direction: lang === "ar" ? "rtl" : "ltr",
        }}
        aria-label={illustrative ? c("room.photoBadge") : c("room.photos")}
        tabIndex={0}
        className="overflow-hidden rounded-lg border border-border bg-secondary"
      >
        <CarouselContent className="ml-0">
          {photos.map((photo, i) => (
            <CarouselItem
              key={photo.url}
              className="pl-0"
              aria-label={`${illustrative ? c("room.photoBadge") : c("room.photo")} ${i + 1} / ${photos.length}`}
            >
              <img
                src={photo.url}
                srcSet={photo.srcSet}
                sizes="(max-width: 1024px) 100vw, 66vw"
                alt={
                  illustrative
                    ? `${c("room.photoBadge")} ${i + 1}`
                    : // Owner alt is a single untranslated string; never
                      // leak English alt text into other languages.
                      (lang === "en" ? photo.alt : "") || `${c("room.photo")} ${i + 1}`
                }
                loading={i === start ? "eager" : "lazy"}
                draggable={false}
                className={
                  enlarged
                    ? "h-[min(65vh,700px)] w-full object-contain"
                    : "aspect-[4/3] w-full object-cover"
                }
              />
            </CarouselItem>
          ))}
        </CarouselContent>
        {photos.length > 1 && (
          <>
            <Button
              variant="secondary"
              size="icon"
              className="absolute left-3 top-1/2 h-11 w-11 -translate-y-1/2 rounded-full shadow-md"
              onClick={() => api?.scrollPrev()}
              aria-label={c("room.previous")}
              title={c("room.previous")}
            >
              <ArrowLeft />
            </Button>
            <Button
              variant="secondary"
              size="icon"
              className="absolute right-3 top-1/2 h-11 w-11 -translate-y-1/2 rounded-full shadow-md"
              onClick={() => api?.scrollNext()}
              aria-label={c("room.next")}
              title={c("room.next")}
            >
              <ArrowRight />
            </Button>
          </>
        )}
        <span
          className="absolute bottom-3 left-3 rounded-full bg-background/95 px-3 py-1.5 text-xs font-medium tabular-nums"
          aria-live="polite"
        >
          {index + 1} / {photos.length}
        </span>
        {onEnlarge && (
          <Button
            variant="secondary"
            size="icon"
            onClick={onEnlarge}
            aria-label={illustrative ? c("room.photoBadge") : c("room.enlarge")}
            title={illustrative ? c("room.photoBadge") : c("room.enlarge")}
            className="absolute bottom-3 right-3 rounded-full"
          >
            <Expand />
          </Button>
        )}
      </Carousel>
      <div
        className="mt-3 flex gap-2 overflow-x-auto py-1"
        aria-label={illustrative ? c("room.photoBadge") : c("room.photos")}
      >
        {photos.map((photo, i) => (
          <Button
            key={photo.url}
            variant="ghost"
            onClick={() => api?.scrollTo(i)}
            aria-label={`${illustrative ? c("room.photoBadge") : c("room.photo")} ${i + 1}`}
            aria-pressed={i === index}
            className={`h-16 w-24 shrink-0 overflow-hidden rounded-md p-0 ${i === index ? "ring-2 ring-copper ring-offset-2 ring-offset-background" : "opacity-60 hover:opacity-100"}`}
          >
            <img
              src={photo.url}
              alt={photo.alt || "Siwa Palace room photo"}
              loading="lazy"
              className="h-full w-full object-cover"
            />
          </Button>
        ))}
      </div>
      {current?.credit && (
        <p className="mt-3 text-xs text-muted-foreground">
          {c("room.photoCredit")}:{" "}
          <a
            href={current.source}
            target="_blank"
            rel="noopener noreferrer"
            className="underline underline-offset-2"
          >
            {localizePhotoCredit(current.credit, lang)}
          </a>
        </p>
      )}
    </div>
  );
}

export function RoomPhotoGallery({
  photos,
  illustrative = false,
}: {
  photos: RoomPhoto[];
  illustrative?: boolean;
}) {
  const c = useCopy();
  const [index, setIndex] = useState(0);
  const [open, setOpen] = useState(false);
  if (photos.length === 0) return <PlaceholderImage className="aspect-[4/3] w-full rounded-lg" />;
  return (
    <>
      <PhotoSlider
        photos={photos}
        illustrative={illustrative}
        onSelect={setIndex}
        onEnlarge={() => setOpen(true)}
      />
      {illustrative && (
        <p className="mt-4 rounded-md border border-border bg-secondary px-4 py-3 text-sm leading-relaxed text-muted-foreground">
          {c("room.photoNote")}
        </p>
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[calc(100dvh-1rem)] w-[calc(100%-1rem)] max-w-6xl gap-0 overflow-hidden p-0 sm:max-h-[calc(100dvh-2rem)]">
          <div className="shrink-0 border-b border-border px-4 py-4 pe-16 sm:px-6 sm:pe-16">
            <DialogTitle className="font-display text-2xl">
              {illustrative ? c("room.photoBadge") : c("room.photos")}
            </DialogTitle>
            <DialogDescription className={illustrative ? "text-xs" : "sr-only"}>
              {illustrative ? c("room.photoNote") : c("room.photos")}
            </DialogDescription>
          </div>
          <div
            className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 [scrollbar-gutter:stable] sm:p-6"
            tabIndex={0}
          >
            {open && (
              <PhotoSlider photos={photos} start={index} enlarged illustrative={illustrative} />
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
