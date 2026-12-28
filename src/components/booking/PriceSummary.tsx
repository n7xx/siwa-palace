import { bookingCount, useBc } from "@/lib/booking/copy";
import { averageNightlyMinor } from "@/lib/booking/public-search";
import type { PriceBreakdown } from "@/lib/booking/types";
import { useI18n } from "@/lib/i18n";
import { formatPercent } from "@/lib/locales";
import { usePriceDisplay } from "@/lib/use-price-display";

/**
 * The one price block for /book results and /book/room rate plans
 * (Instinct #1). Both pages pass the same quote() breakdown, so the
 * figures can never diverge between pages:
 *
 * - nightly = accommodation subtotal (after discount, before taxes
 *   and fees) averaged over nights and rooms, labelled as an average
 *   before taxes & fees because seasonal/discounted nights differ and
 *   the rounded average need not multiply back to the exact subtotal;
 * - subtotal and taxes are always shown (taxes even when zero, as on
 *   checkout), fees whenever they are charged;
 * - total = subtotal + taxes + fees, captioned with the exact nights
 *   and rooms it covers, so a per-room nightly figure is never read
 *   against a multi-room total.
 *
 * `from` is only for search results, where the quote is the cheapest
 * plan; a rate plan card shows its own exact average.
 */
export function PriceSummary({
  price: breakdown,
  nights,
  rooms,
  from = false,
  totalClassName = "font-display text-[clamp(1.5rem,2vw,1.75rem)]",
}: {
  price: PriceBreakdown;
  nights: number;
  rooms: number;
  from?: boolean;
  totalClassName?: string;
}) {
  const bc = useBc();
  const { lang } = useI18n();
  const { price } = usePriceDisplay();
  const p = breakdown;
  return (
    <div>
      <p className="text-xs leading-relaxed text-muted-foreground">
        {from && <>{bc("bk.results.from")} </>}
        <bdi className="whitespace-nowrap tabular-nums">
          {price(averageNightlyMinor(p, nights, rooms))}
        </bdi>{" "}
        {bc("bk.results.avgPerNightPreTax")}
      </p>
      {(p.discountMinor ?? 0) > 0 && (
        <p className="mt-2 text-sm text-muted-foreground">
          {bc("bk.discount.original")}{" "}
          <s>
            <bdi className="whitespace-nowrap tabular-nums">
              {price(p.originalSubtotalMinor ?? 0)}
            </bdi>
          </s>{" "}
          <span className="font-semibold text-copper">
            {bc("bk.discount.youSave")}{" "}
            <bdi className="whitespace-nowrap tabular-nums">{price(p.discountMinor ?? 0)}</bdi>
          </span>
        </p>
      )}
      <p className={`mt-2 ${totalClassName}`}>
        <bdi className="whitespace-nowrap tabular-nums">{price(p.totalMinor)}</bdi>
      </p>
      <p className="mt-1 text-xs text-muted-foreground">
        {bc("bk.results.total")} · {bookingCount(lang, nights, "bk.results.nights")} ·{" "}
        {bookingCount(lang, rooms, "bk.search.rooms")}
      </p>
      <p className="mt-1 text-xs text-muted-foreground">
        {bc("bk.review.subtotal")}:{" "}
        <bdi className="whitespace-nowrap tabular-nums">{price(p.subtotalMinor)}</bdi>
        {" · "}
        {bc("bk.review.tax")} (<bdi>{formatPercent(lang, p.taxPercent)}</bdi>):{" "}
        <bdi className="whitespace-nowrap tabular-nums">{price(p.taxMinor)}</bdi>
        {p.feesMinor > 0 && (
          <>
            {" · "}
            {bc("bk.review.fees")}:{" "}
            <bdi className="whitespace-nowrap tabular-nums">{price(p.feesMinor)}</bdi>
          </>
        )}
      </p>
    </div>
  );
}
