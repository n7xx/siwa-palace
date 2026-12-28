import { BadgePercent } from "lucide-react";
import { useBc } from "@/lib/booking/copy";
import { advertisedDiscount, discountedRateMinor } from "@/lib/booking/engine";
import type { RoomCategory } from "@/lib/booking/types";
import { formatDate } from "@/lib/currency";
import { useI18n } from "@/lib/i18n";
import { formatPercent } from "@/lib/locales";
import { usePriceDisplay } from "@/lib/use-price-display";

/**
 * Distinctive discount badge for a room category whose discount window has
 * not ended. Shows the percent, the exact last discounted night, and, when
 * a nightly rate is known, the original price struck through next to the
 * discounted price. Renders nothing when no discount is truthful to show.
 */
export function DiscountBadge({
  category,
  originalNightlyMinor,
  className = "",
  showPrices = true,
}: {
  category: Pick<RoomCategory, "discountPercent" | "discountStartDate" | "discountEndDate">;
  originalNightlyMinor?: number | undefined;
  className?: string;
  showPrices?: boolean;
}) {
  const bc = useBc();
  const { lang } = useI18n();
  const { price } = usePriceDisplay();
  const discount = advertisedDiscount(category as RoomCategory);
  if (!discount) return null;
  const pricesVisible =
    showPrices && originalNightlyMinor !== undefined && originalNightlyMinor > 0;
  return (
    <span
      data-testid="discount-badge"
      className={`inline-flex flex-wrap items-center gap-x-2 gap-y-1 rounded-full bg-copper px-3 py-1.5 text-xs font-bold text-copper-foreground shadow-sm ${className}`}
    >
      <BadgePercent size={15} aria-hidden />
      <span>
        <bdi>{formatPercent(lang, discount.percent)}</bdi> {bc("bk.discount.off")}
      </span>
      <span className="font-medium opacity-90">
        {bc("bk.discount.until")} {formatDate(discount.end, lang)}
      </span>
      {pricesVisible && (
        <span className="inline-flex items-baseline gap-1.5">
          <s className="font-medium opacity-80" aria-label={bc("bk.discount.original")}>
            <bdi className="tabular-nums">{price(originalNightlyMinor)}</bdi>
          </s>
          <span>
            <bdi className="tabular-nums">
              {price(discountedRateMinor(originalNightlyMinor, discount.percent))}
            </bdi>
          </span>
        </span>
      )}
    </span>
  );
}
