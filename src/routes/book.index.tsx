import {
  brandImageMetadata,
  headLang,
  breadcrumbJsonLd,
  canonicalMetadata,
  pageSocialMetadata,
} from "@/lib/social-metadata";
import { useInterfaceCopy, ownerLabel } from "@/lib/interface-copy";
import { StayDatePicker } from "@/components/booking/StayDatePicker";
import { usePriceDisplay } from "@/lib/use-price-display";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { PageShell } from "@/components/SiteChrome";
import { HotelFactsSection } from "@/components/HotelFactsSection";
import { useI18n, pick } from "@/lib/i18n";
import { formatNumber } from "@/lib/locales";
import { useBooking } from "@/lib/booking/db";
import {
  addCalendarDays,
  categoryAvailability,
  guestsPerRoomDistribution,
  minOccupancyFor,
  checkoutAfterCheckInChange,
  nightsBetween,
  firstLoadStay,
  pruneHolds,
  quote,
  todayISO,
} from "@/lib/booking/engine";
import { bookingCount, useBc } from "@/lib/booking/copy";
import { validateStaySearch, type StaySearchIssue } from "@/lib/booking/search-validation";
import {
  averageNightlyMinor,
  isPublicBookableCategory,
  isPublicBookablePlan,
} from "@/lib/booking/public-search";
import { PriceSummary } from "@/components/booking/PriceSummary";
import { DiscountBadge } from "@/components/DiscountBadge";
import { classifyPersistedMedia } from "@/lib/legacy-media";
import { useCopy } from "@/lib/site-copy";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { BOOKING_LINK_LIMITS } from "./book";
import {
  Users,
  Minus,
  Plus,
  Search,
  BedDouble,
  CalendarCheck2,
  CalendarSearch,
  ArrowUpRight,
  ChevronDown,
} from "lucide-react";

export const Route = createFileRoute("/book/")({
  head: (ctx) => ({
    meta: [
      ...brandImageMetadata(headLang(ctx?.match ?? {})),
      ...canonicalMetadata("/book", headLang(ctx?.match ?? {})).meta,
      {
        title:
          headLang(ctx?.match ?? {}) === "ar"
            ? "احجز سيوة بالاس | حجز فندق في واحة سيوة"
            : "Book Siwa Palace | Hotel Booking in Siwa Oasis",
      },
      {
        name: "description",
        content:
          headLang(ctx?.match ?? {}) === "ar"
            ? "احجز مباشرة في سيوة بالاس بواحة سيوة: غرف فردية ومزدوجة وثلاثية من 39.90 دولارا لليلة شاملة ضريبة 14%، مع إمكانية عربون 25% والمتبقي في الفندق."
            : "Book direct at Siwa Palace in Siwa Oasis: single, double and triple rooms from USD 39.90 a night including 14% tax, with a 25% deposit option.",
      },
      ...pageSocialMetadata(
        headLang(ctx?.match ?? {}) === "ar"
          ? "احجز سيوة بالاس | واحة سيوة"
          : "Book Siwa Palace | Hotel Booking in Siwa Oasis",
        headLang(ctx?.match ?? {}) === "ar"
          ? "احجز إقامتك مباشرة في سيوة بالاس بواحة سيوة."
          : "Book a stay at Siwa Palace in Siwa Oasis.",
      ),
    ],
    links: canonicalMetadata("/book", headLang(ctx?.match ?? {})).links,
    scripts: [
      breadcrumbJsonLd("/book", headLang(ctx?.match ?? {}) === "ar" ? "احجز إقامة" : "Book a stay"),
    ],
  }),
  component: BookPage,
});

// The availability calendar is heavy and sits inside a closed
// <details>; load and mount it only when a guest opens it so it
// never competes with the booking page LCP.
const LazyRoomAvailabilityCalendar = lazy(() =>
  import("@/components/booking/RoomAvailabilityCalendar").then((m) => ({
    default: m.RoomAvailabilityCalendar,
  })),
);

function AvailabilityDetails({
  categoryId,
  rooms,
  adults,
  children,
}: {
  categoryId: string;
  rooms: number;
  adults: number;
  children: number;
}) {
  const bc = useBc();
  const [open, setOpen] = useState(false);
  return (
    <details
      className="group/calendar border-t border-border"
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-5 py-4 text-sm font-medium text-primary transition-colors hover:bg-secondary/20 lg:px-6">
        <span className="flex items-center gap-2">
          <CalendarCheck2 aria-hidden className="size-4" />
          {bc("bk.results.seeAvailability")}
        </span>
        <ChevronDown
          aria-hidden
          className="size-4 transition-transform group-open/calendar:rotate-180"
        />
      </summary>
      {open && (
        <div className="px-5 pb-5 lg:px-6">
          <Suspense fallback={<div className="min-h-64" aria-hidden />}>
            <LazyRoomAvailabilityCalendar
              categoryId={categoryId}
              rooms={rooms}
              adults={adults}
              children={children}
            />
          </Suspense>
        </div>
      )}
    </details>
  );
}

function GuestStepper({
  label,
  value,
  min,
  max,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (v: number) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-6 py-3">
      <span className="text-sm">{label}</span>
      <div className="flex items-center gap-3">
        <Button
          type="button"
          variant="outline"
          size="icon"
          className="size-11 rounded-full border-input bg-card text-foreground shadow-none hover:border-copper hover:bg-secondary hover:text-foreground focus-visible:ring-copper disabled:opacity-70 dark:border-foreground/45 dark:bg-secondary dark:text-foreground dark:hover:bg-accent"
          disabled={value <= min}
          onClick={() => onChange(value - 1)}
          aria-label={`${label} −`}
        >
          <Minus className="size-4" aria-hidden />
        </Button>
        <span
          className="w-6 text-center font-display text-lg font-semibold text-foreground"
          aria-live="polite"
          aria-label={`${label}: ${value}`}
        >
          {value}
        </span>
        <Button
          type="button"
          variant="outline"
          size="icon"
          className="size-11 rounded-full border-input bg-card text-foreground shadow-none hover:border-copper hover:bg-secondary hover:text-foreground focus-visible:ring-copper disabled:opacity-70 dark:border-foreground/45 dark:bg-secondary dark:text-foreground dark:hover:bg-accent"
          disabled={value >= max}
          onClick={() => onChange(value + 1)}
          aria-label={`${label} +`}
        >
          <Plus className="size-4" aria-hidden />
        </Button>
      </div>
    </div>
  );
}

function BookPage() {
  const ui = useInterfaceCopy();
  const { convert, currency } = usePriceDisplay();
  const s = Route.useSearch();
  const navigate = useNavigate();
  const bc = useBc();
  const siteCopy = useCopy();
  const { lang } = useI18n();
  const { data: raw, ready } = useBooking();
  const data = pruneHolds(raw);

  // Open searched with the Cairo business date so the results heading
  // is server-rendered (LCP) instead of appearing after the client
  // availability fetch; the suggested-stay effect below still moves
  // the dates to the nearest sellable stay once data arrives.
  const [invalidLink, setInvalidLink] = useState(s.invalidLink);
  const [f, setForm] = useState(() => {
    const checkIn = s.checkIn ?? todayISO();
    return {
      checkIn,
      checkOut: s.checkOut ?? addCalendarDays(checkIn, 1),
      adults: s.adults ?? s.guests ?? (s.preference === "triple" ? 2 : 1),
      children: s.children ?? 0,
      rooms: s.rooms ?? 1,
    };
  });
  const setF: typeof setForm = (value) => {
    setInvalidLink(undefined);
    setForm(value);
  };
  const [errors, setErrors] = useState<StaySearchIssue[]>([]);
  const [searched, setSearched] = useState(true);
  const [maxPrice, setMaxPrice] = useState<number>(0);
  const [catFilter, setCatFilter] = useState(s.roomId ?? "");
  const [sort, setSort] = useState<"priceAsc" | "priceDesc" | "capacity">("priceAsc");
  const [guestsOpen, setGuestsOpen] = useState(false);

  const [datesEdited, setDatesEdited] = useState(false);
  const suggestedStay = useMemo(() => {
    if (!ready || datesEdited || s.checkIn || s.checkOut) return null;
    return firstLoadStay(raw, { adults: f.adults, children: f.children, rooms: f.rooms });
  }, [ready, raw, datesEdited, s.checkIn, s.checkOut, f.adults, f.children, f.rooms]);

  useEffect(() => {
    if (!suggestedStay) return;
    setForm((previous) => ({
      ...previous,
      checkIn: suggestedStay.checkIn,
      checkOut: suggestedStay.checkOut,
    }));
    setSearched(true);
  }, [suggestedStay]);

  const issues = validateStaySearch(f, todayISO());
  const valid = !invalidLink && issues.length === 0;
  const datesError = errors.some((x) => x.field === "checkIn" || x.field === "checkOut");
  const guestsError = errors.some((x) => x.field !== "checkIn" && x.field !== "checkOut");

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const errs = validateStaySearch(f, todayISO());
    setErrors(errs);
    const first = errs[0];
    if (first) {
      document
        .getElementById(
          first.field === "checkIn" ? "b-in" : first.field === "checkOut" ? "b-out" : "b-guests",
        )
        ?.focus();
    }
    if (errs.length === 0) {
      setInvalidLink(undefined);
      setSearched(true);
      navigate({
        to: "/book",
        search: {
          checkIn: f.checkIn,
          checkOut: f.checkOut,
          adults: f.adults,
          children: f.children,
          rooms: f.rooms,
        },
        replace: true,
      });
    }
  };

  const nights = valid ? nightsBetween(f.checkIn, f.checkOut) : 0;

  const results = useMemo(() => {
    if (!searched || !valid) return [];
    return data.categories
      .filter(isPublicBookableCategory)
      .map((cat) => {
        const plans = data.ratePlans.filter(
          (p) => p.categoryId === cat.id && isPublicBookablePlan(p),
        );
        const cheapest = plans
          .map((p) =>
            quote({
              category: cat,
              ratePlan: p,
              checkIn: f.checkIn,
              checkOut: f.checkOut,
              rooms: f.rooms,
              adults: f.adults,
              children: f.children,
              taxPercent: data.settings.taxPercent,
              serviceFeeMinor: data.settings.serviceFeeMinor,
            }),
          )
          .filter((q) => q.ok)
          .sort((a, b) => (a.ok && b.ok ? a.price.totalMinor - b.price.totalMinor : 0))[0];
        const available = categoryAvailability(data, cat.id, f.checkIn, f.checkOut);
        return { cat, plans, cheapest, available };
      })
      .filter(
        (r): r is typeof r & { cheapest: Extract<ReturnType<typeof quote>, { ok: true }> } =>
          r.available >= f.rooms && r.plans.length > 0 && r.cheapest?.ok === true,
      )
      .filter((r) => !catFilter || r.cat.id === catFilter)
      .filter(
        (r) =>
          !maxPrice ||
          (r.cheapest.ok &&
            (convert(averageNightlyMinor(r.cheapest.price, nights, f.rooms)) ?? Infinity) <=
              maxPrice * 100),
      )
      .filter(
        (r) =>
          guestsPerRoomDistribution(
            f.adults + f.children,
            f.rooms,
            minOccupancyFor(r.cat),
            r.cat.maxOccupancy,
          ) !== null,
      )
      .sort((a, b) => {
        if (sort === "capacity") return b.cat.maxOccupancy - a.cat.maxOccupancy;
        const pa = a.cheapest.ok ? a.cheapest.price.totalMinor : 0;
        const pb = b.cheapest.ok ? b.cheapest.price.totalMinor : 0;
        return sort === "priceAsc" ? pa - pb : pb - pa;
      });
  }, [searched, valid, data, f, catFilter, maxPrice, sort, nights, convert]);

  const publicCategories = data.categories.filter(isPublicBookableCategory);
  const unpricedCategories = publicCategories.filter((cat) => {
    const hasPlan = data.ratePlans.some(
      (plan) => plan.categoryId === cat.id && isPublicBookablePlan(plan),
    );
    return (
      !hasPlan &&
      categoryAvailability(data, cat.id, f.checkIn, f.checkOut) >= f.rooms &&
      guestsPerRoomDistribution(
        f.adults + f.children,
        f.rooms,
        minOccupancyFor(cat),
        cat.maxOccupancy,
      ) !== null &&
      (!catFilter || cat.id === catFilter)
    );
  });
  const occupancyExcluded = publicCategories.filter(
    (cat) =>
      guestsPerRoomDistribution(
        f.adults + f.children,
        f.rooms,
        minOccupancyFor(cat),
        cat.maxOccupancy,
      ) === null &&
      (!catFilter || cat.id === catFilter),
  );
  const showFilters =
    searched &&
    ready &&
    publicCategories.length > 0 &&
    (results.length > 0 || catFilter !== "" || maxPrice > 0);
  const field =
    "w-auto rounded-lg border border-input bg-card px-3 py-2.5 text-sm focus:outline-none focus:ring-1 focus:ring-ring";
  const label =
    "flex items-center gap-1.5 text-[10px] uppercase tracking-[0.22em] text-muted-foreground";
  const guestSummary = `${bookingCount(lang, f.adults, "bk.search.adults")} · ${bookingCount(lang, f.children, "bk.search.children")} · ${bookingCount(lang, f.rooms, "bk.search.rooms")}`;

  return (
    <PageShell>
      <section className="mx-auto max-w-6xl px-5 py-12 lg:px-8">
        <h1 className="mb-3 font-display text-4xl md:text-5xl">{bc("bk.search.title")}</h1>
        {/* Search bar — one connected strip, like the big booking sites */}
        <form
          onSubmit={submit}
          noValidate
          className="stay-search rounded-lg border border-copper/50 bg-card"
        >
          <div className="grid gap-px overflow-hidden rounded-md bg-border sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.2fr)_auto]">
            <div className="bg-card p-3.5 [&_button]:border-0 [&_button]:bg-transparent [&_button]:px-0 [&_button]:hover:bg-transparent">
              <label className={label} htmlFor="b-in">
                <CalendarCheck2 className="size-3.5 text-copper" aria-hidden />
                {bc("bk.search.checkIn")}
              </label>
              <StayDatePicker
                id="b-in"
                label={bc("bk.search.checkIn")}
                invalid={datesError}
                describedBy={datesError ? "book-search-errors" : undefined}
                min={todayISO()}
                value={f.checkIn}
                onChange={(checkIn) => {
                  setDatesEdited(true);
                  setErrors((prev) =>
                    prev.filter((x) => x.field !== "checkIn" && x.field !== "checkOut"),
                  );
                  setF((p) => ({
                    ...p,
                    checkIn,
                    checkOut: checkoutAfterCheckInChange(checkIn, p.checkOut),
                  }));
                }}
              />
            </div>
            <div className="bg-card p-3.5 [&_button]:border-0 [&_button]:bg-transparent [&_button]:px-0 [&_button]:hover:bg-transparent">
              <label className={label} htmlFor="b-out">
                <CalendarCheck2 className="size-3.5 text-copper" aria-hidden />
                {bc("bk.search.checkOut")}
              </label>
              <StayDatePicker
                id="b-out"
                label={bc("bk.search.checkOut")}
                invalid={datesError}
                describedBy={datesError ? "book-search-errors" : undefined}
                min={f.checkIn ? addCalendarDays(f.checkIn, 1) : todayISO()}
                value={f.checkOut}
                onChange={(checkOut) => {
                  setDatesEdited(true);
                  setErrors((prev) => prev.filter((x) => x.field !== "checkOut"));
                  setF((p) => ({ ...p, checkOut }));
                }}
              />
            </div>
            <div className="bg-card p-3.5">
              <span className={label}>
                <Users className="size-3.5 text-copper" aria-hidden />
                {bc("bk.search.guests")}
              </span>
              <Popover open={guestsOpen} onOpenChange={setGuestsOpen}>
                <PopoverTrigger asChild>
                  <Button
                    id="b-guests"
                    type="button"
                    variant="outline"
                    aria-label={bc("bk.search.guests")}
                    aria-invalid={guestsError || undefined}
                    aria-describedby={guestsError ? "book-search-errors" : undefined}
                    className="mt-1 h-11 w-full min-w-0 justify-between gap-2 rounded-lg border-0 bg-transparent px-0 text-start text-sm font-normal shadow-none hover:bg-transparent"
                  >
                    <span className="truncate">{guestSummary}</span>
                    <ChevronDown className="size-4 shrink-0 text-copper" aria-hidden />
                  </Button>
                </PopoverTrigger>
                <PopoverContent
                  side="bottom"
                  align="start"
                  sideOffset={8}
                  avoidCollisions
                  collisionPadding={12}
                  sticky="always"
                  className="w-72 max-w-[calc(100vw-1.5rem)] rounded-lg border-border bg-card p-4 text-card-foreground shadow-lg"
                >
                  <GuestStepper
                    label={bc("bk.search.adults")}
                    value={f.adults}
                    min={1}
                    max={BOOKING_LINK_LIMITS.adults}
                    onChange={(adults) => setF((p) => ({ ...p, adults }))}
                  />
                  <GuestStepper
                    label={bc("bk.search.children")}
                    value={f.children}
                    min={0}
                    max={BOOKING_LINK_LIMITS.children}
                    onChange={(children) => setF((p) => ({ ...p, children }))}
                  />
                  <GuestStepper
                    label={bc("bk.search.rooms")}
                    value={f.rooms}
                    min={1}
                    max={BOOKING_LINK_LIMITS.rooms}
                    onChange={(rooms) => setF((p) => ({ ...p, rooms }))}
                  />
                  <Button
                    type="button"
                    variant="hospitality"
                    className="mt-2 w-full"
                    onClick={() => setGuestsOpen(false)}
                  >
                    {bc("bk.search.submit")}
                  </Button>
                </PopoverContent>
              </Popover>
            </div>
            <div className="flex bg-card p-3.5 sm:col-span-2 lg:col-span-1">
              <Button
                type="submit"
                variant="hospitality"
                className="h-auto min-h-14 w-full min-w-0 gap-2 whitespace-normal px-6 py-3 text-base font-semibold lg:w-auto lg:min-w-40"
              >
                <Search className="size-5 shrink-0" aria-hidden />
                {bc("bk.search.submit")}
              </Button>
            </div>
          </div>
          {errors.length > 0 && (
            <ul
              id="book-search-errors"
              role="alert"
              className="space-y-1 border-t border-border px-5 py-3 text-sm text-destructive"
            >
              {errors.map((x) => (
                <li key={`${x.field}-${x.messageKey}`}>{bc(x.messageKey)}</li>
              ))}
            </ul>
          )}
        </form>

        {searched && !valid && (
          <div
            role="alert"
            className="mt-10 rounded-lg border border-dashed border-border p-8 text-center"
          >
            <CalendarSearch className="mx-auto mb-3 size-8 text-copper" aria-hidden />
            {issues.length > 0 ? (
              <ul className="space-y-1 font-medium text-destructive">
                {issues.map((x) => (
                  <li key={`${x.field}-${x.messageKey}`}>{bc(x.messageKey)}</li>
                ))}
              </ul>
            ) : (
              <p className="font-medium text-destructive">
                {bc(invalidLink === "guests" ? "bk.search.errGuests" : "bk.search.errDates")}
              </p>
            )}
            <p className="mt-2 text-sm text-muted-foreground">{bc("bk.results.emptyPrompt")}</p>
          </div>
        )}

        {searched && valid && (
          <div className="mt-10">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <h2 className="font-display text-2xl">
                {bc("bk.results.title")} · {bookingCount(lang, nights, "bk.results.nights")}
              </h2>
              {showFilters && (
                <div className="grid w-full min-w-0 grid-cols-1 items-end gap-3 sm:w-auto sm:grid-cols-[minmax(0,1fr)_12rem_minmax(0,1fr)] lg:flex lg:flex-wrap">
                  <label className="flex min-w-0 flex-col gap-1 text-xs text-muted-foreground">
                    <span className="break-words">{bc("bk.results.category")}</span>
                    <select
                      value={catFilter}
                      onChange={(e) => setCatFilter(e.target.value)}
                      className={field + " !mt-0 w-full min-w-0 max-w-full lg:w-auto"}
                    >
                      <option value="">{bc("bk.results.allCategories")}</option>
                      {publicCategories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {pick(c.name, lang)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex min-w-0 flex-1 flex-col gap-1 text-xs text-muted-foreground sm:flex-none">
                    <span className="break-words whitespace-normal">
                      {bc("bk.results.maxPrice")}
                    </span>
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      inputMode="decimal"
                      placeholder={currency}
                      value={maxPrice || ""}
                      onChange={(e) => {
                        const next = Number(e.target.value);
                        setMaxPrice(Number.isFinite(next) && next > 0 ? next : 0);
                      }}
                      className={field + " !mt-0 w-full min-w-0 max-w-full sm:w-48 sm:min-w-40"}
                    />
                  </label>
                  <label className="flex min-w-0 flex-col gap-1 text-xs text-muted-foreground">
                    <span className="break-words">{bc("bk.results.sort")}</span>
                    <select
                      value={sort}
                      onChange={(e) => setSort(e.target.value as typeof sort)}
                      className={field + " !mt-0 w-full min-w-0 max-w-full lg:w-auto"}
                    >
                      <option value="priceAsc">{bc("bk.results.sortPriceAsc")}</option>
                      <option value="priceDesc">{bc("bk.results.sortPriceDesc")}</option>
                      <option value="capacity">{bc("bk.results.sortCapacity")}</option>
                    </select>
                  </label>
                </div>
              )}
            </div>

            <p className="mt-4 max-w-3xl text-xs leading-relaxed text-muted-foreground">
              {bc("common.money.devNote")}
            </p>

            {!ready ? (
              <div className="mt-6 space-y-5" aria-hidden>
                <div className="h-[26rem] animate-pulse rounded-lg border border-border bg-card sm:h-80" />
                <div className="h-[26rem] animate-pulse rounded-lg border border-border bg-card sm:h-80" />
              </div>
            ) : publicCategories.length === 0 ? (
              <p className="mt-8 rounded-lg border border-dashed border-border p-8 text-center text-muted-foreground">
                {bc("bk.results.noInventory")}
              </p>
            ) : results.length === 0 && unpricedCategories.length > 0 ? (
              <div className="mt-8">
                <p
                  role="status"
                  className="rounded-2xl border border-copper/40 bg-[var(--section-warm)] p-5 text-center font-medium"
                >
                  {bc("bk.results.pricesNotPublished")}
                </p>
                <ul className="mt-5 grid gap-5 md:grid-cols-3">
                  {unpricedCategories.map((cat) => {
                    const photo = [
                      ...cat.photos,
                      ...(cat.publicRooms ?? []).flatMap((room) => room.photos ?? []),
                    ]
                      .map((url) => classifyPersistedMedia(url, false))
                      .find((media) => media.url && !media.isPlaceholder)?.url;
                    return (
                      <li key={cat.id} className="room-card overflow-hidden">
                        {photo && (
                          <img
                            src={photo}
                            alt={pick(cat.name, lang)}
                            loading="lazy"
                            className="aspect-[16/10] w-full object-cover"
                          />
                        )}
                        <div className="p-6">
                          <h3 className="font-display text-3xl">{pick(cat.name, lang)}</h3>
                          <p className="mt-3 text-sm text-muted-foreground">
                            {siteCopy("stay.sleeps")} {minOccupancyFor(cat)}–{cat.maxOccupancy}
                          </p>
                          <Button asChild variant="hospitality" className="mt-6 w-full">
                            <Link to="/contact">{siteCopy("stay.request")}</Link>
                          </Button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ) : results.length === 0 ? (
              <div
                role="status"
                className="mt-8 rounded-2xl border border-dashed border-border p-8 text-center"
              >
                <p className="text-muted-foreground">{bc("bk.results.none")}</p>
                <p className="mt-2 text-sm text-muted-foreground">{bc("bk.results.emptyPrompt")}</p>
              </div>
            ) : (
              <ul className="mt-6 space-y-5">
                {results.map(({ cat, cheapest, available }) => {
                  const realPhoto = [
                    ...cat.photos,
                    ...(cat.publicRooms ?? []).flatMap((room) => room.photos ?? []),
                    ...data.rooms
                      .filter((room) => room.categoryId === cat.id)
                      .flatMap((room) => room.photos ?? []),
                  ]
                    .map((url) => classifyPersistedMedia(url, false))
                    .find((media) => media.url && !media.isPlaceholder)?.url;
                  const photo = realPhoto;
                  return (
                    <li
                      key={cat.id}
                      className="room-card booking-result-card overflow-hidden rounded-[1.75rem] border border-copper/25 bg-card shadow-[0_20px_44px_-20px_rgba(120,72,20,0.45)] transition-shadow"
                    >
                      <div className="grid sm:grid-cols-[220px_minmax(0,1fr)] lg:grid-cols-[300px_minmax(0,1fr)]">
                        <div className="group relative min-h-60 overflow-hidden bg-secondary sm:min-h-52">
                          {photo && (
                            <img
                              src={photo}
                              alt={pick(cat.name, lang)}
                              loading="lazy"
                              className="absolute inset-0 h-full w-full object-cover transition-transform duration-500 motion-safe:group-hover:scale-105"
                            />
                          )}
                        </div>
                        <div className="grid min-w-0 gap-5 p-5 lg:grid-cols-[minmax(0,1fr)_260px] lg:p-6">
                          <div className="flex min-w-0 flex-col">
                            <div className="flex flex-wrap items-center gap-2">
                              <h3 className="font-display text-2xl lg:text-3xl">
                                {pick(cat.name, lang)}
                              </h3>
                              <DiscountBadge category={cat} />
                            </div>
                            <p className="mt-2 max-w-[52ch] text-sm leading-relaxed text-muted-foreground">
                              {pick(cat.description, lang)}
                            </p>
                            <ul className="mt-4 grid gap-x-4 gap-y-2 text-xs text-muted-foreground sm:grid-cols-2">
                              {[
                                ownerLabel(lang, cat.beds),
                                `${minOccupancyFor(cat)}–${cat.maxOccupancy}`,
                                ...cat.amenities.map((a) => ownerLabel(lang, a)),
                              ]
                                .filter(Boolean)
                                .map((item) => (
                                  <li key={item} className="flex items-center gap-2">
                                    <BedDouble
                                      className="size-4 shrink-0 text-copper"
                                      aria-hidden
                                    />
                                    {item}
                                  </li>
                                ))}
                            </ul>
                            <p className="mt-auto inline-flex items-center gap-2 pt-4 text-sm font-medium text-primary">
                              <span className="size-1.5 rounded-full bg-primary" aria-hidden />
                              <bdi className="tabular-nums">
                                {formatNumber(lang, available)}
                              </bdi>{" "}
                              {bc("bk.results.available")}
                            </p>
                          </div>
                          <div className="flex flex-col items-start justify-between gap-5 border-t border-border pt-4 lg:items-end lg:border-t-0 lg:border-s lg:ps-5 lg:pt-0">
                            {cheapest.ok && (
                              <div className="lg:text-end">
                                <PriceSummary
                                  price={cheapest.price}
                                  nights={nights}
                                  rooms={f.rooms}
                                  from
                                />
                              </div>
                            )}
                            <Button
                              asChild
                              variant="hospitality"
                              className="h-auto min-h-12 w-full justify-between whitespace-normal px-4 py-3 text-sm font-medium"
                            >
                              <Link
                                to="/book/room/$categoryId"
                                params={{ categoryId: cat.id }}
                                search={{
                                  checkIn: f.checkIn,
                                  checkOut: f.checkOut,
                                  adults: f.adults,
                                  children: f.children,
                                  rooms: f.rooms,
                                }}
                              >
                                {bc("bk.results.viewRoom")}
                                <ArrowUpRight className="rtl:-scale-x-100" aria-hidden />
                              </Link>
                            </Button>
                          </div>
                        </div>
                      </div>
                      <AvailabilityDetails
                        categoryId={cat.id}
                        rooms={f.rooms}
                        adults={f.adults}
                        children={f.children}
                      />
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}
        {searched && valid && occupancyExcluded.length > 0 && (
          <div className="mt-6 space-y-3">
            {occupancyExcluded.map((cat) => (
              <div
                key={cat.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-dashed border-border p-5 opacity-80"
              >
                <p className="text-sm">
                  <span className="font-display text-xl">{pick(cat.name, lang)}</span>
                  <span className="mt-1 block text-muted-foreground">
                    {lang === "ar"
                      ? `الغرفة دي تحتاج ${minOccupancyFor(cat)} ضيوف على الأقل في الغرفة الواحدة، وعدد الضيوف الحالي مش مناسب لها.`
                      : `This room needs at least ${minOccupancyFor(cat)} guests per room, so it does not fit the current guest count.`}
                  </span>
                </p>
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-11"
                  onClick={() =>
                    setF((prev) => ({
                      ...prev,
                      adults: Math.max(prev.adults, minOccupancyFor(cat) * prev.rooms),
                    }))
                  }
                >
                  {lang === "ar" ? "زوّد عدد الضيوف" : "Add guests"}
                </Button>
              </div>
            ))}
          </div>
        )}
      </section>
      <HotelFactsSection />
    </PageShell>
  );
}
