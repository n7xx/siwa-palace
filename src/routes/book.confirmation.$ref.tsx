import { brandImageMetadata } from "@/lib/social-metadata";
import { formatDate } from "@/lib/currency";
import { usePriceDisplay } from '@/lib/use-price-display';
import { createFileRoute, Link } from "@tanstack/react-router";
import { PageShell } from "@/components/SiteChrome";
import { useI18n, pick } from "@/lib/i18n";
import { useBooking } from "@/lib/booking/db";
import { formatMinor, useBc } from "@/lib/booking/copy";
import { reservationFinance } from '@/lib/booking/finance';
import { useCurrencyCopy } from '@/lib/booking/currency-copy';
import { useDashboardCopy } from '@/lib/dashboard-copy';

export const Route = createFileRoute("/book/confirmation/$ref")({
  head: () => ({
    meta: [
      ...brandImageMetadata(),
      { title: "Reservation confirmation — Siwa Palace" },
      { name: "robots", content: "noindex" },
      { name: "description", content: "Review a reservation saved in this browser and its simulated payment status." },
      { property: "og:title", content: "Reservation confirmation — Siwa Palace" },
      { property: "og:description", content: "Review a reservation saved in this browser and its simulated payment status." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: ConfirmationPage,
});

function ConfirmationPage() {
  const { price } = usePriceDisplay();
  const { ref } = Route.useParams();
  const bc = useBc();
  const { lang } = useI18n();
  const { data } = useBooking();
  const cc = useCurrencyCopy(); const dc = useDashboardCopy();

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

  const cat = data.categories.find((c) => c.id === res.categoryId);
  const payments = data.payments.filter((p) => p.reservationId === res.id);
  const financial = reservationFinance(data, res);
  const paidMinor = financial.net;

  return (
    <PageShell>
      <section className="mx-auto max-w-3xl px-5 py-16 lg:px-8">
        <div className="rounded-xl border border-border bg-card p-8 shadow-sm print:border-0 print:shadow-none">
          <p className="text-[10px] uppercase tracking-[0.22em] text-copper">{bc("bk.conf.title")}</p>
          <h1 className="mt-2 font-mono font-display text-4xl">{res.reference}</h1>
          <p className="mt-2">
            <span className="rounded-full bg-secondary px-3 py-1 text-xs font-medium">{bc(`bk.status.${res.status}`)}</span>
          </p>

          <dl className="mt-6 grid gap-3 text-sm sm:grid-cols-2">
            <div><dt className="text-muted-foreground">{bc("bk.review.room")}</dt><dd>{cat ? pick(cat.name, lang) : "—"}</dd></div>
            <div><dt className="text-muted-foreground">{bc("bk.review.dates")}</dt><dd>{formatDate(res.checkIn, lang)} → {formatDate(res.checkOut, lang)} ({res.nights} {bc("bk.results.nights")})</dd></div>
            <div><dt className="text-muted-foreground">{bc("bk.review.guests")}</dt><dd>{res.adults + res.children} · {res.rooms} {bc("bk.search.rooms")}</dd></div>
            <div><dt className="text-muted-foreground">{bc("bk.details.name")}</dt><dd>{res.guest.name}</dd></div>
            <div><dt className="text-muted-foreground">{bc("bk.review.total")}</dt><dd className="font-semibold">{price(res.price.totalMinor)}</dd></div>
            <div><dt className="text-muted-foreground">{bc("adm.res.paid")}</dt><dd>{price(paidMinor)}</dd></div>
             <div><dt className="text-muted-foreground">{bc("adm.res.balance")}</dt><dd>{price(financial.outstanding)}</dd></div>
            <div><dt className="text-muted-foreground">{bc("bk.review.terms")}</dt><dd>{res.ratePlanSnapshot.cancellation === "flexible" ? bc("bk.rate.flexible") : bc("bk.rate.nonRefundable")}</dd></div>
          </dl>
          <section className="mt-6 border-t border-border pt-5"><h2 className="text-base font-semibold">{cc('receipt')}</h2><p className="mt-1 text-xs text-muted-foreground">{cc('base')}</p><ul className="mt-3 space-y-2 text-sm">{payments.map(p => <li key={p.id} className="flex flex-wrap justify-between gap-2"><span>{dc(p.kind)} · {dc(p.status)}</span><span className="font-medium tabular-nums">{formatMinor(p.amountMinor, lang, p.currency)}</span></li>)}</ul></section>

          <p className="mt-6 rounded-lg border border-dashed border-copper/50 bg-accent/40 p-3 text-xs text-accent-foreground">{bc("bk.conf.devNote")}</p>

          <div className="mt-6 flex flex-wrap gap-3 print:hidden">
            <button type="button" onClick={() => window.print()} className="rounded-lg bg-primary px-5 py-2.5 text-[13px] font-medium uppercase tracking-[0.14em] text-primary-foreground hover:opacity-90">
              {bc("bk.conf.print")}
            </button>
            <Link to="/manage" className="rounded-lg border border-input px-5 py-2.5 text-[13px] font-medium uppercase tracking-[0.14em] hover:bg-secondary">
              {bc("bk.conf.manage")}
            </Link>
            <Link to="/" className="rounded-lg border border-input px-5 py-2.5 text-[13px] font-medium uppercase tracking-[0.14em] hover:bg-secondary">
              {bc("bk.conf.home")}
            </Link>
          </div>
        </div>
      </section>
    </PageShell>
  );
}
