import { brandImageMetadata } from "@/lib/social-metadata";
import { useInterfaceCopy } from "@/lib/interface-copy";
import { formatDate } from "@/lib/currency";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { PageShell } from "@/components/SiteChrome";
import { pick, useI18n } from "@/lib/i18n";
import { useBooking } from "@/lib/booking/db";
import { canTransition, makeId } from "@/lib/booking/engine";
import { formatMinor, useBc } from "@/lib/booking/copy";
import type { PaymentRecord } from "@/lib/booking/types";
import { StripeLikeCheckout } from "@/components/booking/StripeLikeCheckout";
import { useState } from 'react';
import { useStore } from '@/lib/store-context';
import { CURRENCIES } from '@/lib/currency';
import { isPaymentCurrency, paymentQuote } from '@/lib/booking/payment-currency';
import { reservationPaymentState } from '@/lib/booking/payment-state';
import { useCurrencyCopy } from '@/lib/booking/currency-copy';
import { usePriceDisplay } from '@/lib/use-price-display';
import { Button } from '@/components/ui/button';

export const Route = createFileRoute("/book/payment/$ref")({
  head: () => ({
    meta: [
      ...brandImageMetadata(),
      { title: "Payment simulation — Siwa Palace" },
      { name: "robots", content: "noindex" },
      { name: "description", content: "Review your local reservation and try a development-only payment simulation." },
      { property: "og:title", content: "Payment simulation — Siwa Palace" },
      { property: "og:description", content: "Review your local reservation and try a development-only payment simulation." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: PaymentPage,
});

function PaymentPage() {
  const ui = useInterfaceCopy();
  const { ref } = Route.useParams();
  const navigate = useNavigate();
  const bc = useBc();
  const { lang, currency, setCurrency, t } = useI18n();
  const { data: site } = useStore();
  const cc = useCurrencyCopy();
  const { price: displayPrice } = usePriceDisplay();
  const [error, setError] = useState('');
  const { data, update } = useBooking();

  const res = data.reservations.find((r) => r.reference === ref);
  if (!res) {
    return (
      <PageShell>
        <div className="mx-auto max-w-2xl px-5 py-24 text-center">
          <p className="text-muted-foreground">{bc("bk.manage.notFound")}</p>
          <Link to="/book" className="mt-4 inline-block rounded-lg bg-primary px-5 py-2.5 text-sm text-primary-foreground">{bc("bk.search.title")}</Link>
        </div>
      </PageShell>
    );
  }

  const payment = reservationPaymentState(data, res);
  const cat = data.categories.find(c => c.id === res.categoryId);
  let quote: ReturnType<typeof paymentQuote> | undefined;
  try { if (payment.state === 'payable') quote = paymentQuote(payment.dueNowMinor, currency, site.settings.demoRates); } catch { /* Invalid rates disable checkout, never display a zero price. */ }
  const invalid = payment.state === 'invalid' || (payment.state === 'payable' && !quote);

  const simulate = (outcome: "success" | "failed" | "pending") => {
    if (!quote || payment.state !== 'payable') return;
    setError('');
    try {
    update((d) => {
      const cur = d.reservations.find((r) => r.id === res.id);
      if (!cur || !['pending', 'awaiting_payment', 'payment_failed', 'confirmed'].includes(cur.status)) throw new Error('Payment unavailable');
      const current = reservationPaymentState(d, cur);
      if (current.state !== 'payable' || current.dueNowMinor !== quote.baseAmountMinor) throw new Error('Payment changed');
      const record: PaymentRecord = {
        id: makeId("pay"),
        reservationId: cur.id,
        kind: "payment",
        ...quote,
        status: outcome === "success" ? "simulated_success" : outcome === "failed" ? "simulated_failed" : "simulated_pending",
        createdAt: new Date().toISOString(),
        simulated: true,
      };
      let status = cur.status;
      // A successful retry passes through the allowed awaiting-payment state.
      if (outcome === 'success' && status === 'payment_failed' && canTransition(status, 'awaiting_payment')) status = 'awaiting_payment';
      if (outcome === "success" && canTransition(status, "confirmed")) status = "confirmed";
      if (outcome === "failed" && canTransition(cur.status, "payment_failed")) status = "payment_failed";
      if (outcome === "pending" && canTransition(cur.status, "awaiting_payment")) status = "awaiting_payment";
      return {
        ...d,
        payments: [...d.payments, record],
        reservations: d.reservations.map((r) => (r.id === cur.id ? { ...r, status, updatedAt: new Date().toISOString() } : r)),
        audit: [...d.audit, { id: makeId("audit"), at: new Date().toISOString(), action: `payment_${outcome}`, detail: cur.reference }],
      };
    });
    navigate({ to: "/book/confirmation/$ref", params: { ref } });
    } catch { setError(cc('invalid')); }
  };

  return (
    <PageShell>
      <section className="mx-auto max-w-5xl px-5 py-16 lg:px-8">
        <h1 className="mb-6 font-display text-3xl">{bc("bk.pay.title")}</h1>
        <p className="mb-4 rounded-lg bg-secondary p-3 text-sm">{bc(`bk.status.${res.status}`)}</p>
        {error && <p role="alert" className="mb-4 text-sm text-destructive">{error}</p>}
        {invalid ? <div className="border-t border-border py-6">
          <p role="alert" className="text-sm text-destructive">{cc('invalid')}</p>
          <Button asChild variant="outline" className="mt-5"><Link to="/manage">{bc('bk.conf.manage')}</Link></Button>
        </div> : <>
        <StripeLikeCheckout
          ar={lang === "ar"}
          amountLabel={quote ? formatMinor(quote.amountMinor, lang, quote.currency) : '—'}
          totalLabel={displayPrice(payment.totalMinor)}
          summaryHeading={bc('bk.review.total')}
          summaryDetails={<dl className="space-y-3 border-t border-border pt-3">
            <div className="flex justify-between gap-4"><dt>{bc('bk.pay.amount')}</dt><dd className="font-semibold">{displayPrice(payment.dueNowMinor)}</dd></div>
            <div className="flex justify-between gap-4"><dt className="text-muted-foreground">{bc('adm.res.paid')}</dt><dd>{displayPrice(payment.paidMinor)}</dd></div>
            <div className="flex justify-between gap-4"><dt className="text-muted-foreground">{bc('bk.review.balance')}</dt><dd>{displayPrice(payment.propertyBalanceMinor)}</dd></div>
          </dl>}
          completion={payment.state !== 'payable' ? <div className="space-y-5">
            <h2 className="font-display text-2xl">{payment.state === 'property' ? bc('bk.rate.payAtProperty') : payment.state === 'paid' ? bc('adm.res.paid') : bc(`bk.status.${res.status}`)}</h2>
            {payment.state === 'property' && <p className="text-sm text-muted-foreground">{bc('bk.review.balance')}: <span className="font-semibold text-foreground">{displayPrice(payment.propertyBalanceMinor)}</span></p>}
            {payment.state === 'paid' && <p className="text-sm text-muted-foreground">{bc('adm.res.paid')}: <span className="font-semibold text-foreground">{displayPrice(payment.paidMinor)}</span></p>}
            <Button asChild className="h-auto w-full whitespace-normal py-3"><Link to="/book/confirmation/$ref" params={{ ref }}>{bc('bk.conf.title')}</Link></Button>
            <Button asChild variant="outline" className="w-full"><Link to="/manage">{bc('bk.conf.manage')}</Link></Button>
          </div> : undefined}
          reference={res.reference}
          roomLabel={cat ? pick(cat.name, lang) : ui("Stay at Siwa Palace")}
          datesLabel={`${formatDate(res.checkIn, lang)} → ${formatDate(res.checkOut, lang)}`}
          disabled={!quote}
          currencyControl={(locked) => <div className="mb-6"><label htmlFor="payment-currency" className="text-sm font-medium">{cc('choose')}</label><select id="payment-currency" value={currency} disabled={locked} onChange={e => { if (isPaymentCurrency(e.target.value)) setCurrency(e.target.value); }} className="mt-2 w-full rounded-lg border border-input bg-background px-3 py-3 text-sm">{CURRENCIES.map(c => <option key={c} value={c}>{ui(c)}</option>)}</select>{quote && <p className="mt-2 text-xs text-muted-foreground" dir="ltr">{cc('rate')}: 1 EGP = {quote.exchangeRate} {quote.currency}</p>}<p className="mt-2 text-xs text-muted-foreground">{t('common.demoRatesNote')}</p></div>}
          onResult={simulate}
        />
        </>}
      </section>
    </PageShell>
  );
}
