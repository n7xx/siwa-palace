import { brandImageMetadata } from "@/lib/social-metadata";
import { formatDate } from "@/lib/currency";
import { usePriceDisplay } from "@/lib/use-price-display";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { CheckCircle2 } from "lucide-react";
import { PageShell } from "@/components/SiteChrome";
import { useI18n, pick } from "@/lib/i18n";
import { bookingCount, formatMinor, useBc } from "@/lib/booking/copy";
import { useDashboardCopy } from "@/lib/dashboard-copy";
import { recallGuestLookup, rememberGuestLookup } from "@/lib/booking/guest-lookup";
import { useReservationCopy } from "@/lib/booking/reservation-copy";
import type { GuestBookingView } from "@/lib/booking/guest-view";
import { paymentStatusKey } from "@/lib/booking/payment-labels";
import { Button } from "@/components/ui/button";
import { independentApiEnabled } from "@/lib/api/config";
import { apiLookupReservation } from "@/lib/api/contracts";
import { mapApiGuestView } from "@/lib/api/mappers";
import { ApiError } from "@/lib/api/client";

export const Route = createFileRoute("/book/confirmation/$ref")({
  head: () => ({
    meta: [
      ...brandImageMetadata(),
      { title: "Reservation request — Siwa Palace" },
      { name: "robots", content: "noindex" },
      {
        name: "description",
        content: "Your Siwa Palace reservation request, its status and payment terms.",
      },
      { property: "og:title", content: "Reservation request — Siwa Palace" },
      {
        property: "og:description",
        content: "Your Siwa Palace reservation request, its status and payment terms.",
      },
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
  const rc = useReservationCopy();
  const dc = useDashboardCopy();
  const { lang } = useI18n();
  const [view, setView] = useState<GuestBookingView | null>(null);
  const [email, setEmail] = useState("");
  const [state, setState] = useState<"loading" | "ask" | "ready" | "error">("loading");
  const [error, setError] = useState("");

  const load = async (address: string, focusOnError = false) => {
    setState("loading");
    setError("");
    try {
      const result = independentApiEnabled()
        ? await apiLookupReservation(ref, { email: address }).then(
            async (view) => ({ ok: true as const, value: await mapApiGuestView(view) }),
            (error: unknown) => ({
              ok: false as const,
              error:
                error instanceof ApiError && error.code === "rate_limited"
                  ? ("rate_limited" as const)
                  : ("not_found" as const),
            }),
          )
        : { ok: false as const, error: "not_found" as const };
      if (result.ok) {
        rememberGuestLookup(ref, address);
        setView(result.value);
        setState("ready");
      } else {
        setError(result.error === "rate_limited" ? rc("rate_limited") : bc("bk.manage.notFound"));
        setState("ask");
        if (focusOnError) requestAnimationFrame(() => document.getElementById("c-email")?.focus());
      }
    } catch {
      setError(rc("server"));
      setState("ask");
      if (focusOnError) requestAnimationFrame(() => document.getElementById("c-email")?.focus());
    }
  };
  useEffect(() => {
    const remembered = recallGuestLookup(ref);
    if (remembered) void load(remembered);
    else setState("ask");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ref]);

  if (state !== "ready" || !view) {
    const submit = (e: FormEvent) => {
      e.preventDefault();
      void load(email.trim().toLowerCase(), true);
    };
    return (
      <PageShell>
        <div className="mx-auto max-w-md px-5 py-20">
          <h1 className="font-mono font-display text-3xl">{ref}</h1>
          {state === "loading" ? (
            <p role="status" className="mt-4 text-muted-foreground">
              {rc("loading")}
            </p>
          ) : (
            <form onSubmit={submit} className="mt-6 grid gap-4">
              <label className="text-sm" htmlFor="c-email">
                {rc("lookupPrompt")}
              </label>
              <input
                id="c-email"
                type="email"
                required
                autoComplete="email"
                maxLength={254}
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  setError("");
                }}
                aria-describedby={error ? "confirmation-error" : undefined}
                className="public-form-field"
              />
              <Button type="submit" variant="hospitality">
                {bc("bk.manage.find")}
              </Button>
              {error && (
                <p id="confirmation-error" role="alert" className="text-sm text-destructive">
                  {error}
                </p>
              )}
            </form>
          )}
        </div>
      </PageShell>
    );
  }

  const res = view.reservation;
  const payment = view.payment;
  return (
    <PageShell>
      <section className="mx-auto max-w-3xl px-5 py-16 lg:px-8">
        <div className="rounded-xl border border-border bg-card p-8 shadow-sm print:border-0 print:shadow-none">
          <p className="flex items-center gap-2 text-sm font-medium text-primary">
            <CheckCircle2 size={18} aria-hidden />
            {rc("received")}
          </p>
          <h1 className="mt-2 font-mono font-display text-4xl">{res.reference}</h1>
          <p className="mt-2">
            <span className="rounded-full bg-secondary px-3 py-1 text-xs font-medium">
              {bc(`bk.status.${res.status}`)}
            </span>
          </p>
          <p className="mt-4 text-sm text-muted-foreground">{rc("receivedNote")}</p>
          <dl className="mt-6 grid gap-3 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-muted-foreground">{bc("bk.review.room")}</dt>
              <dd>{view.category ? pick(view.category.name, lang) : "—"}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">{bc("bk.review.dates")}</dt>
              <dd>
                {formatDate(res.checkIn, lang)} → {formatDate(res.checkOut, lang)} (
                {bookingCount(lang, res.nights, "bk.results.nights")})
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">{bc("bk.review.guests")}</dt>
              <dd>
                {bookingCount(lang, res.adults + res.children, "bk.search.guests")} ·{" "}
                {bookingCount(lang, res.rooms, "bk.search.rooms")}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">{bc("bk.details.name")}</dt>
              <dd>{res.guest.name}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">{bc("bk.review.total")}</dt>
              <dd className="font-semibold">
                <bdi className="tabular-nums">{price(res.price.totalMinor)}</bdi>
              </dd>
            </div>
            <div>
              {res.tabPaymentLinkUrl && (
                <div
                  role="alert"
                  className="rounded-lg border-2 border-primary/50 bg-primary/5 p-4"
                >
                  <p className="font-semibold">🔔 Your Tab payment link is ready</p>
                  <a
                    href={res.tabPaymentLinkUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-3 inline-flex min-h-12 items-center rounded-lg bg-primary px-5 font-bold text-primary-foreground"
                  >
                    Complete payment on Tab ↗
                  </a>
                </div>
              )}
              <dt className="text-muted-foreground">{bc("adm.res.paid")}</dt>
              <dd>
                <bdi className="tabular-nums">{price(payment.paidMinor)}</bdi>
              </dd>
            </div>
            {payment.dueNowMinor > 0 && (
              <div>
                <dt className="text-muted-foreground">
                  {res.ratePlanSnapshot.payment === "deposit" ? rc("depositDueNow") : rc("dueNow")}
                </dt>
                <dd>
                  <bdi className="tabular-nums">{price(payment.dueNowMinor)}</bdi>
                </dd>
              </div>
            )}
            {payment.propertyBalanceMinor > 0 && (
              <div>
                <dt className="text-muted-foreground">{rc("remainingAtHotel")}</dt>
                <dd>
                  <bdi className="tabular-nums">{price(payment.propertyBalanceMinor)}</bdi>
                </dd>
              </div>
            )}
            <div>
              <dt className="text-muted-foreground">{bc("bk.review.terms")}</dt>
              <dd>
                {res.ratePlanSnapshot.cancellation === "flexible"
                  ? bc("bk.rate.flexible")
                  : bc("bk.rate.nonRefundable")}
              </dd>
            </div>
          </dl>
          {view.payments.length > 0 && (
            <section className="mt-6 border-t border-border pt-5">
              <ul className="space-y-2 text-sm">
                {view.payments.map((p) => (
                  <li key={p.id} className="flex flex-wrap justify-between gap-2">
                    <span>
                      {dc(p.kind)} · {dc(paymentStatusKey(p.status))}
                    </span>
                    <span className="font-medium tabular-nums">
                      <bdi className="tabular-nums">{formatMinor(p.amountMinor, lang, "USD")}</bdi>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <p className="mt-6 rounded-lg border border-border bg-secondary/40 p-3 text-xs">
            {rc("paymentNote")}
          </p>
          <div className="mt-6 flex flex-wrap gap-3 print:hidden">
            <Button type="button" onClick={() => window.print()}>
              {bc("bk.conf.print")}
            </Button>
            <Button asChild variant="outline">
              <Link to="/manage" search={{ ref: res.reference }}>
                {bc("bk.conf.manage")}
              </Link>
            </Button>
            <Button asChild variant="outline">
              <Link to="/">{bc("bk.conf.home")}</Link>
            </Button>
          </div>
        </div>
      </section>
    </PageShell>
  );
}
