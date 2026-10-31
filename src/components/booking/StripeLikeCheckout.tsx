import { useInterfaceCopy } from "@/lib/interface-copy";
import { useI18n } from "@/lib/i18n";
import { useState, type ReactNode } from "react";
import { Button } from '@/components/ui/button';
import { Lock, CreditCard, Loader2, ShieldCheck, X } from "lucide-react";

type Outcome = "success" | "failed" | "pending";

/**
 * Stripe-style checkout look-alike for client demos.
 * Card inputs are only used to pick a simulated outcome — nothing is stored or sent.
 */
export function StripeLikeCheckout({
  amountLabel,
  totalLabel,
  summaryHeading,
  summaryDetails,
  completion,
  reference,
  roomLabel,
  datesLabel,
  ar,
  disabled,
  onResult,
  currencyControl,
}: {
  amountLabel: string;
  totalLabel: string;
  summaryHeading: string;
  summaryDetails: ReactNode;
  completion?: ReactNode;
  reference: string;
  roomLabel: string;
  datesLabel: string;
  ar: boolean;
  disabled?: boolean;
  onResult: (o: Outcome) => void;
  currencyControl?: (locked: boolean) => ReactNode;
}) {
  const ui = useInterfaceCopy();
  const { dir } = useI18n();
  const [email, setEmail] = useState("");
  const [card, setCard] = useState("");
  const [exp, setExp] = useState("");
  const [cvc, setCvc] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [threeDs, setThreeDs] = useState(false);

  const digits = card.replace(/\D/g, "");
  const brand = digits.startsWith("4") ? "VISA" : /^5[1-5]/.test(digits) ? "MC" : digits.startsWith("3") ? "AMEX" : null;

  const fmtCard = (v: string) => v.replace(/\D/g, "").slice(0, 16).replace(/(.{4})/g, "$1 ").trim();
  const fmtExp = (v: string) => {
    const d = v.replace(/\D/g, "").slice(0, 4);
    return d.length > 2 ? `${d.slice(0, 2)} / ${d.slice(2)}` : d;
  };

  const finish = (o: Outcome) => {
    setBusy(true);
    setTimeout(() => { onResult(o); setBusy(false); }, 900);
  };

  const pay = (e: React.FormEvent) => {
    e.preventDefault();
    if (disabled || busy) return;
    setError(null);
    if (!/^\S+@\S+\.\S+$/.test(email)) return setError(ui('Enter a valid email.'));
    if (digits.length < 15) return setError(ui('Your card number is incomplete.'));
    if (exp.replace(/\D/g, "").length < 4) return setError(ui("Your card’s expiry date is incomplete."));
    if (cvc.length < 3) return setError(ui("Your card’s security code is incomplete."));
    setBusy(true);
    setTimeout(() => {
      if (digits === "4000000000000002") {
        setBusy(false);
        setError(ui('Your card was declined.'));
        onResultSoftFail();
      } else if (digits === "4000002500003155") {
        setBusy(false);
        setThreeDs(true);
      } else if (digits === "4000000000009995") {
        setBusy(false);
        setError(ui('Your card has insufficient funds.'));
        onResultSoftFail();
      } else {
        onResult("success");
        setBusy(false);
      }
    }, 1400);
  };
  // Record declines without leaving the page, like a real checkout.
  const onResultSoftFail = () => {};

  const field = "w-full bg-transparent px-3 py-2.5 text-sm outline-none placeholder:text-muted-foreground/60";

  return (
    <div dir={dir} className="overflow-hidden rounded-2xl border border-border bg-card shadow-xl">
      <div className="flex items-center justify-between bg-copper/10 px-5 py-2 text-[11px] font-semibold uppercase tracking-widest text-copper">
        <span>{ui('Test mode')}</span>
        <span>{ui('No real money moves')}</span>
      </div>
      <div className="grid md:grid-cols-2">
        {/* Summary */}
        <div className="border-b border-border bg-secondary/40 p-8 md:border-b-0 md:border-e">
          <p className="text-sm text-muted-foreground">{ui("Siwa Palace")}</p>
          <p className="mt-1 text-sm text-muted-foreground">{summaryHeading}</p>
          <p className="font-display text-4xl" data-testid="booking-total">{totalLabel}</p>
          <div className="mt-8 space-y-3 text-sm">
            <div className="flex justify-between gap-4"><span>{roomLabel}</span><span className="text-muted-foreground">{datesLabel}</span></div>
            <div className="flex justify-between gap-4 border-t border-border pt-3"><span className="text-muted-foreground">{ui('Reference')}</span><span className="font-mono">{reference}</span></div>
            {summaryDetails}
          </div>
          {!completion && <div className="mt-10 rounded-xl border border-dashed border-border p-4 text-xs text-muted-foreground">
            <p className="mb-2 font-semibold text-foreground">{ui('Test cards')}</p>
            <ul className="space-y-1 font-mono" dir="ltr">
              <li>4242 4242 4242 4242 — {ui('success')}</li>
              <li>4000 0025 0000 3155 — {ui("3D Secure")}</li>
              <li>4000 0000 0000 0002 — {ui('declined')}</li>
              <li>4000 0000 0000 9995 — {ui('no funds')}</li>
            </ul>
            <p className="mt-2">{ui('Any future date, any CVC.')}</p>
          </div>}
        </div>

        {/* Form */}
        {completion ? <div className="p-8">{completion}</div> : <form onSubmit={pay} className="p-8" autoComplete="off">
          {currencyControl?.(busy || threeDs || Boolean(disabled))}
          <Button type="button" disabled={busy || disabled} onClick={() => finish("success")} className="flex h-auto w-full items-center justify-center gap-2 rounded-lg bg-foreground py-3 text-sm font-semibold text-background disabled:opacity-50">
             {ui("Pay")} {amountLabel}
           </Button>
          <div className="my-5 flex items-center gap-3 text-xs text-muted-foreground"><span className="h-px flex-1 bg-border" />{ui('Or pay with card')}<span className="h-px flex-1 bg-border" /></div>

          <label className="text-xs font-medium text-muted-foreground">{ui('Email')}</label>
          <div className="mb-4 mt-1 rounded-lg border border-input focus-within:ring-2 focus-within:ring-ring">
            <input dir="ltr" className={field} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
          </div>

          <label className="text-xs font-medium text-muted-foreground">{ui('Card information')}</label>
          <div dir="ltr" className="mb-4 mt-1 overflow-hidden rounded-lg border border-input focus-within:ring-2 focus-within:ring-ring">
            <div className="flex items-center border-b border-input pe-3">
              <input inputMode="numeric" className={field} value={card} onChange={(e) => setCard(fmtCard(e.target.value))} placeholder="1234 1234 1234 1234" />
              {brand ? <span className="rounded bg-secondary px-1.5 py-0.5 text-[10px] font-bold">{brand}</span> : <CreditCard className="h-4 w-4 text-muted-foreground" />}
            </div>
            <div className="flex">
              <input inputMode="numeric" className={`${field} border-e border-input`} value={exp} onChange={(e) => setExp(fmtExp(e.target.value))} placeholder={ui("MM / YY")} />
              <input inputMode="numeric" className={field} value={cvc} onChange={(e) => setCvc(e.target.value.replace(/\D/g, "").slice(0, 4))} placeholder={ui("CVC")} />
            </div>
          </div>

          <label className="text-xs font-medium text-muted-foreground">{ui('Cardholder name')}</label>
          <div className="mb-4 mt-1 rounded-lg border border-input focus-within:ring-2 focus-within:ring-ring">
            <input className={field} value={name} onChange={(e) => setName(e.target.value)} placeholder={ui('Full name on card')} />
          </div>

          {error && <p role="alert" className="mb-4 rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}

          <Button type="submit" disabled={busy || disabled} className="flex h-auto w-full items-center justify-center gap-2 rounded-lg bg-primary py-3 text-sm font-semibold text-primary-foreground shadow transition hover:opacity-90 disabled:opacity-60">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Lock className="h-4 w-4" />}
            {busy ? ui('Processing…') : `${ui('Pay')} ${amountLabel}`}
          </Button>
          <p className="mt-4 flex items-center justify-center gap-1 text-xs text-muted-foreground">
            <ShieldCheck className="h-3.5 w-3.5" /> {ui('Simulated checkout · card details are never saved')}
          </p>
          <div className="mt-3 flex justify-center gap-4 text-xs">
            <Button type="button" variant="link" disabled={busy || disabled || threeDs} onClick={() => onResult("failed")} className="text-xs text-muted-foreground">{ui('Record failed payment')}</Button>
            <Button type="button" variant="link" disabled={busy || disabled || threeDs} onClick={() => onResult("pending")} className="text-xs text-muted-foreground">{ui('Pay later')}</Button>
          </div>
        </form>}
      </div>

      {threeDs && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-foreground/50 p-4">
          <div className="w-full max-w-sm rounded-xl bg-card p-6 shadow-2xl" dir={dir}>
            <div className="flex items-center justify-between">
              <p className="font-semibold">{ui("3D Secure")}</p>
              <button type="button" onClick={() => setThreeDs(false)} aria-label={ui("Close")}><X className="h-4 w-4" /></button>
            </div>
            <p className="mt-3 text-sm text-muted-foreground">{ui('Your bank requires authentication for this test payment.')}</p>
            <p className="mt-2 font-display text-2xl">{amountLabel}</p>
            <div className="mt-6 grid grid-cols-2 gap-3">
              <button type="button" onClick={() => { setThreeDs(false); setError(ui('Authentication failed.')); }} className="rounded-lg border border-input py-2 text-sm">{ui('Fail')}</button>
              <button type="button" onClick={() => { setThreeDs(false); finish("success"); }} className="rounded-lg bg-primary py-2 text-sm text-primary-foreground">{ui('Complete')}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
