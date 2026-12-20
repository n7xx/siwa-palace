import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { RotateCcw, Trash2, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { FieldError, inputCls } from "@/components/admin/AdminUI";
import { useDashboardCopy, type DashboardKey } from "@/lib/dashboard-copy";
import { useI18n } from "@/lib/i18n";
import { formatDateTime, formatNumber, selectPlural } from "@/lib/locales";
import { showSaveErrorToast } from "@/lib/save-errors";
import { matchesDeleteConfirmation } from "@/lib/reauth-methods";
import {
  apiListTrashUsers,
  apiMintPermanentDeleteGrant,
  apiMintRestoreGrant,
  apiPermanentDeleteUser,
  apiRestoreTrashUser,
  trashDaysRemaining,
  type TrashUser,
} from "@/lib/api/user-management";

/**
 * Trash section at the bottom of the admin users page.
 *
 * Deleted accounts stay here for 30 days. Restoring one and deleting
 * one permanently each ask for the admin's own Siwa password in a
 * quick dialog; the password mints a fresh grant bound to that exact
 * action and account, which is spent immediately and then cleared.
 * There is no elevation window to open first. Only admins mount it;
 * the backend remains the authority.
 */
export function TrashUsersSection() {
  const { lang } = useI18n();
  const dc = useDashboardCopy();
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [pendingRestore, setPendingRestore] = useState<TrashUser | null>(null);
  const [restorePassword, setRestorePassword] = useState("");
  const [restorePasswordError, setRestorePasswordError] = useState<string | undefined>(undefined);
  const [pendingPermanent, setPendingPermanent] = useState<TrashUser | null>(null);
  const [permanentConfirm, setPermanentConfirm] = useState("");
  const [permanentConfirmError, setPermanentConfirmError] = useState<string | undefined>(undefined);
  const [permanentPassword, setPermanentPassword] = useState("");
  const [permanentPasswordError, setPermanentPasswordError] = useState<string | undefined>(
    undefined,
  );

  const trashQuery = useQuery({
    queryKey: ["admin-users", "trash"],
    queryFn: apiListTrashUsers,
  });
  const trash = trashQuery.data ?? [];

  const dateOptions: Intl.DateTimeFormatOptions = {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Africa/Cairo",
  };
  const daysLabel = (user: TrashUser) => {
    const days = trashDaysRemaining(user.purgeAfter);
    if (days <= 0) return dc("trashPurgeDue");
    return selectPlural(lang, days, {
      one: dc("trashDaysLeftOne"),
      two: dc("trashDaysLeftTwo"),
      few: dc("trashDaysLeftFew"),
      many: dc("trashDaysLeftMany"),
      other: dc("trashDaysLeftOther"),
    }).replace("{days}", formatNumber(lang, days));
  };
  const roleLabel = (role: string | null): string =>
    role === "admin" || role === "staff" || role === "viewer" || role === "guest"
      ? dc(role as DashboardKey)
      : (role ?? "");

  const runBusy = async (work: () => Promise<void>) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      await work();
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const confirmRestore = (event: FormEvent) => {
    event.preventDefault();
    if (!pendingRestore) return;
    if (!restorePassword) {
      setRestorePasswordError(dc("saveErrorReauth"));
      document.getElementById("trash-restore-password")?.focus();
      return;
    }
    const user = pendingRestore;
    void runBusy(async () => {
      try {
        const grant = await apiMintRestoreGrant(restorePassword, user.id);
        await apiRestoreTrashUser(user.id, grant);
        setPendingRestore(null);
        setRestorePassword("");
        toast.success(dc("trashRestored"));
        await qc.invalidateQueries({ queryKey: ["admin-users"] });
      } catch (error) {
        const info = showSaveErrorToast(error, lang, { context: "users" });
        if (info.code.includes("reauth") || info.status === 401 || info.status === 403) {
          setRestorePasswordError(info.message);
        }
      } finally {
        setRestorePassword("");
      }
    });
  };

  const confirmPermanent = (event: FormEvent) => {
    event.preventDefault();
    if (!pendingPermanent) return;
    if (!matchesDeleteConfirmation(permanentConfirm, [pendingPermanent.confirmationIdentifier])) {
      setPermanentConfirmError(dc("saveErrorDeleteConfirmEmail"));
      document.getElementById("trash-permanent-confirm")?.focus();
      return;
    }
    if (!permanentPassword) {
      setPermanentPasswordError(dc("saveErrorReauth"));
      document.getElementById("trash-permanent-password")?.focus();
      return;
    }
    const user = pendingPermanent;
    const confirmation = permanentConfirm.trim();
    void runBusy(async () => {
      try {
        const grant = await apiMintPermanentDeleteGrant(permanentPassword, user.id);
        await apiPermanentDeleteUser(user.id, confirmation, grant);
        setPendingPermanent(null);
        setPermanentConfirm("");
        toast.success(dc("trashPermanentDone"));
        await qc.invalidateQueries({ queryKey: ["admin-users"] });
      } catch (error) {
        const info = showSaveErrorToast(error, lang, { context: "delete-user" });
        if (info.code.includes("reauth") || info.status === 401 || info.status === 403) {
          setPermanentPasswordError(info.message);
        }
      } finally {
        setPermanentPassword("");
      }
    });
  };

  const permanentLabel = pendingPermanent
    ? pendingPermanent.username
      ? `@${pendingPermanent.username}`
      : pendingPermanent.email || pendingPermanent.name
    : "";
  const permanentTypedOk = pendingPermanent
    ? matchesDeleteConfirmation(permanentConfirm, [pendingPermanent.confirmationIdentifier])
    : false;
  const restoreLabel = pendingRestore
    ? pendingRestore.username
      ? `@${pendingRestore.username}`
      : pendingRestore.email || pendingRestore.name
    : "";

  return (
    <section aria-labelledby="users-trash-title" className="premium-panel p-4 sm:p-5">
      <div className="users-section-head">
        <span className="users-section-icon" aria-hidden>
          <Trash2 size={19} />
        </span>
        <div className="min-w-0 flex-1">
          <h2 id="users-trash-title" className="users-section-title">
            {dc("trashTitle")}
          </h2>
          <p className="users-section-subtitle">{dc("trashHint")}</p>
        </div>
        <span className="users-count-pill">{formatNumber(lang, trash.length)}</span>
      </div>

      {trashQuery.isLoading ? (
        <p role="status" className="users-empty mt-3.5">
          {dc("trashTitle")}…
        </p>
      ) : trashQuery.isError ? (
        <div
          role="alert"
          className="users-alert users-alert-danger mt-3.5 flex flex-wrap items-center gap-3"
        >
          <span>{dc("trashLoadError")}</span>
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => void trashQuery.refetch()}
          >
            {dc("trashRetry")}
          </Button>
        </div>
      ) : trash.length === 0 ? (
        <p className="users-empty mt-3.5">{dc("trashEmpty")}</p>
      ) : (
        <ul className="mt-3.5 grid gap-2.5">
          {trash.map((user) => {
            const identifier = user.username ? `@${user.username}` : user.email;
            const days = trashDaysRemaining(user.purgeAfter);
            return (
              <li key={user.id} className="users-invite-row trash-user-row">
                <span className="users-avatar size-10 text-xs" aria-hidden>
                  {(user.name || identifier || "?").trim().slice(0, 2).toUpperCase()}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 text-sm font-extrabold">
                    <span className="min-w-0 truncate">{user.name || identifier}</span>
                    {user.role && <span className="users-role-pill">{roleLabel(user.role)}</span>}
                    <span
                      className={`users-status-pill ${days <= 3 ? "is-disabled" : "is-pending"}`}
                    >
                      {daysLabel(user)}
                    </span>
                  </p>
                  <p
                    dir="ltr"
                    className="truncate text-start text-xs font-semibold text-muted-foreground"
                  >
                    {identifier}
                    {user.username && user.email ? ` · ${user.email}` : ""}
                  </p>
                  <p className="mt-1 text-xs font-semibold leading-5 text-muted-foreground">
                    {dc("trashDeletedAt")}: {formatDateTime(lang, user.deletedAt, dateOptions)}
                    {" · "}
                    {dc("trashPurgeAfter")}: {formatDateTime(lang, user.purgeAfter, dateOptions)}
                    {user.deletedByName ? ` · ${dc("trashDeletedBy")}: ${user.deletedByName}` : ""}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={busy}
                    onClick={() => {
                      setPendingRestore(user);
                      setRestorePassword("");
                      setRestorePasswordError(undefined);
                    }}
                  >
                    <RotateCcw /> {dc("trashRestore")}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="text-destructive"
                    disabled={busy}
                    onClick={() => {
                      setPendingPermanent(user);
                      setPermanentConfirm("");
                      setPermanentConfirmError(undefined);
                      setPermanentPassword("");
                      setPermanentPasswordError(undefined);
                    }}
                  >
                    <Trash2 /> {dc("trashPermanentDelete")}
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {pendingRestore && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open && !busyRef.current) {
              setPendingRestore(null);
              setRestorePassword("");
            }
          }}
        >
          <DialogContent
            role="alertdialog"
            className="admin-shell max-w-lg bg-card bg-none shadow-none ring-0"
          >
            <form autoComplete="off" onSubmit={confirmRestore} className="grid gap-3.5">
              <div className="flex items-start gap-3 pe-10">
                <span
                  aria-hidden
                  className="grid size-11 shrink-0 place-items-center rounded-2xl border border-copper/45 bg-copper/10 text-foreground"
                >
                  <RotateCcw size={20} />
                </span>
                <div className="min-w-0">
                  <DialogTitle>
                    {dc("trashRestore")}: <span dir="ltr">{restoreLabel}</span>
                  </DialogTitle>
                  <DialogDescription className="mt-1.5 font-semibold">
                    {dc("trashRestoreHint")}
                  </DialogDescription>
                </div>
              </div>
              <label className="users-field">
                {dc("passwordConfirm")}
                <input
                  id="trash-restore-password"
                  type="password"
                  autoComplete="current-password"
                  maxLength={128}
                  className={inputCls + " mt-1"}
                  value={restorePassword}
                  aria-invalid={restorePasswordError ? true : undefined}
                  aria-describedby={
                    restorePasswordError ? "trash-restore-password-error" : undefined
                  }
                  onChange={(event) => {
                    setRestorePassword(event.target.value);
                    setRestorePasswordError(undefined);
                  }}
                  required
                />
                <FieldError id="trash-restore-password-error" message={restorePasswordError} />
              </label>
              <p className="text-xs font-semibold text-muted-foreground">
                {dc("passwordConfirmHint")}
              </p>
              <div className="flex flex-wrap gap-2">
                <Button type="submit" disabled={busy || !restorePassword}>
                  <RotateCcw /> {dc("trashRestore")}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy}
                  onClick={() => {
                    setPendingRestore(null);
                    setRestorePassword("");
                  }}
                >
                  {dc("cancel")}
                </Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>
      )}

      {pendingPermanent && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open && !busyRef.current) {
              setPendingPermanent(null);
              setPermanentConfirm("");
              setPermanentPassword("");
            }
          }}
        >
          <DialogContent
            role="alertdialog"
            className="admin-shell max-w-lg bg-card bg-none shadow-none ring-0"
          >
            <form autoComplete="off" onSubmit={confirmPermanent} className="grid gap-3.5">
              <div className="flex items-start gap-3 pe-10">
                <span
                  aria-hidden
                  className="grid size-11 shrink-0 place-items-center rounded-2xl border border-destructive/45 bg-destructive/10 text-destructive"
                >
                  <TriangleAlert size={20} />
                </span>
                <div className="min-w-0">
                  <DialogTitle>
                    {dc("trashPermanentDelete")}: <span dir="ltr">{permanentLabel}</span>
                  </DialogTitle>
                  <DialogDescription className="mt-1.5 font-semibold">
                    {dc("trashPermanentWarning")}
                  </DialogDescription>
                </div>
              </div>
              <label className="users-field">
                {dc("deleteUserTypeEmail")}
                <input
                  id="trash-permanent-confirm"
                  name="trash-permanent-confirmation"
                  type="text"
                  inputMode="email"
                  autoComplete="off"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  data-lpignore="true"
                  data-1p-ignore="true"
                  dir="ltr"
                  placeholder={pendingPermanent.confirmationIdentifier}
                  className={inputCls + " mt-1"}
                  value={permanentConfirm}
                  aria-invalid={permanentConfirmError ? true : undefined}
                  aria-describedby={
                    permanentConfirmError ? "trash-permanent-confirm-error" : undefined
                  }
                  onChange={(event) => {
                    setPermanentConfirm(event.target.value);
                    setPermanentConfirmError(undefined);
                  }}
                  required
                />
                <FieldError id="trash-permanent-confirm-error" message={permanentConfirmError} />
              </label>
              <label className="users-field">
                {dc("passwordConfirm")}
                <input
                  id="trash-permanent-password"
                  type="password"
                  autoComplete="current-password"
                  maxLength={128}
                  className={inputCls + " mt-1"}
                  value={permanentPassword}
                  aria-invalid={permanentPasswordError ? true : undefined}
                  aria-describedby={
                    permanentPasswordError ? "trash-permanent-password-error" : undefined
                  }
                  onChange={(event) => {
                    setPermanentPassword(event.target.value);
                    setPermanentPasswordError(undefined);
                  }}
                  required
                />
                <FieldError id="trash-permanent-password-error" message={permanentPasswordError} />
              </label>
              <p className="text-xs font-semibold text-muted-foreground">
                {dc("passwordConfirmHint")}
              </p>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="submit"
                  variant="destructive"
                  disabled={busy || !permanentTypedOk || !permanentPassword}
                >
                  <Trash2 /> {dc("trashPermanentDelete")}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy}
                  onClick={() => {
                    setPendingPermanent(null);
                    setPermanentConfirm("");
                    setPermanentPassword("");
                  }}
                >
                  {dc("cancel")}
                </Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>
      )}
    </section>
  );
}
