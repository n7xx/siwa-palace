import { useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Fingerprint, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useSecurityCopy } from "@/components/account-security-copy";
import { useGuestCopy } from "@/lib/guest-copy";
import { ApiError } from "@/lib/api/client";
import {
  apiDeletePasskey,
  apiListPasskeys,
  apiRegisterPasskey,
  type ApiPasskey,
} from "@/lib/api/contracts";

/**
 * Admin passkey management (backend 0041), rendered inside account
 * security for admins only. Registration needs a fresh session on the
 * backend; a refusal says to sign in again instead of failing mute.
 * Deleting a passkey never removes the Google/password fallback.
 */
export function PasskeySettings() {
  const sc = useSecurityCopy();
  const ac = useGuestCopy();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [added, setAdded] = useState(false);
  const [name, setName] = useState("");
  const [pendingDelete, setPendingDelete] = useState<ApiPasskey | null>(null);

  const passkeysQuery = useQuery({ queryKey: ["api-passkeys"], queryFn: apiListPasskeys });
  const passkeys = passkeysQuery.data ?? [];

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["api-passkeys"] });

  const errorText = (caught: unknown): string => {
    const code = caught instanceof ApiError ? caught.code : undefined;
    if (code === "session_not_fresh" || code === "SESSION_NOT_FRESH") {
      return sc("passkeyFreshSession");
    }
    if (code === "rate_limited") return sc("rateLimited");
    return sc("passkeyFailed");
  };

  const register = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy("register");
    setError("");
    setAdded(false);
    try {
      await apiRegisterPasskey(name);
      setName("");
      setAdded(true);
      await refresh();
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy(null);
    }
  };

  const remove = async (passkey: ApiPasskey) => {
    if (busy) return;
    setBusy(`delete-${passkey.id}`);
    setError("");
    try {
      await apiDeletePasskey(passkey.id);
      setPendingDelete(null);
      await refresh();
    } catch (caught) {
      setError(errorText(caught));
    } finally {
      setBusy(null);
    }
  };

  return (
    <section aria-labelledby="security-passkeys" className="mt-10 border-t border-border pt-8">
      <h3 id="security-passkeys" className="font-display text-2xl">
        {sc("passkeys")}
      </h3>
      <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{sc("passkeysHint")}</p>

      {error && (
        <p
          role="alert"
          className="mt-4 rounded-md border border-destructive/25 bg-destructive/5 px-3 py-3 text-sm leading-relaxed text-destructive"
        >
          {error}
        </p>
      )}
      {added && (
        <p role="status" className="mt-4 flex items-start gap-2 text-sm leading-relaxed">
          <CheckCircle2 aria-hidden className="mt-0.5 size-4 shrink-0 text-primary" />
          {sc("passkeyAdded")}
        </p>
      )}

      {passkeysQuery.isPending ? (
        <p role="status" className="mt-5 text-sm text-muted-foreground">
          {ac("busy")}
        </p>
      ) : passkeysQuery.isError ? (
        <div className="mt-5 flex flex-wrap items-center gap-3">
          <p role="alert" className="text-sm text-destructive">
            {sc("loadFailed")}
          </p>
          <Button
            type="button"
            variant="outline"
            onClick={() => void refresh()}
            className="h-auto min-h-11 whitespace-normal"
          >
            {sc("retry")}
          </Button>
        </div>
      ) : passkeys.length === 0 ? (
        <p className="mt-5 text-sm text-muted-foreground">{sc("passkeyNone")}</p>
      ) : (
        <ul className="mt-5 divide-y divide-border rounded-lg border border-border bg-card">
          {passkeys.map((passkey) => (
            <li key={passkey.id} className="p-4">
              <div className="flex flex-wrap items-center gap-3">
                <Fingerprint aria-hidden className="size-5 shrink-0 text-primary" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">
                    {passkey.name || sc("passkeys")}
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    {passkey.backedUp ? sc("passkeySynced") : sc("passkeyDevice")}
                    {passkey.createdAt
                      ? ` · ${new Date(passkey.createdAt).toLocaleDateString()}`
                      : ""}
                  </span>
                </span>
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy !== null}
                  onClick={() => {
                    setError("");
                    setPendingDelete(pendingDelete?.id === passkey.id ? null : passkey);
                  }}
                  className="h-auto min-h-11 whitespace-normal border-destructive/30 text-destructive hover:bg-destructive/10 hover:text-destructive"
                >
                  <Trash2 aria-hidden />
                  {sc("passkeyDelete")}
                </Button>
              </div>
              {pendingDelete?.id === passkey.id && (
                <div className="mt-4 rounded-md border border-destructive/25 bg-destructive/5 p-4">
                  <p className="text-sm leading-relaxed">{sc("passkeyDeleteWarning")}</p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button
                      type="button"
                      variant="destructive"
                      disabled={busy !== null}
                      onClick={() => void remove(passkey)}
                      className="h-auto min-h-11 whitespace-normal"
                    >
                      {busy === `delete-${passkey.id}` ? ac("busy") : sc("passkeyConfirmDelete")}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      disabled={busy !== null}
                      onClick={() => setPendingDelete(null)}
                      className="h-auto min-h-11 whitespace-normal"
                    >
                      {sc("cancel")}
                    </Button>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      <form onSubmit={register} className="mt-5 space-y-3">
        <div>
          <label htmlFor="passkey-name" className="text-sm font-medium">
            {sc("passkeyName")}
          </label>
          <input
            id="passkey-name"
            type="text"
            autoComplete="off"
            maxLength={64}
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="guest-input public-form-field mt-2"
          />
        </div>
        <Button
          type="submit"
          variant="hospitality"
          disabled={busy !== null}
          className="h-auto min-h-11 whitespace-normal px-5"
        >
          <Fingerprint aria-hidden />
          {busy === "register" ? ac("busy") : sc("passkeyAdd")}
        </Button>
      </form>
    </section>
  );
}
