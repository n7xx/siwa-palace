import { useId, useState } from "react";
import { ArrowLeftRight, RefreshCw } from "lucide-react";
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
    "h-11 w-full min-w-0 rounded-md border border-input bg-background px-3 text-sm text-foreground";
  return (
    <div className="mt-4 border-y border-border py-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="font-semibold">{ec("title")}</h3>
        <Button
          variant="outline"
          size="icon"
          disabled={loading}
          onClick={refresh}
          title={ec("refresh")}
          aria-label={ec("refresh")}
        >
          <RefreshCw className={loading ? "animate-spin motion-reduce:animate-none" : ""} />
        </Button>
      </div>
      <p className="mt-2 max-w-3xl text-xs leading-relaxed text-muted-foreground">{ec("note")}</p>
      <div className="mt-4 grid items-end gap-3 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_auto_minmax(0,1fr)]">
        <label htmlFor={id + "-amount"} className="space-y-2 text-xs">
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
        <label htmlFor={id + "-from"} className="space-y-2 text-xs">
          {ec("from")}
          <select
            id={id + "-from"}
            className={inputClass + " block"}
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
          variant="ghost"
          className="h-11"
          size="icon"
          title={ec("swap")}
          aria-label={ec("swap")}
          onClick={() => {
            setFrom(to);
            setTo(from);
          }}
        >
          <ArrowLeftRight />
        </Button>
        <label htmlFor={id + "-to"} className="space-y-2 text-xs">
          {ec("to")}
          <select
            id={id + "-to"}
            className={inputClass + " block"}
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
      <div className="mt-4" aria-live="polite">
        {!valid ? (
          <FormError id={id + "-amount-error"} message={ec("invalid")} className="text-sm" />
        ) : snapshot ? (
          <>
            <p
              data-testid="exchange-result"
              className="break-words text-xl font-semibold tabular-nums"
            >
              <bdi>
                {format(value, from)} ≈{" "}
                {format(convertCurrency(value, from, to, snapshot.rates), to)}
              </bdi>
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              <bdi>
                {format(1, from)} ≈ {format(convertCurrency(1, from, to, snapshot.rates), to)}
              </bdi>
            </p>
          </>
        ) : (
          <p className="text-sm text-muted-foreground">{ec(loading ? "loading" : "unavailable")}</p>
        )}
        {snapshot && (
          <p className="mt-3 text-xs text-muted-foreground">
            {ec("updated")}: {new Date(snapshot.updatedAt).toLocaleString(localeFor(lang))}
          </p>
        )}
        {snapshot && (error || ratesExpired(snapshot)) && (
          <p role="status" className="mt-2 text-xs text-destructive">
            {ec(ratesExpired(snapshot) ? "stale" : "cached")}
          </p>
        )}
      </div>
      <a
        className="mt-3 inline-block text-xs text-primary underline underline-offset-4"
        href="https://www.exchangerate-api.com"
        target="_blank"
        rel="noreferrer"
      >
        {ui("Rates source")}
      </a>
    </div>
  );
}
