import { createFileRoute, Link } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import { PageShell } from "@/components/SiteChrome";
import { Button } from "@/components/ui/button";
import { useGuestCopy } from "@/lib/guest-copy";
import { minPasswordLength, passwordSchema } from "@/lib/auth-rules";
import { apiResetPassword } from "@/lib/api/contracts";

export const Route = createFileRoute("/reset-password")({
  // Independent backend reset links land here with ?token= after the
  // backend callback.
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
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");
  const [fieldErrors, setFieldErrors] = useState<
    Partial<Record<"password" | "repeat", boolean | undefined>>
  >({});
  const valid = !!token;
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    const invalid: typeof fieldErrors = {
      ...(!passwordSchema.safeParse(password).success ||
      password.length < minPasswordLength(true)
        ? { password: true }
        : {}),
      ...(password !== repeat ? { repeat: true } : {}),
    };
    if (!valid || invalid.password || invalid.repeat) {
      setFieldErrors(invalid);
      setError(ac("invalid"));
      const first = invalid.password ? "reset-new" : "reset-repeat";
      document.getElementById(first)?.focus();
      return;
    }
    setFieldErrors({});
    setBusy(true);
    try {
      await apiResetPassword(token!, password);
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
        {saved ? (
          <>
            <p role="status" className="mt-6">
              {ac("passwordSaved")}
            </p>
            <Button asChild className="mt-6">
              <Link to="/auth" search={{ next: "/account" }}>
                {ac("signIn")}
              </Link>
            </Button>
          </>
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
                onChange={(e) => {
                  setPassword(e.target.value);
                  setFieldErrors((f) => ({ ...f, password: undefined }));
                }}
                className={field}
                aria-invalid={!!fieldErrors.password}
                aria-describedby={
                  fieldErrors.password ? "reset-password-hint reset-error" : "reset-password-hint"
                }
                required
                minLength={minPasswordLength(true)}
                maxLength={128}
              />
              <p id="reset-password-hint" className="mt-2 text-xs text-muted-foreground">
                {ac("passwordHint12")}
              </p>
            </div>
            <div>
              <label htmlFor="reset-repeat">{ac("repeat")}</label>
              <input
                id="reset-repeat"
                type="password"
                autoComplete="new-password"
                value={repeat}
                onChange={(e) => {
                  setRepeat(e.target.value);
                  setFieldErrors((f) => ({ ...f, repeat: undefined }));
                }}
                className={field}
                aria-invalid={!!fieldErrors.repeat}
                aria-describedby={fieldErrors.repeat ? "reset-error" : undefined}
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
          <p id="reset-error" role="alert" className="mt-4 text-sm text-destructive">
            {error}
          </p>
        )}
      </section>
    </PageShell>
  );
}
