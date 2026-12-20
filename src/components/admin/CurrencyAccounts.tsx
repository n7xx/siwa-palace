import { BadgeDollarSign, CircleDollarSign, Landmark, ReceiptText, Undo2 } from "lucide-react";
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
  const stats = [
    ["collected", row.collected, CircleDollarSign],
    ["refunds", row.refunded, Undo2],
    ["pendingRefund", row.pendingRefund, ReceiptText],
  ] as const;
  return (
    <section className="admin-card relative overflow-hidden rounded-[1.75rem] border border-border/80 bg-gradient-to-br from-card via-card to-secondary/50 p-4 shadow-[0_22px_60px_-38px_rgba(0,0,0,0.7)] sm:p-6">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 h-1 bg-gradient-to-l from-primary via-amber-500 to-primary"
      />
      <div className="flex flex-wrap items-center gap-3">
        <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-primary text-primary-foreground shadow-lg">
          <Landmark size={22} aria-hidden />
        </span>
        <h2 className="min-w-0 flex-1 text-lg font-extrabold tracking-tight">{cc("accounts")}</h2>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-600/40 bg-emerald-500/15 px-3 py-1 text-xs font-extrabold text-emerald-700 dark:text-emerald-300">
          <BadgeDollarSign size={14} aria-hidden />
          USD
        </span>
      </div>
      <div className="mt-4 grid items-stretch gap-4 lg:grid-cols-5">
        <ExchangeRateConverter
          snapshot={rates.data}
          loading={rates.isFetching || rates.isPending}
          error={rates.isError}
          refresh={() => {
            void rates.refetch();
          }}
        />
        <div className="flex flex-col overflow-hidden rounded-[1.5rem] lg:col-span-2 border border-border/70 bg-card/90 shadow-[0_18px_45px_-30px_rgba(0,0,0,0.8)]">
          <div className="bg-gradient-to-br from-primary to-primary/75 p-5 text-primary-foreground">
            <div className="flex items-center justify-between gap-3">
              <h3 className="font-extrabold">{cc("choose")}</h3>
              <span className="rounded-full bg-primary-foreground/20 px-2.5 py-0.5 text-[11px] font-extrabold">
                USD
              </span>
            </div>
            <p className="mt-4 text-xs font-semibold opacity-80">{dc("net")}</p>
            <p className="mt-1 break-words text-3xl font-extrabold tabular-nums">
              <bdi className="tabular-nums">{formatMinor(row.net, lang, "USD")}</bdi>
            </p>
          </div>
          <dl className="grid flex-1 content-center gap-2 p-4">
            {stats.map(([key, value, Icon]) => (
              <div
                key={key}
                className="flex items-center gap-3 rounded-2xl border border-border/60 bg-secondary/40 px-3.5 py-3"
              >
                <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-card text-primary shadow-sm">
                  <Icon size={17} aria-hidden />
                </span>
                <dt className="min-w-0 flex-1 text-xs font-semibold text-muted-foreground">
                  {dc(key)}
                </dt>
                <dd className="shrink-0 text-sm font-extrabold tabular-nums">
                  <bdi className="tabular-nums">{formatMinor(value, lang, "USD")}</bdi>
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
    </section>
  );
}
