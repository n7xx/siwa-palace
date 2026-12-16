import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { PageShell } from "@/components/SiteChrome";
import { Button } from "@/components/ui/button";
import { useGuestAuth } from "@/lib/auth-context";
import { useGuestCopy } from "@/lib/guest-copy";
import { minPasswordLength, passwordSchema } from "@/lib/auth-rules";
import { isSupabaseConfigured, loadLegacySupabase } from "@/lib/backend/supabase-config";
import { independentApiEnabled } from "@/lib/api/config";
import { apiResetPassword } from "@/lib/api/contracts";

export const Route = createFileRoute("/reset-password")({
  // Independent backend reset links land here with ?token= after the
  // backend callback; legacy recovery uses the URL hash instead.
  validateSearch: (search: Record<string, unknown>): { token?: string } =>
    typeof search["token"] === "string" && search["token"].length <= 512
      ? { token: search["token"] }
      : {},
  head: () => ({
    meta: [
      { title: "Reset your password — Siwa Palace" },
      { name: "description", content: "Set a new password using your Siwa Palace recovery email." },
      { property: "og:title", content: "Reset your password — Siwa Palace" },
      { property: "og:description", content: "Securely recover your Siwa Palace guest account." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: ResetPage,
});
function ResetPage() {
  const ac = useGuestCopy();
  const { token } = Route.useSearch();
  const apiMode = independentApiEnabled();
  const { recovering, user, loading } = useGuestAuth();
  const [hashRecovery, setHashRecovery] = useState(false);
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    setHashRecovery(new URLSearchParams(window.location.hash.slice(1)).get("type") === "recovery");
  }, []);
  const valid = apiMode ? !!token : (recovering || hashRecovery) && !!user;
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    if (!apiMode && !isSupabaseConfigured) {
      setError(ac("backendPending"));
      return;
    }
    if (
      !valid ||
      !passwordSchema.safeParse(password).success ||
      (apiMode && password.length < minPasswordLength(apiMode)) ||
      password !== repeat
    ) {
      setError(ac("invalid"));
      return;
    }
    setBusy(true);
    try {
      if (apiMode) {
        await apiResetPassword(token!, password);
      } else {
        const supabase = await loadLegacySupabase();
        const result = await supabase.auth.updateUser({ password });
        if (result.error) throw result.error;
      }
      setSaved(true);
      setPassword("");
      setRepeat("");
    } catch {
      setError(ac("error"));
    } finally {
      setBusy(false);
    }
  };
  const field = "mt-2 h-12 w-full rounded-lg border border-input bg-background px-3 text-base";
  return (
    <PageShell footerBookingCta={false}>
      <section className="mx-auto max-w-md px-5 py-16">
        <h1 className="font-display text-4xl">{ac("reset")}</h1>
        {!apiMode && !isSupabaseConfigured && (
          <p
            role="status"
            data-backend-pending
            className="mt-6 rounded-md border border-border bg-muted/50 px-3 py-3 text-sm leading-relaxed text-muted-foreground"
          >
            {ac("backendPending")}
          </p>
        )}
        {saved ? (
          <>
            <p role="status" className="mt-6">
              {ac("passwordSaved")}
            </p>
            <Button asChild className="mt-6">
              {apiMode ? (
                <Link to="/auth" search={{ next: "/account" }}>
                  {ac("signIn")}
                </Link>
              ) : (
                <Link to="/account">{ac("account")}</Link>
              )}
            </Button>
          </>
        ) : !apiMode && loading ? (
          <p className="mt-6">{ac("busy")}</p>
        ) : !valid ? (
          <>
            <p role="alert" className="mt-6 text-muted-foreground">
              {ac("expired")}
            </p>
            <Button asChild variant="outline" className="mt-6">
              <Link to="/auth" search={{ mode: "forgot", next: "/account" }}>
                {ac("sendLink")}
              </Link>
            </Button>
          </>
        ) : (
          <form onSubmit={submit} className="mt-8 space-y-5">
            <div>
              <label htmlFor="reset-new">{ac("newPassword")}</label>
              <input
                id="reset-new"
                type="password"
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className={field}
                required
                minLength={minPasswordLength(apiMode)}
                maxLength={128}
              />
              <p className="mt-2 text-xs text-muted-foreground">
                {ac(apiMode ? "passwordHint12" : "passwordHint")}
              </p>
            </div>
            <div>
              <label htmlFor="reset-repeat">{ac("repeat")}</label>
              <input
                id="reset-repeat"
                type="password"
                autoComplete="new-password"
                value={repeat}
                onChange={(e) => setRepeat(e.target.value)}
                className={field}
                required
                maxLength={128}
              />
            </div>
            <Button
              type="submit"
              variant="hospitality"
              disabled={busy}
              className="h-auto min-h-12 w-full whitespace-normal"
            >
              {ac(busy ? "busy" : "savePassword")}
            </Button>
          </form>
        )}
        {error && (
          <p role="alert" className="mt-4 text-sm text-destructive">
            {error}
          </p>
        )}
      </section>
    </PageShell>
  );
}
