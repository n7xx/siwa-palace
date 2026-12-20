import { financeByCurrency } from "@/lib/booking/finance";
import type { BookingData } from "@/lib/booking/types";
import { useI18n } from "@/lib/i18n";
import { useCurrencyCopy } from "@/lib/booking/currency-copy";
import { useDashboardCopy } from "@/lib/dashboard-copy";
import { formatMinor } from "@/lib/booking/copy";
import { useExchangeRates } from "@/lib/use-exchange-rates";
import { ExchangeRateConverter } from "./ExchangeRateConverter";

export function CurrencyAccounts({ data }: { data: BookingData }) {
  const { lang } = useI18n();
  const cc = useCurrencyCopy();
  const dc = useDashboardCopy();
  const rates = useExchangeRates();
  const row = financeByCurrency(data)[0]!;
  return (
    <section className="admin-card relative overflow-hidden rounded-[1.75rem] border border-border/80 bg-gradient-to-br from-card to-secondary/40 p-5 shadow-[0_22px_60px_-38px_rgba(0,0,0,0.7)] sm:p-7">
      <h2>{cc("accounts")}</h2>
      <ExchangeRateConverter
        snapshot={rates.data}
        loading={rates.isFetching || rates.isPending}
        error={rates.isError}
        refresh={() => {
          void rates.refetch();
        }}
      />
      <div className="mt-4 max-w-md rounded-[1.5rem] border border-border/70 bg-card/80 p-5 shadow-inner">
        <h3 className="font-semibold text-primary">{cc("choose")}</h3>
        <p className="mt-4 text-xs text-muted-foreground">{dc("net")}</p>
        <p className="mt-1 break-words text-xl font-semibold tabular-nums">
          <bdi className="tabular-nums">{formatMinor(row.net, lang, "USD")}</bdi>
        </p>
        <dl className="mt-4 space-y-2 text-xs">
          {(
            [
              ["collected", row.collected],
              ["refunds", row.refunded],
              ["pendingRefund", row.pendingRefund],
            ] as const
          ).map(([key, value]) => (
            <div key={key} className="flex flex-wrap justify-between gap-2">
              <dt className="text-muted-foreground">{dc(key)}</dt>
              <dd className="tabular-nums">
                <bdi className="tabular-nums">{formatMinor(value, lang, "USD")}</bdi>
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}
