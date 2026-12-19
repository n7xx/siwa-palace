import { useState, type FormEvent } from "react";
import { useNavigate } from "@tanstack/react-router";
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
import {
  AUTH_RETURN_KEY,
  minPasswordLength,
  passwordSchema,
  postSignInPath,
} from "@/lib/auth-rules";
import { fetchIsStaff } from "@/lib/backend/roles";
import { useGuestCopy } from "@/lib/guest-copy";
import { Button } from "@/components/ui/button";
import { SocialProviderLogo } from "@/components/SocialProviderLogo";
import { appleSignInEnabled, independentApiEnabled } from "@/lib/api/config";
import {
  apiChangePassword,
  apiRequestPasswordReset,
  apiSendVerificationEmail,
  apiSignInEmail,
  apiSignInTeam,
  apiSignUpEmail,
  apiSocialSignInUrl,
  fetchApiMe,
} from "@/lib/api/contracts";
import { useGuestAuth } from "@/lib/auth-context";
import { canonicalSocialSignInRedirect } from "@/lib/canonical-host";

export function AuthForm({
  next,
  initialMode = "signin",
}: {
  // Explicit return target only; undefined keeps post-sign-in defaults.
  next?: string;
  initialMode?: "signin" | "signup" | "forgot";
}) {
  const ac = useGuestCopy();
  const navigate = useNavigate();
  const { user: sessionUser, refreshIdentity } = useGuestAuth();
  const apiMode = independentApiEnabled();
  const [mode, setMode] = useState<"signin" | "signup" | "forgot">(initialMode);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [fieldErrors, setFieldErrors] = useState<
    Partial<Record<"name" | "email" | "password", boolean | undefined>>
  >({});
  const [sent, setSent] = useState<"confirm" | "reset" | null>(null);
  const [mustChange, setMustChange] = useState(false);
  const [emailOpen, setEmailOpen] = useState(initialMode !== "signin");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [repeatPassword, setRepeatPassword] = useState("");
  const [changeFieldErrors, setChangeFieldErrors] = useState<
    Partial<Record<"current" | "new" | "repeat", boolean | undefined>>
  >({});
  const changeMode = (value: typeof mode) => {
    setMode(value);
    if (value === "forgot") setEmailOpen(true);
    setError("");
    setFieldErrors({});
    setSent(null);
    setPassword("");
  };
  const offline = !apiMode;
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    if (offline) {
      setError(ac("backendPending"));
      return;
    }
    setError("");
    const address = email.trim();
    const identifierOk =
      mode === "signin"
        ? /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address) ||
          /^[a-zA-Z][a-zA-Z0-9._-]{2,31}$/.test(address)
        : /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address);
    const invalid: typeof fieldErrors = {
      ...(mode === "signup" && (!name.trim() || name.trim().length > 120) ? { name: true } : {}),
      ...(!identifierOk ? { email: true } : {}),
      ...(mode !== "forgot" &&
      (!passwordSchema.safeParse(password).success ||
        (mode === "signup" && password.length < minPasswordLength(true)))
        ? { password: true }
        : {}),
    };
    if (Object.keys(invalid).length > 0) {
      setFieldErrors(invalid);
      setError(ac("invalid"));
      const first = (["name", "email", "password"] as const).find((f) => invalid[f]);
      if (first) document.getElementById(`auth-${first}`)?.focus();
      return;
    }
    setFieldErrors({});
    setBusy(true);
    try {
      if (mode === "forgot") {
        await apiRequestPasswordReset(address, `${window.location.origin}/reset-password`);
        setSent("reset");
      } else if (mode === "signup") {
        if (next) sessionStorage.setItem(AUTH_RETURN_KEY, next);
        const user = await apiSignUpEmail(
          name.trim(),
          address,
          password,
          next
            ? `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}`
            : `${window.location.origin}/auth/callback`,
        );
        await refreshIdentity();
        if (!user.emailVerified) {
          // Verification first: do not continue to checkout/account with
          // an unverified address. The callback URL carries `next`, so
          // verifying on another device still lands on the destination.
          setSent("confirm");
          return;
        }
        await navigate({
          href: postSignInPath(next, await fetchIsStaff(user.id)),
          replace: true,
        });
      } else {
        try {
          const user = address.includes("@")
            ? await apiSignInEmail(address, password)
            : await apiSignInTeam(address, password);
          await refreshIdentity();
          const me = await fetchApiMe().catch(() => null);
          if (me?.user.mustChangePassword || user.mustChangePassword) {
            setCurrentPassword(password);
            setPassword("");
            setMustChange(true);
            return;
          }
          const isStaff = (me?.roles.length ?? 0) > 0;
          // Admin-created team accounts enter the dashboard before mailbox
          // verification; customers still confirm their email first.
          if (!user.emailVerified && !isStaff && !me?.user.credentialKind) {
            setSent("confirm");
            return;
          }
          sessionStorage.removeItem(AUTH_RETURN_KEY);
          await navigate({
            href: postSignInPath(next, isStaff || (await fetchIsStaff(user.id))),
            replace: true,
          });
        } catch (signInError) {
          const code =
            signInError && typeof signInError === "object" && "code" in signInError
              ? String((signInError as { code?: unknown }).code ?? "")
              : "";
          setError(
            code === "ACCOUNT_DISABLED" || code === "account_disabled"
              ? ac("accountDisabled")
              : ac("wrong"),
          );
        }
      }
    } catch {
      setError(ac("error"));
    } finally {
      setBusy(false);
    }
  };
  const changePassword = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const invalidChange: typeof changeFieldErrors = {
      ...(!currentPassword ? { current: true } : {}),
      ...(newPassword.length < minPasswordLength(true) || newPassword === currentPassword
        ? { new: true }
        : {}),
      ...(newPassword !== repeatPassword ? { repeat: true } : {}),
    };
    if (Object.keys(invalidChange).length > 0) {
      setChangeFieldErrors(invalidChange);
      setError(
        newPassword.length < minPasswordLength(true)
          ? ac("passwordHint12")
          : newPassword === currentPassword && currentPassword
            ? ac("passwordSameAsTemporary")
            : ac("passwordMismatch"),
      );
      const first = (["current", "new", "repeat"] as const).find((f) => invalidChange[f]);
      if (first) document.getElementById(`auth-${first}-password`)?.focus();
      return;
    }
    setChangeFieldErrors({});
    setBusy(true);
    setError("");
    try {
      await apiChangePassword(currentPassword, newPassword);
      setCurrentPassword("");
      setNewPassword("");
      setRepeatPassword("");
      setMustChange(false);
      const me = await fetchApiMe().catch(() => null);
      await refreshIdentity();
      sessionStorage.removeItem(AUTH_RETURN_KEY);
      await navigate({
        href: postSignInPath(next, (me?.roles.length ?? 0) > 0),
        replace: true,
      });
    } catch {
      setError(ac("wrong"));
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
      // Defense in depth for a stale www tab: the server redirects www
      // page loads to the apex, but a page opened before that deploy
      // would still call the API with the untrusted www Origin and a
      // www callbackURL, which Better Auth rejects. Restart sign-in on
      // the canonical apex instead, carrying `next` in the query.
      const canonicalRedirect = canonicalSocialSignInRedirect(window.location.href, next);
      if (canonicalRedirect) {
        window.location.assign(canonicalRedirect);
        return;
      }
      if (next) sessionStorage.setItem(AUTH_RETURN_KEY, next);
      // Better Auth social sign-in: the backend returns the provider
      // URL; an unconfigured provider errors instead of redirecting.
      // Without an explicit next the callback carries none, so staff
      // still default to the dashboard instead of an invented /account.
      const callback = next
        ? `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}`
        : `${window.location.origin}/auth/callback`;
      const errorCallback = `${callback}${next ? "&" : "?"}error=provider`;
      const url = await apiSocialSignInUrl(provider, callback, errorCallback);
      window.location.assign(url);
      // Keep the button busy until the browser leaves for the provider;
      // resetting it here made a slow redirect look like a hung sign-in
      // and allowed duplicate OAuth starts.
      return;
    } catch {
      setError(ac("error"));
      setBusy(false);
    }
  };
  const resend = async () => {
    if (offline) return;
    setBusy(true);
    setError("");
    try {
      await apiSendVerificationEmail(
        email.trim(),
        next
          ? `${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}`
          : `${window.location.origin}/auth/callback`,
      );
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
            mustChange || sessionUser?.mustChangePassword
              ? "changePasswordTitle"
              : sent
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
      {!sent &&
        !mustChange &&
        !sessionUser?.mustChangePassword &&
        mode !== "forgot" &&
        emailOpen && (
          <div
            className="mt-5 grid grid-cols-2 gap-1 rounded-lg bg-muted/50 p-1"
            role="group"
            aria-label={ac("account")}
          >
            {(["signin", "signup"] as const).map((value) => (
              <Button
                key={value}
                type="button"
                aria-pressed={mode === value}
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
      {mustChange || sessionUser?.mustChangePassword ? (
        <form onSubmit={changePassword} className="mt-8 space-y-4" noValidate>
          <p role="status" className="text-sm leading-relaxed text-muted-foreground">
            {ac("changePasswordHint")}
          </p>
          <div>
            <label htmlFor="auth-current-password" className="text-xs font-medium">
              {ac("temporaryPassword")}
            </label>
            <input
              id="auth-current-password"
              type="password"
              autoComplete="current-password"
              maxLength={128}
              value={currentPassword}
              onChange={(e) => {
                setCurrentPassword(e.target.value);
                setChangeFieldErrors((f) => ({ ...f, current: undefined }));
              }}
              className={`${inputClass} mt-1.5 ps-3`}
              aria-invalid={!!changeFieldErrors.current}
              aria-describedby={changeFieldErrors.current ? "auth-error" : undefined}
              required
            />
          </div>
          <div>
            <label htmlFor="auth-new-password" className="text-xs font-medium">
              {ac("newPassword")}
            </label>
            <input
              id="auth-new-password"
              type="password"
              autoComplete="new-password"
              minLength={minPasswordLength(true)}
              maxLength={128}
              value={newPassword}
              onChange={(e) => {
                setNewPassword(e.target.value);
                setChangeFieldErrors((f) => ({ ...f, new: undefined, repeat: undefined }));
              }}
              className={`${inputClass} mt-1.5 ps-3`}
              aria-invalid={!!changeFieldErrors.new}
              aria-describedby={
                changeFieldErrors.new
                  ? "auth-new-password-hint auth-error"
                  : "auth-new-password-hint"
              }
              required
            />
            <p id="auth-new-password-hint" className="mt-2 text-xs text-muted-foreground">
              {ac("changePasswordRequirements")}
            </p>
          </div>
          <div>
            <label htmlFor="auth-repeat-password" className="text-xs font-medium">
              {ac("repeat")}
            </label>
            <input
              id="auth-repeat-password"
              type="password"
              autoComplete="new-password"
              maxLength={128}
              value={repeatPassword}
              onChange={(e) => {
                setRepeatPassword(e.target.value);
                setChangeFieldErrors((f) => ({ ...f, repeat: undefined }));
              }}
              className={`${inputClass} mt-1.5 ps-3`}
              aria-invalid={!!changeFieldErrors.repeat}
              aria-describedby={changeFieldErrors.repeat ? "auth-error" : undefined}
              required
            />
          </div>
          <Button
            type="submit"
            disabled={busy || offline}
            variant="hospitality"
            className="h-auto min-h-12 w-full whitespace-normal px-5"
          >
            {ac(busy ? "busy" : "savePassword")}
          </Button>
        </form>
      ) : sent ? (
        <div className="mt-8 space-y-5">
          <CheckCircle2 aria-hidden className="size-10 text-primary" />
          <p role="status" className="text-sm leading-relaxed text-muted-foreground">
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
              {!emailOpen ? (
                <Button
                  type="button"
                  variant="link"
                  aria-expanded={false}
                  aria-controls="auth-email-form"
                  onClick={() => setEmailOpen(true)}
                  className="mt-4 h-auto min-h-11 w-full whitespace-normal px-4"
                >
                  {ac("or")}
                </Button>
              ) : (
                <div className="my-5 flex items-center gap-3 text-xs text-muted-foreground">
                  <span className="h-px flex-1 bg-border" />
                  {ac("or")}
                  <span className="h-px flex-1 bg-border" />
                </div>
              )}
            </>
          )}
          {(emailOpen || mode === "forgot") && (
            <form id="auth-email-form" onSubmit={submit} className="mt-5 space-y-4" noValidate>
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
                      onChange={(e) => {
                        setName(e.target.value);
                        setFieldErrors((f) => ({ ...f, name: undefined }));
                      }}
                      className={inputClass}
                      aria-invalid={!!fieldErrors.name}
                      aria-describedby={fieldErrors.name ? "auth-error" : undefined}
                      required
                    />
                  </div>
                </div>
              )}
              <div>
                <label htmlFor="auth-email" className="text-xs font-medium">
                  {ac(mode === "signin" ? "emailOrUsername" : "email")}
                </label>
                <div className="relative mt-1.5">
                  <Mail
                    aria-hidden
                    className="pointer-events-none absolute start-3.5 top-4 size-4 text-muted-foreground"
                  />
                  <input
                    id="auth-email"
                    type={mode === "signin" ? "text" : "email"}
                    autoComplete={mode === "signin" ? "username" : "email"}
                    maxLength={254}
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      setFieldErrors((f) => ({ ...f, email: undefined }));
                    }}
                    className={inputClass}
                    aria-invalid={!!fieldErrors.email}
                    aria-describedby={fieldErrors.email ? "auth-error" : undefined}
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
                      minLength={mode === "signup" ? minPasswordLength(true) : undefined}
                      maxLength={128}
                      value={password}
                      onChange={(e) => {
                        setPassword(e.target.value);
                        setFieldErrors((f) => ({ ...f, password: undefined }));
                      }}
                      className={`${inputClass} pe-12`}
                      aria-invalid={!!fieldErrors.password}
                      aria-describedby={
                        fieldErrors.password
                          ? mode === "signup"
                            ? "auth-password-hint auth-error"
                            : "auth-error"
                          : mode === "signup"
                            ? "auth-password-hint"
                            : undefined
                      }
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
                    <p id="auth-password-hint" className="mt-2 text-xs text-muted-foreground">
                      {ac("passwordHint12")}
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
          )}
        </>
      )}
      {error && (
        <p
          id="auth-error"
          role="alert"
          className="mt-4 rounded-md border border-destructive/25 bg-destructive/5 px-3 py-3 text-sm text-destructive"
        >
          {error}
        </p>
      )}
    </div>
  );
}
