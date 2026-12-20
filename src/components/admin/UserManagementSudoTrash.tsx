import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useContext, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";
import {
  Fingerprint,
  KeyRound,
  LockKeyhole,
  RotateCcw,
  ShieldCheck,
  Timer,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { FieldError, inputCls } from "@/components/admin/AdminUI";
import { useDashboardCopy, type DashboardKey } from "@/lib/dashboard-copy";
import { useI18n } from "@/lib/i18n";
import { formatDateTime, formatNumber, selectPlural } from "@/lib/locales";
import { showSaveErrorToast } from "@/lib/save-errors";
import { matchesDeleteConfirmation } from "@/lib/reauth-methods";
import { apiCompleteGoogleReauth, apiPasskeyStepUp, apiSocialSignInUrl } from "@/lib/api/contracts";
import {
  apiCloseSudoMode,
  apiCompleteSudoModeGoogleReauth,
  apiGetSudoMode,
  apiListTrashUsers,
  apiMintPermanentDeleteGrant,
  apiMintRestoreGrant,
  apiOpenSudoModeWithPasskey,
  apiOpenSudoModeWithPassword,
  apiPermanentDeleteUser,
  apiRestoreTrashUser,
  apiStartPermanentDeleteGoogleReauth,
  apiStartRestoreGoogleReauth,
  apiStartSudoModeGoogleReauth,
  formatSudoCountdown,
  sudoRemainingMs,
  trashDaysRemaining,
  type SudoModeStatus,
  type TrashUser,
} from "@/lib/api/user-management";
import { GOOGLE_REAUTH_GRANT_MS } from "@/lib/team-user-create";
import { stableContext } from "@/lib/stable-context";

/**
 * Sudo Mode banner + Trash section for the admin users page.
 *
 * The banner and the Trash section sit far apart on the users page,
 * so each mounts its own provider instance; they share the sudo and
 * trash data through the React Query cache (["admin-users", ...]),
 * which is also how a move-to-trash from the page refreshes Trash.
 * A Google confirmation redirect can return for opening the window
 * or for a trash action (restore / permanent delete): googleKind
 * tells each instance which stored action is theirs to complete.
 * Only admins mount it; the backend remains the authority.
 */

const GOOGLE_REAUTH_KEY = "siwa-sudo-trash-google-reauth";

type StoredGoogleAction =
  | { challenge: string; kind: "sudo" }
  | { challenge: string; kind: "restore"; user: TrashUser }
  | {
      challenge: string;
      kind: "permanent";
      user: TrashUser;
      identifiers: string[];
      confirmation: string;
    };

interface HeldGrant {
  grant: string;
  userId: string;
  expiresAt: number;
  source: "google" | "passkey";
}

interface PendingPermanent {
  user: TrashUser;
  identifiers: string[];
}

interface SudoTrashState {
  enabled: boolean;
  showReauthPassword: boolean;
  sudo: SudoModeStatus | null;
  sudoLoading: boolean;
  sudoError: boolean;
  refetchSudo: () => void;
  remainingMs: number;
  busy: boolean;
  sudoPassword: string;
  setSudoPassword: (value: string) => void;
  sudoPasswordError: string | undefined;
  openWithPassword: (event: FormEvent) => void;
  openWithGoogle: () => void;
  openWithPasskey: () => void;
  closeNow: () => void;
  trash: TrashUser[];
  trashLoading: boolean;
  trashError: boolean;
  refetchTrash: () => void;
  restore: (user: TrashUser) => void;
  pendingRestore: TrashUser | null;
  closeRestore: () => void;
  restorePassword: string;
  setRestorePassword: (value: string) => void;
  restorePasswordError: string | undefined;
  restoreConfirmedSource: "google" | "passkey" | null;
  restoreWithGoogle: () => void;
  restoreWithPasskey: () => void;
  confirmRestore: (event: FormEvent) => void;
  pendingPermanent: PendingPermanent | null;
  openPermanent: (user: TrashUser) => void;
  closePermanent: () => void;
  permanentConfirm: string;
  setPermanentConfirm: (value: string) => void;
  permanentConfirmError: string | undefined;
  permanentPassword: string;
  setPermanentPassword: (value: string) => void;
  permanentPasswordError: string | undefined;
  permanentConfirmedSource: "google" | "passkey" | null;
  permanentWithGoogle: () => void;
  permanentWithPasskey: () => void;
  confirmPermanent: (event: FormEvent) => void;
}

const SudoTrashContext = stableContext<SudoTrashState | null>("UserManagementSudoTrash", null);

function useSudoTrash(): SudoTrashState {
  const state = useContext(SudoTrashContext);
  if (!state) throw new Error("UserManagementSudoProvider is missing");
  return state;
}

export function UserManagementSudoProvider({
  enabled,
  showReauthPassword,
  googleKind,
  children,
}: {
  /** Admins only: staff/viewer never mount the queries or actions. */
  enabled: boolean;
  /** Which Google confirmation return this instance completes. */
  googleKind: "sudo" | "trash";
  /**
   * Existing delete-dialog rule: the password field is only for
   * credential-only admins; Google-linked admins confirm with Google.
   */
  showReauthPassword: boolean;
  children: ReactNode;
}) {
  const { lang } = useI18n();
  const dc = useDashboardCopy();
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [now, setNow] = useState(() => Date.now());
  const [sudoPassword, setSudoPassword] = useState("");
  const [sudoPasswordError, setSudoPasswordError] = useState<string | undefined>(undefined);
  const [pendingPermanent, setPendingPermanent] = useState<PendingPermanent | null>(null);
  const [permanentConfirm, setPermanentConfirm] = useState("");
  const [permanentConfirmError, setPermanentConfirmError] = useState<string | undefined>(undefined);
  const [permanentPassword, setPermanentPassword] = useState("");
  const [permanentPasswordError, setPermanentPasswordError] = useState<string | undefined>(
    undefined,
  );
  const [permanentGrant, setPermanentGrant] = useState<HeldGrant | null>(null);
  const [pendingRestore, setPendingRestore] = useState<TrashUser | null>(null);
  const [restorePassword, setRestorePassword] = useState("");
  const [restorePasswordError, setRestorePasswordError] = useState<string | undefined>(undefined);
  const [restoreGrant, setRestoreGrant] = useState<HeldGrant | null>(null);
  const expiredNotifiedFor = useRef<string | null>(null);

  const sudoQuery = useQuery({
    queryKey: ["admin-users", "sudo-mode"],
    enabled,
    queryFn: apiGetSudoMode,
  });
  const trashQuery = useQuery({
    queryKey: ["admin-users", "trash"],
    enabled,
    queryFn: apiListTrashUsers,
  });
  const sudo = sudoQuery.data ?? null;
  const remainingMs = sudoRemainingMs(sudo, now);
  const sudoActive = Boolean(sudo?.active && remainingMs > 0);

  const refreshUsers = async () => {
    await qc.invalidateQueries({ queryKey: ["admin-users"] });
  };
  const setSudoStatus = (status: SudoModeStatus) => {
    qc.setQueryData(["admin-users", "sudo-mode"], status);
    setNow(Date.now());
  };

  // Tick the countdown once a second while the window is open.
  useEffect(() => {
    if (!sudo?.active || !sudo.expiresAt) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [sudo?.active, sudo?.expiresAt]);

  // At expiry, re-read the status from the server (never just trust
  // the local clock) and tell the admin the window closed.
  useEffect(() => {
    if (!enabled || googleKind !== "sudo" || !sudo?.active || !sudo.expiresAt) return;
    const expiresAt = sudo.expiresAt;
    const delay = Math.max(0, Date.parse(expiresAt) - Date.now()) + 300;
    const timer = window.setTimeout(() => {
      void (async () => {
        const result = await sudoQuery.refetch();
        const fresh = result.data;
        if (fresh && !fresh.active && expiredNotifiedFor.current !== expiresAt) {
          expiredNotifiedFor.current = expiresAt;
          toast.info(dc("sudoExpired"));
          await trashQuery.refetch();
        }
      })();
    }, delay);
    return () => window.clearTimeout(timer);
    // dc/refetch identities are stable enough; expiry drives this.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, googleKind, sudo?.active, sudo?.expiresAt]);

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

  const startGoogle = async (action: StoredGoogleAction) => {
    await runBusy(async () => {
      try {
        const challenge =
          action.kind === "sudo"
            ? await apiStartSudoModeGoogleReauth()
            : action.kind === "restore"
              ? await apiStartRestoreGoogleReauth(action.user.id)
              : await apiStartPermanentDeleteGoogleReauth(action.user.id);
        sessionStorage.setItem(
          GOOGLE_REAUTH_KEY,
          JSON.stringify({ ...action, challenge } satisfies StoredGoogleAction),
        );
        const callback = `${window.location.origin}/auth/callback?next=${encodeURIComponent("/admin/users")}`;
        const url = await apiSocialSignInUrl("google", callback, `${callback}&error=provider`);
        window.location.assign(url);
      } catch (error) {
        sessionStorage.removeItem(GOOGLE_REAUTH_KEY);
        showSaveErrorToast(error, lang, { context: "users" });
      }
    });
  };

  // Complete a Google confirmation after the redirect back. Runs once
  // per mount when a stored action exists; the users page keeps its
  // own separate storage key for its existing actions.
  useEffect(() => {
    if (!enabled) return;
    const raw = sessionStorage.getItem(GOOGLE_REAUTH_KEY);
    if (!raw) return;
    let cancelled = false;
    void (async () => {
      try {
        const action = JSON.parse(raw) as StoredGoogleAction;
        const mine = googleKind === "sudo" ? action.kind === "sudo" : action.kind !== "sudo";
        if (!mine) return; // the other instance completes it
        if (!action.challenge) {
          throw new Error("invalid_google_reauth");
        }
        if (action.kind === "sudo") {
          const status = await apiCompleteSudoModeGoogleReauth(action.challenge);
          if (cancelled) return;
          sessionStorage.removeItem(GOOGLE_REAUTH_KEY);
          setSudoStatus(status);
          toast.success(status.active ? dc("sudoOpened") : dc("sudoExpired"));
          await qc.invalidateQueries({ queryKey: ["admin-users", "trash"] });
        } else {
          const grant = await apiCompleteGoogleReauth(action.challenge);
          if (cancelled) return;
          sessionStorage.removeItem(GOOGLE_REAUTH_KEY);
          const expectedAction =
            action.kind === "restore" ? "restore_user" : "permanent_delete_user";
          if (grant.action !== expectedAction || grant.subjectId !== action.user.id) {
            throw new Error("google_reauth_required");
          }
          const held: HeldGrant = {
            grant: grant.grant,
            userId: action.user.id,
            expiresAt: Date.now() + GOOGLE_REAUTH_GRANT_MS,
            source: "google",
          };
          if (action.kind === "restore") {
            setRestoreGrant(held);
            setPendingRestore(action.user);
            setRestorePassword("");
          } else {
            setPermanentGrant(held);
            setPendingPermanent({ user: action.user, identifiers: action.identifiers });
            setPermanentConfirm(action.confirmation);
            setPermanentPassword("");
          }
          toast.success(dc("googleConfirmed"));
        }
      } catch (error) {
        if (cancelled) return;
        sessionStorage.removeItem(GOOGLE_REAUTH_KEY);
        showSaveErrorToast(error, lang, { context: "users" });
      }
    })();
    return () => {
      cancelled = true;
    };
    // Completing once on return is intentional.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, googleKind]);

  const state: SudoTrashState = {
    enabled,
    showReauthPassword,
    sudo,
    sudoLoading: sudoQuery.isLoading,
    sudoError: sudoQuery.isError,
    refetchSudo: () => void sudoQuery.refetch(),
    remainingMs,
    busy,
    sudoPassword,
    setSudoPassword: (value) => {
      setSudoPassword(value);
      setSudoPasswordError(undefined);
    },
    sudoPasswordError,
    openWithPassword: (event) => {
      event.preventDefault();
      if (!sudoPassword) return;
      void runBusy(async () => {
        try {
          const status = await apiOpenSudoModeWithPassword(sudoPassword);
          setSudoStatus(status);
          setSudoPassword("");
          toast.success(status.active ? dc("sudoOpened") : dc("sudoExpired"));
          await qc.invalidateQueries({ queryKey: ["admin-users", "trash"] });
        } catch (error) {
          const info = showSaveErrorToast(error, lang, { context: "users" });
          if (info.code.includes("reauth") || info.status === 401 || info.status === 403) {
            setSudoPasswordError(info.message);
          }
        }
      });
    },
    openWithGoogle: () => void startGoogle({ challenge: "", kind: "sudo" }),
    openWithPasskey: () => {
      void runBusy(async () => {
        try {
          const status = await apiOpenSudoModeWithPasskey();
          setSudoStatus(status);
          toast.success(status.active ? dc("sudoOpened") : dc("sudoExpired"));
          await qc.invalidateQueries({ queryKey: ["admin-users", "trash"] });
        } catch (error) {
          showSaveErrorToast(error, lang, { context: "users" });
        }
      });
    },
    closeNow: () => {
      void runBusy(async () => {
        try {
          const status = await apiCloseSudoMode();
          setSudoStatus(status);
          setSudoPassword("");
          toast.success(dc("sudoClosedDone"));
        } catch (error) {
          showSaveErrorToast(error, lang, { context: "users" });
          await sudoQuery.refetch();
        }
      });
    },
    trash: trashQuery.data ?? [],
    trashLoading: trashQuery.isLoading,
    trashError: trashQuery.isError,
    refetchTrash: () => void trashQuery.refetch(),
    restore: (user) => {
      // Non-admin inside sudo: no per-operation reauth. Admin restore
      // always needs a fresh restore_user grant, and outside sudo a
      // non-admin restore needs one too; both open the dialog.
      if (!user.roles.includes("admin") && sudoActive) {
        void runBusy(async () => {
          try {
            await apiRestoreTrashUser(user.id);
            toast.success(dc("trashRestored"));
            await refreshUsers();
          } catch (error) {
            showSaveErrorToast(error, lang, { context: "users" });
            await Promise.all([sudoQuery.refetch(), trashQuery.refetch()]);
          }
        });
        return;
      }
      setPendingRestore(user);
      setRestorePassword("");
      setRestorePasswordError(undefined);
      setRestoreGrant(null);
    },
    pendingRestore,
    closeRestore: () => {
      if (busyRef.current) return;
      setPendingRestore(null);
      setRestorePassword("");
      setRestoreGrant(null);
    },
    restorePassword,
    setRestorePassword: (value) => {
      setRestorePassword(value);
      setRestorePasswordError(undefined);
    },
    restorePasswordError,
    restoreConfirmedSource:
      pendingRestore &&
      restoreGrant &&
      restoreGrant.userId === pendingRestore.id &&
      restoreGrant.expiresAt > Date.now()
        ? restoreGrant.source
        : null,
    restoreWithGoogle: () => {
      if (!pendingRestore) return;
      void startGoogle({ challenge: "", kind: "restore", user: pendingRestore });
    },
    restoreWithPasskey: () => {
      if (!pendingRestore) return;
      const user = pendingRestore;
      void runBusy(async () => {
        try {
          const grant = await apiPasskeyStepUp({
            binding: { action: "restore_user", subjectId: user.id },
          });
          setRestoreGrant({
            grant: grant.grant,
            userId: user.id,
            expiresAt: Date.now() + GOOGLE_REAUTH_GRANT_MS,
            source: "passkey",
          });
          setRestorePassword("");
          toast.success(dc("passkeyConfirmed"));
        } catch (error) {
          showSaveErrorToast(error, lang, { context: "users" });
        }
      });
    },
    confirmRestore: (event) => {
      event.preventDefault();
      if (!pendingRestore) return;
      const held =
        restoreGrant &&
        restoreGrant.userId === pendingRestore.id &&
        restoreGrant.expiresAt > Date.now()
          ? restoreGrant.grant
          : "";
      if (!held && !restorePassword) {
        if (showReauthPassword) {
          setRestorePasswordError(dc("saveErrorReauth"));
          document.getElementById("trash-restore-password")?.focus();
        }
        return;
      }
      const user = pendingRestore;
      void runBusy(async () => {
        try {
          const grant = held || (await apiMintRestoreGrant(restorePassword, user.id));
          await apiRestoreTrashUser(user.id, grant);
          setPendingRestore(null);
          setRestorePassword("");
          setRestoreGrant(null);
          toast.success(dc("trashRestored"));
          await refreshUsers();
        } catch (error) {
          const info = showSaveErrorToast(error, lang, { context: "users" });
          if (
            showReauthPassword &&
            (info.code.includes("reauth") || info.status === 401 || info.status === 403)
          ) {
            setRestorePasswordError(info.message);
          }
          await sudoQuery.refetch();
        }
      });
    },
    pendingPermanent,
    openPermanent: (user) => {
      setPendingPermanent({
        user,
        identifiers: [user.confirmationIdentifier],
      });
      setPermanentConfirm("");
      setPermanentConfirmError(undefined);
      setPermanentPassword("");
      setPermanentPasswordError(undefined);
      setPermanentGrant(null);
    },
    closePermanent: () => {
      if (busyRef.current) return;
      setPendingPermanent(null);
      setPermanentConfirm("");
      setPermanentPassword("");
      setPermanentGrant(null);
    },
    permanentConfirm,
    setPermanentConfirm: (value) => {
      setPermanentConfirm(value);
      setPermanentConfirmError(undefined);
    },
    permanentConfirmError,
    permanentPassword,
    setPermanentPassword: (value) => {
      setPermanentPassword(value);
      setPermanentPasswordError(undefined);
    },
    permanentPasswordError,
    permanentConfirmedSource:
      pendingPermanent &&
      permanentGrant &&
      permanentGrant.userId === pendingPermanent.user.id &&
      permanentGrant.expiresAt > Date.now()
        ? permanentGrant.source
        : null,
    permanentWithPasskey: () => {
      if (!pendingPermanent) return;
      if (!matchesDeleteConfirmation(permanentConfirm, pendingPermanent.identifiers)) {
        setPermanentConfirmError(dc("saveErrorDeleteConfirmEmail"));
        document.getElementById("trash-permanent-confirm")?.focus();
        return;
      }
      const user = pendingPermanent.user;
      void runBusy(async () => {
        try {
          const grant = await apiPasskeyStepUp({
            binding: { action: "permanent_delete_user", subjectId: user.id },
          });
          setPermanentGrant({
            grant: grant.grant,
            userId: user.id,
            expiresAt: Date.now() + GOOGLE_REAUTH_GRANT_MS,
            source: "passkey",
          });
          setPermanentPassword("");
          toast.success(dc("passkeyConfirmed"));
        } catch (error) {
          showSaveErrorToast(error, lang, { context: "delete-user" });
        }
      });
    },
    permanentWithGoogle: () => {
      if (!pendingPermanent) return;
      if (!matchesDeleteConfirmation(permanentConfirm, pendingPermanent.identifiers)) {
        setPermanentConfirmError(dc("saveErrorDeleteConfirmEmail"));
        document.getElementById("trash-permanent-confirm")?.focus();
        return;
      }
      void startGoogle({
        challenge: "",
        kind: "permanent",
        user: pendingPermanent.user,
        identifiers: pendingPermanent.identifiers,
        confirmation: permanentConfirm.trim(),
      });
    },
    confirmPermanent: (event) => {
      event.preventDefault();
      if (!pendingPermanent) return;
      if (!matchesDeleteConfirmation(permanentConfirm, pendingPermanent.identifiers)) {
        setPermanentConfirmError(dc("saveErrorDeleteConfirmEmail"));
        document.getElementById("trash-permanent-confirm")?.focus();
        return;
      }
      const heldGrant =
        permanentGrant &&
        permanentGrant.userId === pendingPermanent.user.id &&
        permanentGrant.expiresAt > Date.now()
          ? permanentGrant.grant
          : "";
      if (!heldGrant && !permanentPassword) {
        if (showReauthPassword) {
          setPermanentPasswordError(dc("saveErrorReauth"));
          document.getElementById("trash-permanent-password")?.focus();
        }
        return;
      }
      const { user } = pendingPermanent;
      const confirmation = permanentConfirm.trim();
      void runBusy(async () => {
        try {
          const grant =
            heldGrant || (await apiMintPermanentDeleteGrant(permanentPassword, user.id));
          await apiPermanentDeleteUser(user.id, confirmation, grant);
          setPendingPermanent(null);
          setPermanentConfirm("");
          setPermanentPassword("");
          setPermanentGrant(null);
          toast.success(dc("trashPermanentDone"));
          await refreshUsers();
        } catch (error) {
          const info = showSaveErrorToast(error, lang, { context: "delete-user" });
          if (
            showReauthPassword &&
            (info.code.includes("reauth") || info.status === 401 || info.status === 403)
          ) {
            setPermanentPasswordError(info.message);
          }
          await sudoQuery.refetch();
        }
      });
    },
  };

  if (!enabled) return <>{children}</>;
  return <SudoTrashContext.Provider value={state}>{children}</SudoTrashContext.Provider>;
}

export function SudoModeBanner() {
  const dc = useDashboardCopy();
  const state = useSudoTrash();
  const { sudo, remainingMs, busy } = state;
  const active = Boolean(sudo?.active && remainingMs > 0);
  const methods = sudo?.methods;
  const canPassword = Boolean(methods?.password);
  const canGoogle = Boolean(methods?.google);
  const canPasskey = Boolean(methods?.passkey);
  const countdown = formatSudoCountdown(remainingMs);

  return (
    <section
      aria-labelledby="sudo-mode-title"
      data-sudo-mode={active ? "active" : "closed"}
      className={`premium-panel sudo-mode-panel p-4 sm:p-5 ${active ? "is-active" : ""}`}
    >
      <div className="users-section-head">
        <span className="users-section-icon" aria-hidden>
          {active ? <ShieldCheck size={19} /> : <LockKeyhole size={19} />}
        </span>
        <div className="min-w-0 flex-1">
          <h2 id="sudo-mode-title" className="users-section-title">
            {dc("sudoTitle")}
          </h2>
          <p className="users-section-subtitle">{dc("sudoScopeHint")}</p>
        </div>
        <span role="status" className={`users-status-pill ${active ? "is-active" : "is-pending"}`}>
          {dc(active ? "sudoActive" : "sudoClosedState")}
        </span>
      </div>

      <p className="mt-3 flex items-start gap-2 text-xs font-semibold leading-5 text-muted-foreground">
        <TriangleAlert size={15} className="mt-0.5 shrink-0" aria-hidden />
        <span>{dc("sudoDeleteSeparate")}</span>
      </p>

      {state.sudoLoading && !sudo ? (
        <p role="status" className="mt-4 text-sm font-semibold text-muted-foreground">
          {dc("sudoTitle")}…
        </p>
      ) : state.sudoError && !sudo ? (
        <div
          role="alert"
          className="users-alert users-alert-danger mt-4 flex flex-wrap items-center gap-3"
        >
          <span>{dc("sudoStatusLoadError")}</span>
          <Button type="button" variant="outline" disabled={busy} onClick={state.refetchSudo}>
            {dc("sudoRetry")}
          </Button>
        </div>
      ) : active ? (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <p className="flex items-center gap-2 text-sm font-bold">
            <Timer size={17} aria-hidden />
            <span>{dc("sudoExpiresIn")}</span>
            <span
              role="timer"
              dir="ltr"
              aria-label={`${dc("sudoExpiresIn")} ${countdown}`}
              className="sudo-countdown text-xl font-black tabular-nums"
            >
              {countdown}
            </span>
          </p>
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={state.closeNow}
            className="ms-auto"
          >
            <LockKeyhole /> {dc("sudoCloseNow")}
          </Button>
        </div>
      ) : (
        <div className="mt-4 space-y-3">
          {(canGoogle || canPasskey || canPassword) && (
            <p className="text-sm font-bold">{dc("sudoChooseMethod")}</p>
          )}
          {(canGoogle || canPasskey) && (
            <div className="flex flex-wrap gap-3">
              {canGoogle && (
                <Button type="button" disabled={busy} onClick={state.openWithGoogle}>
                  <ShieldCheck /> {dc("sudoOpenGoogle")}
                </Button>
              )}
              {canPasskey && (
                <Button
                  type="button"
                  variant={canGoogle ? "outline" : "default"}
                  disabled={busy}
                  onClick={state.openWithPasskey}
                >
                  <Fingerprint /> {dc("sudoOpenPasskey")}
                </Button>
              )}
            </div>
          )}
          {canGoogle && !canPassword && (
            <p className="flex items-start gap-2 text-xs font-semibold leading-5 text-muted-foreground">
              <ShieldCheck size={15} className="mt-0.5 shrink-0" aria-hidden />
              <span>{dc("sudoGoogleNoPasswordHint")}</span>
            </p>
          )}
          {canPassword && (canGoogle || canPasskey) && (
            <p className="text-xs font-semibold leading-5 text-muted-foreground">
              {dc("sudoPasswordOptionalHint")}
            </p>
          )}
          {canPassword &&
            (() => {
              const passwordForm = (
                <form
                  onSubmit={state.openWithPassword}
                  autoComplete="off"
                  className="flex flex-wrap items-end gap-3"
                >
                  <label className="users-field min-w-56 flex-1 sm:max-w-xs">
                    {dc("passwordConfirm")}
                    <input
                      id="sudo-mode-password"
                      type="password"
                      autoComplete="current-password"
                      maxLength={128}
                      value={state.sudoPassword}
                      aria-invalid={state.sudoPasswordError ? true : undefined}
                      aria-describedby={
                        state.sudoPasswordError ? "sudo-mode-password-error" : undefined
                      }
                      onChange={(event) => state.setSudoPassword(event.target.value)}
                      className={inputCls + " mt-1"}
                    />
                    <FieldError id="sudo-mode-password-error" message={state.sudoPasswordError} />
                  </label>
                  <Button
                    type="submit"
                    variant={canGoogle || canPasskey ? "outline" : "default"}
                    disabled={busy || !state.sudoPassword}
                  >
                    <KeyRound /> {dc("sudoOpenPassword")}
                  </Button>
                </form>
              );
              return canGoogle || canPasskey ? (
                <details className="rounded-xl border border-border/70 p-3">
                  <summary className="cursor-pointer text-sm font-bold">
                    {dc("sudoOpenPassword")}
                  </summary>
                  <div className="mt-3">{passwordForm}</div>
                </details>
              ) : (
                passwordForm
              );
            })()}
          {!canPassword && !canGoogle && !canPasskey && (
            <p role="alert" className="text-sm font-semibold text-destructive">
              {dc("sudoNoMethod")}
            </p>
          )}
        </div>
      )}
    </section>
  );
}

function trashRoleLabel(dc: (key: DashboardKey) => string, role: string | null): string {
  if (role === "admin" || role === "staff" || role === "viewer" || role === "guest") {
    return dc(role);
  }
  return role ?? "";
}

export function TrashUsersSection() {
  const { lang } = useI18n();
  const dc = useDashboardCopy();
  const state = useSudoTrash();
  const active = Boolean(state.sudo?.active && state.remainingMs > 0);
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
        <span className="users-count-pill">{formatNumber(lang, state.trash.length)}</span>
      </div>

      {!active && (
        <p className="mt-3 flex items-start gap-2 text-xs font-semibold leading-5 text-muted-foreground">
          <LockKeyhole size={15} className="mt-0.5 shrink-0" aria-hidden />
          <span>{dc("trashLockedHint")}</span>
        </p>
      )}

      {state.trashLoading ? (
        <p role="status" className="users-empty mt-3.5">
          {dc("trashTitle")}…
        </p>
      ) : state.trashError ? (
        <div
          role="alert"
          className="users-alert users-alert-danger mt-3.5 flex flex-wrap items-center gap-3"
        >
          <span>{dc("trashLoadError")}</span>
          <Button
            type="button"
            variant="outline"
            disabled={state.busy}
            onClick={state.refetchTrash}
          >
            {dc("sudoRetry")}
          </Button>
        </div>
      ) : state.trash.length === 0 ? (
        <p className="users-empty mt-3.5">{dc("trashEmpty")}</p>
      ) : (
        <ul className="mt-3.5 grid gap-2.5">
          {state.trash.map((user) => {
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
                    {user.role && (
                      <span className="users-role-pill">{trashRoleLabel(dc, user.role)}</span>
                    )}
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
                    disabled={state.busy}
                    onClick={() => state.restore(user)}
                  >
                    <RotateCcw /> {dc("trashRestore")}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="text-destructive"
                    disabled={state.busy}
                    onClick={() => state.openPermanent(user)}
                  >
                    <Trash2 /> {dc("trashPermanentDelete")}
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <RestoreDialog />
      <PermanentDeleteDialog />
    </section>
  );
}

function PermanentDeleteDialog() {
  const dc = useDashboardCopy();
  const state = useSudoTrash();
  const pending = state.pendingPermanent;
  if (!pending) return null;
  const label = pending.user.username
    ? `@${pending.user.username}`
    : pending.user.email || pending.user.name;
  const typedOk = matchesDeleteConfirmation(state.permanentConfirm, pending.identifiers);

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) state.closePermanent();
      }}
    >
      <DialogContent
        role="alertdialog"
        className="admin-shell max-w-lg bg-card bg-none shadow-none ring-0"
      >
        <form autoComplete="off" onSubmit={state.confirmPermanent} className="grid gap-3.5">
          <div className="flex items-start gap-3 pe-10">
            <span
              aria-hidden
              className="grid size-11 shrink-0 place-items-center rounded-2xl border border-destructive/45 bg-destructive/10 text-destructive"
            >
              <TriangleAlert size={20} />
            </span>
            <div className="min-w-0">
              <DialogTitle>
                {dc("trashPermanentDelete")}: <span dir="ltr">{label}</span>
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
              placeholder={pending.identifiers[0] ?? label}
              className={inputCls + " mt-1"}
              value={state.permanentConfirm}
              aria-invalid={state.permanentConfirmError ? true : undefined}
              aria-describedby={
                state.permanentConfirmError ? "trash-permanent-confirm-error" : undefined
              }
              onChange={(event) => state.setPermanentConfirm(event.target.value)}
              required
            />
            <FieldError id="trash-permanent-confirm-error" message={state.permanentConfirmError} />
          </label>

          {state.showReauthPassword && (
            <label className="users-field">
              {dc("passwordConfirm")}
              <input
                id="trash-permanent-password"
                type="password"
                autoComplete="current-password"
                maxLength={128}
                className={inputCls + " mt-1"}
                value={state.permanentPassword}
                aria-invalid={state.permanentPasswordError ? true : undefined}
                aria-describedby={
                  state.permanentPasswordError ? "trash-permanent-password-error" : undefined
                }
                onChange={(event) => state.setPermanentPassword(event.target.value)}
                required={!state.permanentConfirmedSource}
              />
              <FieldError
                id="trash-permanent-password-error"
                message={state.permanentPasswordError}
              />
            </label>
          )}

          <p className="text-xs font-semibold text-muted-foreground">
            {state.permanentConfirmedSource === "passkey"
              ? dc("passkeyConfirmed")
              : state.permanentConfirmedSource === "google"
                ? dc("googleConfirmed")
                : dc("passkeyConfirmHint")}
          </p>

          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={state.busy || !typedOk}
              onClick={state.permanentWithPasskey}
            >
              <Fingerprint /> {dc("passkeyConfirm")}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={state.busy || !typedOk}
              onClick={state.permanentWithGoogle}
            >
              <ShieldCheck /> {dc("googleConfirm")}
            </Button>
            <Button
              type="submit"
              variant="destructive"
              disabled={
                state.busy ||
                !typedOk ||
                (!state.permanentConfirmedSource && !state.showReauthPassword)
              }
            >
              <Trash2 /> {dc("trashPermanentDelete")}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={state.busy}
              onClick={state.closePermanent}
            >
              {dc("cancel")}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function RestoreDialog() {
  const dc = useDashboardCopy();
  const state = useSudoTrash();
  const user = state.pendingRestore;
  if (!user) return null;
  const label = user.username ? `@${user.username}` : user.email || user.name;

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) state.closeRestore();
      }}
    >
      <DialogContent
        role="alertdialog"
        className="admin-shell max-w-lg bg-card bg-none shadow-none ring-0"
      >
        <form autoComplete="off" onSubmit={state.confirmRestore} className="grid gap-3.5">
          <div className="flex items-start gap-3 pe-10">
            <span
              aria-hidden
              className="grid size-11 shrink-0 place-items-center rounded-2xl border border-copper/45 bg-copper/10 text-foreground"
            >
              <RotateCcw size={20} />
            </span>
            <div className="min-w-0">
              <DialogTitle>
                {dc("trashRestore")}: <span dir="ltr">{label}</span>
              </DialogTitle>
              <DialogDescription className="mt-1.5 font-semibold">
                {dc("trashLockedHint")}
              </DialogDescription>
            </div>
          </div>

          {state.showReauthPassword && (
            <label className="users-field">
              {dc("passwordConfirm")}
              <input
                id="trash-restore-password"
                type="password"
                autoComplete="current-password"
                maxLength={128}
                className={inputCls + " mt-1"}
                value={state.restorePassword}
                aria-invalid={state.restorePasswordError ? true : undefined}
                aria-describedby={
                  state.restorePasswordError ? "trash-restore-password-error" : undefined
                }
                onChange={(event) => state.setRestorePassword(event.target.value)}
                required={!state.restoreConfirmedSource}
              />
              <FieldError id="trash-restore-password-error" message={state.restorePasswordError} />
            </label>
          )}

          <p className="text-xs font-semibold text-muted-foreground">
            {state.restoreConfirmedSource === "passkey"
              ? dc("passkeyConfirmed")
              : state.restoreConfirmedSource === "google"
                ? dc("googleConfirmed")
                : dc("passkeyConfirmHint")}
          </p>

          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={state.busy}
              onClick={state.restoreWithPasskey}
            >
              <Fingerprint /> {dc("passkeyConfirm")}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={state.busy}
              onClick={state.restoreWithGoogle}
            >
              <ShieldCheck /> {dc("googleConfirm")}
            </Button>
            <Button
              type="submit"
              disabled={state.busy || (!state.restoreConfirmedSource && !state.showReauthPassword)}
            >
              <RotateCcw /> {dc("trashRestore")}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={state.busy}
              onClick={state.closeRestore}
            >
              {dc("cancel")}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
