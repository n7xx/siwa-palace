import { brandImageMetadata } from "@/lib/social-metadata";
import { formatDate } from "@/lib/currency";
import { usePriceDisplay } from '@/lib/use-price-display';
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useQuery } from '@tanstack/react-query';
import { PageShell } from "@/components/SiteChrome";
import { useI18n, pick } from "@/lib/i18n";
import { useBooking } from "@/lib/booking/db";
import {
  categoryAvailability,
  makeId,
  makeReference,
  newHold,
  nightsBetween,
  pruneHolds,
  quote,
} from "@/lib/booking/engine";
import { useBc } from "@/lib/booking/copy";
import type { GuestInfo, Reservation } from "@/lib/booking/types";
import { useCalendarCopy } from "@/lib/booking/calendar-copy";
import { ArrivalTimePicker } from "@/components/booking/ArrivalTimePicker";
import { Button } from "@/components/ui/button";
import { useGuestAuth } from '@/lib/auth-context';
import { useGuestCopy } from '@/lib/guest-copy';
import { guestProfileOptions } from '@/lib/guest-profile.functions';
import { draftKey, readGuestDraft, saveGuestDraft, clearGuestDrafts } from '@/lib/booking/guest-draft';
import { PhoneInput } from "@/components/PhoneInput";
import { CountryPicker } from '@/components/CountryPicker';

interface CheckoutSearch {
  categoryId?: string;
  ratePlanId?: string;
  checkIn?: string;
  checkOut?: string;
  adults?: number;
  children?: number;
  rooms?: number;
}

export const Route = createFileRoute("/book/checkout")({
  validateSearch: (s: Record<string, unknown>): CheckoutSearch => {
    const out: CheckoutSearch = {};
    if (typeof s["categoryId"] === "string") out.categoryId = s["categoryId"];
    if (typeof s["ratePlanId"] === "string") out.ratePlanId = s["ratePlanId"];
    if (typeof s["checkIn"] === "string") out.checkIn = s["checkIn"];
    if (typeof s["checkOut"] === "string") out.checkOut = s["checkOut"];
    if (typeof s["adults"] === "number") out.adults = s["adults"];
    if (typeof s["children"] === "number") out.children = s["children"];
    if (typeof s["rooms"] === "number") out.rooms = s["rooms"];
    return out;
  },
  head: () => ({
    meta: [
      ...brandImageMetadata(),
      { title: "Your details — Siwa Palace" },
      { name: "description", content: "Enter your guest details and review your locally stored test reservation at Siwa Palace." },
      { property: "og:title", content: "Your reservation details — Siwa Palace" },
      { property: "og:description", content: "Review dates, guests and rates for your Siwa Palace test booking." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: CheckoutPage,
});

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE_RE = /^[+()\-.\s\d]{5,25}$/;

function CheckoutPage() {
  const { price: displayPrice } = usePriceDisplay();
  const s = Route.useSearch();
  const navigate = useNavigate();
  const bc = useBc();
  const ac = useGuestCopy();
  const { user, loading: authLoading } = useGuestAuth();
  const profile = useQuery({ ...guestProfileOptions(user?.id ?? 'signed-out'), enabled: !!user });
  const cc = useCalendarCopy();
  const { lang } = useI18n();
  const { data: raw, update } = useBooking();
  const data = pruneHolds(raw);

  const cat = data.categories.find((c) => c.id === s.categoryId);
  const plan = data.ratePlans.find((p) => p.id === s.ratePlanId);
  const checkIn = s.checkIn ?? "";
  const checkOut = s.checkOut ?? "";
  const adults = s.adults ?? 2;
  const children = s.children ?? 0;
  const rooms = s.rooms ?? 1;

  const [g, setG] = useState<GuestInfo>({ name: "", email: "", phone: "", country: "", arrivalTime: "", requests: "" });
  const [errors, setErrors] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [loadedDraftKey, setLoadedDraftKey] = useState('');
  const guestDraftKey = draftKey(s, user?.id ?? null);
  const set = (k: keyof GuestInfo, v: string) => setG((p) => ({ ...p, [k]: v }));

  useEffect(() => {
    if (authLoading) return;
    const saved = readGuestDraft(guestDraftKey) ?? (user ? readGuestDraft(draftKey(s, null)) : null);
    if (saved) setG(saved);
    setLoadedDraftKey(guestDraftKey);
  }, [guestDraftKey, authLoading]);

  useEffect(() => {
    if (loadedDraftKey === guestDraftKey && !authLoading) saveGuestDraft(guestDraftKey, g);
  }, [g, guestDraftKey, loadedDraftKey, authLoading]);

  useEffect(() => {
    if (!user) return;
    setG(current => ({ ...current, name: current.name || profile.data?.full_name || '', email: current.email || user.email || '', phone: current.phone || profile.data?.phone || '', country: current.country || profile.data?.country || '' }));
  }, [user, profile.data]);

  if (!cat || !plan || !checkIn || !checkOut) {
    return (
      <PageShell>
        <div className="mx-auto max-w-2xl px-5 py-24 text-center">
          <p className="text-muted-foreground">{bc("bk.search.errDates")}</p>
          <Link to="/book" className="mt-4 inline-block rounded-lg bg-primary px-5 py-2.5 text-sm text-primary-foreground">{bc("bk.search.title")}</Link>
        </div>
      </PageShell>
    );
  }

  const q = quote({ category: cat, ratePlan: plan, checkIn, checkOut, rooms, adults, children, taxPercent: data.settings.taxPercent, serviceFeeMinor: data.settings.serviceFeeMinor });
  if (!q.ok) {
    return (
      <PageShell>
        <div className="mx-auto max-w-2xl px-5 py-24 text-center">
          <p className="text-muted-foreground">{bc("bk.results.none")}</p>
          <Link to="/book" className="mt-4 inline-block rounded-lg bg-primary px-5 py-2.5 text-sm text-primary-foreground">{bc("bk.search.title")}</Link>
        </div>
      </PageShell>
    );
  }
  const price = q.price;
  const nights = nightsBetween(checkIn, checkOut);

  const createReservation = (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return; // duplicate-submission guard
    const errs: string[] = [];
    if (!g.name.trim()) errs.push(bc("bk.details.errName"));
    if (!EMAIL_RE.test(g.email.trim())) errs.push(bc("bk.details.errEmail"));
    if (g.phone && !PHONE_RE.test(g.phone.trim())) errs.push(bc("bk.details.errPhone"));
    setErrors(errs);
    if (errs.length > 0) return;

    setSubmitting(true);
    // Synchronous revalidation against the latest stored data before writing.
    let createdRef = "";
    try {
    update((latest) => {
      const clean = pruneHolds(latest);
      const free = categoryAvailability(clean, cat.id, checkIn, checkOut);
      if (free < rooms) return clean; // sold out meanwhile — abort silently, UI re-reads
      const hold = newHold(cat.id, checkIn, checkOut, rooms, clean.settings.holdMinutes);
      const ref = makeReference(clean.reservations.map((r) => r.reference));
      const reservation: Reservation = {
        id: makeId("res"),
        reference: ref,
        categoryId: cat.id,
        roomId: null,
        ratePlanId: plan.id,
        checkIn,
        checkOut,
        nights,
        rooms,
        adults,
        children,
        guest: { ...g, name: g.name.trim(), email: g.email.trim().toLowerCase(), phone: g.phone.trim() },
        ...(user ? { guestUserId: user.id } : {}),
        status: plan.payment === "pay_at_property" ? "pending" : "awaiting_payment",
        price,
        ratePlanSnapshot: { name: plan.name, cancellation: plan.cancellation, payment: plan.payment },
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        notes: "",
        sample: cat.sample === true,
      };
      hold.reservationId = reservation.id;
      createdRef = ref;
      return {
        ...clean,
        reservations: [...clean.reservations, reservation],
        holds: [...clean.holds, hold],
        audit: [...clean.audit, { id: makeId("audit"), at: new Date().toISOString(), action: "reservation_created", detail: ref }],
      };
    });
    } catch {
      setSubmitting(false);
      setErrors([cc("saveError")]);
      return;
    }
    if (createdRef) {
      clearGuestDrafts();
      navigate({ to: "/book/payment/$ref", params: { ref: createdRef } });
    } else {
      setSubmitting(false);
      setErrors([bc("bk.results.none")]);
    }
  };

  const field = "mt-1 w-full rounded-lg border border-input bg-card px-3 py-2.5 text-sm focus:outline-none focus:ring-1 focus:ring-ring";
  const label = "text-[10px] uppercase tracking-[0.22em] text-muted-foreground";

  return (
    <PageShell>
      <section className="mx-auto max-w-5xl px-5 py-16 lg:px-8">
        <Button asChild variant="link" className="mb-5 h-auto whitespace-normal px-0"><Link to="/book/room/$categoryId" params={{ categoryId: cat.id }} search={{ checkIn, checkOut, adults, children, rooms }}>{ac('editStay')}</Link></Button>
        <h1 className="font-display text-3xl">{bc("bk.details.title")}</h1>
        {!user && <div className="mt-5 flex flex-wrap items-center gap-3 border-b border-border pb-5"><Button asChild variant="outline" className="h-auto min-h-11 whitespace-normal"><Link to="/auth" search={{ next: `/book/checkout?${new URLSearchParams({ categoryId: cat.id, ratePlanId: plan.id, checkIn, checkOut, adults: String(adults), children: String(children), rooms: String(rooms) })}` }}>{ac('autofill')}</Link></Button><span className="text-xs text-muted-foreground">{ac('guest')}</span></div>}
        {user && profile.isError && <p className="mt-4 text-xs text-muted-foreground">{ac('profileError')}</p>}
        <div className="mt-8 grid gap-10 lg:grid-cols-[1fr_360px]">
          <form onSubmit={createReservation} noValidate className="grid gap-5 sm:grid-cols-2">
            <div><label className={label} htmlFor="g-name">{bc("bk.details.name")}</label>
              <input id="g-name" autoComplete="name" value={g.name} onChange={(e) => set("name", e.target.value)} className={field} /></div>
            <div><label className={label} htmlFor="g-email">{bc("bk.details.email")}</label>
              <input id="g-email" type="email" autoComplete="email" value={g.email} onChange={(e) => set("email", e.target.value)} className={field} /></div>
            <div><label className={label} htmlFor="g-phone">{bc("bk.details.phone")}</label>
              <PhoneInput id="g-phone" country={g.country} value={g.phone} onChange={(v) => set("phone", v)} /></div>
            <div><label className={label} htmlFor="g-country">{bc("bk.details.country")}</label>
              <CountryPicker id="g-country" value={g.country} onChange={country => set("country", country)} /></div>
            <div><label className={label} htmlFor="g-arr">{bc("bk.details.arrival")}</label>
              <ArrivalTimePicker id="g-arr" label={bc("bk.details.arrival")} value={g.arrivalTime} onChange={(time) => set("arrivalTime", time)} /></div>
            <div className="sm:col-span-2"><label className={label} htmlFor="g-req">{bc("bk.details.requests")}</label>
              <textarea id="g-req" rows={3} value={g.requests} onChange={(e) => set("requests", e.target.value)} className={field} /></div>
            <p className="text-xs text-muted-foreground sm:col-span-2">{bc("bk.details.privacy")}</p>
            {errors.length > 0 && (
              <ul role="alert" className="space-y-1 text-sm text-destructive sm:col-span-2">
                {errors.map((x) => <li key={x}>{x}</li>)}
              </ul>
            )}
            <div className="sm:col-span-2">
              <Button type="submit" variant="hospitality" disabled={submitting} className="h-auto px-8 py-3 text-[13px] font-medium uppercase">
                {ac('next')}
              </Button>
            </div>
          </form>

          <aside className="h-fit rounded-xl border border-border bg-card p-6 shadow-sm">
            <h2 className="font-display text-xl">{bc("bk.review.title")}</h2>
            <dl className="mt-4 space-y-2 text-sm">
              <div className="flex justify-between gap-4"><dt className="text-muted-foreground">{bc("bk.review.room")}</dt><dd>{pick(cat.name, lang)}</dd></div>
              <div className="flex justify-between gap-4"><dt className="text-muted-foreground">{bc("bk.review.ratePlan")}</dt><dd>{pick(plan.name, lang)}</dd></div>
              <div className="flex justify-between gap-4"><dt className="text-muted-foreground">{bc("bk.review.dates")}</dt><dd>{formatDate(checkIn, lang)} → {formatDate(checkOut, lang)}</dd></div>
              <div className="flex justify-between gap-4"><dt className="text-muted-foreground">{bc("bk.review.guests")}</dt><dd>{adults + children} · {rooms} {bc("bk.search.rooms")}</dd></div>
            </dl>
            <div className="mt-4 border-t border-border pt-4">
              <p className="text-[10px] uppercase tracking-[0.22em] text-muted-foreground">{bc("bk.review.nightly")}</p>
              <ul className="mt-2 space-y-1 text-xs text-muted-foreground">
                {price.nightly.map((n) => (
                  <li key={formatDate(n.date, lang)} className="flex justify-between"><span>{formatDate(n.date, lang)}</span><span>{displayPrice(n.rateMinor * rooms)}</span></li>
                ))}
              </ul>
            </div>
            <dl className="mt-4 space-y-1.5 border-t border-border pt-4 text-sm">
              <div className="flex justify-between"><dt className="text-muted-foreground">{bc("bk.review.subtotal")}</dt><dd>{displayPrice(price.subtotalMinor)}</dd></div>
              <div className="flex justify-between"><dt className="text-muted-foreground">{bc("bk.review.tax")} ({price.taxPercent}%)</dt><dd>{displayPrice(price.taxMinor)}</dd></div>
              {price.feesMinor > 0 && <div className="flex justify-between"><dt className="text-muted-foreground">{bc("bk.review.fees")}</dt><dd>{displayPrice(price.feesMinor)}</dd></div>}
              <div className="flex justify-between font-semibold"><dt>{bc("bk.review.total")}</dt><dd>{displayPrice(price.totalMinor)}</dd></div>
              {price.depositMinor > 0 && (
                <>
                  <div className="flex justify-between text-copper"><dt>{bc("bk.review.deposit")}</dt><dd>{displayPrice(price.depositMinor)}</dd></div>
                  <div className="flex justify-between"><dt className="text-muted-foreground">{bc("bk.review.balance")}</dt><dd>{displayPrice(price.balanceMinor)}</dd></div>
                </>
              )}
            </dl>
            <p className="mt-3 text-xs text-muted-foreground">
              {plan.cancellation === "flexible" ? bc("bk.rate.flexible") : bc("bk.rate.nonRefundable")} ·{" "}
              {plan.payment === "pay_at_property" ? bc("bk.rate.payAtProperty") : plan.payment === "full_prepay" ? bc("bk.rate.fullPrepay") : `${plan.depositPercent}% ${bc("bk.rate.deposit")}`}
            </p>
            <p className="mt-2 text-xs text-muted-foreground">{bc("bk.review.devNote")}</p>
          </aside>
        </div>
      </section>
    </PageShell>
  );
}
