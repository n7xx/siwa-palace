import { useId, useState } from "react";
import { ArrowLeftRight, Coins, ExternalLink, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FormError } from "@/components/FormError";
import { CONVERTER_CURRENCIES, localeFor } from "@/lib/currency";
import type { Currency } from "@/lib/types";
import type { ExchangeSnapshot } from "@/lib/exchange-rates";
import { convertCurrency, ratesExpired } from "@/lib/exchange-rates";
import { useExchangeCopy } from "@/lib/exchange-copy";
import { useI18n } from "@/lib/i18n";
import { useInterfaceCopy } from "@/lib/interface-copy";
export function ExchangeRateConverter({
  snapshot,
  loading,
  error,
  refresh,
}: {
  snapshot: ExchangeSnapshot | undefined;
  loading: boolean;
  error: boolean;
  refresh: () => void;
}) {
  const ui = useInterfaceCopy();
  const ec = useExchangeCopy();
  const { lang } = useI18n();
  const id = useId();
  const [amount, setAmount] = useState("1000");
  const [from, setFrom] = useState<Currency>("USD");
  const [to, setTo] = useState<Currency>("EGP");
  const value = Number(amount);
  const valid = amount.trim() !== "" && Number.isFinite(value) && value >= 0 && value <= 1e12;
  const format = (n: number, currency: Currency) => {
    // Arabic names the currency in words (the same form formatMoney
    // uses for USD) instead of Intl's bidi-marked symbol form.
    if (lang === "ar") {
      const amount = new Intl.NumberFormat(localeFor(lang), {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }).format(n);
      return `${amount} ${ui(currency)}`;
    }
    return new Intl.NumberFormat(localeFor(lang), {
      style: "currency",
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(n);
  };
  const inputClass =
    "h-12 w-full min-w-0 rounded-xl border border-border bg-background/90 px-3.5 text-base font-bold tabular-nums text-foreground shadow-inner outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/40";
  return (
    <div className="flex flex-col rounded-[1.5rem] lg:col-span-2 border border-border/70 bg-card/90 p-4 shadow-[0_18px_45px_-30px_rgba(0,0,0,0.8)] sm:p-5">
      <div className="flex flex-wrap items-center gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-2xl bg-amber-500/20 text-amber-700 dark:text-amber-300">
          <Coins size={20} aria-hidden />
        </span>
        <h3 className="min-w-0 flex-1 font-extrabold">{ec("title")}</h3>
        <Button
          variant="outline"
          className="h-10 shrink-0 rounded-full px-3.5 font-bold shadow-sm transition hover:-translate-y-0.5"
          disabled={loading}
          onClick={refresh}
          title={ec("refresh")}
          aria-label={ec("refresh")}
        >
          <RefreshCw
            size={16}
            className={loading ? "animate-spin motion-reduce:animate-none" : ""}
          />
          {ec("refresh")}
        </Button>
      </div>
      <p className="mt-2.5 text-xs leading-relaxed text-muted-foreground">{ec("note")}</p>
      <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end">
        <label
          htmlFor={id + "-amount"}
          className="block min-w-40 flex-1 space-y-1.5 text-xs font-bold"
        >
          {ec("amount")}
          <input
            id={id + "-amount"}
            className={inputClass + " block"}
            type="number"
            min="0"
            max="1000000000000"
            step="any"
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            aria-invalid={!valid || undefined}
            aria-describedby={!valid ? id + "-amount-error" : undefined}
          />
        </label>
        <label
          htmlFor={id + "-from"}
          className="block min-w-32 space-y-1.5 text-xs font-bold sm:w-32"
        >
          {ec("from")}
          <select
            id={id + "-from"}
            className={inputClass + " block cursor-pointer"}
            value={from}
            onChange={(e) => {
              const c = CONVERTER_CURRENCIES.find((c) => c === e.target.value);
              if (c) setFrom(c);
            }}
          >
            {CONVERTER_CURRENCIES.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
        <Button
          variant="outline"
          className="mx-auto grid size-11 shrink-0 place-items-center rounded-full bg-primary p-0 text-primary-foreground shadow-md transition hover:-translate-y-0.5 hover:bg-primary/90"
          title={ec("swap")}
          aria-label={ec("swap")}
          onClick={() => {
            setFrom(to);
            setTo(from);
          }}
        >
          <ArrowLeftRight size={18} />
        </Button>
        <label
          htmlFor={id + "-to"}
          className="block min-w-32 space-y-1.5 text-xs font-bold sm:w-32"
        >
          {ec("to")}
          <select
            id={id + "-to"}
            className={inputClass + " block cursor-pointer"}
            value={to}
            onChange={(e) => {
              const c = CONVERTER_CURRENCIES.find((c) => c === e.target.value);
              if (c) setTo(c);
            }}
          >
            {CONVERTER_CURRENCIES.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
      </div>
      <div
        className="mt-4 flex-1 rounded-2xl border border-primary/25 bg-gradient-to-br from-primary/15 via-secondary/50 to-amber-500/15 px-4 py-3.5"
        aria-live="polite"
      >
        {!valid ? (
          <FormError id={id + "-amount-error"} message={ec("invalid")} className="text-sm" />
        ) : snapshot ? (
          <>
            <p
              data-testid="exchange-result"
              className="break-words text-xl font-extrabold tabular-nums sm:text-2xl"
            >
              <bdi>
                {format(value, from)} ≈{" "}
                {format(convertCurrency(value, from, to, snapshot.rates), to)}
              </bdi>
            </p>
            <p className="mt-1 text-xs font-semibold text-muted-foreground">
              <bdi>
                {format(1, from)} ≈ {format(convertCurrency(1, from, to, snapshot.rates), to)}
              </bdi>
            </p>
          </>
        ) : (
          <p className="text-sm font-semibold text-muted-foreground">
            {ec(loading ? "loading" : "unavailable")}
          </p>
        )}
        {snapshot && (error || ratesExpired(snapshot)) && (
          <p role="status" className="mt-2 text-xs font-bold text-destructive">
            {ec(ratesExpired(snapshot) ? "stale" : "cached")}
          </p>
        )}
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs text-muted-foreground">
        {snapshot ? (
          <span>
            {ec("updated")}: {new Date(snapshot.updatedAt).toLocaleString(localeFor(lang))}
          </span>
        ) : (
          <span />
        )}
        <a
          className="inline-flex items-center gap-1 font-bold text-primary underline-offset-4 hover:underline"
          href="https://www.exchangerate-api.com"
          target="_blank"
          rel="noreferrer"
        >
          {ui("Rates source")}
          <ExternalLink size={12} aria-hidden />
        </a>
      </div>
    </div>
  );
}
