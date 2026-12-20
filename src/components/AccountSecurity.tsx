import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Eye, EyeOff, KeyRound, Link2, ShieldCheck, Unlink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SocialProviderLogo } from "@/components/SocialProviderLogo";
import { securityCopy, useSecurityCopy } from "@/components/account-security-copy";
import { useGuestAuth } from "@/lib/auth-context";
import { useGuestCopy } from "@/lib/guest-copy";
import { useI18n } from "@/lib/i18n";
import { ApiError } from "@/lib/api/client";
import { appleSignInEnabled } from "@/lib/api/config";
import { teamPasswordIssue } from "@/lib/team-user-form";
import {
  apiBootstrapClaim,
  apiChangePassword,
  apiLinkSocialUrl,
  apiListLinkedAccounts,
  apiReauth,
  apiRevokeAllSessions,
  apiSetPassword,
  apiUnlinkAccount,
  fetchApiMe,
  type ApiSocialProvider,
} from "@/lib/api/contracts";

/**
 * Account security for the independent backend: the admin/staff
 * member's own Siwa password (email sign-in plus every sensitive
 * confirmation), explicit Google/Apple linking and unlinking,
 * revoke-all-sessions, and the one-time bootstrap admin claim.
 * Rendered only in cutover mode.
 *
 * Linking is never implicit: the account password mints a single-use
 * link grant first, and the backend re-checks that grant, both
 * verified emails, and not-already-linked at the OAuth callback.
 * Passwords and the bootstrap token live in component state only and
 * are cleared after every attempt; nothing is written to web storage.
 */

// Apple is skipped by owner decision: its linking row stays hidden in
// independent mode until VITE_APPLE_SIGNIN_ENABLED=true ships with the
// backend Apple credentials. Evaluated per render, never module-level.
function visibleProviders(): Array<{ id: ApiSocialProvider; name: string }> {
  const providers: Array<{ id: ApiSocialProvider; name: string }> = [
    { id: "google", name: "Google" },
  ];
  if (appleSignInEnabled()) providers.push({ id: "apple", name: "Apple" });
  return providers;
}

export function AccountSecurity() {
  const { lang } = useI18n();
  const sc = useSecurityCopy();
  const ac = useGuestCopy();
  const { refreshIdentity } = useGuestAuth();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [linkProvider, setLinkProvider] = useState<ApiSocialProvider | null>(null);
  const [unlinkProvider, setUnlinkProvider] = useState<ApiSocialProvider | null>(null);
  const [password, setPassword] = useState("");
  const [revokeOpen, setRevokeOpen] = useState(false);
  const [revoked, setRevoked] = useState(false);
  const [siwaCurrent, setSiwaCurrent] = useState("");
  const [siwaNew, setSiwaNew] = useState("");
  const [siwaRepeat, setSiwaRepeat] = useState("");
  const [siwaVisible, setSiwaVisible] = useState<Record<string, boolean>>({});
  const [siwaDone, setSiwaDone] = useState<"set" | "changed" | null>(null);
  const [bootstrapToken, setBootstrapToken] = useState("");
  const [claimed, setClaimed] = useState(false);
  // One idempotency key per mount, reused on retry: if the first claim
  // actually landed but its response was lost, the replay succeeds
  // instead of reporting already-claimed.
  const bootstrapKey = useRef<string | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.has("linkError")) {
      setError(securityCopy(lang, "linkFailed"));
      params.delete("linkError");
      const query = params.toString();
      window.history.replaceState(
        null,
        "",
        `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`,
      );
    }
    // Runs once on return from the provider; lang is read at that moment.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const meQuery = useQuery({ queryKey: ["api-me-security"], queryFn: fetchApiMe });
  const accountsQuery = useQuery({
    queryKey: ["api-linked-accounts"],
    queryFn: apiListLinkedAccounts,
  });
  const me = meQuery.data ?? null;
  const accounts = accountsQuery.data ?? [];
  const verified = me?.user.emailVerified === true;
  const hasPassword = accounts.some((a) => a.providerId === "credential");
  const isAdmin = me?.roles.includes("admin") === true;
  const isTeamMember = isAdmin || me?.roles.includes("staff") === true;

  const refreshSecurity = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["api-me-security"] }),
      queryClient.invalidateQueries({ queryKey: ["api-linked-accounts"] }),
    ]);
    await refreshIdentity();
  };

  const errorText = (caught: unknown): string => {
    const code = caught instanceof ApiError ? caught.code : undefined;
    switch (code) {
      case "SESSION_NOT_FRESH":
        return sc("freshSession");
      case "session_not_fresh":
        return sc("siwaPasswordFreshSession");
      case "password_already_set":
        return sc("siwaPasswordAlreadySet");
      case "password_confirmation_mismatch":
        return sc("siwaPasswordMismatch");
      case "password_unchanged":
        return sc("siwaPasswordSame");
      case "current_password_incorrect":
        return sc("siwaPasswordWrongCurrent");
      case "password_too_short":
      case "password_too_long":
      case "password_too_common":
      case "password_matches_identifier":
      case "invalid_password_set":
      case "invalid_password_change":
        return sc("siwaPasswordPolicy");
      case "email_unverified":
        return sc("verifyFirst");
      case "FAILED_TO_UNLINK_LAST_ACCOUNT":
        return sc("lastMethod");
      case "invalid_bootstrap_token":
        return sc("bootstrapInvalid");
      case "bootstrap_already_claimed":
        return sc("bootstrapClaimed");
      case "bootstrap_disabled":
        return sc("bootstrapDisabled");
      case "rate_limited":
        return sc("rateLimited");
      default:
        return ac("error");
    }
  };

  // Failures render in one alert at the top of the panel, far from
  // the form that failed, so focus moves to the alert itself instead
  // of staying on the submit button.
  const fail = (caught: unknown) => {
    setError(errorText(caught));
    requestAnimationFrame(() => document.getElementById("security-error")?.focus());
  };

  const startLink = async (event: FormEvent) => {
    event.preventDefault();
    if (!linkProvider || busy) return;
    setBusy("link");
    setError("");
    try {
      // Mint the single-use grant first; the backend consumes it at the
      // OAuth callback. The grant itself never leaves this page.
      await apiReauth(password, "link", linkProvider);
      const url = await apiLinkSocialUrl(
        linkProvider,
        `${window.location.origin}/account#security`,
        `${window.location.origin}/account?linkError=1#security`,
      );
      setPassword("");
      window.location.assign(url);
    } catch (caught) {
      setPassword("");
      fail(caught);
      setBusy(null);
    }
  };

  const confirmUnlink = async (provider: ApiSocialProvider) => {
    const row = accounts.find((a) => a.providerId === provider);
    if (!row || busy) return;
    setBusy("unlink");
    setError("");
    try {
      await apiUnlinkAccount(row.id);
      setUnlinkProvider(null);
      await refreshSecurity();
    } catch (caught) {
      fail(caught);
    } finally {
      setBusy(null);
    }
  };

  const revokeAll = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy("revoke");
    setError("");
    try {
      const grant = await apiReauth(password, "sensitive");
      await apiRevokeAllSessions(grant);
      setPassword("");
      setRevoked(true);
      await refreshIdentity();
    } catch (caught) {
      setPassword("");
      fail(caught);
    } finally {
      setBusy(null);
    }
  };

  const submitSiwaPassword = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || !isTeamMember) return;
    setError("");
    setSiwaDone(null);
    if (teamPasswordIssue(siwaNew, [me?.user.email])) {
      fail(new ApiError(400, "password_too_short", "password_too_short"));
      return;
    }
    if (siwaNew !== siwaRepeat) {
      fail(new ApiError(400, "password_confirmation_mismatch", "password_confirmation_mismatch"));
      return;
    }
    if (hasPassword && siwaNew === siwaCurrent) {
      fail(new ApiError(400, "password_unchanged", "password_unchanged"));
      return;
    }
    setBusy("siwa-password");
    try {
      if (hasPassword) {
        await apiChangePassword(siwaCurrent, siwaNew);
        setSiwaDone("changed");
      } else {
        await apiSetPassword(siwaNew, siwaRepeat);
        setSiwaDone("set");
      }
      setSiwaCurrent("");
      setSiwaNew("");
      setSiwaRepeat("");
      await refreshSecurity();
    } catch (caught) {
      const code = caught instanceof ApiError ? caught.code : undefined;
      if (code === "password_already_set" || code === "password_not_set") {
        await refreshSecurity();
      }
      fail(caught);
    } finally {
      setBusy(null);
    }
  };

  const siwaPasswordField = (
    id: string,
    label: string,
    value: string,
    onChange: (value: string) => void,
    autoComplete: "current-password" | "new-password",
  ) => (
    <div>
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      <div className="relative mt-2">
        <input
          id={id}
          type={siwaVisible[id] ? "text" : "password"}
          required
          autoComplete={autoComplete}
          minLength={autoComplete === "new-password" ? 12 : undefined}
          maxLength={128}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="guest-input public-form-field pe-12"
        />
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={`${siwaVisible[id] ? sc("hidePassword") : sc("showPassword")}: ${label}`}
          aria-pressed={Boolean(siwaVisible[id])}
          onClick={() => setSiwaVisible((prev) => ({ ...prev, [id]: !prev[id] }))}
          className="absolute end-1 top-1/2 size-10 -translate-y-1/2"
        >
          {siwaVisible[id] ? <EyeOff aria-hidden /> : <Eye aria-hidden />}
        </Button>
      </div>
    </div>
  );

  const claimBootstrap = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || !bootstrapToken.trim()) return;
    setBusy("bootstrap");
    setError("");
    bootstrapKey.current ??= crypto.randomUUID();
    try {
      await apiBootstrapClaim(bootstrapToken.trim(), bootstrapKey.current);
      setBootstrapToken("");
      setClaimed(true);
      await refreshSecurity();
    } catch (caught) {
      setBootstrapToken("");
      fail(caught);
    } finally {
      setBusy(null);
    }
  };

  const passwordField = (id: string) => (
    <div>
      <label htmlFor={id} className="text-sm font-medium">
        {ac("password")}
      </label>
      <input
        id={id}
        type="password"
        required
        autoComplete="current-password"
        maxLength={128}
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        className="guest-input public-form-field mt-2"
      />
    </div>
  );

  if (revoked) {
    return (
      <div className="min-w-0 max-w-2xl">
        <div className="mb-7 flex items-center gap-3 border-b border-border pb-5">
          <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-secondary/45 text-primary">
            <ShieldCheck aria-hidden className="size-5" />
          </span>
          <h2 className="min-w-0 font-display text-3xl">{sc("security")}</h2>
        </div>
        <p role="status" className="flex items-start gap-2 text-sm leading-relaxed">
          <CheckCircle2 aria-hidden className="mt-0.5 size-4 shrink-0 text-primary" />
          {sc("revokedDone")}
        </p>
        <Button
          asChild
          variant="hospitality"
          className="mt-6 h-auto min-h-12 whitespace-normal px-6"
        >
          <Link to="/auth" search={{ next: "/account" }}>
            {ac("signIn")}
          </Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="min-w-0 max-w-2xl">
      <div className="mb-7 flex items-center gap-3 border-b border-border pb-5">
        <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-secondary/45 text-primary">
          <ShieldCheck aria-hidden className="size-5" />
        </span>
        <h2 className="min-w-0 font-display text-3xl">{sc("security")}</h2>
      </div>

      {error && (
        <p
          id="security-error"
          tabIndex={-1}
          role="alert"
          className="mb-6 rounded-md border border-destructive/25 bg-destructive/5 px-3 py-3 text-sm leading-relaxed text-destructive outline-none"
        >
          {error}
        </p>
      )}
      {me && !verified && (
        <p
          role="status"
          className="mb-6 rounded-md border border-border bg-muted/50 px-3 py-3 text-sm leading-relaxed text-muted-foreground"
        >
          {sc("verifyFirst")}
        </p>
      )}

      <section aria-labelledby="security-methods">
        <h3 id="security-methods" className="font-display text-2xl">
          {sc("linked")}
        </h3>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{sc("linkedHint")}</p>
        {accountsQuery.isPending || meQuery.isPending ? (
          <p role="status" className="mt-5 text-sm text-muted-foreground">
            {ac("busy")}
          </p>
        ) : accountsQuery.isError || meQuery.isError ? (
          <div className="mt-5 flex flex-wrap items-center gap-3">
            <p role="alert" className="text-sm text-destructive">
              {sc("loadFailed")}
            </p>
            <Button
              type="button"
              variant="outline"
              onClick={() => void refreshSecurity()}
              className="h-auto min-h-11 whitespace-normal"
            >
              {sc("retry")}
            </Button>
          </div>
        ) : (
          <ul className="mt-5 divide-y divide-border rounded-lg border border-border bg-card">
            <li className="flex flex-wrap items-center gap-3 p-4">
              <KeyRound aria-hidden className="size-5 shrink-0 text-primary" />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium">{sc("emailPassword")}</span>
                <span className="block text-xs text-muted-foreground">
                  {hasPassword ? sc("connected") : sc("notConnected")}
                </span>
              </span>
            </li>
            {visibleProviders().map(({ id, name }) => {
              const linked = accounts.some((a) => a.providerId === id);
              const onlyMethod = linked && accounts.length <= 1;
              return (
                <li key={id} className="p-4">
                  <div className="flex flex-wrap items-center gap-3">
                    <SocialProviderLogo provider={id} />
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium">{name}</span>
                      <span className="block text-xs text-muted-foreground">
                        {linked ? sc("connected") : sc("notConnected")}
                      </span>
                    </span>
                    {linked ? (
                      <Button
                        type="button"
                        variant="outline"
                        disabled={busy !== null || onlyMethod}
                        onClick={() => {
                          setError("");
                          setUnlinkProvider(unlinkProvider === id ? null : id);
                        }}
                        className="h-auto min-h-11 whitespace-normal border-destructive/30 text-destructive hover:bg-destructive/10 hover:text-destructive"
                      >
                        <Unlink aria-hidden />
                        {sc("unlink")}
                      </Button>
                    ) : hasPassword ? (
                      <Button
                        type="button"
                        variant="outline"
                        disabled={busy !== null || !verified}
                        onClick={() => {
                          setError("");
                          setPassword("");
                          setRevokeOpen(false);
                          setLinkProvider(linkProvider === id ? null : id);
                        }}
                        className="h-auto min-h-11 whitespace-normal"
                      >
                        <Link2 aria-hidden />
                        {sc("link")}
                      </Button>
                    ) : null}
                  </div>
                  {onlyMethod && (
                    <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                      {sc("lastMethod")}
                    </p>
                  )}
                  {!linked && !hasPassword && (
                    <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
                      {sc("passwordNeeded")}
                    </p>
                  )}
                  {unlinkProvider === id && (
                    <div className="mt-4 rounded-md border border-destructive/25 bg-destructive/5 p-4">
                      <p className="text-sm leading-relaxed">{sc("unlinkWarning")}</p>
                      <div className="mt-3 flex flex-wrap gap-2">
                        <Button
                          type="button"
                          variant="destructive"
                          disabled={busy !== null}
                          onClick={() => void confirmUnlink(id)}
                          className="h-auto min-h-11 whitespace-normal"
                        >
                          {busy === "unlink" ? ac("busy") : sc("confirmUnlink")}
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          disabled={busy !== null}
                          onClick={() => setUnlinkProvider(null)}
                          className="h-auto min-h-11 whitespace-normal"
                        >
                          {sc("cancel")}
                        </Button>
                      </div>
                    </div>
                  )}
                  {linkProvider === id && (
                    <form onSubmit={startLink} className="mt-4 space-y-3">
                      {passwordField(`link-password-${id}`)}
                      <div className="flex flex-wrap gap-2">
                        <Button
                          type="submit"
                          variant="hospitality"
                          disabled={busy !== null || !password}
                          className="h-auto min-h-11 whitespace-normal px-5"
                        >
                          {busy === "link" ? ac("busy") : sc("confirmContinue")}
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          disabled={busy !== null}
                          onClick={() => {
                            setLinkProvider(null);
                            setPassword("");
                          }}
                          className="h-auto min-h-11 whitespace-normal"
                        >
                          {sc("cancel")}
                        </Button>
                      </div>
                    </form>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {isTeamMember && !accountsQuery.isPending && !meQuery.isPending && (
        <section
          aria-labelledby="security-siwa-password"
          className="mt-10 border-t border-border pt-8"
        >
          <h3 id="security-siwa-password" className="font-display text-2xl">
            {sc("siwaPassword")}
          </h3>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            {sc("siwaPasswordHint")}
          </p>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            {sc(hasPassword ? "siwaPasswordChangeHint" : "siwaPasswordCreateHint")}
          </p>
          {siwaDone && (
            <p
              role="status"
              className="mt-4 flex items-start gap-2 rounded-md border border-primary/25 bg-primary/5 px-3 py-3 text-sm leading-relaxed"
            >
              <CheckCircle2 aria-hidden className="mt-0.5 size-4 shrink-0 text-primary" />
              {sc(siwaDone === "set" ? "siwaPasswordSetDone" : "siwaPasswordChangedDone")}
            </p>
          )}
          <form onSubmit={submitSiwaPassword} className="mt-5 space-y-4">
            {hasPassword &&
              siwaPasswordField(
                "siwa-current-password",
                sc("currentPassword"),
                siwaCurrent,
                setSiwaCurrent,
                "current-password",
              )}
            {siwaPasswordField(
              "siwa-new-password",
              sc("newPassword"),
              siwaNew,
              setSiwaNew,
              "new-password",
            )}
            {siwaPasswordField(
              "siwa-repeat-password",
              sc("repeatPassword"),
              siwaRepeat,
              setSiwaRepeat,
              "new-password",
            )}
            <p className="text-xs leading-relaxed text-muted-foreground">
              {sc("siwaPasswordPolicy")}
            </p>
            <Button
              type="submit"
              variant="hospitality"
              disabled={
                busy !== null ||
                (!hasPassword && !verified) ||
                !siwaNew ||
                !siwaRepeat ||
                (hasPassword && !siwaCurrent)
              }
              className="h-auto min-h-11 whitespace-normal px-5"
            >
              <KeyRound aria-hidden />
              {busy === "siwa-password"
                ? ac("busy")
                : sc(hasPassword ? "siwaPasswordChange" : "siwaPasswordCreate")}
            </Button>
          </form>
        </section>
      )}

      <section aria-labelledby="security-sessions" className="mt-10 border-t border-border pt-8">
        <h3 id="security-sessions" className="font-display text-2xl">
          {sc("sessions")}
        </h3>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{sc("sessionsHint")}</p>
        {!revokeOpen ? (
          <Button
            type="button"
            variant="outline"
            disabled={busy !== null || !verified || !hasPassword}
            onClick={() => {
              setError("");
              setPassword("");
              setLinkProvider(null);
              setRevokeOpen(true);
            }}
            className="mt-4 h-auto min-h-12 whitespace-normal border-destructive/30 px-5 text-destructive hover:bg-destructive/10 hover:text-destructive"
          >
            {sc("revokeAll")}
          </Button>
        ) : (
          <form onSubmit={revokeAll} className="mt-4 space-y-3">
            {passwordField("revoke-password")}
            <div className="flex flex-wrap gap-2">
              <Button
                type="submit"
                variant="destructive"
                disabled={busy !== null || !password}
                className="h-auto min-h-11 whitespace-normal px-5"
              >
                {busy === "revoke" ? ac("busy") : sc("revokeAll")}
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={busy !== null}
                onClick={() => {
                  setRevokeOpen(false);
                  setPassword("");
                }}
                className="h-auto min-h-11 whitespace-normal"
              >
                {sc("cancel")}
              </Button>
            </div>
          </form>
        )}
        {!hasPassword && !accountsQuery.isPending && (
          <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
            {sc("passwordNeeded")}
          </p>
        )}
      </section>

      <section aria-labelledby="security-bootstrap" className="mt-10 border-t border-border pt-8">
        <h3 id="security-bootstrap" className="font-display text-2xl">
          {sc("bootstrap")}
        </h3>
        {isAdmin || claimed ? (
          <>
            <p role="status" className="mt-2 flex items-start gap-2 text-sm leading-relaxed">
              <CheckCircle2 aria-hidden className="mt-0.5 size-4 shrink-0 text-primary" />
              {claimed ? sc("claimed") : sc("alreadyAdmin")}
            </p>
            <Button asChild variant="outline" className="mt-4 h-auto min-h-11 whitespace-normal">
              <Link to="/admin">{ac("dashboard")}</Link>
            </Button>
          </>
        ) : (
          <>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              {sc("bootstrapHint")}
            </p>
            <form onSubmit={claimBootstrap} className="mt-4 space-y-3">
              <div>
                <label htmlFor="bootstrap-token" className="text-sm font-medium">
                  {sc("bootstrapToken")}
                </label>
                <input
                  id="bootstrap-token"
                  type="password"
                  required
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  dir="ltr"
                  maxLength={512}
                  value={bootstrapToken}
                  onChange={(e) => setBootstrapToken(e.target.value)}
                  className="guest-input public-form-field mt-2 font-mono"
                />
              </div>
              <Button
                type="submit"
                variant="hospitality"
                disabled={busy !== null || !verified || !bootstrapToken.trim()}
                className="h-auto min-h-11 whitespace-normal px-5"
              >
                {busy === "bootstrap" ? ac("busy") : sc("claim")}
              </Button>
            </form>
          </>
        )}
      </section>
    </div>
  );
}
