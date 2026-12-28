import type { Room } from "@/lib/types";
import type { RoomCategory } from "@/lib/booking/types";
import { headlineNightlyRateMinor } from "@/lib/booking/engine";
import { formatMoney } from "@/lib/currency";
import { useI18n } from "@/lib/i18n";
import { formatPercent } from "@/lib/locales";
import { useCopy } from "@/lib/site-copy";
import { useBc } from "@/lib/booking/copy";
import { DiscountBadge } from "./DiscountBadge";
import { useBooking } from "@/lib/booking/db";

/**
 * The one price/deposit block for every public room surface.
 *
 * Listed categories (listing-single/double/triple) render through
 * ListedRoomCard and a dedicated detail branch, while other categories
 * render through RoomCard and the generic detail branch. When each
 * surface hand-rolled its own price markup, the listed surfaces simply
 * never rendered the rate or deposit, so a correctly priced Single
 * category (public API + rate plan + deposit all present) showed no
 * $15 / 25% on its card. Sharing this block makes that drift impossible:
 * if connectedSiteData resolved a rate, every card and detail shows it.
 */
export function RoomPriceSummary({
  room,
  variant = "card",
}: {
  room: Room;
  variant?: "card" | "detail";
}) {
  const { lang } = useI18n();
  const c = useCopy();
  const bc = useBc();
  const { data: bookingData } = useBooking();
  const taxPercent = bookingData.settings?.taxPercent ?? 0;
  const originalNightlyMinor =
    room.baseRateUSD > 0 ? Math.round(room.baseRateUSD * 100) : undefined;
  const headlineNightlyMinor =
    originalNightlyMinor === undefined
      ? undefined
      : Math.round(
          headlineNightlyRateMinor(room as unknown as RoomCategory, originalNightlyMinor) *
            (1 + taxPercent / 100),
        );
  const detail = variant === "detail";
  return (
    <div data-testid="room-price-summary" className={detail ? "" : "border-t border-border pt-6"}>
      <DiscountBadge
        category={room}
        originalNightlyMinor={originalNightlyMinor}
        showPrices={false}
        className="mb-4 self-start"
      />
      {room.baseRateUSD > 0 ? (
        <p
          className={detail ? "mb-4" : "room-price-row mb-4 whitespace-nowrap text-sm tabular-nums"}
        >
          {detail ? (
            <span className="text-muted-foreground">{c("stay.from")} </span>
          ) : (
            `${c("stay.from")} `
          )}
          <bdi className={detail ? "font-display text-3xl" : "room-price-value font-display"}>
            {formatMoney((headlineNightlyMinor ?? 0) / 100, lang)}
          </bdi>{" "}
          {detail ? (
            <span className="text-muted-foreground">{c("stay.perNight")}</span>
          ) : (
            c("stay.perNight")
          )}
          {(room.perPersonRateUSD ?? 0) > 0 && (
            <span className="mt-1 block text-sm text-muted-foreground">
              <bdi className="font-semibold text-foreground">
                {formatMoney(room.perPersonRateUSD ?? 0, lang)}
              </bdi>{" "}
              {bc("bk.results.perPersonPerNight")}
            </span>
          )}
          <span className="mt-1 block text-xs text-muted-foreground">
            {lang === "ar"
              ? `شامل ضريبة ${formatPercent(lang, taxPercent)}`
              : `Including ${formatPercent(lang, taxPercent)} tax`}
          </span>
        </p>
      ) : null}
      {(room.depositPercent ?? 0) > 0 && (
        <p className="mb-5 text-sm font-medium text-copper">
          {bc("bk.rate.roomDeposit")}: <bdi>{formatPercent(lang, room.depositPercent ?? 0)}</bdi>
        </p>
      )}
    </div>
  );
}
