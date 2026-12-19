import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { AUTH_RETURN_KEY, postSignInPath } from "@/lib/auth-rules";
import { useGuestAuth } from "@/lib/auth-context";
import { useGuestCopy } from "@/lib/guest-copy";
import { independentApiEnabled } from "@/lib/api/config";
import { Button } from "@/components/ui/button";

/**
 * Staging-only dashboard username login, kept off the guest /auth page so
 * customers never see an internal sign-in form. Build-time gate: production
 * bundles must not render or ship this form, and the backend endpoint plus
 * the /api proxy both refuse it outside APP_ENV=staging.
 */
export function StagingDashboardLogin({ next }: { next?: string }) {
  const ac = useGuestCopy();
  const navigate = useNavigate();
  const { refreshIdentity } = useGuestAuth();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const showStagingDashboardLogin =
    import.meta.env.VITE_APP_ENV === "staging" ||
    import.meta.env.VITE_SITE_URL === "https://staging.siwapalace.com";
  const offline = !independentApiEnabled();

  if (!showStagingDashboardLogin) {
    return (
      <div className="mx-auto max-w-md px-5 py-20 text-center">
        <p role="status" className="text-sm text-muted-foreground">
          {ac("error")}
        </p>
        <Button asChild variant="outline" className="mt-6">
          <Link to="/auth" search={next ? { next } : {}}>
            {ac("signIn")}
          </Link>
        </Button>
      </div>
    );
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || offline) return;
    setError("");
    setBusy(true);
    try {
      const response = await fetch("/api/auth/staging-dashboard/sign-in", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ username: username.trim(), password }),
      });
      if (!response.ok) throw new Error("staging_dashboard_login_failed");
      setPassword("");
      await refreshIdentity();
      sessionStorage.removeItem(AUTH_RETURN_KEY);
      await navigate({ href: postSignInPath(next, true), replace: true });
    } catch {
      setError(ac("wrong"));
    } finally {
      setBusy(false);
    }
  };

  const inputClass =
    "guest-input h-12 w-full rounded-lg border border-border bg-background/70 px-3 text-base transition-colors hover:border-input focus:border-copper focus:outline-none focus:ring-2 focus:ring-copper/20";
  return (
    <div className="mx-auto w-full max-w-md px-5 py-16">
      <form
        onSubmit={submit}
        className="space-y-4 rounded-2xl border border-border bg-card p-6 shadow-sm"
        noValidate
      >
        <div>
          <h1 className="font-display text-2xl">Staging Dashboard</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Internal staging access only. Guests sign in from the account page.
          </p>
        </div>
        <div>
          <label htmlFor="staging-dashboard-username" className="text-xs font-medium">
            Username
          </label>
          <input
            id="staging-dashboard-username"
            autoComplete="username"
            maxLength={64}
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            className={`${inputClass} mt-1.5`}
            required
          />
        </div>
        <div>
          <label htmlFor="staging-dashboard-password" className="text-xs font-medium">
            Password
          </label>
          <input
            id="staging-dashboard-password"
            type="password"
            autoComplete="current-password"
            maxLength={256}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={`${inputClass} mt-1.5`}
            required
          />
        </div>
        {error && (
          <p
            role="alert"
            className="rounded-md border border-destructive/25 bg-destructive/5 px-3 py-3 text-sm text-destructive"
          >
            {error}
          </p>
        )}
        <Button
          type="submit"
          disabled={busy || offline}
          variant="hospitality"
          className="h-auto min-h-12 w-full whitespace-normal"
        >
          {busy ? ac("busy") : "Sign in to Staging Dashboard"}
        </Button>
      </form>
    </div>
  );
}
