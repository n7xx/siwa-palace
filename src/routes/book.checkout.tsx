import { brandImageMetadata } from "@/lib/social-metadata";
import { formatDate } from "@/lib/currency";
import { usePriceDisplay } from "@/lib/use-price-display";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { PageShell } from "@/components/SiteChrome";
import { FormError } from "@/components/FormError";
import { useI18n, pick } from "@/lib/i18n";
import { useBooking } from "@/lib/booking/db";
import { effectiveDepositPercent, nightsBetween, pruneHolds, quote } from "@/lib/booking/engine";
import { rememberGuestLookup } from "@/lib/booking/guest-lookup";
import { useReservationCopy } from "@/lib/booking/reservation-copy";
import { Captcha, useCaptchaConfig } from "@/components/booking/Captcha";
import { bookingCount, useBc } from "@/lib/booking/copy";
import type { GuestInfo, PaymentChoice } from "@/lib/booking/types";
import { useCalendarCopy } from "@/lib/booking/calendar-copy";
import { ArrivalTimePicker } from "@/components/booking/ArrivalTimePicker";
import { Button } from "@/components/ui/button";
import { useGuestAuth } from "@/lib/auth-context";
import { useGuestCopy } from "@/lib/guest-copy";
import { guestProfileOptions } from "@/lib/guest-profile.functions";
import { independentApiEnabled } from "@/lib/api/config";
import { apiCreateReservation, apiSendVerificationEmail } from "@/lib/api/contracts";
import { ApiError } from "@/lib/api/client";
import { mapReservationError } from "@/lib/booking/reservation-rules";
import {
  draftKey,
  readGuestDraft,
  saveGuestDraft,
  clearGuestDrafts,
} from "@/lib/booking/guest-draft";
import { PhoneInput } from "@/components/PhoneInput";
import { isValidPhone, normalizePhone } from "@/lib/phone";
import {
  checkoutRequestId,
  clearCheckoutRequestId,
  stayFingerprint,
} from "@/lib/booking/checkout-request-id";
import { CountryPicker } from "@/components/CountryPicker";
import { DiscountBadge } from "@/components/DiscountBadge";
import { validateCheckoutSearch } from "./book";

export { validateCheckoutSearch };

export const Route = createFileRoute("/book/checkout")({
  validateSearch: validateCheckoutSearch,
  head: () => ({
    meta: [
      ...brandImageMetadata(),
      { title: "Your details — Siwa Palace" },
      {
        name: "description",
        content: "Enter your guest details and send your reservation request to Siwa Palace.",
      },
      { property: "og:title", content: "Your reservation details — Siwa Palace" },
      {
        property: "og:description",
        content: "Review dates, guests and rates for your Siwa Palace reservation request.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: CheckoutPage,
});

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function CheckoutPage() {
  const { price: displayPrice } = usePriceDisplay();
  const s = Route.useSearch();
  const navigate = useNavigate();
  const bc = useBc();
  const ac = useGuestCopy();
  const { user, loading: authLoading } = useGuestAuth();
  const profile = useQuery({ ...guestProfileOptions(user?.id ?? "signed-out"), enabled: !!user });
  const cc = useCalendarCopy();
  const { lang } = useI18n();
  const { data: raw, refresh, ready } = useBooking();
  const rc = useReservationCopy();
  const [requestId] = useState(() => checkoutRequestId(stayFingerprint(s)));
  const [honeypot, setHoneypot] = useState("");
  const [captchaToken, setCaptchaToken] = useState("");
  const [captchaReset, setCaptchaReset] = useState(0);
  const captchaConfig = useCaptchaConfig();
  const siteKey = captchaConfig.data?.configured ? captchaConfig.data.siteKey : null;
  const captchaOffline = captchaConfig.isError || (captchaConfig.isSuccess && !siteKey);
  const data = pruneHolds(raw);

  const cat = data.categories.find((c) => c.id === s.categoryId);
  const plan = data.ratePlans.find((p) => p.id === s.ratePlanId);
  const checkIn = s.checkIn ?? "";
  const checkOut = s.checkOut ?? "";
  const adults = s.adults ?? 2;
  const children = s.children ?? 0;
  const rooms = s.rooms ?? 1;

  const [g, setG] = useState<GuestInfo>({
    name: "",
    email: "",
    phone: "",
    country: "",
    nationality: "",
    arrivalTime: "",
    requests: "",
  });
  const [errors, setErrors] = useState<string[]>([]);
  // Field errors stay tied to their input (aria-invalid + describedby)
  // instead of only appearing in a detached summary list.
  const [fieldErrors, setFieldErrors] = useState<
    Partial<Record<"name" | "email" | "phone" | "requests", string>>
  >({});
  const [submitting, setSubmitting] = useState(false);
  const [resendingVerification, setResendingVerification] = useState(false);
  const [verificationResent, setVerificationResent] = useState(false);
  const [verificationResendError, setVerificationResendError] = useState(false);
  const [paymentChoice, setPaymentChoice] = useState<PaymentChoice>("deposit");
  const [loadedDraftKey, setLoadedDraftKey] = useState("");
  const guestDraftKey = draftKey(s, user?.id ?? null);
  const set = (k: keyof GuestInfo, v: string) => {
    setG((p) => ({ ...p, [k]: v }));
    // Editing a field clears its stale error; other errors stay.
    if (k === "name" || k === "email" || k === "phone" || k === "requests") {
      setFieldErrors((prev) => (prev[k] ? { ...prev, [k]: undefined } : prev));
    }
  };
  const showFieldErrors = (
    next: Partial<Record<"name" | "email" | "phone" | "requests", string>>,
    formErrors: string[] = [],
  ) => {
    setFieldErrors(next);
    setErrors(formErrors);
    const first = (["name", "email", "phone", "requests"] as const).find((k) => next[k]);
    if (first) document.getElementById(first === "requests" ? "g-req" : `g-${first}`)?.focus();
  };

  useEffect(() => {
    if (authLoading) return;
    const saved =
      readGuestDraft(guestDraftKey) ?? (user ? readGuestDraft(draftKey(s, null)) : null);
    if (saved) setG(saved);
    setLoadedDraftKey(guestDraftKey);
  }, [guestDraftKey, authLoading]);

  useEffect(() => {
    if (loadedDraftKey === guestDraftKey && !authLoading) saveGuestDraft(guestDraftKey, g);
  }, [g, guestDraftKey, loadedDraftKey, authLoading]);

  useEffect(() => {
    if (!user) return;
    setG((current) => ({
      ...current,
      name: current.name || profile.data?.full_name || "",
      email: user.email || "",
      phone: current.phone || profile.data?.phone || "",
      country: current.country || profile.data?.country || "",
    }));
  }, [user, profile.data]);

  if (!ready)
    return (
      <PageShell>
        <p role="status" className="mx-auto max-w-2xl px-5 py-24 text-center text-muted-foreground">
          {rc("loading")}
        </p>
      </PageShell>
    );
  if (!cat || !plan || !checkIn || !checkOut || s.invalidLink) {
    return (
      <PageShell>
        <div className="mx-auto max-w-2xl px-5 py-24 text-center">
          <p role="alert" className="text-muted-foreground">
            {bc(s.invalidLink === "guests" ? "bk.search.errGuests" : "bk.search.errDates")}
          </p>
          <Link
            to="/book"
            className="mt-4 inline-block rounded-lg bg-primary px-5 py-2.5 text-sm text-primary-foreground"
          >
            {bc("bk.search.title")}
          </Link>
        </div>
      </PageShell>
    );
  }

  const depositPercent = effectiveDepositPercent(cat, plan);
  const canChooseDeposit = depositPercent > 0 && depositPercent < 100;
  const effectivePaymentChoice: PaymentChoice = canChooseDeposit ? paymentChoice : "full";
  const q = quote({
    paymentChoice: effectivePaymentChoice,
    category: cat,
    ratePlan: plan,
    checkIn,
    checkOut,
    rooms,
    adults,
    children,
    taxPercent: data.settings.taxPercent,
    serviceFeeMinor: data.settings.serviceFeeMinor,
  });
  if (!q.ok) {
    return (
      <PageShell>
        <div className="mx-auto max-w-2xl px-5 py-24 text-center">
          <p role="alert" className="text-muted-foreground">
            {bc(
              q.error === "invalid_dates" || q.error === "past_dates"
                ? "bk.search.errDates"
                : q.error === "occupancy" || q.error === "invalid_rooms"
                  ? "bk.search.errGuests"
                  : "bk.results.none",
            )}
          </p>
          <Link
            to="/book"
            className="mt-4 inline-block rounded-lg bg-primary px-5 py-2.5 text-sm text-primary-foreground"
          >
            {bc("bk.search.title")}
          </Link>
        </div>
      </PageShell>
    );
  }
  const price = q.price;
  const depositQuote = canChooseDeposit
    ? quote({
        paymentChoice: "deposit",
        category: cat,
        ratePlan: plan,
        checkIn,
        checkOut,
        rooms,
        adults,
        children,
        taxPercent: data.settings.taxPercent,
        serviceFeeMinor: data.settings.serviceFeeMinor,
      })
    : null;
  const depositDueMinor = depositQuote?.ok ? depositQuote.price.depositMinor : price.totalMinor;
  const nights = nightsBetween(checkIn, checkOut);

  const createReservation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return; // duplicate-submission guard (the server is idempotent too)
    const nextFieldErrors: Partial<Record<"name" | "email" | "phone" | "requests", string>> = {};
    if (!g.name.trim()) nextFieldErrors.name = bc("bk.details.errName");
    if (!EMAIL_RE.test(g.email.trim())) nextFieldErrors.email = bc("bk.details.errEmail");
    if (!isValidPhone(g.phone)) nextFieldErrors.phone = bc("bk.details.errPhone");
    // Server caps requests at 1,000 chars; a restored draft can exceed it
    // even though the textarea now stops typing there. Fail on the field
    // before burning the single-use captcha on a doomed submit.
    if (g.requests.trim().length > 1000) nextFieldErrors.requests = bc("bk.details.errRequests");
    const errs: string[] = [];
    if (!user || !user.emailVerified) errs.push(bc("bk.account.title"));
    if (user && g.email.trim().toLowerCase() !== user.email.toLowerCase())
      nextFieldErrors.email = bc("bk.details.errEmail");
    if (captchaOffline) errs.push(rc("captcha_unavailable"));
    else if (!captchaToken) errs.push(rc("captcha"));
    showFieldErrors(nextFieldErrors, errs);
    if (errs.length > 0 || Object.keys(nextFieldErrors).length > 0) return;
    setSubmitting(true);
    const guest = {
      name: g.name.trim(),
      email: g.email.trim().toLowerCase(),
      // E.164 on the wire; the picker defaults to Egypt, so a local draft
      // or profile number is read the same way the field displayed it.
      phone: normalizePhone(g.phone, g.country || "EG") ?? g.phone.trim(),
      country: g.country,
      nationality: g.nationality ?? "",
      arrivalTime: g.arrivalTime,
      requests: g.requests.trim(),
    };
    try {
      // Independent API only; flag-off mode fails closed.
      const result = independentApiEnabled()
        ? await apiCreateReservation({
            clientRequestId: requestId,
            stay: {
              paymentChoice: effectivePaymentChoice,
              categoryId: cat.id,
              ratePlanId: plan.id,
              checkIn,
              checkOut,
              adults,
              children,
              rooms,
            },
            guest,
            ...(captchaToken ? { captchaToken } : {}),
            website: honeypot,
          }).then(
            (value) => ({ ok: true as const, value }),
            (error: unknown) => ({
              ok: false as const,
              fields: error instanceof ApiError ? error.fields : [],
              error:
                error instanceof ApiError && error.code === "captcha_not_configured"
                  ? ("captcha_unavailable" as const)
                  : error instanceof ApiError &&
                      (error.code === "captcha_failed" ||
                        error.code === "captcha_required" ||
                        error.code === "captcha_reused")
                    ? ("captcha" as const)
                    : error instanceof ApiError && error.code === "rate_limited"
                      ? ("rate_limited" as const)
                      : mapReservationError(error instanceof ApiError ? (error.code ?? "") : ""),
            }),
          )
        : { ok: false as const, error: "server" as const };
      if (!result.ok) {
        setSubmitting(false);
        const nextFieldErrors: Partial<Record<"name" | "email" | "phone" | "requests", string>> =
          {};
        if ("fields" in result && Array.isArray(result.fields)) {
          for (const field of result.fields as { path: string }[]) {
            if (field.path === "guest.name") nextFieldErrors.name = bc("bk.details.errName");
            else if (field.path === "guest.email")
              nextFieldErrors.email = bc("bk.details.errEmail");
            else if (field.path === "guest.phone")
              nextFieldErrors.phone = bc("bk.details.errPhone");
            else if (field.path === "guest.requests")
              nextFieldErrors.requests = bc("bk.details.errRequests");
          }
        }
        showFieldErrors(
          nextFieldErrors,
          Object.keys(nextFieldErrors).length > 0 ? [] : [rc(result.error)],
        );
        setCaptchaReset((n) => n + 1); // tokens are single-use
        await refresh();
        return;
      }
      clearGuestDrafts();
      clearCheckoutRequestId(stayFingerprint(s));
      rememberGuestLookup(result.value.reference, result.value.email);
      await refresh();
      navigate({ to: "/book/confirmation/$ref", params: { ref: result.value.reference } });
    } catch {
      setSubmitting(false);
      setCaptchaReset((n) => n + 1);
      showFieldErrors({}, [rc("server")]);
    }
  };

  // Account is mandatory: the details form is not rendered at all until
  // the visitor is signed in with a verified email, so nobody fills the
  // whole form only to be told to sign in at submit time.
  const accountReady = !!user && user.emailVerified;
  const checkoutNext = `/book/checkout?${new URLSearchParams({ categoryId: cat.id, ratePlanId: plan.id, checkIn, checkOut, adults: String(adults), children: String(children), rooms: String(rooms) })}`;
  const resendVerification = async () => {
    if (!user || resendingVerification) return;
    setResendingVerification(true);
    setVerificationResent(false);
    setVerificationResendError(false);
    try {
      // The verification link returns to this exact checkout (explicit
      // next), so verifying never loses the chosen room or dates.
      await apiSendVerificationEmail(
        user.email,
        `${window.location.origin}/auth/callback?next=${encodeURIComponent(checkoutNext)}`,
      );
      setVerificationResent(true);
    } catch {
      setVerificationResendError(true);
    } finally {
      setResendingVerification(false);
    }
  };
  const field =
    "mt-1 w-full rounded-lg border border-input bg-card px-3 py-2.5 text-sm focus:outline-none focus:ring-1 focus:ring-ring";
  const label = "text-[10px] uppercase tracking-[0.22em] text-muted-foreground";

  return (
    <PageShell>
      <section className="mx-auto max-w-5xl px-5 py-16 lg:px-8">
        <Button asChild variant="link" className="mb-5 h-auto whitespace-normal px-0">
          <Link
            to="/book/room/$categoryId"
            params={{ categoryId: cat.id }}
            search={{ checkIn, checkOut, adults, children, rooms }}
          >
            {ac("editStay")}
          </Link>
        </Button>
        <h1 className="font-display text-3xl">{bc("bk.details.title")}</h1>
        {!accountReady && !authLoading && (
          <div
            id="checkout-account-gate"
            className="mt-5 rounded-xl border border-border bg-card p-5"
          >
            <h2 className="font-display text-xl">
              {user ? bc("bk.account.verifyTitle") : bc("bk.account.title")}
            </h2>
            <p className="mt-2 text-sm text-muted-foreground">
              {user
                ? bc("bk.account.verifyBody").replace("{email}", user.email)
                : bc("bk.account.body")}
            </p>
            {user && !user.emailVerified && (
              <div className="mt-4">
                <Button
                  type="button"
                  variant="outline"
                  disabled={resendingVerification}
                  onClick={() => void resendVerification()}
                  className="h-auto min-h-11 whitespace-normal"
                >
                  {ac(resendingVerification ? "busy" : "resend")}
                </Button>
                {verificationResent && (
                  <p role="status" className="mt-2 text-sm text-muted-foreground">
                    {ac("confirmNote")}
                  </p>
                )}
                {verificationResendError && (
                  <p role="alert" className="mt-2 text-sm text-destructive">
                    {ac("error")}
                  </p>
                )}
              </div>
            )}
            {!user && (
              <div className="mt-4 flex flex-wrap gap-3 [&_a]:min-w-36 [&_a]:whitespace-normal [&_a]:text-center">
                <Button asChild variant="hospitality" className="h-auto min-h-11 whitespace-normal">
                  <Link
                    to="/auth"
                    search={{
                      next: checkoutNext,
                    }}
                  >
                    {bc("bk.account.signIn")}
                  </Link>
                </Button>
                <Button asChild variant="outline" className="h-auto min-h-11 whitespace-normal">
                  <Link
                    to="/auth"
                    search={{
                      mode: "signup",
                      next: checkoutNext,
                    }}
                  >
                    {bc("bk.account.create")}
                  </Link>
                </Button>
              </div>
            )}
          </div>
        )}
        {user && profile.isError && (
          <p className="mt-4 text-xs text-muted-foreground">{ac("profileError")}</p>
        )}
        <div className="mt-8 grid gap-10 lg:grid-cols-[1fr_360px]">
          {authLoading ? (
            <p role="status" className="text-sm text-muted-foreground">
              {rc("loading")}
            </p>
          ) : !accountReady ? null : (
            <form onSubmit={(e) => void createReservation(e)} noValidate className="relative">
              <fieldset className="grid gap-5 sm:grid-cols-2">
                <div>
                  <label className={label} htmlFor="g-name">
                    {bc("bk.details.name")}
                  </label>
                  <input
                    id="g-name"
                    autoComplete="name"
                    required
                    maxLength={120}
                    aria-invalid={!!fieldErrors.name}
                    aria-describedby={fieldErrors.name ? "g-name-error" : undefined}
                    value={g.name}
                    onChange={(e) => set("name", e.target.value)}
                    className={field + (fieldErrors.name ? " border-destructive" : "")}
                  />
                  <FormError
                    id="g-name-error"
                    message={fieldErrors.name}
                    className="mt-1 text-sm"
                  />
                </div>
                <div>
                  <label className={label} htmlFor="g-email">
                    {bc("bk.details.email")}
                  </label>
                  <input
                    id="g-email"
                    type="email"
                    autoComplete="email"
                    required
                    maxLength={254}
                    aria-invalid={!!fieldErrors.email}
                    aria-describedby={fieldErrors.email ? "g-email-error" : undefined}
                    value={user?.email ?? g.email}
                    readOnly={!!user}
                    onChange={(e) => set("email", e.target.value)}
                    className={field + (fieldErrors.email ? " border-destructive" : "")}
                  />
                  <FormError
                    id="g-email-error"
                    message={fieldErrors.email}
                    className="mt-1 text-sm"
                  />
                </div>
                <div>
                  <label className={label} htmlFor="g-phone">
                    {bc("bk.details.phone")}
                  </label>
                  <PhoneInput
                    id="g-phone"
                    country={g.country}
                    value={g.phone}
                    onChange={(v) => set("phone", v)}
                    invalid={!!fieldErrors.phone}
                    describedBy={fieldErrors.phone ? "g-phone-error" : undefined}
                  />
                  <FormError
                    id="g-phone-error"
                    message={fieldErrors.phone}
                    className="mt-1 text-sm"
                  />
                </div>
                <div>
                  <label className={label} htmlFor="g-country">
                    {bc("bk.details.country")}
                  </label>
                  <CountryPicker
                    id="g-country"
                    value={g.country}
                    onChange={(country) => set("country", country)}
                  />
                </div>
                <div>
                  <label className={label} htmlFor="g-nationality">
                    {lang === "ar" ? "الجنسية" : "Nationality"}
                  </label>
                  <CountryPicker
                    id="g-nationality"
                    value={g.nationality ?? ""}
                    onChange={(nationality) => set("nationality", nationality)}
                  />
                </div>
                <div>
                  <label className={label} htmlFor="g-arr">
                    {bc("bk.details.arrival")}
                  </label>
                  <ArrivalTimePicker
                    id="g-arr"
                    label={bc("bk.details.arrival")}
                    value={g.arrivalTime}
                    onChange={(time) => set("arrivalTime", time)}
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className={label} htmlFor="g-req">
                    {bc("bk.details.requests")}
                  </label>
                  <textarea
                    id="g-req"
                    rows={3}
                    maxLength={1000}
                    aria-invalid={!!fieldErrors.requests}
                    aria-describedby={fieldErrors.requests ? "g-req-error" : undefined}
                    value={g.requests}
                    onChange={(e) => set("requests", e.target.value)}
                    className={field + (fieldErrors.requests ? " border-destructive" : "")}
                  />
                  <FormError
                    id="g-req-error"
                    message={fieldErrors.requests}
                    className="mt-1 text-sm"
                  />
                </div>
                {canChooseDeposit && (
                  <fieldset className="sm:col-span-2">
                    <legend className={label}>{bc("bk.payChoice.title")}</legend>
                    <div className="mt-2 grid gap-3 sm:grid-cols-2">
                      <label
                        className={`cursor-pointer rounded-xl border p-4 ${paymentChoice === "deposit" ? "border-primary bg-primary/5" : "border-border bg-card"}`}
                      >
                        <input
                          type="radio"
                          name="paymentChoice"
                          value="deposit"
                          checked={paymentChoice === "deposit"}
                          onChange={() => setPaymentChoice("deposit")}
                          className="me-2"
                        />
                        <span className="font-medium">{bc("bk.payChoice.deposit")}</span>
                        <span className="mt-2 block text-lg font-semibold">
                          <bdi className="tabular-nums">{displayPrice(depositDueMinor)}</bdi> (
                          {depositPercent}%)
                        </span>
                        <span className="mt-1 block text-xs text-muted-foreground">
                          {bc("bk.payChoice.depositNote")} {bc("bk.review.balance")}:{" "}
                          <bdi className="tabular-nums">
                            {displayPrice(price.totalMinor - depositDueMinor)}
                          </bdi>
                        </span>
                      </label>
                      <label
                        className={`cursor-pointer rounded-xl border p-4 ${paymentChoice === "full" ? "border-primary bg-primary/5" : "border-border bg-card"}`}
                      >
                        <input
                          type="radio"
                          name="paymentChoice"
                          value="full"
                          checked={paymentChoice === "full"}
                          onChange={() => setPaymentChoice("full")}
                          className="me-2"
                        />
                        <span className="font-medium">{bc("bk.payChoice.full")}</span>
                        <span className="mt-2 block text-lg font-semibold">
                          <bdi className="tabular-nums">{displayPrice(price.totalMinor)}</bdi>
                        </span>
                        <span className="mt-1 block text-xs text-muted-foreground">
                          {bc("bk.payChoice.fullNote")} {bc("bk.review.balance")}:{" "}
                          <bdi className="tabular-nums">{displayPrice(0)}</bdi>
                        </span>
                      </label>
                    </div>
                  </fieldset>
                )}
                <p className="text-xs text-muted-foreground sm:col-span-2">
                  {bc("bk.details.privacy")}
                </p>
                <div aria-hidden="true" hidden className="hidden">
                  <label htmlFor="g-website">Website</label>
                  <input
                    id="g-website"
                    name="website"
                    type="text"
                    data-honeypot="true"
                    tabIndex={-1}
                    autoComplete="off"
                    value={honeypot}
                    onChange={(e) => setHoneypot(e.target.value)}
                  />
                </div>
                <div className="sm:col-span-2">
                  {siteKey ? (
                    <Captcha
                      siteKey={siteKey}
                      action="booking"
                      resetKey={captchaReset}
                      onToken={setCaptchaToken}
                    />
                  ) : captchaOffline ? (
                    <p
                      role="status"
                      className="rounded-lg border border-border bg-muted/40 p-3 text-sm text-muted-foreground"
                    >
                      {rc("captcha_unavailable")}
                    </p>
                  ) : null}
                </div>
                <p className="text-xs text-muted-foreground sm:col-span-2">{rc("requestNote")}</p>
                {errors.length > 0 && (
                  <ul role="alert" className="space-y-1 text-sm text-destructive sm:col-span-2">
                    {errors.map((x) => (
                      <li key={x}>{x}</li>
                    ))}
                  </ul>
                )}
                <div className="sm:col-span-2">
                  <Button
                    type="submit"
                    variant="hospitality"
                    disabled={submitting || captchaOffline}
                    className="h-auto px-8 py-3 text-[13px] font-medium uppercase"
                  >
                    {submitting ? rc("sending") : rc("submit")}
                  </Button>
                </div>
              </fieldset>
            </form>
          )}

          <aside className="h-fit rounded-xl border border-border bg-card p-6 shadow-sm">
            <h2 className="font-display text-xl">{bc("bk.review.title")}</h2>
            <dl className="mt-4 space-y-2 text-sm">
              <div className="flex justify-between gap-4">
                <dt className="text-muted-foreground">{bc("bk.review.room")}</dt>
                <dd>{pick(cat.name, lang)}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-muted-foreground">{bc("bk.review.ratePlan")}</dt>
                <dd>{pick(plan.name, lang)}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-muted-foreground">{bc("bk.review.dates")}</dt>
                <dd>
                  {formatDate(checkIn, lang)} → {formatDate(checkOut, lang)}
                </dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-muted-foreground">{bc("bk.review.guests")}</dt>
                <dd>
                  {bookingCount(lang, adults + children, "bk.search.guests")} ·{" "}
                  {bookingCount(lang, rooms, "bk.search.rooms")}
                </dd>
              </div>
            </dl>
            <DiscountBadge category={cat} className="mt-4" />
            {(price.discountMinor ?? 0) > 0 && (
              <p className="mt-2 text-xs text-muted-foreground">{bc("bk.discount.applies")}</p>
            )}
            <div className="mt-4 border-t border-border pt-4">
              <p className="text-[10px] uppercase tracking-[0.22em] text-muted-foreground">
                {bc("bk.review.nightly")}
              </p>
              <ul className="mt-2 space-y-1 text-xs text-muted-foreground">
                {price.nightly.map((n) => (
                  <li key={formatDate(n.date, lang)} className="flex justify-between gap-3">
                    <span>{formatDate(n.date, lang)}</span>
                    <span className="inline-flex items-baseline gap-2">
                      {n.originalRateMinor !== undefined && (
                        <s className="text-muted-foreground/70">
                          <bdi className="tabular-nums">
                            {displayPrice(n.originalTotalRateMinor ?? n.originalRateMinor * rooms)}
                          </bdi>
                        </s>
                      )}
                      <span
                        className={
                          n.originalRateMinor !== undefined
                            ? "font-semibold text-copper"
                            : undefined
                        }
                      >
                        <bdi className="tabular-nums">
                          {displayPrice(n.totalRateMinor ?? n.rateMinor * rooms)}
                        </bdi>
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
            <dl className="mt-4 space-y-1.5 border-t border-border pt-4 text-sm">
              {(price.discountMinor ?? 0) > 0 && (
                <>
                  <div className="flex justify-between">
                    <dt className="text-muted-foreground">{bc("bk.discount.original")}</dt>
                    <dd>
                      <s>
                        <bdi className="tabular-nums">
                          {displayPrice(price.originalSubtotalMinor ?? 0)}
                        </bdi>
                      </s>
                    </dd>
                  </div>
                  <div className="flex justify-between font-medium text-copper">
                    <dt>
                      {price.discountPercent}% {bc("bk.discount.off")}
                    </dt>
                    <dd>
                      <bdi className="tabular-nums">-{displayPrice(price.discountMinor ?? 0)}</bdi>
                    </dd>
                  </div>
                </>
              )}
              <div className="flex justify-between">
                <dt className="text-muted-foreground">{bc("bk.review.subtotal")}</dt>
                <dd>
                  <bdi className="tabular-nums">{displayPrice(price.subtotalMinor)}</bdi>
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted-foreground">
                  {bc("bk.review.tax")} ({price.taxPercent}%)
                </dt>
                <dd>
                  <bdi className="tabular-nums">{displayPrice(price.taxMinor)}</bdi>
                </dd>
              </div>
              {price.feesMinor > 0 && (
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">{bc("bk.review.fees")}</dt>
                  <dd>
                    <bdi className="tabular-nums">{displayPrice(price.feesMinor)}</bdi>
                  </dd>
                </div>
              )}
              <div className="flex justify-between font-semibold">
                <dt>{bc("bk.review.total")}</dt>
                <dd>
                  <bdi className="tabular-nums">{displayPrice(price.totalMinor)}</bdi>
                </dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-muted-foreground">{bc("bk.payChoice.title")}</dt>
                <dd className="text-end font-medium">
                  {effectivePaymentChoice === "deposit"
                    ? `${bc("bk.payChoice.deposit")} (${depositPercent}%)`
                    : bc("bk.payChoice.full")}
                </dd>
              </div>
              <div className="flex justify-between text-copper">
                <dt>
                  {effectivePaymentChoice === "deposit"
                    ? `${bc("bk.review.deposit")} (${depositPercent}%)`
                    : bc("bk.review.dueNowFull")}
                </dt>
                <dd>
                  <bdi className="tabular-nums">{displayPrice(price.depositMinor)}</bdi>
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted-foreground">{bc("bk.review.balance")}</dt>
                <dd>
                  <bdi className="tabular-nums">{displayPrice(price.balanceMinor)}</bdi>
                </dd>
              </div>
            </dl>
            <p className="mt-3 text-xs text-muted-foreground">
              {plan.cancellation === "flexible"
                ? bc("bk.rate.flexible")
                : bc("bk.rate.nonRefundable")}{" "}
              ·{" "}
              {effectivePaymentChoice === "deposit"
                ? `${depositPercent}% ${bc("bk.rate.deposit")}`
                : bc("bk.rate.fullPrepay")}
            </p>
            <p className="mt-2 text-xs font-medium text-copper">{bc("bk.exactRoom.note")}</p>
          </aside>
        </div>
      </section>
    </PageShell>
  );
}
