import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  Eye,
  EyeOff,
  ArrowRight,
  CheckCircle2,
  Mail,
  LockKeyhole,
  UserRound,
  LoaderCircle,
} from "lucide-react";
import { isSupabaseConfigured, loadLegacySupabase } from "@/lib/backend/supabase-config";
import {
  AUTH_RETURN_KEY,
  minPasswordLength,
  passwordSchema,
  postSignInPath,
  safeReturnPath,
} from "@/lib/auth-rules";
import { fetchIsStaff } from "@/lib/backend/roles";
import { useGuestCopy } from "@/lib/guest-copy";
import { Button } from "@/components/ui/button";
import { SocialProviderLogo } from "@/components/SocialProviderLogo";
import { appleSignInEnabled, independentApiEnabled } from "@/lib/api/config";
import {
  apiRequestPasswordReset,
  apiSendVerificationEmail,
  apiSignInEmail,
  apiSignUpEmail,
  apiSocialSignInUrl,
} from "@/lib/api/contracts";
import { useGuestAuth } from "@/lib/auth-context";

export function AuthForm({
  next,
  initialMode = "signin",
}: {
  next: string;
  initialMode?: "signin" | "forgot";
}) {
  const ac = useGuestCopy();
  const navigate = useNavigate();
  const { refreshIdentity } = useGuestAuth();
  const apiMode = independentApiEnabled();
  const [mode, setMode] = useState<"signin" | "signup" | "forgot">(initialMode);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState<"confirm" | "reset" | null>(null);
  const changeMode = (value: typeof mode) => {
    setMode(value);
    setError("");
    setSent(null);
    setPassword("");
  };
  const offline = !apiMode && !isSupabaseConfigured;
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    if (offline) {
      setError(ac("backendPending"));
      return;
    }
    setError("");
    const address = email.trim();
    if (
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address) ||
      (mode !== "forgot" &&
        (!passwordSchema.safeParse(password).success ||
          (apiMode && mode === "signup" && password.length < minPasswordLength(apiMode)))) ||
      (mode === "signup" && (!name.trim() || name.trim().length > 120))
    ) {
      setError(ac("invalid"));
      return;
    }
    setBusy(true);
    try {
      if (mode === "forgot") {
        if (apiMode) {
          await apiRequestPasswordReset(address, `${window.location.origin}/reset-password`);
        } else {
          const result = await (
            await loadLegacySupabase()
          ).auth.resetPasswordForEmail(address, {
            redirectTo: `${window.location.origin}/reset-password`,
          });
          if (result.error) throw result.error;
        }
        setSent("reset");
      } else if (apiMode && mode === "signup") {
        sessionStorage.setItem(AUTH_RETURN_KEY, next);
        const user = await apiSignUpEmail(
          name.trim(),
          address,
          password,
          `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}`,
        );
        await refreshIdentity();
        await navigate({
          href: postSignInPath(next, await fetchIsStaff(user.id)),
          replace: true,
        });
      } else if (apiMode) {
        try {
          const user = await apiSignInEmail(address, password);
          sessionStorage.removeItem(AUTH_RETURN_KEY);
          await refreshIdentity();
          await navigate({
            href: postSignInPath(next, await fetchIsStaff(user.id)),
            replace: true,
          });
        } catch {
          setError(ac("wrong"));
        }
      } else if (mode === "signup") {
        sessionStorage.setItem(AUTH_RETURN_KEY, next);
        const result = await (
          await loadLegacySupabase()
        ).auth.signUp({
          email: address,
          password,
          options: {
            data: { full_name: name.trim() },
            emailRedirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}`,
          },
        });
        if (result.error) throw result.error;
        if (result.data.session)
          await navigate({
            href: postSignInPath(next, await fetchIsStaff(result.data.session.user.id)),
            replace: true,
          });
        else {
          setSent("confirm");
          setPassword("");
        }
      } else {
        const result = await (
          await loadLegacySupabase()
        ).auth.signInWithPassword({ email: address, password });
        if (result.error) {
          setError(ac("wrong"));
          return;
        }
        sessionStorage.removeItem(AUTH_RETURN_KEY);
        // Admins and staff open the dashboard directly; guests return where they were.
        await navigate({
          href: postSignInPath(next, await fetchIsStaff(result.data.user.id)),
          replace: true,
        });
      }
    } catch {
      setError(ac("error"));
    } finally {
      setBusy(false);
    }
  };
  const social = async (provider: "google" | "apple") => {
    if (busy) return;
    if (offline) {
      setError(ac("backendPending"));
      return;
    }
    setBusy(true);
    setError("");
    try {
      sessionStorage.setItem(AUTH_RETURN_KEY, next);
      if (apiMode) {
        // Better Auth social sign-in: the backend returns the provider
        // URL; an unconfigured provider errors instead of redirecting.
        const url = await apiSocialSignInUrl(
          provider,
          `${window.location.origin}/auth/callback`,
          `${window.location.origin}/auth/callback?error=provider`,
        );
        window.location.assign(url);
        return;
      }
      const result = await (
        await loadLegacySupabase()
      ).auth.signInWithOAuth({
        provider,
        options: { redirectTo: `${window.location.origin}/auth/callback` },
      });
      if (result.error) throw result.error;
      return;
    } catch {
      setError(ac("error"));
    } finally {
      setBusy(false);
    }
  };
  const resend = async () => {
    if (offline) return;
    setBusy(true);
    setError("");
    try {
      if (apiMode) {
        await apiSendVerificationEmail(
          email.trim(),
          `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}`,
        );
        return;
      }
      const result = await (
        await loadLegacySupabase()
      ).auth.resend({
        type: "signup",
        email: email.trim(),
        options: {
          emailRedirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}`,
        },
      });
      if (result.error) throw result.error;
    } catch {
      setError(ac("error"));
    } finally {
      setBusy(false);
    }
  };
  const inputClass =
    "guest-input h-12 w-full rounded-lg border border-border bg-background/70 ps-11 pe-3 text-base transition-colors hover:border-input focus:border-copper focus:outline-none focus:ring-2 focus:ring-copper/20";
  return (
    <div className="guest-auth-form w-full">
      <div className="border-b border-border pb-5">
        <p className="mb-2 text-xs font-medium text-copper">{ac("welcome")}</p>
        <h1 className="font-display text-4xl leading-tight">
          {ac(
            sent
              ? "checkEmail"
              : mode === "forgot"
                ? "reset"
                : mode === "signup"
                  ? "signUp"
                  : "signIn",
          )}
        </h1>
      </div>
      {offline && (
        <p
          role="status"
          data-backend-pending
          className="mt-5 rounded-md border border-border bg-muted/50 px-3 py-3 text-sm leading-relaxed text-muted-foreground"
        >
          {ac("backendPending")}
        </p>
      )}
      {!sent && mode !== "forgot" && (
        <div
          className="mt-5 grid grid-cols-2 gap-1 rounded-lg bg-muted/50 p-1"
          role="tablist"
          aria-label={ac("account")}
        >
          {(["signin", "signup"] as const).map((value) => (
            <Button
              key={value}
              type="button"
              role="tab"
              aria-selected={mode === value}
              variant="ghost"
              disabled={busy}
              onClick={() => changeMode(value)}
              className={`h-auto min-h-10 whitespace-normal rounded-md px-2 py-2 ${mode === value ? "border border-border bg-card text-copper shadow-sm" : "border border-transparent text-muted-foreground"}`}
            >
              {ac(value === "signin" ? "signIn" : "signUp")}
            </Button>
          ))}
        </div>
      )}
      {sent ? (
        <div className="mt-8 space-y-5">
          <CheckCircle2 aria-hidden className="size-10 text-primary" />
          <p className="text-sm leading-relaxed text-muted-foreground">
            {ac(sent === "confirm" ? "confirmNote" : "resetSent")}
          </p>
          <bdi className="block break-all text-sm">{email}</bdi>
          {sent === "confirm" && (
            <Button
              disabled={busy}
              variant="outline"
              onClick={resend}
              className="h-auto min-h-12 whitespace-normal"
            >
              {ac(busy ? "busy" : "resend")}
            </Button>
          )}
          <Button variant="link" onClick={() => changeMode("signin")} className="block px-0">
            {ac("back")}
          </Button>
        </div>
      ) : (
        <>
          {mode !== "forgot" && (
            <>
              <div className="mt-5 grid gap-2.5">
                <Button
                  variant="outline"
                  disabled={busy || offline}
                  onClick={() => social("google")}
                  className="h-auto min-h-12 justify-start whitespace-normal border-border bg-card px-5 shadow-none"
                >
                  <SocialProviderLogo provider="google" />
                  <span className="flex-1 text-center">{ac("google")}</span>
                </Button>
                {appleSignInEnabled() && (
                  <Button
                    variant="outline"
                    disabled={busy || offline}
                    onClick={() => social("apple")}
                    className="h-auto min-h-12 justify-start whitespace-normal border-border bg-card px-5 shadow-none"
                  >
                    <SocialProviderLogo provider="apple" />
                    <span className="flex-1 text-center">{ac("apple")}</span>
                  </Button>
                )}
              </div>
              <div className="my-5 flex items-center gap-3 text-xs text-muted-foreground">
                <span className="h-px flex-1 bg-border" />
                {ac("or")}
                <span className="h-px flex-1 bg-border" />
              </div>
            </>
          )}
          <form onSubmit={submit} className="mt-5 space-y-4" noValidate>
            {mode === "signup" && (
              <div>
                <label htmlFor="auth-name" className="text-xs font-medium">
                  {ac("name")}
                </label>
                <div className="relative mt-1.5">
                  <UserRound
                    aria-hidden
                    className="pointer-events-none absolute start-3.5 top-4 size-4 text-muted-foreground"
                  />
                  <input
                    id="auth-name"
                    autoComplete="name"
                    maxLength={120}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className={inputClass}
                    required
                  />
                </div>
              </div>
            )}
            <div>
              <label htmlFor="auth-email" className="text-xs font-medium">
                {ac("email")}
              </label>
              <div className="relative mt-1.5">
                <Mail
                  aria-hidden
                  className="pointer-events-none absolute start-3.5 top-4 size-4 text-muted-foreground"
                />
                <input
                  id="auth-email"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className={inputClass}
                  required
                />
              </div>
            </div>
            {mode !== "forgot" && (
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label htmlFor="auth-password" className="text-xs font-medium">
                    {ac("password")}
                  </label>
                  {mode === "signin" && (
                    <Button
                      type="button"
                      variant="link"
                      onClick={() => changeMode("forgot")}
                      className="h-auto px-0 py-0 text-xs"
                    >
                      {ac("forgot")}
                    </Button>
                  )}
                </div>
                <div className="relative mt-1.5">
                  <LockKeyhole
                    aria-hidden
                    className="pointer-events-none absolute start-3.5 top-4 size-4 text-muted-foreground"
                  />
                  <input
                    id="auth-password"
                    type={show ? "text" : "password"}
                    autoComplete={mode === "signup" ? "new-password" : "current-password"}
                    minLength={mode === "signup" ? minPasswordLength(apiMode) : undefined}
                    maxLength={128}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className={`${inputClass} pe-12`}
                    required
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={() => setShow(!show)}
                    aria-label={ac(show ? "hidePassword" : "showPassword")}
                    className="absolute end-1 top-1 size-10"
                  >
                    {show ? <EyeOff aria-hidden /> : <Eye aria-hidden />}
                  </Button>
                </div>
                {mode === "signup" && (
                  <p className="mt-2 text-xs text-muted-foreground">
                    {ac(apiMode ? "passwordHint12" : "passwordHint")}
                  </p>
                )}
              </div>
            )}
            <Button
              type="submit"
              disabled={busy || offline}
              variant="hospitality"
              className="h-auto min-h-12 w-full justify-between whitespace-normal px-5"
            >
              {ac(
                busy
                  ? "busy"
                  : mode === "forgot"
                    ? "sendLink"
                    : mode === "signup"
                      ? "signUp"
                      : "signIn",
              )}
              {busy ? (
                <LoaderCircle aria-hidden className="animate-spin" />
              ) : (
                <ArrowRight aria-hidden className="rtl:rotate-180" />
              )}
            </Button>
            {mode === "forgot" && (
              <Button
                type="button"
                variant="link"
                onClick={() => changeMode("signin")}
                className="px-0"
              >
                {ac("back")}
              </Button>
            )}
          </form>
        </>
      )}
      {error && (
        <p
          role="alert"
          className="mt-4 rounded-md border border-destructive/25 bg-destructive/5 px-3 py-3 text-sm text-destructive"
        >
          {error}
        </p>
      )}
      {safeReturnPath(next).startsWith("/book") && (
        <Button asChild variant="link" className="mt-5 h-auto whitespace-normal px-0">
          <Link to={safeReturnPath(next)}>
            {ac("guest")}
            <ArrowRight aria-hidden className="rtl:rotate-180" />
          </Link>
        </Button>
      )}
    </div>
  );
}
