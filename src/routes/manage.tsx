import { brandImageMetadata } from "@/lib/social-metadata";
import { usePriceDisplay } from "@/lib/use-price-display";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { PageShell } from "@/components/SiteChrome";
import { useI18n, pick } from "@/lib/i18n";
import { useReservationCopy } from "@/lib/booking/reservation-copy";
import { rememberGuestLookup } from "@/lib/booking/guest-lookup";
import { paymentStatusKey } from "@/lib/booking/payment-labels";
import { useDashboardCopy } from "@/lib/dashboard-copy";
import type { GuestBookingView } from "@/lib/booking/guest-view";
import { formatMinor, useBc } from "@/lib/booking/copy";
import { Button } from "@/components/ui/button";
import { GuestPropertyBackdrop } from "@/components/GuestPropertyBackdrop";
import {
  ArrowRight,
  CalendarDays,
  Hash,
  Mail,
  Phone,
  Search,
  Printer,
  X,
  BedDouble,
  Info,
} from "lucide-react";
import { useCopy } from "@/lib/site-copy";
import { independentApiEnabled } from "@/lib/api/config";
import {
  apiLookupReservation,
  apiPreviewDateChange,
  apiRequestCancellation,
  apiRequestDateChange,
  type ApiGuestDateChangePreview,
  type GuestLookupProof,
} from "@/lib/api/contracts";
import { mapApiGuestView } from "@/lib/api/mappers";
import { ApiError } from "@/lib/api/client";
import { nightsBetween, todayISO } from "@/lib/booking/engine";

export const Route = createFileRoute("/manage")({
  validateSearch: (s: Record<string, unknown>): { ref?: string; t?: string } => ({
    ...(typeof s["ref"] === "string" ? { ref: s["ref"] } : {}),
    ...(typeof s["t"] === "string" ? { t: s["t"] } : {}),
  }),
  head: () => ({
    meta: [
      ...brandImageMetadata(),
      { title: "Manage your booking — Siwa Palace" },
      { name: "robots", content: "noindex, nofollow" },
      {
        name: "description",
        content:
          "Find, review or cancel your Siwa Palace reservation with your reference and email, the last 4 digits of your booking phone, or the signed link in your confirmation email.",
      },
      { property: "og:title", content: "Manage your booking — Siwa Palace" },
      {
        property: "og:description",
        content: "Find, review or cancel your Siwa Palace reservation.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: ManagePage,
});

function ManagePage() {
  const { price } = usePriceDisplay();
  const bc = useBc();
  const c = useCopy();
  const { lang } = useI18n();
  const rc = useReservationCopy();
  const dc = useDashboardCopy();
  const search = Route.useSearch();
  const [ref, setRef] = useState(search.ref ?? "");
  const [method, setMethod] = useState<"email" | "phone">("email");
  const [email, setEmail] = useState("");
  const [phoneLast4, setPhoneLast4] = useState("");
  const [view, setView] = useState<GuestBookingView | null>(null);
  // The proof that opened the current view; cancellation reuses it instead
  // of trusting contact details echoed back in the view.
  const [proof, setProof] = useState<GuestLookupProof | null>(null);
  const [error, setError] = useState("");
  const [lookupFailed, setLookupFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [confirmCancelOpen, setConfirmCancelOpen] = useState(false);
  const [changeOpen, setChangeOpen] = useState(false);
  const [newCheckIn, setNewCheckIn] = useState("");
  const [newCheckOut, setNewCheckOut] = useState("");
  const [preview, setPreview] = useState<ApiGuestDateChangePreview | null>(null);
  const [checkedUnavailableDates, setCheckedUnavailableDates] = useState<{
    checkIn: string;
    checkOut: string;
  } | null>(null);
  const [changeError, setChangeError] = useState("");
  const cancelRequestId = useRef<string | null>(null);
  const dateRequestId = useRef<string | null>(null);
  const signedLinkTried = useRef(false);

  const runLookup = async (reference: string, presented: GuestLookupProof) => {
    setBusy(true);
    setError("");
    setLookupFailed(false);
    setNotice("");
    setConfirmCancelOpen(false);
    setChangeOpen(false);
    setPreview(null);
    setCheckedUnavailableDates(null);
    setChangeError("");
    cancelRequestId.current = null;
    dateRequestId.current = null;
    try {
      const result = independentApiEnabled()
        ? await apiLookupReservation(reference, presented).then(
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
        setView(result.value);
        setProof(presented);
        setNewCheckIn(result.value.reservation.checkIn);
        setNewCheckOut(result.value.reservation.checkOut);
        if ("email" in presented) {
          rememberGuestLookup(result.value.reservation.reference, presented.email);
        }
      } else {
        setView(null);
        setProof(null);
        setLookupFailed(true);
        setError(result.error === "rate_limited" ? rc("rate_limited") : bc("bk.manage.notFound"));
        document.getElementById("m-ref")?.focus();
      }
    } catch {
      setView(null);
      setProof(null);
      setLookupFailed(true);
      setError(bc("bk.manage.notFound"));
      document.getElementById("m-ref")?.focus();
    } finally {
      setBusy(false);
    }
  };

  const lookup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const reference = ref.trim().toUpperCase();
    const presented: GuestLookupProof =
      method === "email"
        ? { email: email.trim().toLowerCase() }
        : { phoneLast4: phoneLast4.replace(/\D/g, "") };
    await runLookup(reference, presented);
  };

  // Signed link from the confirmation email: open the booking directly,
  // then strip the token from the address bar so it does not linger in
  // history, screenshots, or shared URLs. The token only ever travels in
  // the lookup POST body after this first load.
  useEffect(() => {
    if (signedLinkTried.current || !search.ref || !search.t) return;
    signedLinkTried.current = true;
    const reference = search.ref.trim().toUpperCase();
    const token = search.t;
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete("t");
      window.history.replaceState(null, "", url.toString());
    } catch {
      /* address bar cleanup is best effort */
    }
    void runLookup(reference, { token });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search.ref, search.t]);

  const res = view?.reservation ?? null;
  const payments = view?.payments ?? [];

  const isUnavailableQuoteError = (error: unknown): boolean =>
    error instanceof ApiError &&
    error.code !== undefined &&
    [
      "category_unavailable",
      "rate_unavailable",
      "occupancy",
      "sold_out",
      "room_unavailable",
      "stay_length",
    ].includes(error.code);

  const requestErrorText = (error: unknown): string => {
    if (error instanceof ApiError) {
      if (error.code === "rate_limited") return rc("rate_limited");
      if (error.code === "change_request_pending") return bc("bk.manage.requestPendingConflict");
      if (error.code === "dates_unchanged") return bc("bk.manage.datesUnchanged");
      if (error.code === "invalid_dates") return bc("bk.search.errDates");
      if (
        error.code === "category_unavailable" ||
        error.code === "rate_unavailable" ||
        error.code === "occupancy" ||
        error.code === "sold_out" ||
        error.code === "room_unavailable" ||
        error.code === "stay_length"
      )
        return bc("bk.manage.previewUnavailable");
      if (error.code === "already_cancelled") return bc("bk.manage.cancelled");
    }
    return rc("server");
  };

  const sendCancellationRequest = async () => {
    if (!res || !proof || "phoneLast4" in proof || busy) return;
    setBusy(true);
    setError("");
    try {
      cancelRequestId.current ??= crypto.randomUUID();
      const result = await apiRequestCancellation(res.reference, proof, cancelRequestId.current);
      setConfirmCancelOpen(false);
      setNotice(
        bc(result.replay ? "bk.manage.cancelRequestAlready" : "bk.manage.cancelRequestReceived"),
      );
    } catch (error) {
      setError(requestErrorText(error));
    } finally {
      setBusy(false);
    }
  };

  const previewDateChange = async () => {
    if (!res || !proof || "phoneLast4" in proof || busy) return;
    if (!newCheckIn || !newCheckOut || newCheckOut <= newCheckIn) {
      setChangeError(bc("bk.search.errDates"));
      setPreview(null);
      setCheckedUnavailableDates(null);
      return;
    }
    if (newCheckIn < todayISO()) {
      setChangeError(bc("bk.search.errPastCheckIn"));
      setPreview(null);
      setCheckedUnavailableDates(null);
      return;
    }
    if (nightsBetween(newCheckIn, newCheckOut) > 60) {
      setChangeError(bc("bk.search.errStayTooLong"));
      setPreview(null);
      setCheckedUnavailableDates(null);
      return;
    }
    if (newCheckIn === res.checkIn && newCheckOut === res.checkOut) {
      setChangeError(bc("bk.manage.datesUnchanged"));
      setPreview(null);
      setCheckedUnavailableDates(null);
      return;
    }
    setBusy(true);
    setChangeError("");
    try {
      setPreview(await apiPreviewDateChange(res.reference, proof, newCheckIn, newCheckOut));
      setCheckedUnavailableDates(null);
      dateRequestId.current = null;
    } catch (error) {
      setPreview(null);
      // The unavailable message promises the guest can still ask
      // management to review these exact dates. Keep that promise by
      // enabling send for the checked pair; editing either date clears
      // it below and forces a fresh check.
      setCheckedUnavailableDates(
        isUnavailableQuoteError(error) ? { checkIn: newCheckIn, checkOut: newCheckOut } : null,
      );
      if (isUnavailableQuoteError(error)) dateRequestId.current = null;
      setChangeError(requestErrorText(error));
    } finally {
      setBusy(false);
    }
  };

  const sendDateChangeRequest = async () => {
    if (!res || !proof || "phoneLast4" in proof || busy) return;
    const previewMatches = preview?.checkIn === newCheckIn && preview?.checkOut === newCheckOut;
    const unavailableCheckMatches =
      checkedUnavailableDates?.checkIn === newCheckIn &&
      checkedUnavailableDates?.checkOut === newCheckOut;
    if (!previewMatches && !unavailableCheckMatches) {
      setChangeError(bc("bk.manage.previewFirst"));
      return;
    }
    setBusy(true);
    setChangeError("");
    try {
      dateRequestId.current ??= crypto.randomUUID();
      const result = await apiRequestDateChange(
        res.reference,
        proof,
        newCheckIn,
        newCheckOut,
        dateRequestId.current,
      );
      setNotice(bc(result.replay ? "bk.manage.dateChangeAlready" : "bk.manage.dateChangeReceived"));
      setChangeOpen(false);
      setPreview(null);
      setCheckedUnavailableDates(null);
    } catch (error) {
      setChangeError(requestErrorText(error));
    } finally {
      setBusy(false);
    }
  };

  const field = "public-form-field ps-11";
  const label = "mb-2 block text-sm font-medium";

  return (
    <PageShell footerBookingCta={false}>
      <section className="relative isolate overflow-hidden bg-ink text-ink-foreground">
        <GuestPropertyBackdrop />
        <div className="relative mx-auto max-w-6xl px-5 py-12 lg:px-8 lg:py-16">
          <p className="mb-4 flex items-center gap-2 text-xs text-sand">
            <CalendarDays size={16} aria-hidden />
            {c("hero.eyebrow")}
          </p>
          <h1 className="max-w-3xl font-display text-4xl sm:text-5xl">{bc("bk.manage.title")}</h1>
        </div>
      </section>
      <section className="mx-auto grid max-w-6xl gap-10 px-5 py-12 lg:grid-cols-[minmax(0,.8fr)_minmax(0,1.2fr)] lg:gap-16 lg:px-8 lg:py-16">
        <aside className="order-2 min-w-0 lg:order-none">
          <span className="mb-5 grid size-12 place-items-center rounded-lg bg-secondary/50 text-primary">
            <CalendarDays size={24} aria-hidden />
          </span>
          <p className="max-w-md text-lg leading-relaxed">{bc("bk.manage.lookup")}</p>
          <details className="mt-5 max-w-md border-t border-border pt-5">
            <summary className="flex min-h-11 cursor-pointer items-center gap-2 text-sm font-medium text-primary">
              <Info className="size-4 shrink-0 text-copper" aria-hidden />
              {bc("bk.manage.paymentDetails")}
            </summary>
            <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
              {rc("paymentNote")}
            </p>
          </details>
          <Button
            asChild
            variant="link"
            className="mt-5 h-auto justify-start whitespace-normal px-0"
          >
            <Link to="/book">
              {c("nav.enquire")}
              <ArrowRight className="rtl:rotate-180" aria-hidden />
            </Link>
          </Button>
        </aside>
        <div className="order-1 min-w-0 lg:order-none">
          <p className="mb-5 text-sm leading-relaxed text-muted-foreground lg:hidden">
            {bc("bk.manage.lookupShort")}
          </p>
          <form onSubmit={(e) => void lookup(e)} className="grid gap-5 border-t border-copper pt-6">
            <div>
              <label className={label} htmlFor="m-ref">
                {bc("bk.manage.reference")}
              </label>
              <div className="relative">
                <Hash
                  className="pointer-events-none absolute start-3.5 top-4 size-4 text-muted-foreground"
                  aria-hidden
                />
                <input
                  id="m-ref"
                  autoCapitalize="characters"
                  autoComplete="off"
                  required
                  onInvalid={(e) => e.currentTarget.setCustomValidity("اكتب رقم مرجع الحجز")}
                  onInput={(e) => e.currentTarget.setCustomValidity("")}
                  value={ref}
                  onChange={(e) => {
                    setRef(e.target.value);
                    setLookupFailed(false);
                    setError("");
                  }}
                  aria-describedby={lookupFailed ? "manage-error" : undefined}
                  className={`${field} font-mono`}
                />
              </div>
            </div>
            <fieldset>
              <legend className={label}>{bc("bk.manage.method")}</legend>
              <div className="grid grid-cols-2 gap-2" role="radiogroup">
                {(
                  [
                    ["email", bc("bk.manage.methodEmail")],
                    ["phone", bc("bk.manage.methodPhone")],
                  ] as const
                ).map(([value, text]) => (
                  <button
                    key={value}
                    type="button"
                    role="radio"
                    aria-checked={method === value}
                    onClick={() => {
                      setMethod(value);
                      setLookupFailed(false);
                      setError("");
                    }}
                    className={`min-h-11 rounded-md border px-3 py-2 text-sm font-medium ${
                      method === value
                        ? "border-copper bg-secondary/60 text-foreground"
                        : "border-border text-muted-foreground"
                    }`}
                  >
                    {text}
                  </button>
                ))}
              </div>
            </fieldset>
            {method === "email" ? (
              <div>
                <label className={label} htmlFor="m-email">
                  {bc("bk.manage.email")}
                </label>
                <div className="relative">
                  <Mail
                    className="pointer-events-none absolute start-3.5 top-4 size-4 text-muted-foreground"
                    aria-hidden
                  />
                  <input
                    id="m-email"
                    type="email"
                    autoComplete="email"
                    maxLength={254}
                    required
                    onInvalid={(e) => e.currentTarget.setCustomValidity("اكتب بريد الحجز")}
                    onInput={(e) => e.currentTarget.setCustomValidity("")}
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      setLookupFailed(false);
                      setError("");
                    }}
                    aria-describedby={lookupFailed ? "manage-error" : undefined}
                    className={field}
                  />
                </div>
              </div>
            ) : (
              <div>
                <label className={label} htmlFor="m-phone">
                  {bc("bk.manage.phoneLast4")}
                </label>
                <div className="relative">
                  <Phone
                    className="pointer-events-none absolute start-3.5 top-4 size-4 text-muted-foreground"
                    aria-hidden
                  />
                  <input
                    id="m-phone"
                    type="text"
                    inputMode="numeric"
                    autoComplete="off"
                    pattern="[0-9]{4}"
                    maxLength={4}
                    required
                    onInvalid={(e) =>
                      e.currentTarget.setCustomValidity("اكتب آخر 4 أرقام من رقم الهاتف")
                    }
                    onInput={(e) => e.currentTarget.setCustomValidity("")}
                    value={phoneLast4}
                    onChange={(e) => {
                      setPhoneLast4(e.target.value.replace(/\D/g, "").slice(0, 4));
                      setLookupFailed(false);
                      setError("");
                    }}
                    aria-describedby={lookupFailed ? "manage-error" : "m-phone-hint"}
                    className={`${field} font-mono tracking-[0.3em]`}
                  />
                </div>
                <p id="m-phone-hint" className="mt-2 text-xs text-muted-foreground">
                  {bc("bk.manage.phoneHint")}
                </p>
              </div>
            )}
            <Button
              type="submit"
              disabled={busy}
              variant="hospitality"
              className="h-auto min-h-12 justify-between whitespace-normal px-5 py-3"
            >
              <span className="flex items-center gap-2">
                <Search aria-hidden />
                {bc("bk.manage.find")}
              </span>
              <ArrowRight className="rtl:rotate-180" aria-hidden />
            </Button>
            {error && (
              <p id="manage-error" role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
          </form>

          {res && (
            <div className="mt-8 overflow-hidden rounded-lg border border-border bg-card p-5 sm:p-6">
              <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-b border-border pb-5">
                <h2 className="min-w-0 break-all font-mono text-xl">{res.reference}</h2>
                <span className="max-w-40 rounded-md bg-secondary px-3 py-1.5 text-xs font-medium">
                  {bc(`bk.status.${res.status}`)}
                </span>
              </div>
              {view?.category?.photo && (
                <div className="mt-5 grid grid-cols-[80px_minmax(0,1fr)] items-center gap-4">
                  <img
                    src={view.category.photo}
                    alt={pick(view.category.name, lang)}
                    className="aspect-square w-20 rounded-md object-cover"
                  />
                  <div className="min-w-0">
                    <BedDouble aria-hidden className="size-4 text-copper" />
                    <h3 className="mt-2 font-display text-2xl">{pick(view.category.name, lang)}</h3>
                  </div>
                </div>
              )}
              <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
                <div>
                  <dt className="text-muted-foreground">{bc("bk.review.room")}</dt>
                  <dd>{view?.category ? pick(view.category.name, lang) : "—"}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">{bc("bk.review.dates")}</dt>
                  <dd>
                    {res.checkIn} → {res.checkOut}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">{bc("bk.review.total")}</dt>
                  <dd className="font-semibold">
                    <bdi className="tabular-nums">{price(res.price.totalMinor)}</bdi>
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">{bc("bk.review.terms")}</dt>
                  <dd>
                    {res.ratePlanSnapshot.cancellation === "flexible"
                      ? bc("bk.rate.flexible")
                      : bc("bk.rate.nonRefundable")}
                  </dd>
                </div>
              </dl>

              {res.tabPaymentLinkUrl && (
                <div
                  role="alert"
                  className="mt-6 rounded-lg border-2 border-primary/50 bg-primary/5 p-4"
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
              <h3 className="mt-6 text-xs font-medium text-muted-foreground">
                {bc("bk.manage.payments")}
              </h3>
              {payments.length === 0 ? (
                <p className="mt-2 text-sm text-muted-foreground">{bc("bk.manage.none")}</p>
              ) : (
                <ul className="mt-2 space-y-1 text-sm">
                  {payments.map((p) => (
                    <li key={p.id} className="flex justify-between">
                      <span>
                        {dc(p.kind)} · {dc(paymentStatusKey(p.status))}
                      </span>
                      <span>
                        <bdi className="tabular-nums">
                          {formatMinor(p.amountMinor, lang, "USD")}
                        </bdi>
                      </span>
                    </li>
                  ))}
                </ul>
              )}

              <div className="mt-6 flex flex-wrap gap-3">
                {view?.changeRequestable ? (
                  <>
                    <Button
                      type="button"
                      variant="outline"
                      disabled={busy}
                      aria-expanded={changeOpen}
                      onClick={() => {
                        setChangeOpen((open) => !open);
                        setConfirmCancelOpen(false);
                        setChangeError("");
                      }}
                      className="h-auto min-h-11 whitespace-normal"
                    >
                      <CalendarDays aria-hidden />
                      {bc("bk.manage.changeDates")}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      disabled={busy}
                      aria-expanded={confirmCancelOpen}
                      onClick={() => {
                        setConfirmCancelOpen((open) => !open);
                        setChangeOpen(false);
                      }}
                      className="h-auto min-h-11 whitespace-normal border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive"
                    >
                      <X aria-hidden />
                      {bc("bk.manage.cancel")}
                    </Button>
                  </>
                ) : (
                  res.status !== "cancelled" && (
                    <p className="text-xs text-muted-foreground">
                      {proof && "phoneLast4" in proof
                        ? bc("bk.manage.cancelVerify")
                        : bc("bk.manage.notCancellable")}
                    </p>
                  )
                )}
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => window.print()}
                  className="h-auto min-h-11 whitespace-normal"
                >
                  <Printer aria-hidden />
                  {bc("bk.conf.print")}
                </Button>
                {notice && (
                  <p
                    role="status"
                    className="w-full rounded-md border border-primary/30 bg-primary/5 px-4 py-3 text-sm text-primary"
                  >
                    {notice}
                  </p>
                )}
              </div>

              {confirmCancelOpen && view?.changeRequestable && (
                <div className="mt-5 rounded-lg border border-destructive/30 bg-destructive/5 p-4">
                  <h3 className="font-medium">{bc("bk.manage.cancelConfirmTitle")}</h3>
                  <p className="mt-2 text-sm text-muted-foreground">
                    {bc("bk.manage.cancelConfirmBody")}
                  </p>
                  <div className="mt-4 flex flex-wrap gap-3">
                    <Button
                      type="button"
                      variant="destructive"
                      disabled={busy}
                      onClick={() => void sendCancellationRequest()}
                      className="h-auto min-h-11 whitespace-normal"
                    >
                      {bc("bk.manage.cancelConfirmSend")}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      disabled={busy}
                      onClick={() => setConfirmCancelOpen(false)}
                      className="h-auto min-h-11 whitespace-normal"
                    >
                      {bc("bk.manage.keepBooking")}
                    </Button>
                  </div>
                </div>
              )}

              {changeOpen && view?.changeRequestable && (
                <div className="mt-5 rounded-lg border border-border bg-secondary/30 p-4">
                  <h3 className="font-medium">{bc("bk.manage.changeDates")}</h3>
                  <p className="mt-2 text-sm text-muted-foreground">
                    {bc("bk.manage.changeDatesHint")}
                  </p>
                  <div className="mt-4 grid gap-4 sm:grid-cols-2">
                    <div>
                      <label className={label} htmlFor="m-new-in">
                        {bc("bk.manage.newCheckIn")}
                      </label>
                      <input
                        id="m-new-in"
                        type="date"
                        lang="ar-EG"
                        value={newCheckIn}
                        onChange={(e) => {
                          setNewCheckIn(e.target.value);
                          setPreview(null);
                          setCheckedUnavailableDates(null);
                          setChangeError("");
                        }}
                        className="public-form-field"
                      />
                    </div>
                    <div>
                      <label className={label} htmlFor="m-new-out">
                        {bc("bk.manage.newCheckOut")}
                      </label>
                      <input
                        id="m-new-out"
                        type="date"
                        lang="ar-EG"
                        value={newCheckOut}
                        min={newCheckIn || undefined}
                        onChange={(e) => {
                          setNewCheckOut(e.target.value);
                          setPreview(null);
                          setCheckedUnavailableDates(null);
                          setChangeError("");
                        }}
                        className="public-form-field"
                      />
                    </div>
                  </div>
                  {preview && (
                    <div role="status" className="mt-4 space-y-1 text-sm">
                      <p className={preview.available ? "text-primary" : "text-destructive"}>
                        {bc(
                          preview.available
                            ? "bk.manage.previewAvailable"
                            : "bk.manage.previewUnavailable",
                        )}
                      </p>
                      <p>
                        {bc("bk.manage.priceWas")}:{" "}
                        <bdi className="tabular-nums">{price(preview.oldTotalMinor)}</bdi> ·{" "}
                        {bc("bk.manage.priceWillBe")}:{" "}
                        <bdi className="tabular-nums">{price(preview.newTotalMinor)}</bdi> ·{" "}
                        {bc("bk.manage.priceDifference")}:{" "}
                        {preview.priceDifferenceMinor > 0 ? "+" : ""}
                        <bdi className="tabular-nums">{price(preview.priceDifferenceMinor)}</bdi>
                      </p>
                    </div>
                  )}
                  {changeError && (
                    <p role="alert" className="mt-3 text-sm text-destructive">
                      {changeError}
                    </p>
                  )}
                  <div className="mt-4 flex flex-wrap gap-3">
                    <Button
                      type="button"
                      variant="outline"
                      disabled={busy}
                      onClick={() => void previewDateChange()}
                      className="h-auto min-h-11 whitespace-normal"
                    >
                      {bc("bk.manage.checkAvailabilityPrice")}
                    </Button>
                    <Button
                      type="button"
                      variant="hospitality"
                      disabled={
                        busy ||
                        !(
                          (preview?.checkIn === newCheckIn && preview?.checkOut === newCheckOut) ||
                          (checkedUnavailableDates?.checkIn === newCheckIn &&
                            checkedUnavailableDates?.checkOut === newCheckOut)
                        )
                      }
                      onClick={() => void sendDateChangeRequest()}
                      className="h-auto min-h-11 whitespace-normal"
                    >
                      {bc("bk.manage.sendDateChangeRequest")}
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </section>
    </PageShell>
  );
}

// regen
