import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { CalendarDays, ArrowUpRight, Search, BedDouble, BellRing } from "lucide-react";
import { toast } from "sonner";
import { useTableChanges } from "@/lib/backend/realtime";
import { Button } from "@/components/ui/button";
import { useQuery } from "@tanstack/react-query";
import { rememberGuestLookup } from "@/lib/booking/guest-lookup";
import { filterBookings, type HistoryFilter } from "@/lib/booking/guest-history";
import { todayISO } from "@/lib/booking/engine";
import { useI18n, pick } from "@/lib/i18n";
import { useGuestCopy } from "@/lib/guest-copy";
import { bookingCount, useBc } from "@/lib/booking/copy";
import { formatDate } from "@/lib/currency";
import { usePriceDisplay } from "@/lib/use-price-display";
import { independentApiEnabled } from "@/lib/api/config";
import { apiMarkTabPaymentLinkSeen, apiMyReservations } from "@/lib/api/contracts";
import { mapApiMyReservation } from "@/lib/api/mappers";
import { useGuestAuth } from "@/lib/auth-context";
import { useBooking } from "@/lib/booking/db";
import { classifyPersistedMedia } from "@/lib/legacy-media";
import type { L7, Reservation } from "@/lib/booking/types";

interface HistoryView {
  reservation: Reservation;
  category: { id: string; name: L7; photo: string } | null;
  /** Null only when the backend sent no payment summary. */
  payment: { state: string; outstandingMinor: number } | null;
}

export function GuestBookingHistory({ guestUserId }: { guestUserId: string }) {
  const { user } = useGuestAuth();
  const { data: booking } = useBooking();
  const mine = useQuery({
    queryKey: ["my-reservations", guestUserId],
    queryFn: async (): Promise<HistoryView[]> => {
      if (!independentApiEnabled()) throw new Error("independent_api_disabled");
      const rows = await apiMyReservations();
      return rows.map((row) => {
        const category = booking.categories.find((c) => c.id === row.category_id);
        return {
          reservation: mapApiMyReservation(row, user?.email ?? ""),
          category: category
            ? {
                id: category.id,
                name: category.name,
                photo:
                  category.photos
                    .map((url) => classifyPersistedMedia(url, false))
                    .find((photo) => photo.url && !photo.isPlaceholder)?.url ?? "",
              }
            : null,
          payment: row.payment
            ? {
                state: row.payment.outstandingMinor > 0 ? "outstanding" : "paid",
                outstandingMinor: row.payment.outstandingMinor,
              }
            : null,
        };
      });
    },
  });
  const views = useMemo(() => mine.data ?? [], [mine.data]);
  const notifiedLinks = useRef(new Set<string>());
  const acknowledgedLinks = useRef(new Set<string>());
  useTableChanges(["tab_payment_link"], () => {
    void mine.refetch();
  });
  useEffect(() => {
    const acknowledgeVisibleLinks = () => {
      if (document.visibilityState !== "visible") return;
      for (const view of views) {
        const reservation = view.reservation;
        const key = `${reservation.id}:${reservation.tabPaymentLinkSentAt ?? ""}`;
        if (
          reservation.tabPaymentLinkUrl &&
          reservation.tabPaymentLinkSentAt &&
          ["pending", "awaiting_payment", "payment_failed"].includes(reservation.status) &&
          !acknowledgedLinks.current.has(key)
        ) {
          acknowledgedLinks.current.add(key);
          void apiMarkTabPaymentLinkSeen(reservation.id).catch(() => {
            acknowledgedLinks.current.delete(key);
          });
        }
      }
    };
    acknowledgeVisibleLinks();
    document.addEventListener("visibilitychange", acknowledgeVisibleLinks);
    return () => document.removeEventListener("visibilitychange", acknowledgeVisibleLinks);
  }, [views]);
  useEffect(() => {
    for (const view of views) {
      const reservation = view.reservation;
      const key = `${reservation.id}:${reservation.tabPaymentLinkSentAt ?? ""}`;
      if (
        reservation.tabPaymentLinkUrl &&
        reservation.tabPaymentLinkSentAt &&
        ["pending", "awaiting_payment", "payment_failed"].includes(reservation.status) &&
        !notifiedLinks.current.has(key)
      ) {
        notifiedLinks.current.add(key);
        const title = document.documentElement.lang.startsWith("ar")
          ? "وصل لينك دفع Tab"
          : "Your Tab payment link arrived";
        toast(title, {
          description: document.documentElement.lang.startsWith("ar")
            ? `افتح حجز ${reservation.reference} وادفع قبل المهلة.`
            : `Open booking ${reservation.reference} and pay before the deadline.`,
        });
        const originalTitle = document.title.replace(/^\(1\) 🔔 /, "");
        document.title = `(1) 🔔 ${title} · ${originalTitle}`;
        const clearBadge = () => {
          if (document.visibilityState === "visible") {
            document.title = originalTitle;
            document.removeEventListener("visibilitychange", clearBadge);
          }
        };
        document.addEventListener("visibilitychange", clearBadge);
      }
    }
  }, [views]);
  const ac = useGuestCopy();
  const bc = useBc();
  const { lang } = useI18n();
  const { price } = usePriceDisplay();
  const [filter, setFilter] = useState<HistoryFilter>("all");
  const [search, setSearch] = useState("");
  const bookings = useMemo(() => views.map((v) => v.reservation), [views]);
  const today = todayISO();
  const results = filterBookings(bookings, filter, today, search);
  const tabs = [
    { key: "all", label: "allBookings" },
    { key: "upcoming", label: "upcoming" },
    { key: "history", label: "history" },
  ] as const;
  return (
    <div className="min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-5">
        <h2 className="flex items-center gap-3 font-display text-3xl">
          <CalendarDays aria-hidden className="size-5 text-primary" />
          {ac("bookings")}
        </h2>
        <span className="text-sm text-muted-foreground">{bookings.length}</span>
      </div>
      {mine.isLoading && (
        <p role="status" className="mt-4 text-sm text-muted-foreground">
          …
        </p>
      )}
      {mine.isError && (
        <p role="alert" className="mt-4 text-sm text-destructive">
          {ac("profileError")}
        </p>
      )}
      <div
        className="mt-6 flex flex-wrap gap-2 border-b border-border pb-4"
        role="group"
        aria-label={ac("bookings")}
      >
        {tabs.map((tab) => (
          <Button
            key={tab.key}
            aria-pressed={filter === tab.key}
            variant={filter === tab.key ? "secondary" : "ghost"}
            onClick={() => setFilter(tab.key)}
            className="h-auto min-h-11 whitespace-normal px-3 text-xs"
          >
            {ac(tab.label)}
            <span className="text-muted-foreground">
              {filterBookings(bookings, tab.key, today).length}
            </span>
          </Button>
        ))}
      </div>
      {bookings.length > 0 && (
        <div className="relative mt-5">
          <Search aria-hidden className="absolute start-3.5 top-3.5 size-4 text-muted-foreground" />
          <input
            type="search"
            autoComplete="off"
            enterKeyHint="search"
            aria-label={ac("searchBookings")}
            placeholder={ac("searchBookings")}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            className="h-11 w-full rounded-md border border-input bg-card ps-10 pe-3 text-sm"
          />
        </div>
      )}
      {results.length === 0 ? (
        <div className="py-14 text-center">
          <CalendarDays aria-hidden className="mx-auto mb-5 size-10 text-primary/50" />
          <h3 className="font-display text-2xl">
            {ac(bookings.length === 0 ? "noBookings" : "noMatches")}
          </h3>
          <Button asChild variant="hospitality" className="mt-6 h-auto min-h-12 whitespace-normal">
            <Link to="/book">
              {ac("choose")}
              <ArrowUpRight aria-hidden className="rtl:-scale-x-100" />
            </Link>
          </Button>
        </div>
      ) : (
        <ul className="mt-5 space-y-4">
          {results.map((reservation) => {
            const view = views.find((v) => v.reservation.id === reservation.id);
            const category = view?.category;
            const payment = view?.payment ?? null;
            const terminal = ["cancelled", "expired", "refund_pending", "refunded"].includes(
              reservation.status,
            );
            return (
              <li
                key={reservation.id}
                className="overflow-hidden rounded-lg border border-border bg-card"
              >
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-secondary/15 px-5 py-3">
                  <bdi className="font-mono text-sm">{reservation.reference}</bdi>
                  <span
                    className={`rounded-md px-2.5 py-1 text-xs ${terminal ? "bg-muted text-muted-foreground" : "bg-secondary text-secondary-foreground"}`}
                  >
                    {bc(`bk.status.${reservation.status}`)}
                  </span>
                </div>
                <div className="grid gap-5 p-5 sm:grid-cols-[100px_minmax(0,1fr)]">
                  {category?.photo ? (
                    <img
                      src={category.photo}
                      alt={pick(category.name, lang)}
                      loading="lazy"
                      className="aspect-[4/3] w-full rounded-md object-cover sm:aspect-square"
                    />
                  ) : (
                    <span className="grid aspect-square place-items-center rounded-md bg-secondary">
                      <BedDouble aria-hidden className="size-7 text-primary" />
                    </span>
                  )}
                  <div className="min-w-0">
                    <h3 className="font-display text-2xl">
                      {category ? pick(category.name, lang) : bc("bk.review.room")}
                    </h3>
                    <p className="mt-2 text-sm text-muted-foreground">
                      {formatDate(reservation.checkIn, lang)} →{" "}
                      {formatDate(reservation.checkOut, lang)}
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {bookingCount(lang, reservation.nights, "bk.results.nights")} ·{" "}
                      {bookingCount(
                        lang,
                        reservation.adults + reservation.children,
                        "bk.search.guests",
                      )}{" "}
                      · {bookingCount(lang, reservation.rooms, "bk.search.rooms")}
                    </p>
                    <div className="mt-5 flex flex-wrap items-end justify-between gap-4">
                      <div>
                        <p className="text-xs text-muted-foreground">{bc("bk.review.total")}</p>
                        <p className="mt-1 font-display text-2xl">
                          <bdi className="tabular-nums">{price(reservation.price.totalMinor)}</bdi>
                        </p>
                        {!terminal && payment && payment.state !== "invalid" && (
                          <p className="mt-1 text-xs text-muted-foreground">
                            {bc("bk.review.balance")}:{" "}
                            <bdi className="tabular-nums">{price(payment.outstandingMinor)}</bdi>
                          </p>
                        )}
                      </div>
                      {reservation.tabPaymentLinkUrl &&
                        ["pending", "awaiting_payment", "payment_failed"].includes(
                          reservation.status,
                        ) && (
                          <div
                            role="alert"
                            className="mb-4 rounded-lg border-2 border-primary/50 bg-primary/5 p-4"
                          >
                            <p className="flex items-center gap-2 font-semibold">
                              <BellRing aria-hidden className="size-5 text-primary" />
                              {lang === "ar"
                                ? "وصل لينك دفع Tab"
                                : "Your Tab payment link is ready"}
                            </p>
                            <p className="mt-1 text-sm leading-6 text-muted-foreground">
                              {lang === "ar"
                                ? "ادفع بأمان داخل Tab. الحجز مش هيتأكد إلا بعد ما Siwa Palace يتحقق من الدفع داخل Tab."
                                : "Pay securely inside Tab. Your reservation is not confirmed until Siwa Palace verifies the payment inside Tab."}
                              {reservation.paymentDueAt
                                ? ` ${lang === "ar" ? "المهلة" : "Deadline"}: ${new Date(reservation.paymentDueAt).toLocaleString(lang)}.`
                                : ""}
                            </p>
                            <Button asChild className="mt-3 h-auto min-h-12 whitespace-normal">
                              <a
                                href={reservation.tabPaymentLinkUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                              >
                                {lang === "ar" ? "ادفع دلوقتي على Tab" : "Complete payment on Tab"}
                                <ArrowUpRight aria-hidden className="rtl:-scale-x-100" />
                              </a>
                            </Button>
                          </div>
                        )}
                      <Button
                        asChild
                        variant="outline"
                        className="h-auto min-h-11 whitespace-normal"
                      >
                        <Link
                          to="/book/confirmation/$ref"
                          params={{ ref: reservation.reference }}
                          onClick={() =>
                            rememberGuestLookup(reservation.reference, reservation.guest.email)
                          }
                        >
                          {ac("viewBooking")}
                          <ArrowUpRight aria-hidden className="rtl:-scale-x-100" />
                        </Link>
                      </Button>
                    </div>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
