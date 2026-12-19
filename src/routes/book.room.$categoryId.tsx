import { brandImageMetadata } from "@/lib/social-metadata";
import { formatDate } from "@/lib/currency";
import { usePriceDisplay } from "@/lib/use-price-display";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { PageShell } from "@/components/SiteChrome";
import { useI18n, pick } from "@/lib/i18n";
import { useBooking } from "@/lib/booking/db";
import {
  categoryAvailability,
  effectiveDepositPercent,
  nightsBetween,
  pruneHolds,
  quote,
  todayISO,
} from "@/lib/booking/engine";
import { bookingCount, useBc } from "@/lib/booking/copy";
import {
  averageNightlyMinor,
  isPublicBookableCategory,
  isPublicBookablePlan,
} from "@/lib/booking/public-search";
import { validateBookSearch } from "./book";
import { RoomAvailabilityCalendar } from "@/components/booking/RoomAvailabilityCalendar";
import { Button } from "@/components/ui/button";
import { DiscountBadge } from "@/components/DiscountBadge";
import { useGuestCopy } from "@/lib/guest-copy";

export const Route = createFileRoute("/book/room/$categoryId")({
  validateSearch: validateBookSearch,
  head: () => ({
    meta: [
      ...brandImageMetadata(),
      { title: "Choose your rate — Siwa Palace" },
      {
        name: "description",
        content:
          "View room availability and choose your stay and rate at Siwa Palace. Local development bookings only.",
      },
      { property: "og:title", content: "Choose your room and rate — Siwa Palace" },
      {
        property: "og:description",
        content: "Choose available dates and a room rate at Siwa Palace, Siwa Oasis.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: RatePage,
});

function RatePage() {
  const { price } = usePriceDisplay();
  const { categoryId } = Route.useParams();
  const s = Route.useSearch();
  const navigate = useNavigate();
  const bc = useBc();
  const ac = useGuestCopy();
  const { lang } = useI18n();
  const { data: raw, ready } = useBooking();
  const data = pruneHolds(raw);

  // Public page only: test/sample inventory is never offered to visitors
  // (the dashboard still lists it for staff to clean up).
  const cat = data.categories.find((c) => c.id === categoryId && isPublicBookableCategory(c));
  const checkIn = s.checkIn ?? "";
  const checkOut = s.checkOut ?? "";
  const adults = s.adults ?? 2;
  const children = s.children ?? 0;
  const rooms = s.rooms ?? 1;

  // Date problems and room availability are different failures and say
  // so: a valid stay on a room that is not offered must never read as a
  // date-range error, and a bad range never reads as sold out.
  const badDates = !checkIn || !checkOut || checkOut <= checkIn || checkIn < todayISO();
  if (badDates || !cat) {
    return (
      <PageShell>
        <div className="mx-auto max-w-2xl px-5 py-24 text-center">
          <p className="text-muted-foreground" role={badDates ? "alert" : undefined}>
            {badDates
              ? bc("bk.search.errDates")
              : !ready
                ? bc("bk.results.loading")
                : bc("bk.results.none")}
          </p>
          <Link
            to="/book"
            className="mt-4 inline-block rounded-lg bg-primary px-5 py-2.5 text-sm text-primary-foreground"
          >
            {bc("bk.search.title")}
          </Link>
        </div>
      </PageShell>
    );
  }

  const nights = nightsBetween(checkIn, checkOut);
  const available = categoryAvailability(data, cat.id, checkIn, checkOut);
  const plans = data.ratePlans.filter((p) => p.categoryId === cat.id && isPublicBookablePlan(p));

  return (
    <PageShell>
      <section className="mx-auto max-w-4xl px-5 py-16 lg:px-8">
        <Button asChild variant="link" className="mb-5 h-auto whitespace-normal px-0">
          <Link to="/book" search={{ checkIn, checkOut, adults, children, rooms }}>
            {ac("editStay")}
          </Link>
        </Button>
        <p className="text-[10px] uppercase tracking-[0.22em] text-copper">{bc("bk.rate.title")}</p>
        <h1 className="mt-2 font-display text-3xl">{pick(cat.name, lang)}</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {formatDate(checkIn, lang)} → {formatDate(checkOut, lang)} ·{" "}
          {bookingCount(lang, nights, "bk.results.nights")} ·{" "}
          {bookingCount(lang, adults + children, "bk.search.guests")} ·{" "}
          {bookingCount(lang, rooms, "bk.search.rooms")} · {available} {bc("bk.results.available")}
        </p>

        <RoomAvailabilityCalendar
          key={`${cat.id}-${checkIn}-${checkOut}`}
          categoryId={cat.id}
          checkIn={checkIn}
          checkOut={checkOut}
          rooms={rooms}
          adults={adults}
          children={children}
          onChange={(nextIn, nextOut) =>
            navigate({
              to: "/book/room/$categoryId",
              params: { categoryId: cat.id },
              search: { checkIn: nextIn, checkOut: nextOut, adults, children, rooms },
              replace: true,
            })
          }
        />

        {available < rooms || plans.length === 0 ? (
          <p className="mt-8 rounded-lg border border-dashed border-border p-8 text-center text-muted-foreground">
            {bc("bk.results.none")}
          </p>
        ) : (
          <ul className="mt-8 space-y-5">
            {plans.map((plan) => {
              const q = quote({
                category: cat,
                ratePlan: plan,
                checkIn,
                checkOut,
                rooms,
                adults,
                children,
                taxPercent: data.settings.taxPercent,
                serviceFeeMinor: data.settings.serviceFeeMinor,
              });
              if (!q.ok) return null;
              const p = q.price;
              return (
                <li key={plan.id} className="rounded-xl border border-border bg-card p-6 shadow-sm">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div>
                      <h2 className="font-display text-xl">{pick(plan.name, lang)}</h2>
                      <div className="mt-2 flex flex-wrap gap-2 text-xs">
                        <span className="rounded-full bg-secondary px-2.5 py-1">
                          {plan.cancellation === "flexible"
                            ? bc("bk.rate.flexible")
                            : bc("bk.rate.nonRefundable")}
                        </span>
                        <span className="rounded-full bg-secondary px-2.5 py-1">
                          {plan.payment === "pay_at_property"
                            ? bc("bk.rate.payAtProperty")
                            : plan.payment === "full_prepay"
                              ? bc("bk.rate.fullPrepay")
                              : `${effectiveDepositPercent(cat, plan)}% ${bc("bk.rate.deposit")}`}
                        </span>
                      </div>
                    </div>
                    <div className="text-end">
                      <DiscountBadge
                        category={cat}
                        originalNightlyMinor={plan.nightlyRateMinor}
                        className="mb-2"
                      />
                      {(p.discountMinor ?? 0) > 0 && (
                        <p className="text-sm text-muted-foreground">
                          {bc("bk.discount.original")} <s>{price(p.originalSubtotalMinor ?? 0)}</s>{" "}
                          ·{" "}
                          <span className="font-semibold text-copper">
                            {bc("bk.discount.youSave")} {price(p.discountMinor ?? 0)}
                          </span>
                        </p>
                      )}
                      <p className="font-display text-2xl">{price(p.totalMinor)}</p>
                      <p className="text-xs text-muted-foreground">
                        {bc("bk.results.from")} {price(averageNightlyMinor(p, nights, rooms))}{" "}
                        {bc("bk.results.perNight")} · {bc("bk.results.total")}{" "}
                        {bookingCount(lang, nights, "bk.results.nights")}
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {bc("bk.review.subtotal")}: {price(p.subtotalMinor)}
                        {p.taxMinor > 0 &&
                          ` · ${bc("bk.review.tax")} (${p.taxPercent}%): ${price(p.taxMinor)}`}
                        {p.feesMinor > 0 && ` · ${bc("bk.review.fees")}: ${price(p.feesMinor)}`}
                      </p>
                      {p.depositMinor > 0 && (
                        <>
                          <p className="mt-1 text-sm font-medium text-copper">
                            {bc("bk.review.deposit")}: {price(p.depositMinor)}
                          </p>
                          <p className="mt-0.5 text-xs text-muted-foreground">
                            {bc("bk.review.balance")}: {price(p.balanceMinor)}
                          </p>
                        </>
                      )}
                    </div>
                  </div>
                  <Button
                    type="button"
                    onClick={() =>
                      navigate({
                        to: "/book/checkout",
                        search: {
                          categoryId: cat.id,
                          ratePlanId: plan.id,
                          checkIn,
                          checkOut,
                          adults,
                          children,
                          rooms,
                        },
                      })
                    }
                    variant="hospitality"
                    className="mt-5"
                  >
                    {bc("bk.rate.continue")}
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </PageShell>
  );
}
