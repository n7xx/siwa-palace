import { createFileRoute, Link } from "@tanstack/react-router";
import { useSuspenseQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import {
  LogOut,
  CalendarDays,
  UserRound,
  ArrowUpRight,
  Mail,
  Phone,
  Globe,
  Save,
  CheckCircle2,
  ChevronRight,
  ShieldCheck,
} from "lucide-react";
import { PageShell } from "@/components/SiteChrome";
import { SignOutConfirmDialog } from "@/components/SignOutConfirmDialog";
import { Button } from "@/components/ui/button";
import { guestProfileOptions, updateGuestProfile } from "@/lib/guest-profile.functions";
import { useGuestAuth } from "@/lib/auth-context";
import { useGuestCopy } from "@/lib/guest-copy";
import { profileSchema } from "@/lib/auth-rules";
import { GuestPropertyBackdrop } from "@/components/GuestPropertyBackdrop";
import { useCopy } from "@/lib/site-copy";
import { useBc } from "@/lib/booking/copy";
import { CountryPicker } from "@/components/CountryPicker";
import { PhoneInput } from "@/components/PhoneInput";
import { GuestBookingHistory } from "@/components/GuestBookingHistory";
import { AccountSecurity } from "@/components/AccountSecurity";
import { useSecurityCopy } from "@/components/account-security-copy";
import { independentApiEnabled } from "@/lib/api/config";

export const Route = createFileRoute("/_authenticated/account")({
  loader: ({ context }) =>
    context.queryClient.ensureQueryData(guestProfileOptions(context.guestUser.id)),
  head: () => ({
    meta: [
      { title: "Your guest account — Siwa Palace" },
      {
        name: "description",
        content:
          "Manage your private guest profile, country and locally stored booking history at Siwa Palace.",
      },
      { property: "og:title", content: "Your guest account — Siwa Palace" },
      {
        property: "og:description",
        content:
          "Your guest profile, upcoming test stays and local booking history at Siwa Palace.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  errorComponent: AccountError,
  component: AccountPage,
});
function AccountError({ reset }: { reset: () => void }) {
  const ac = useGuestCopy();
  return (
    <PageShell footerBookingCta={false}>
      <div className="mx-auto max-w-md px-5 py-20">
        <p role="alert">{ac("error")}</p>
        <Button variant="outline" onClick={reset} className="mt-5">
          {ac("account")}
        </Button>
      </div>
    </PageShell>
  );
}
function AccountPage() {
  // Security exists only on the independent backend. The provider
  // link callback returns to /account#security.
  const apiMode = independentApiEnabled();
  const [view, setView] = useState<"profile" | "bookings" | "security">(() =>
    apiMode && typeof window !== "undefined" && window.location.hash === "#security"
      ? "security"
      : "profile",
  );
  const { guestUser } = Route.useRouteContext();
  const { data } = useSuspenseQuery(guestProfileOptions(guestUser.id));
  const queryClient = useQueryClient();
  const ac = useGuestCopy();
  const sc = useSecurityCopy();
  const { signOut } = useGuestAuth();
  const c = useCopy();
  const bc = useBc();
  const [form, setForm] = useState({
    full_name: data.full_name,
    phone: data.phone,
    country: data.country,
  });
  const [busy, setBusy] = useState(false);
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [signOutError, setSignOutError] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  // Failures render in one alert below the form, far from the button
  // that failed, so focus moves to the alert itself instead of staying
  // on submit.
  const fail = (text: string) => {
    setError(text);
    requestAnimationFrame(() => document.getElementById("account-error")?.focus());
  };
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setMessage("");
    setError("");
    const validated = profileSchema.safeParse(form);
    if (!validated.success) {
      fail(ac("invalid"));
      return;
    }
    setBusy(true);
    try {
      const saved = await updateGuestProfile(guestUser.id, validated.data);
      queryClient.setQueryData(guestProfileOptions(guestUser.id).queryKey, saved);
      setMessage(ac("saved"));
    } catch {
      fail(ac("error"));
    } finally {
      setBusy(false);
    }
  };
  const exit = async () => {
    setBusy(true);
    setError("");
    setSignOutError("");
    try {
      await signOut();
    } catch {
      setSignOutError(c("auth.signOutError"));
      setBusy(false);
    }
  };
  return (
    <PageShell footerBookingCta={false}>
      <section className="relative isolate overflow-hidden bg-ink text-ink-foreground">
        <GuestPropertyBackdrop />
        <div className="relative mx-auto max-w-6xl px-5 py-10 lg:px-8 lg:py-14">
          <p className="mb-5 text-xs leading-relaxed text-sand">{c("hero.eyebrow")}</p>
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-5">
            <div className="flex min-w-0 items-center gap-4">
              <span className="hidden size-16 shrink-0 place-items-center rounded-full border border-ink-foreground/30 bg-ink/30 sm:grid">
                <UserRound aria-hidden className="size-7" />
              </span>
              <div className="min-w-0">
                <h1 className="font-display text-4xl sm:text-5xl">{ac("account")}</h1>
                <bdi className="mt-3 block break-all text-sm text-ink-foreground/85">
                  {guestUser.email}
                </bdi>
              </div>
            </div>
            <Button
              asChild
              variant="hospitality"
              className="hidden h-auto min-h-12 max-w-60 whitespace-normal sm:inline-flex"
            >
              <Link to="/book">
                <CalendarDays aria-hidden />
                {ac("choose")}
                <ArrowUpRight aria-hidden className="rtl:-scale-x-100" />
              </Link>
            </Button>
          </div>
          <Button
            asChild
            variant="hospitality"
            className="mt-6 h-auto min-h-12 whitespace-normal sm:hidden"
          >
            <Link to="/book">
              <CalendarDays aria-hidden />
              {ac("choose")}
              <ArrowUpRight aria-hidden className="rtl:-scale-x-100" />
            </Link>
          </Button>
        </div>
      </section>
      <section className="mx-auto grid max-w-6xl gap-8 px-5 py-8 md:grid-cols-[220px_minmax(0,1fr)] lg:gap-12 lg:px-8 lg:py-12">
        <aside className="min-w-0 border-b border-border pb-5 md:border-b-0 md:border-e md:pe-6">
          <nav
            className={`grid ${apiMode ? "grid-cols-3" : "grid-cols-2"} gap-1 rounded-lg border border-border/65 bg-muted/35 p-1 md:grid-cols-1`}
            aria-label={ac("account")}
          >
            <Button
              type="button"
              variant="ghost"
              aria-pressed={view === "profile"}
              onClick={() => setView("profile")}
              className={`h-auto min-h-12 min-w-0 justify-center whitespace-normal rounded-md border px-3 py-3 text-xs leading-relaxed md:justify-start md:text-sm ${view === "profile" ? "border-border bg-card text-copper shadow-sm hover:bg-card hover:text-copper" : "border-transparent text-muted-foreground"}`}
            >
              <UserRound aria-hidden />
              <span className="min-w-0">{ac("profile")}</span>
            </Button>
            <Button
              type="button"
              variant="ghost"
              aria-pressed={view === "bookings"}
              onClick={() => setView("bookings")}
              className={`h-auto min-h-12 min-w-0 justify-center whitespace-normal rounded-md border px-3 py-3 text-xs leading-relaxed md:justify-start md:text-sm ${view === "bookings" ? "border-border bg-card text-copper shadow-sm hover:bg-card hover:text-copper" : "border-transparent text-muted-foreground"}`}
            >
              <CalendarDays aria-hidden />
              <span className="min-w-0">{ac("bookings")}</span>
            </Button>
            {apiMode && (
              <Button
                type="button"
                variant="ghost"
                aria-pressed={view === "security"}
                onClick={() => setView("security")}
                className={`h-auto min-h-12 min-w-0 justify-center whitespace-normal rounded-md border px-3 py-3 text-xs leading-relaxed md:justify-start md:text-sm ${view === "security" ? "border-border bg-card text-copper shadow-sm hover:bg-card hover:text-copper" : "border-transparent text-muted-foreground"}`}
              >
                <ShieldCheck aria-hidden />
                <span className="min-w-0">{sc("security")}</span>
              </Button>
            )}
          </nav>
          <div className="mt-3 md:mt-5 md:border-t md:border-border md:pt-4">
            <Button
              asChild
              variant="ghost"
              className="h-auto min-h-11 w-full min-w-0 justify-start whitespace-normal px-3 text-xs leading-relaxed text-muted-foreground md:text-sm"
            >
              <Link to="/manage">
                <CalendarDays aria-hidden className="text-primary" />
                <span className="min-w-0">{bc("bk.manage.title")}</span>
                <ChevronRight aria-hidden className="ms-auto rtl:rotate-180" />
              </Link>
            </Button>
          </div>
        </aside>
        {view === "bookings" ? (
          <GuestBookingHistory guestUserId={guestUser.id} />
        ) : view === "security" && apiMode ? (
          <AccountSecurity />
        ) : (
          <form onSubmit={submit} className="min-w-0 max-w-2xl">
            <div className="mb-7 flex items-center gap-3 border-b border-border pb-5">
              <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-secondary/45 text-primary">
                <UserRound aria-hidden className="size-5" />
              </span>
              <h2 className="min-w-0 font-display text-3xl">{ac("profile")}</h2>
            </div>
            <div className="grid gap-5 sm:grid-cols-2">
              {(["full_name", "phone", "country"] as const).map((key, i) => {
                if (key === "country")
                  return (
                    <div key={key}>
                      <label htmlFor="profile-country" className="text-sm font-medium">
                        {ac("country")}
                      </label>
                      <CountryPicker
                        id="profile-country"
                        value={form.country}
                        onChange={(country) => setForm((current) => ({ ...current, country }))}
                      />
                    </div>
                  );
                if (key === "phone")
                  return (
                    <div key={key}>
                      <label htmlFor="profile-phone" className="text-sm font-medium">
                        {ac("phone")}
                      </label>
                      <PhoneInput
                        id="profile-phone"
                        country={form.country}
                        value={form.phone}
                        onChange={(phone) => setForm((current) => ({ ...current, phone }))}
                      />
                    </div>
                  );
                const Icon = key === "full_name" ? UserRound : key === "phone" ? Phone : Globe;
                return (
                  <div key={key} className={key === "full_name" ? "sm:col-span-2" : ""}>
                    <label htmlFor={`profile-${key}`} className="text-sm font-medium">
                      {ac(i === 0 ? "name" : i === 1 ? "phone" : "country")}
                    </label>
                    <div className="relative mt-2">
                      <Icon
                        aria-hidden
                        className="pointer-events-none absolute start-3.5 top-4 size-4 text-muted-foreground"
                      />
                      <input
                        id={`profile-${key}`}
                        type="text"
                        autoComplete="name"
                        value={form[key]}
                        maxLength={120}
                        onChange={(e) =>
                          setForm((current) => ({ ...current, [key]: e.target.value }))
                        }
                        className="guest-input public-form-field ps-11"
                      />
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="mt-6 flex items-start gap-3 border-y border-border py-5">
              <Mail aria-hidden className="mt-0.5 size-4 shrink-0 text-primary" />
              <div className="min-w-0">
                <p className="text-xs text-muted-foreground">{ac("email")}</p>
                <bdi className="mt-1 block break-all text-sm">{guestUser.email}</bdi>
              </div>
            </div>
            <div className="mt-6 flex flex-wrap items-center gap-4">
              <Button
                type="submit"
                variant="hospitality"
                disabled={busy}
                className="h-auto min-h-12 whitespace-normal px-6"
              >
                <Save aria-hidden />
                {ac(busy ? "busy" : "save")}
              </Button>
              {message && (
                <p role="status" className="flex items-center gap-2 text-sm text-primary">
                  <CheckCircle2 aria-hidden className="size-4" />
                  {message}
                </p>
              )}
            </div>
          </form>
        )}
      </section>
      <div className="mx-auto max-w-6xl px-5 pb-10 lg:px-8 lg:pb-14">
        <div className="border-t border-border pt-6">
          {error && (
            <p
              id="account-error"
              tabIndex={-1}
              role="alert"
              className="mb-4 text-sm text-destructive outline-none"
            >
              {error}
            </p>
          )}
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => setConfirmSignOut(true)}
            className="h-auto min-h-12 w-full whitespace-normal border-destructive/30 px-6 text-destructive hover:border-destructive/50 hover:bg-destructive/10 hover:text-destructive sm:w-auto"
          >
            <LogOut aria-hidden className="rtl:-scale-x-100" />
            {ac("signOut")}
          </Button>
          <SignOutConfirmDialog
            open={confirmSignOut}
            busy={busy}
            error={signOutError}
            onCancel={() => setConfirmSignOut(false)}
            onConfirm={() => void exit()}
          />
        </div>
      </div>
    </PageShell>
  );
}
