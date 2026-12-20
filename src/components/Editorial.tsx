import { StayDatePicker } from "@/components/booking/StayDatePicker";
import { FormError } from "@/components/FormError";
import { useEffect, useMemo, useState } from "react";
import { useBooking } from "@/lib/booking/db";
import {
  addCalendarDays,
  checkoutAfterCheckInChange,
  nearestAvailableStay,
} from "@/lib/booking/engine";

import { ArrowUpRight, CalendarDays, Users, DoorOpen } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useNavigate } from "@tanstack/react-router";
import { useCopy } from "@/lib/site-copy";
import { useStore } from "@/lib/store-context";
import { useI18n } from "@/lib/i18n";
import { importedText } from "@/lib/booking-listing-copy";
import {
  galleryDisplayUrl,
  gallerySrcSet,
  MEDIA_SLOTS,
  resolveMedia,
  resolveMediaItems,
} from "@/lib/media";

/** Owner-curated photograph for public editorial sections. Never falls back to illustrative stock. */
export function OwnerFigure({
  index = 0,
  slot,
  className = "",
  ratio = "aspect-[4/3]",
  priority = false,
}: {
  index?: number;
  slot?: string;
  className?: string;
  ratio?: string;
  priority?: boolean;
}) {
  const { data } = useStore();
  const { lang } = useI18n();
  const pool = [
    ...resolveMediaItems(data, MEDIA_SLOTS.homeImpressions),
    ...resolveMediaItems(data, MEDIA_SLOTS.aboutStory),
    ...resolveMediaItems(data, MEDIA_SLOTS.experience),
    resolveMedia(data, MEDIA_SLOTS.hero),
  ].filter(
    (photo, i, all) =>
      photo && galleryDisplayUrl(photo) && all.findIndex((x) => x?.id === photo.id) === i,
  );
  const photo =
    (slot ? resolveMedia(data, slot) : undefined) ?? pool[index % Math.max(pool.length, 1)];
  if (!photo)
    return <div className={`${className} ${ratio} rounded-2xl bg-secondary`} aria-hidden />;
  const caption = importedText(photo.caption, lang) || photo.alt || "Siwa Palace";
  return (
    <figure className={className}>
      <div className={`editorial-photo overflow-hidden rounded-2xl bg-sand ${ratio}`}>
        <img
          src={galleryDisplayUrl(photo)}
          srcSet={gallerySrcSet(photo)}
          sizes="(max-width: 768px) calc(100vw - 2.5rem), 50vw"
          alt={caption}
          loading={priority ? "eager" : "lazy"}
          decoding="async"
          fetchPriority={priority ? "high" : "low"}
          className="h-full w-full object-cover transition-transform duration-700 hover:scale-[1.03]"
        />
      </div>
      <figcaption className="mt-2 text-xs text-muted-foreground">{caption}</figcaption>
    </figure>
  );
}

export function todayPlus(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Stay search: validates dates and continues to the request form. */
export function StaySearch() {
  const c = useCopy();
  const navigate = useNavigate();
  const { data } = useBooking();
  const [checkIn, setCheckIn] = useState("");
  const [checkOut, setCheckOut] = useState("");
  const [guests, setGuests] = useState(2);
  const [rooms, setRooms] = useState(1);
  const [error, setError] = useState("");
  const [datesEdited, setDatesEdited] = useState(false);
  const suggested = useMemo(
    () => (datesEdited ? null : nearestAvailableStay(data, { adults: guests, rooms })),
    [data, datesEdited, guests, rooms],
  );
  useEffect(() => {
    if (datesEdited) return;
    setCheckIn(suggested?.checkIn ?? "");
    setCheckOut(suggested?.checkOut ?? "");
  }, [suggested, datesEdited]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!checkIn || !checkOut || checkOut <= checkIn) {
      setError(c("search.invalid"));
      document.getElementById("s-in")?.focus();
      return;
    }
    navigate({ to: "/book", search: { checkIn, checkOut, adults: guests, rooms } });
  };

  const field =
    "w-full border-0 border-b border-border bg-transparent px-0 py-2 text-base focus:border-copper focus:outline-none focus:ring-0";
  const label = "mb-1 flex items-center gap-2 text-xs font-medium text-muted-foreground";
  return (
    <form
      onSubmit={submit}
      className="stay-search bg-card p-5 text-foreground md:p-7"
      aria-label={c("nav.enquire")}
    >
      <div className="grid grid-cols-2 gap-5 lg:grid-cols-[1fr_1fr_0.65fr_0.65fr_auto] lg:items-end">
        <div>
          <label className={label} htmlFor="s-in">
            <CalendarDays size={15} className="text-copper" aria-hidden />
            {c("search.checkIn")}
          </label>
          <StayDatePicker
            id="s-in"
            label={c("search.checkIn")}
            invalid={!!error}
            describedBy={error ? "stay-search-error" : undefined}
            value={checkIn}
            min={todayPlus(0)}
            onChange={(date) => {
              setDatesEdited(true);
              setCheckIn(date);
              setCheckOut((prev) => checkoutAfterCheckInChange(date, prev));
              setError("");
            }}
          />
        </div>
        <div>
          <label className={label} htmlFor="s-out">
            <CalendarDays size={15} className="text-copper" aria-hidden />
            {c("search.checkOut")}
          </label>
          <StayDatePicker
            id="s-out"
            label={c("search.checkOut")}
            invalid={!!error}
            describedBy={error ? "stay-search-error" : undefined}
            value={checkOut}
            min={checkIn ? addCalendarDays(checkIn, 1) : todayPlus(0)}
            onChange={(date) => {
              setDatesEdited(true);
              setCheckOut(date);
              setError("");
            }}
          />
        </div>
        <div>
          <label className={label} htmlFor="s-g">
            <Users size={15} className="text-copper" aria-hidden />
            {c("search.guests")}
          </label>
          <input
            id="s-g"
            type="number"
            min={1}
            max={30}
            value={guests}
            onChange={(e) => setGuests(Number(e.target.value))}
            className={field}
            required
          />
        </div>
        <div>
          <label className={label} htmlFor="s-r">
            <DoorOpen size={15} className="text-copper" aria-hidden />
            {c("search.rooms")}
          </label>
          <input
            id="s-r"
            type="number"
            min={1}
            max={15}
            value={rooms}
            onChange={(e) => setRooms(Number(e.target.value))}
            className={field}
            required
          />
        </div>
        <Button type="submit" className="col-span-2 h-12 rounded-sm px-6 text-sm lg:col-span-1">
          {c("search.submit")} <ArrowUpRight className="rtl:-scale-x-100" aria-hidden />
        </Button>
      </div>
      {error ? (
        <FormError id="stay-search-error" message={error} className="mt-3 text-xs" />
      ) : (
        <p className="mt-3 text-xs text-muted-foreground">{c("search.note")}</p>
      )}
    </form>
  );
}
