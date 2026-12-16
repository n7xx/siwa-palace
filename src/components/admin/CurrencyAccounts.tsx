import { financeByCurrency } from "@/lib/booking/finance";
import type { BookingData } from "@/lib/booking/types";
import { useI18n } from "@/lib/i18n";
import { useCurrencyCopy } from "@/lib/booking/currency-copy";
import { useDashboardCopy } from "@/lib/dashboard-copy";
import { formatMinor } from "@/lib/booking/copy";
import { useExchangeRates } from "@/lib/use-exchange-rates";
import { estimateMinor } from "@/lib/exchange-rates";
import { useExchangeCopy } from "@/lib/exchange-copy";
import { ExchangeRateConverter } from "./ExchangeRateConverter";
import { usePriceDisplay } from "@/lib/use-price-display";

export function CurrencyAccounts({ data }: { data: BookingData }) {
  const { lang } = useI18n();
  const cc = useCurrencyCopy();
  const dc = useDashboardCopy();
  const rates = useExchangeRates();
  const ec = useExchangeCopy();
  const rows = financeByCurrency(data);
  const { price, currency } = usePriceDisplay(true);
  return (
    <section className="admin-card p-5">
      <h2>{cc("accounts")}</h2>
      <ExchangeRateConverter
        snapshot={rates.data}
        loading={rates.isFetching || rates.isPending}
        error={rates.isError}
        refresh={() => {
          void rates.refetch();
        }}
      />
      <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {rows.map((row) => (
          <div key={row.currency} className="min-w-0 rounded-xl bg-secondary/50 p-5">
            <h3 className="font-semibold text-primary" dir="ltr">
              {row.currency}
            </h3>
            <p className="mt-4 text-xs text-muted-foreground">{dc("net")}</p>
            <p className="mt-1 break-words text-xl font-semibold tabular-nums">
              {formatMinor(row.net, lang, row.currency)}
            </p>
            {rates.data && (
              <p className="mt-2 text-xs text-muted-foreground">
                {ec("equivalent")}: ≈{" "}
                {formatMinor(estimateMinor(row.net, row.currency, rates.data), lang)}
              </p>
            )}
            {rates.data && currency !== "EGP" && (
              <p className="mt-2 text-xs text-muted-foreground">
                {ec("selected")}: {price(estimateMinor(row.net, row.currency, rates.data))}
              </p>
            )}
            <dl className="mt-4 space-y-2 text-xs">
              {(["collected", "refunded", "pendingRefund"] as const).map((key) => (
                <div key={key} className="flex flex-wrap justify-between gap-2">
                  <dt className="text-muted-foreground">
                    {dc(key === "refunded" ? "refunds" : key)}
                  </dt>
                  <dd className="tabular-nums">{formatMinor(row[key], lang, row.currency)}</dd>
                </div>
              ))}
            </dl>
          </div>
        ))}
      </div>
      {rates.data && (
        <p className="mt-4 text-sm font-medium">
          {ec("selectedTotal")}:{" "}
          {price(
            rows.reduce(
              (sum, row) =>
                sum + (rates.data ? estimateMinor(row.net, row.currency, rates.data) : 0),
              0,
            ),
          )}
        </p>
      )}
    </section>
  );
}
