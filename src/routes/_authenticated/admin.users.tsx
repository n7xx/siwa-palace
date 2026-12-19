import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useMemo, useState, type FormEvent } from "react";
import { toast } from "sonner";
import {
  UserPlus,
  Trash2,
  Send,
  Pencil,
  ShieldCheck,
  Upload,
  UserX,
  UserCheck,
} from "lucide-react";
import { brandImageMetadata } from "@/lib/social-metadata";
import { useDashboardCopy } from "@/lib/dashboard-copy";
import { useStaffRole } from "@/lib/backend/roles";
import { useBooking } from "@/lib/booking/db";
import { useI18n } from "@/lib/i18n";
import { clientSaveError, saveErrorInfo, showSaveErrorToast } from "@/lib/save-errors";
import {
  clearFieldErrors,
  teamPasswordAcceptable,
  teamPasswordStrength,
  teamProfileIdentifier,
} from "@/lib/team-user-form";
import { inviteSchema } from "@/lib/staff-rules";
import { Button } from "@/components/ui/button";
import { AdminDataGate, ConfirmDialog, FieldError, inputCls } from "@/components/admin/AdminUI";
import {
  apiCreateInvitation,
  apiListInvitations,
  apiListUsers,
  apiReauth,
  apiDeleteUser,
  apiDisableUser,
  apiEnableUser,
  apiRevokeInvitation,
  apiResendInvitation,
  apiResendPendingInvitations,
  apiRevokeRole,
  apiListTeamProfiles,
  apiUpdateTeamProfile,
  apiCreateTeamUser,
  apiResetTeamPassword,
  apiUploadStorageObject,
  apiStartGoogleReauth,
  apiCompleteGoogleReauth,
  apiSocialSignInUrl,
  type ApiAccountStatus,
  type ApiTeamProfile,
  type ApiTeamProfileInput,
  type BoundReauthGrant,
  type ReauthAction,
} from "@/lib/api/contracts";
import { useGuestCopy } from "@/lib/guest-copy";
import {
  deleteConfirmationIdentifiers,
  matchesDeleteConfirmation,
  reauthPasswordFieldVisible,
} from "@/lib/reauth-methods";
import {
  GOOGLE_REAUTH_GRANT_MS,
  isExpiredReauthError,
  teamUsernameIssue,
} from "@/lib/team-user-create";

export const Route = createFileRoute("/_authenticated/admin/users")({
  head: () => ({
    meta: [
      ...brandImageMetadata(),
      { title: "Users & permissions — Siwa Palace owner workspace" },
      {
        name: "description",
        content: "Manage Siwa Palace staff roles, invitations and registered guests.",
      },
      { property: "og:title", content: "Users & permissions — Siwa Palace owner workspace" },
      {
        property: "og:description",
        content: "Manage Siwa Palace staff roles, invitations and registered guests.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: UsersPage,
});

type Role = "admin" | "staff" | "viewer";
const GOOGLE_REAUTH_KEY = "siwa-google-reauth-action";
type GoogleReauthAction =
  | { challenge: string; kind: "delete"; userId: string; label: string; identifiers: string[] }
  | { challenge: string; kind: "disable"; userId: string; email: string }
  | { challenge: string; kind: "enable"; userId: string; email: string }
  | { challenge: string; kind: "revoke"; userId: string; role: Role }
  | { challenge: string; kind: "create" }
  | { challenge: string; kind: "reset"; userId: string; identifier: string };
const CREATE_DRAFT_KEY = "siwa-create-team-user-draft";

function TemporaryPasswordField({
  id,
  value,
  identifier,
  error,
  onChange,
}: {
  id: string;
  value: string;
  identifier: string;
  error?: string | undefined;
  onChange: (value: string) => void;
}) {
  const dc = useDashboardCopy();
  const strength = teamPasswordStrength(value, [identifier]);
  const filled = strength === "strong" ? 3 : strength === "fair" ? 2 : value ? 1 : 0;
  const strengthLabel =
    strength === "strong"
      ? dc("passwordStrengthStrong")
      : strength === "fair"
        ? dc("passwordStrengthFair")
        : dc("passwordStrengthWeak");
  return (
    <label className="text-sm">
      {dc("temporaryPassword")}
      <input
        id={id}
        type="password"
        required
        minLength={12}
        maxLength={128}
        value={value}
        aria-invalid={error ? true : undefined}
        aria-describedby={`${id}-hint${error ? ` ${id}-error` : ""}`}
        onChange={(e) => onChange(e.target.value)}
        className={inputCls + " mt-1"}
        autoComplete="new-password"
      />
      <span id={`${id}-hint`} className="mt-1 block text-xs text-muted-foreground">
        {dc("temporaryPasswordHint")}
      </span>
      {value && (
        <span className="mt-2 flex items-center gap-2">
          <span
            role="meter"
            aria-label={strengthLabel}
            aria-valuemin={0}
            aria-valuemax={3}
            aria-valuenow={filled}
            className="flex flex-1 gap-1"
          >
            {[1, 2, 3].map((segment) => (
              <span
                key={segment}
                aria-hidden
                className={`h-1.5 flex-1 rounded-full ${segment <= filled ? (strength === "weak" ? "bg-destructive" : strength === "fair" ? "bg-amber-500" : "bg-emerald-600") : "bg-muted"}`}
              />
            ))}
          </span>
          <span className="text-xs text-muted-foreground">{strengthLabel}</span>
        </span>
      )}
      <FieldError id={`${id}-error`} message={error} />
    </label>
  );
}

function UsersPage() {
  const { lang } = useI18n();
  const dc = useDashboardCopy();
  const role = useStaffRole();
  const qc = useQueryClient();
  const { data: booking } = useBooking();
  const [email, setEmail] = useState("");
  const [newRole, setNewRole] = useState<Role>("staff");
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [pendingInviteRevoke, setPendingInviteRevoke] = useState<{
    id: string;
    email: string;
  } | null>(null);
  const [confirmResendAll, setConfirmResendAll] = useState(false);
  const [resendSummary, setResendSummary] = useState("");
  const [manualInviteLinks, setManualInviteLinks] = useState<
    Array<{ email: string; inviteUrl: string }>
  >([]);
  const [inviteLink, setInviteLink] = useState("");
  const [inviteDelivery, setInviteDelivery] = useState<{
    status: "sent" | "manual";
    email: string;
  } | null>(null);
  const [pendingRevoke, setPendingRevoke] = useState<{ userId: string; role: Role } | null>(null);
  const [pendingDelete, setPendingDelete] = useState<{
    userId: string;
    label: string;
    identifiers: string[];
  } | null>(null);
  const [pendingStatusChange, setPendingStatusChange] = useState<{
    userId: string;
    email: string;
    disabled: boolean;
  } | null>(null);
  const [statusFilter, setStatusFilter] = useState<"all" | ApiAccountStatus>("all");
  const [deleteConfirm, setDeleteConfirm] = useState("");
  const [reauthPassword, setReauthPassword] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [googleGrant, setGoogleGrant] = useState<BoundReauthGrant | null>(null);
  const [googleGrantExpiresAt, setGoogleGrantExpiresAt] = useState(0);
  const [googleReauthExpired, setGoogleReauthExpired] = useState(false);
  // A Google grant only counts for the exact operation it was confirmed
  // for; the server enforces the same binding when the grant is spent.
  const boundGoogleGrant = (action: ReauthAction, subjectId?: string): string =>
    googleGrant &&
    googleGrant.action === action &&
    (googleGrant.subjectId ?? null) === (subjectId ?? null)
      ? googleGrant.grant
      : "";
  const [editingProfile, setEditingProfile] = useState<ApiTeamProfile | null>(null);
  const [profileForm, setProfileForm] = useState<ApiTeamProfileInput>({
    fullName: "",
    phone: "",
    country: "",
    avatarUrl: "",
    jobTitle: "",
    department: "",
    bio: "",
  });
  const [avatarPreview, setAvatarPreview] = useState("");
  const [createMode, setCreateMode] = useState<"username" | "email">("username");
  const [createName, setCreateName] = useState("");
  const [createIdentifier, setCreateIdentifier] = useState("");
  const [createRole, setCreateRole] = useState<Role>("staff");
  const [createPassword, setCreatePassword] = useState("");
  const [createMustChange, setCreateMustChange] = useState(true);
  const [createJobTitle, setCreateJobTitle] = useState("");
  const [createDepartment, setCreateDepartment] = useState("");
  const [createReauthPassword, setCreateReauthPassword] = useState("");
  const [pendingReset, setPendingReset] = useState<{ userId: string; identifier: string } | null>(
    null,
  );
  const [resetPassword, setResetPassword] = useState("");
  const [resetMustChange, setResetMustChange] = useState(true);
  const [createdUser, setCreatedUser] = useState<{
    id: string;
    name: string;
    identifier: string;
  } | null>(null);
  const gc = useGuestCopy();

  const q = useQuery({
    queryKey: ["admin-users", "api", role.isAdmin],
    enabled: role.isDashboardUser,
    queryFn: async () => {
      const [teamProfiles, users, invitations] = await Promise.all([
        apiListTeamProfiles(),
        role.isAdmin ? apiListUsers() : Promise.resolve([]),
        role.isAdmin ? apiListInvitations() : Promise.resolve([]),
      ]);
      return {
        teamProfiles,
        profiles: users.map((u) => ({
          id: u.id,
          email: u.email,
          full_name: u.fullName || u.name,
          phone: u.phone,
          country: u.country,
          created_at: u.createdAt,
          accountStatus: u.accountStatus,
          disabledAt: u.disabledAt,
        })),
        roles: users.flatMap((u) =>
          u.roles.map((r) => ({ id: `${u.id}:${r}`, user_id: u.id, role: r })),
        ),
        invites: invitations.map((i) => ({
          id: i.id,
          email: i.email,
          role: i.role,
          created_at: i.createdAt,
          accepted_at: i.status === "pending" ? null : i.createdAt,
        })),
      };
    },
  });

  const selfProviders = q.data?.teamProfiles.find(
    (profile) => profile.id === role.userId,
  )?.providers;
  const showReauthPassword = reauthPasswordFieldVisible(selfProviders);

  const bookingsByEmail = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of booking.reservations) m.set(r.guest.email, (m.get(r.guest.email) ?? 0) + 1);
    return m;
  }, [booking.reservations]);

  useEffect(() => {
    const raw = sessionStorage.getItem(GOOGLE_REAUTH_KEY);
    if (!raw || !role.isAdmin) return;
    let cancelled = false;
    let actionKind: GoogleReauthAction["kind"] | undefined;
    const restoreCreateDraft = () => {
      // Restore the non-secret create draft; the temporary password
      // was never stored and must be typed again after Google.
      try {
        const draft = JSON.parse(sessionStorage.getItem(CREATE_DRAFT_KEY) ?? "{}") as {
          mode?: "username" | "email";
          name?: string;
          identifier?: string;
          role?: Role;
          mustChange?: boolean;
          jobTitle?: string;
          department?: string;
        };
        if (draft.mode) setCreateMode(draft.mode);
        if (draft.name) setCreateName(draft.name);
        if (draft.identifier) setCreateIdentifier(draft.identifier);
        if (draft.role) setCreateRole(draft.role);
        if (typeof draft.mustChange === "boolean") setCreateMustChange(draft.mustChange);
        if (draft.jobTitle) setCreateJobTitle(draft.jobTitle);
        if (draft.department) setCreateDepartment(draft.department);
      } catch {
        /* a malformed draft simply starts blank */
      }
      sessionStorage.removeItem(CREATE_DRAFT_KEY);
    };
    void (async () => {
      try {
        const action = JSON.parse(raw) as GoogleReauthAction;
        actionKind = action.kind;
        if (!action.challenge || (action.kind !== "create" && !action.userId))
          throw new Error("invalid_google_reauth");
        const grant = await apiCompleteGoogleReauth(action.challenge);
        if (cancelled) return;
        sessionStorage.removeItem(GOOGLE_REAUTH_KEY);
        const expectedAction: ReauthAction =
          action.kind === "delete"
            ? "delete_user"
            : action.kind === "revoke"
              ? "revoke_role"
              : action.kind === "reset"
                ? "reset_password"
                : action.kind === "disable"
                  ? "disable_user"
                  : action.kind === "enable"
                    ? "enable_user"
                    : "create_user";
        const expectedSubject = action.kind === "create" ? null : action.userId;
        if (grant.action !== expectedAction || (grant.subjectId ?? null) !== expectedSubject) {
          throw new Error("google_reauth_required");
        }
        setGoogleGrant(grant);
        setGoogleGrantExpiresAt(Date.now() + GOOGLE_REAUTH_GRANT_MS);
        setGoogleReauthExpired(false);
        setReauthPassword("");
        if (action.kind === "delete") {
          setPendingDelete({
            userId: action.userId,
            label: action.label,
            identifiers: action.identifiers,
          });
          setDeleteConfirm(action.identifiers[0] ?? action.label);
        } else if (action.kind === "disable" || action.kind === "enable") {
          setPendingStatusChange({
            userId: action.userId,
            email: action.email,
            disabled: action.kind === "disable",
          });
        } else if (action.kind === "revoke") {
          setPendingRevoke({ userId: action.userId, role: action.role });
        } else if (action.kind === "reset") {
          setPendingReset({ userId: action.userId, identifier: action.identifier });
        } else {
          restoreCreateDraft();
          document.getElementById("create-team-password")?.focus();
        }
        toast.success(dc("googleConfirmed"));
      } catch (error) {
        if (cancelled) return;
        sessionStorage.removeItem(GOOGLE_REAUTH_KEY);
        if (actionKind === "create") {
          // Confirmation expired or failed on return: keep every typed
          // field and show the confirm-again action in the form itself.
          restoreCreateDraft();
          setGoogleGrant(null);
          setGoogleGrantExpiresAt(0);
          setGoogleReauthExpired(true);
          toast.error(dc("googleReauthExpired"));
        } else {
          showSaveErrorToast(error, lang, { context: "delete-user" });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
    // dc changes identity with language only; completing once on admin return is intentional.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [role.isAdmin]);

  useEffect(() => {
    if (!googleGrant || !googleGrantExpiresAt) return;
    const timer = window.setTimeout(
      () => {
        setGoogleGrant(null);
        setGoogleGrantExpiresAt(0);
        setGoogleReauthExpired(true);
      },
      Math.max(0, googleGrantExpiresAt - Date.now()),
    );
    return () => window.clearTimeout(timer);
  }, [googleGrant, googleGrantExpiresAt]);

  if (!role.isDashboardUser)
    return <p className="text-sm text-muted-foreground">{dc("forbiddenTitle")}</p>;
  const refresh = () => qc.invalidateQueries({ queryKey: ["admin-users"] });
  const run = async (fn: () => PromiseLike<{ error: unknown }>, context = "users") => {
    if (busyRef.current) return false;
    busyRef.current = true;
    setBusy(true);
    let error: unknown;
    try {
      ({ error } = await fn());
    } catch (e) {
      error = e;
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
    if (error) {
      const info = showSaveErrorToast(error, lang, { context });
      if (Object.keys(info.fieldErrors).length) {
        setErrors((prev) => ({ ...prev, ...info.fieldErrors }));
      }
      return false;
    }
    toast.success(dc("saved"));
    await refresh();
    await qc.invalidateQueries({ queryKey: ["staff-role"] });
    return true;
  };
  const createInvitation = async (inviteEmail: string, inviteRole: Role): Promise<boolean> => {
    if (busyRef.current) return false;
    busyRef.current = true;
    setBusy(true);
    setInviteLink("");
    setInviteDelivery(null);
    try {
      const created = await apiCreateInvitation(inviteEmail, inviteRole);
      setInviteDelivery({ status: created.delivery.status, email: created.email });
      if (created.delivery.status === "manual" && created.token) {
        setInviteLink(
          created.inviteUrl ??
            `${window.location.origin}/auth/invite?token=${encodeURIComponent(created.token)}`,
        );
        toast.success(dc("inviteEmailManual"));
      } else {
        toast.success(dc("inviteEmailSent"));
      }
      setErrors((prev) => clearFieldErrors(prev, ["inviteEmail"]));
      await refresh();
      return true;
    } catch (error) {
      const info = saveErrorInfo(error, lang, { context: "invite", fieldPath: "email" });
      const fieldMessage = info.fieldErrors["email"];
      if (fieldMessage) {
        // One message, under the invite field only: no toast copy and
        // no leak into the create-user identifier field.
        setErrors((prev) => ({ ...prev, inviteEmail: fieldMessage }));
      } else {
        showSaveErrorToast(error, lang, { context: "invite", fieldPath: "email" });
      }
      return false;
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };
  const resendOneInvitation = async (id: string) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setInviteLink("");
    setInviteDelivery(null);
    setManualInviteLinks([]);
    try {
      const resent = await apiResendInvitation(id);
      setInviteDelivery({ status: resent.delivery.status, email: resent.email });
      if (resent.delivery.status === "manual" && resent.token) {
        setInviteLink(
          resent.inviteUrl ??
            `${window.location.origin}/auth/invite?token=${encodeURIComponent(resent.token)}`,
        );
        toast.success(dc("inviteEmailManual"));
      } else {
        toast.success(`${dc("inviteResent")} ${resent.email}`);
      }
      await refresh();
    } catch (error) {
      showSaveErrorToast(error, lang, { context: "invite" });
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };
  const resendAllPendingInvitations = async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setManualInviteLinks([]);
    try {
      const result = await apiResendPendingInvitations();
      setManualInviteLinks(
        result.results
          .filter((r) => r.delivery.status === "manual" && r.inviteUrl)
          .map((r) => ({ email: r.email, inviteUrl: r.inviteUrl! })),
      );
      setResendSummary(
        `${dc("invitesResent")}: ${result.resent} (${result.sent} sent, ${result.manual} manual)${result.origin ? ` · ${result.origin}` : ""}`,
      );
      toast.success(dc("invitesResent"));
      await refresh();
    } catch (error) {
      showSaveErrorToast(error, lang, { context: "invite" });
    } finally {
      busyRef.current = false;
      setBusy(false);
      setConfirmResendAll(false);
    }
  };
  const invite = async (e: FormEvent) => {
    e.preventDefault();
    const parsed = inviteSchema.safeParse({ email, role: newRole });
    if (!parsed.success) {
      const info = clientSaveError(lang, "invalid_invitation", "email", "invite");
      setErrors((prev) => ({ ...prev, inviteEmail: info.fieldErrors["email"]! }));
      document.getElementById("invite-email")?.focus();
      return;
    }
    setErrors((prev) => clearFieldErrors(prev, ["inviteEmail"]));
    if (await createInvitation(parsed.data.email, parsed.data.role)) setEmail("");
  };

  const startGoogleReauth = async (
    action:
      | { kind: "delete"; userId: string; label: string; identifiers: string[] }
      | { kind: "disable"; userId: string; email: string }
      | { kind: "enable"; userId: string; email: string }
      | { kind: "revoke"; userId: string; role: Role }
      | { kind: "create" }
      | { kind: "reset"; userId: string; identifier: string },
  ) => {
    if (action.kind === "create") {
      sessionStorage.setItem(
        CREATE_DRAFT_KEY,
        JSON.stringify({
          mode: createMode,
          name: createName,
          identifier: createIdentifier,
          role: createRole,
          mustChange: createMustChange,
          jobTitle: createJobTitle,
          department: createDepartment,
        }),
      );
    }
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      const challenge = await apiStartGoogleReauth(
        action.kind === "delete"
          ? { action: "delete_user", subjectId: action.userId }
          : action.kind === "revoke"
            ? { action: "revoke_role", subjectId: action.userId }
            : action.kind === "reset"
              ? { action: "reset_password", subjectId: action.userId }
              : action.kind === "disable"
                ? { action: "disable_user", subjectId: action.userId }
                : action.kind === "enable"
                  ? { action: "enable_user", subjectId: action.userId }
                  : { action: "create_user" },
      );
      const stored: GoogleReauthAction = { ...action, challenge };
      sessionStorage.setItem(GOOGLE_REAUTH_KEY, JSON.stringify(stored));
      const callback = `${window.location.origin}/auth/callback?next=${encodeURIComponent("/admin/users")}`;
      const url = await apiSocialSignInUrl("google", callback, `${callback}&error=provider`);
      window.location.assign(url);
    } catch (error) {
      sessionStorage.removeItem(GOOGLE_REAUTH_KEY);
      if (action.kind === "create") {
        setGoogleReauthExpired(true);
        toast.error(dc("googleReauthExpired"));
      } else {
        showSaveErrorToast(error, lang, { context: "delete-user" });
      }
      busyRef.current = false;
      setBusy(false);
    }
  };

  const createTeamUser = async (e: FormEvent) => {
    e.preventDefault();
    if (busyRef.current) return;
    const identifier =
      createMode === "email" ? createIdentifier.trim().toLowerCase() : createIdentifier;
    const identifierOk =
      createMode === "email"
        ? /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(identifier)
        : !teamUsernameIssue(identifier);
    if (!createName.trim() || !identifierOk) {
      if (createMode === "username" && !identifierOk) {
        document.getElementById("create-team-identifier")?.focus();
      }
      setErrors((prev) => ({
        ...prev,
        create: dc("createTeamUserHint"),
      }));
      return;
    }
    if (!teamPasswordAcceptable(createPassword, [identifier])) {
      setErrors((prev) => ({ ...prev, password: dc("temporaryPasswordHint") }));
      document.getElementById("create-team-password")?.focus();
      return;
    }
    if (googleGrant && googleGrantExpiresAt && Date.now() >= googleGrantExpiresAt) {
      setGoogleGrant(null);
      setGoogleGrantExpiresAt(0);
      setGoogleReauthExpired(true);
      return;
    }
    if (!boundGoogleGrant("create_user") && !createReauthPassword) {
      setErrors((prev) => ({ ...prev, create: dc("passwordConfirm") }));
      return;
    }
    busyRef.current = true;
    setBusy(true);
    try {
      const grant =
        boundGoogleGrant("create_user") ||
        (await apiReauth(createReauthPassword, "admin", undefined, { action: "create_user" }));
      const created = await apiCreateTeamUser(
        {
          name: createName.trim(),
          role: createRole,
          ...(createMode === "username" ? { username: identifier } : { email: identifier }),
          password: createPassword,
          mustChangePassword: createMustChange,
          jobTitle: createJobTitle.trim(),
          department: createDepartment.trim(),
        },
        grant,
      );
      setCreateName("");
      setCreateIdentifier("");
      setCreatePassword("");
      setCreateReauthPassword("");
      setCreateJobTitle("");
      setCreateDepartment("");
      setGoogleGrant(null);
      setGoogleGrantExpiresAt(0);
      setGoogleReauthExpired(false);
      setErrors((prev) =>
        clearFieldErrors(prev, ["create", "createIdentifier", "password", "email", "username"]),
      );
      const createdIdentifier = created.username ? `@${created.username}` : created.email;
      setCreatedUser({
        id: created.id,
        name: created.name || createName.trim(),
        identifier: createdIdentifier,
      });
      toast.success(
        `${dc("userCreated")} ${created.name || createName.trim()} (${createdIdentifier})`,
      );
      await refresh();
      document
        .getElementById(`team-profile-${created.id}`)
        ?.scrollIntoView({ behavior: "smooth", block: "center" });
    } catch (error) {
      if (isExpiredReauthError(error)) {
        setGoogleGrant(null);
        setGoogleGrantExpiresAt(0);
        setGoogleReauthExpired(true);
        setErrors((prev) => clearFieldErrors(prev, ["create"]));
        toast.error(dc("googleReauthExpired"));
        return;
      }
      const info = saveErrorInfo(error, lang, { context: "users" });
      const identifierMessage = info.fieldErrors["email"] ?? info.fieldErrors["username"];
      const passwordMessage = info.fieldErrors["password"];
      if (identifierMessage || passwordMessage) {
        // Exactly one copy of the refusal, under its field. Editing
        // the field clears it; no toast and no form-level duplicate.
        setErrors((prev) => {
          const next = clearFieldErrors(prev, ["create"]);
          return {
            ...next,
            ...(identifierMessage ? { createIdentifier: identifierMessage } : {}),
            ...(passwordMessage ? { password: passwordMessage } : {}),
          };
        });
        document
          .getElementById(identifierMessage ? "create-team-identifier" : "create-team-password")
          ?.focus();
      } else {
        showSaveErrorToast(error, lang, { context: "users" });
      }
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const confirmResetPassword = async (e: FormEvent) => {
    e.preventDefault();
    if (!pendingReset || busyRef.current) return;
    if (!teamPasswordAcceptable(resetPassword, [pendingReset.identifier])) {
      setErrors((prev) => ({ ...prev, resetPassword: dc("temporaryPasswordHint") }));
      document.getElementById("reset-team-password")?.focus();
      return;
    }
    if (!boundGoogleGrant("reset_password", pendingReset.userId) && !reauthPassword) return;
    busyRef.current = true;
    setBusy(true);
    try {
      const grant =
        boundGoogleGrant("reset_password", pendingReset.userId) ||
        (await apiReauth(reauthPassword, "admin", undefined, {
          action: "reset_password",
          subjectId: pendingReset.userId,
        }));
      await apiResetTeamPassword(pendingReset.userId, resetPassword, resetMustChange, grant);
      setPendingReset(null);
      setResetPassword("");
      setReauthPassword("");
      setGoogleGrant(null);
      setErrors((prev) => clearFieldErrors(prev, ["resetPassword"]));
      toast.success(dc("passwordResetDone"));
      await refresh();
    } catch (error) {
      const info = saveErrorInfo(error, lang, { context: "users" });
      const resetMessage = info.fieldErrors["password"];
      if (resetMessage) {
        setErrors((prev) => ({ ...prev, resetPassword: resetMessage }));
      } else {
        showSaveErrorToast(error, lang, { context: "users" });
      }
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const openProfileEditor = (profile: ApiTeamProfile) => {
    setEditingProfile(profile);
    setProfileForm({
      fullName: profile.fullName || profile.name,
      phone: profile.phone,
      country: profile.country,
      avatarUrl: profile.avatarUrl,
      jobTitle: profile.jobTitle,
      department: profile.department,
      bio: profile.bio,
    });
    setAvatarPreview(profile.avatarDisplayUrl);
  };

  const saveProfile = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingProfile || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      await apiUpdateTeamProfile(editingProfile.id, profileForm);
      setEditingProfile(null);
      toast.success(dc("profileSaved"));
      await refresh();
    } catch (error) {
      showSaveErrorToast(error, lang, { context: "users" });
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const uploadAvatar = async (file: File | undefined) => {
    if (!file || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      const uploaded = await apiUploadStorageObject(file);
      setProfileForm((form) => ({ ...form, avatarUrl: uploaded.ref }));
      setAvatarPreview(uploaded.signedUrl);
    } catch (error) {
      showSaveErrorToast(error, lang, { context: "users" });
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const confirmDelete = async (e: FormEvent) => {
    e.preventDefault();
    if (!pendingDelete) return;
    if (!matchesDeleteConfirmation(deleteConfirm, pendingDelete.identifiers)) {
      setErrors((prev) => ({
        ...prev,
        deleteConfirm: dc("saveErrorDeleteConfirmEmail"),
      }));
      document.getElementById("delete-confirm-email")?.focus();
      return;
    }
    if (!boundGoogleGrant("delete_user", pendingDelete.userId) && !reauthPassword) {
      if (showReauthPassword) {
        setErrors((prev) => ({
          ...prev,
          password: clientSaveError(lang, "reauth_required", "password").fieldErrors["password"]!,
        }));
      }
      return;
    }
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      const grant =
        boundGoogleGrant("delete_user", pendingDelete.userId) ||
        (await apiReauth(reauthPassword, "admin", undefined, {
          action: "delete_user",
          subjectId: pendingDelete.userId,
        }));
      await apiDeleteUser(pendingDelete.userId, grant);
      setPendingDelete(null);
      setDeleteConfirm("");
      setReauthPassword("");
      setGoogleGrant(null);
      toast.success(dc("userDeleted"));
      await refresh();
    } catch (error) {
      const info = showSaveErrorToast(error, lang, { context: "delete-user" });
      setErrors((prev) => ({
        ...prev,
        ...info.fieldErrors,
        ...(showReauthPassword &&
        (info.code.includes("reauth") || info.status === 401 || info.status === 403)
          ? { password: info.message }
          : {}),
      }));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const confirmStatusChange = async (e: FormEvent) => {
    e.preventDefault();
    if (!pendingStatusChange || busyRef.current) return;
    const statusAction = pendingStatusChange.disabled ? "disable_user" : "enable_user";
    if (!boundGoogleGrant(statusAction, pendingStatusChange.userId) && !reauthPassword) {
      if (showReauthPassword) {
        setErrors((prev) => ({
          ...prev,
          password: clientSaveError(lang, "reauth_required", "password").fieldErrors["password"]!,
        }));
      }
      return;
    }
    busyRef.current = true;
    setBusy(true);
    try {
      const grant =
        boundGoogleGrant(statusAction, pendingStatusChange.userId) ||
        (await apiReauth(reauthPassword, "admin", undefined, {
          action: statusAction,
          subjectId: pendingStatusChange.userId,
        }));
      if (pendingStatusChange.disabled) {
        await apiDisableUser(pendingStatusChange.userId, grant);
      } else {
        await apiEnableUser(pendingStatusChange.userId, grant);
      }
      toast.success(
        dc(pendingStatusChange.disabled ? "accountDisabledDone" : "accountEnabledDone"),
      );
      setPendingStatusChange(null);
      setReauthPassword("");
      setGoogleGrant(null);
      await refresh();
    } catch (error) {
      const info = showSaveErrorToast(error, lang, { context: "users" });
      setErrors((prev) => ({
        ...prev,
        ...info.fieldErrors,
        ...(showReauthPassword &&
        (info.code.includes("reauth") || info.status === 401 || info.status === 403)
          ? { password: info.message }
          : {}),
      }));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const statusLabel = (status: ApiAccountStatus) =>
    dc(
      (
        {
          active: "accountStatusActive",
          disabled: "accountStatusDisabled",
          must_change_password: "accountStatusMustChangePassword",
          unverified: "accountStatusUnverified",
        } as const
      )[status],
    );
  const statusBadge = (status: ApiAccountStatus) => (
    <span
      className={`inline-flex items-center rounded-md border px-2 py-1 text-xs font-medium ${
        status === "disabled"
          ? "border-destructive/40 bg-destructive/10 text-destructive"
          : status === "active"
            ? "border-border bg-secondary"
            : "border-border bg-muted text-muted-foreground"
      }`}
    >
      {statusLabel(status)}
    </span>
  );

  const roleDescriptions = (id: string, selected: Role) => (
    <span id={id} className="mt-2 block space-y-1 text-xs leading-relaxed text-muted-foreground">
      {(["viewer", "staff", "admin"] as const).map((value) => (
        <span
          key={value}
          className={`block ${selected === value ? "font-medium text-foreground" : ""}`}
        >
          {dc(value)}: {dc(`${value}Permissions`)}
        </span>
      ))}
    </span>
  );

  const data = q.data;
  const teamAll = [...(data?.teamProfiles ?? [])].sort((a, b) =>
    a.id === createdUser?.id ? -1 : b.id === createdUser?.id ? 1 : 0,
  );
  const guestsAll = data
    ? data.profiles.filter((p) => !data.roles.some((r) => r.user_id === p.id))
    : [];
  const pendingAll = data ? data.invites.filter((i) => !i.accepted_at) : [];
  const team =
    statusFilter === "all"
      ? teamAll
      : teamAll.filter((profile) => profile.accountStatus === statusFilter);
  const guests =
    statusFilter === "all" ? guestsAll : guestsAll.filter((p) => p.accountStatus === statusFilter);
  // Pending invitations are not accounts yet, so they only list under
  // the unfiltered view.
  const pending = statusFilter === "all" ? pendingAll : [];
  const usernameIssue =
    createMode === "username" && createIdentifier ? teamUsernameIssue(createIdentifier) : null;
  const usernameIssueMessage = usernameIssue
    ? dc(
        usernameIssue === "spaces"
          ? "usernameErrorSpaces"
          : usernameIssue === "length"
            ? "usernameErrorLength"
            : usernameIssue === "start"
              ? "usernameErrorStart"
              : usernameIssue === "reserved"
                ? "usernameErrorReserved"
                : "usernameErrorCharacters",
      )
    : undefined;
  const createIdentifierValid =
    createMode === "email"
      ? /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(createIdentifier.trim().toLowerCase())
      : Boolean(createIdentifier) && !usernameIssue;

  return (
    <div className="max-w-6xl">
      <h1 className="font-display text-3xl font-semibold">
        {dc(role.isAdmin ? "users" : "teamProfiles")}
      </h1>
      {role.isAdmin && (
        <form
          onSubmit={createTeamUser}
          className="mt-6 grid gap-3 rounded-lg border border-border bg-card p-5 sm:grid-cols-2"
        >
          <h2 className="text-lg font-semibold sm:col-span-2">{dc("createTeamUser")}</h2>
          <p className="text-xs text-muted-foreground sm:col-span-2">{dc("createTeamUserHint")}</p>
          <div
            className="grid grid-cols-2 gap-1 rounded-lg bg-muted/50 p-1 sm:col-span-2"
            role="group"
          >
            {(["username", "email"] as const).map((mode) => (
              <Button
                key={mode}
                type="button"
                aria-pressed={createMode === mode}
                variant="ghost"
                disabled={busy}
                onClick={() => {
                  setCreateMode(mode);
                  setErrors((prev) =>
                    clearFieldErrors(prev, ["createIdentifier", "create", "email", "username"]),
                  );
                }}
                className={`h-auto min-h-10 whitespace-normal rounded-md px-2 py-2 ${createMode === mode ? "border border-border bg-card text-copper shadow-sm" : "border border-transparent text-muted-foreground"}`}
              >
                {dc(mode === "username" ? "usernameLogin" : "emailLogin")}
              </Button>
            ))}
          </div>
          <label className="text-sm">
            {dc("fullName")}
            <input
              id="create-team-name"
              required
              maxLength={120}
              value={createName}
              onChange={(e) => {
                setCreateName(e.target.value);
                setErrors((prev) => clearFieldErrors(prev, ["create"]));
              }}
              className={inputCls + " mt-1"}
              autoComplete="off"
            />
          </label>
          <label className="text-sm">
            {dc(createMode === "username" ? "username" : "saveFieldEmail")}
            <input
              id="create-team-identifier"
              required
              type={createMode === "email" ? "email" : "text"}
              maxLength={createMode === "email" ? 254 : 32}
              value={createIdentifier}
              aria-invalid={usernameIssueMessage || errors["createIdentifier"] ? true : undefined}
              aria-describedby={
                usernameIssueMessage || errors["createIdentifier"]
                  ? "create-team-identifier-error"
                  : undefined
              }
              onChange={(e) => {
                setCreateIdentifier(e.target.value);
                setErrors((prev) =>
                  clearFieldErrors(prev, ["createIdentifier", "create", "email", "username"]),
                );
              }}
              className={inputCls + " mt-1"}
              autoComplete="off"
              dir="ltr"
            />
            {createMode === "username" && (
              <span className="mt-1 block text-xs text-muted-foreground">{dc("usernameHint")}</span>
            )}
            <FieldError
              id="create-team-identifier-error"
              message={usernameIssueMessage || errors["createIdentifier"]}
            />
          </label>
          <label className="text-sm">
            {dc("role")}
            <select
              value={createRole}
              onChange={(e) => setCreateRole(e.target.value as Role)}
              aria-describedby="create-role-descriptions"
              className={inputCls + " mt-1"}
            >
              <option value="viewer">{dc("viewer")}</option>
              <option value="staff">{dc("staff")}</option>
              <option value="admin">{dc("admin")}</option>
            </select>
            {roleDescriptions("create-role-descriptions", createRole)}
          </label>
          <TemporaryPasswordField
            id="create-team-password"
            value={createPassword}
            identifier={createIdentifier}
            error={errors["password"]}
            onChange={(value) => {
              setCreatePassword(value);
              setErrors((prev) => clearFieldErrors(prev, ["password", "create"]));
            }}
          />
          <label className="text-sm">
            {dc("jobTitle")}
            <input
              maxLength={120}
              value={createJobTitle}
              onChange={(e) => setCreateJobTitle(e.target.value)}
              className={inputCls + " mt-1"}
            />
          </label>
          <label className="text-sm">
            {dc("department")}
            <input
              maxLength={120}
              value={createDepartment}
              onChange={(e) => setCreateDepartment(e.target.value)}
              className={inputCls + " mt-1"}
            />
          </label>
          <label className="flex items-center gap-2 text-sm sm:col-span-2">
            <input
              type="checkbox"
              checked={createMustChange}
              onChange={(e) => setCreateMustChange(e.target.checked)}
            />
            {dc("mustChangePassword")}
          </label>
          {showReauthPassword && (
            <label className="text-sm">
              {dc("passwordConfirm")}
              <input
                type="password"
                required={!boundGoogleGrant("create_user")}
                maxLength={128}
                value={createReauthPassword}
                onChange={(e) => setCreateReauthPassword(e.target.value)}
                className={inputCls + " mt-1"}
                autoComplete="current-password"
              />
            </label>
          )}
          <div className="flex flex-wrap items-end gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => void startGoogleReauth({ kind: "create" })}
            >
              <ShieldCheck /> {dc("googleConfirm")}
            </Button>
            <Button
              type="submit"
              disabled={
                busy ||
                !createName.trim() ||
                !createIdentifierValid ||
                !teamPasswordAcceptable(createPassword, [createIdentifier]) ||
                (!boundGoogleGrant("create_user") && !showReauthPassword)
              }
            >
              <UserPlus /> {dc("createUser")}
            </Button>
          </div>
          <p className="text-xs text-muted-foreground sm:col-span-2">
            {boundGoogleGrant("create_user") ? dc("googleConfirmed") : dc("googleConfirmHint")}
          </p>
          {googleReauthExpired && (
            <div
              role="alert"
              className="flex flex-wrap items-center gap-3 rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive sm:col-span-2"
            >
              <span>{dc("googleReauthExpired")}</span>
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => void startGoogleReauth({ kind: "create" })}
              >
                <ShieldCheck /> {dc("googleConfirm")}
              </Button>
            </div>
          )}
          {errors["create"] && (
            <p role="alert" className="text-sm text-destructive sm:col-span-2">
              {errors["create"]}
            </p>
          )}
          {createdUser && (
            <p
              role="status"
              className="rounded-md border border-primary/30 bg-primary/5 px-4 py-3 text-sm text-primary sm:col-span-2"
            >
              {dc("userCreated")} <strong>{createdUser.name}</strong>{" "}
              <span dir="ltr">({createdUser.identifier})</span>
            </p>
          )}
        </form>
      )}
      {role.isAdmin && (
        <form
          onSubmit={invite}
          className="mt-6 grid gap-3 rounded-lg border border-border bg-card p-5 sm:grid-cols-[1fr_260px_auto] sm:items-start"
        >
          <label className="text-sm">
            {dc("invite")}
            <input
              id="invite-email"
              type="email"
              required
              maxLength={254}
              value={email}
              aria-invalid={errors["inviteEmail"] ? true : undefined}
              aria-describedby={errors["inviteEmail"] ? "invite-email-error" : undefined}
              onChange={(e) => {
                setEmail(e.target.value);
                setErrors((prev) => clearFieldErrors(prev, ["inviteEmail"]));
              }}
              className={inputCls + " mt-1"}
              autoComplete="off"
            />
            <FieldError id="invite-email-error" message={errors["inviteEmail"]} />
          </label>
          <label className="text-sm">
            {dc("role")}
            <select
              value={newRole}
              onChange={(e) => setNewRole(e.target.value as Role)}
              aria-describedby="invite-role-descriptions"
              className={inputCls + " mt-1"}
            >
              <option value="viewer">{dc("viewer")}</option>
              <option value="staff">{dc("staff")}</option>
              <option value="admin">{dc("admin")}</option>
            </select>
            {roleDescriptions("invite-role-descriptions", newRole)}
          </label>
          <Button type="submit" disabled={busy} className="sm:mt-6">
            <UserPlus />
            {dc("invite")}
          </Button>
          <p className="text-xs text-muted-foreground sm:col-span-3">{dc("inviteHint")}</p>
          {inviteDelivery?.status === "sent" && (
            <p role="status" className="text-sm text-muted-foreground sm:col-span-3">
              {dc("inviteEmailSent")} <span dir="ltr">{inviteDelivery.email}</span>
            </p>
          )}
          {inviteDelivery?.status === "manual" && inviteLink && (
            <>
              <p role="status" className="text-sm text-muted-foreground sm:col-span-3">
                {dc("inviteEmailManual")} <span dir="ltr">{inviteDelivery.email}</span>
              </p>
              <label className="text-sm sm:col-span-3">
                {dc("inviteManualLink")}
                <input
                  readOnly
                  value={inviteLink}
                  onFocus={(e) => e.target.select()}
                  className={inputCls + " mt-1 font-mono text-xs"}
                  dir="ltr"
                />
              </label>
            </>
          )}
        </form>
      )}
      {q.isLoading && <AdminDataGate state="loading" />}
      {q.isError && <AdminDataGate state="error" onRetry={() => q.refetch()} error={q.error} />}
      {pendingRevoke && (
        <form
          className="mt-6 flex flex-wrap items-end gap-3 rounded-lg border border-border bg-card p-5"
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => {
              const grant =
                boundGoogleGrant("revoke_role", pendingRevoke.userId) ||
                (await apiReauth(reauthPassword, "admin", undefined, {
                  action: "revoke_role",
                  subjectId: pendingRevoke.userId,
                }));
              await apiRevokeRole(pendingRevoke.userId, pendingRevoke.role, grant);
              return { error: null };
            }, "revoke-role").then((ok) => {
              if (ok) {
                setPendingRevoke(null);
                setReauthPassword("");
                setGoogleGrant(null);
              }
            });
          }}
        >
          {showReauthPassword && (
            <label className="text-sm">
              {gc("password")}
              <input
                type="password"
                required={!boundGoogleGrant("revoke_role", pendingRevoke.userId)}
                autoComplete="current-password"
                maxLength={128}
                value={reauthPassword}
                aria-invalid={errors["password"] ? true : undefined}
                aria-describedby={errors["password"] ? "reauth-password-error" : undefined}
                onChange={(e) => setReauthPassword(e.target.value)}
                className={inputCls + " mt-1"}
              />
              <FieldError id="reauth-password-error" message={errors["password"]} />
            </label>
          )}
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() =>
              void startGoogleReauth({
                kind: "revoke",
                userId: pendingRevoke.userId,
                role: pendingRevoke.role,
              })
            }
          >
            <ShieldCheck /> {dc("googleConfirm")}
          </Button>
          <Button
            type="submit"
            variant="destructive"
            disabled={
              busy ||
              (!boundGoogleGrant("revoke_role", pendingRevoke.userId) && !showReauthPassword)
            }
          >
            {dc("revoke")} {dc(pendingRevoke.role)}
          </Button>
          <p className="w-full text-xs text-muted-foreground">
            {boundGoogleGrant("revoke_role", pendingRevoke.userId)
              ? dc("googleConfirmed")
              : dc("googleConfirmHint")}
          </p>
        </form>
      )}
      {pendingDelete && (
        <form
          key={pendingDelete.userId}
          autoComplete="off"
          onSubmit={confirmDelete}
          className="mt-6 grid gap-3 rounded-lg border border-destructive/50 bg-card p-5"
        >
          <p className="text-sm font-medium">
            {dc("deleteUser")}: <span dir="ltr">{pendingDelete.label}</span>
          </p>
          <p className="text-sm text-muted-foreground">{dc("deleteUserWarning")}</p>
          <label className="text-sm">
            {dc("deleteUserTypeEmail")}
            <input
              id="delete-confirm-email"
              name="delete-user-confirmation"
              type="text"
              inputMode="email"
              autoComplete="off"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              data-lpignore="true"
              data-1p-ignore="true"
              dir="ltr"
              placeholder={pendingDelete.identifiers[0] ?? pendingDelete.label}
              className="mt-1 w-full rounded-md border border-border bg-background px-3 py-2"
              value={deleteConfirm}
              aria-invalid={errors["deleteConfirm"] ? true : undefined}
              aria-describedby={errors["deleteConfirm"] ? "delete-confirm-error" : undefined}
              onChange={(e) => setDeleteConfirm(e.target.value)}
              required
            />
            <FieldError id="delete-confirm-error" message={errors["deleteConfirm"]} />
          </label>
          {showReauthPassword && (
            <label className="text-sm">
              {dc("passwordConfirm")}
              <input
                type="password"
                autoComplete="current-password"
                maxLength={128}
                className="mt-1 w-full rounded-md border border-border bg-background px-3 py-2"
                value={reauthPassword}
                aria-invalid={errors["password"] ? true : undefined}
                aria-describedby={errors["password"] ? "delete-password-error" : undefined}
                onChange={(e) => setReauthPassword(e.target.value)}
                required={!boundGoogleGrant("delete_user", pendingDelete.userId)}
              />
              <FieldError id="delete-password-error" message={errors["password"]} />
            </label>
          )}
          <p className="text-xs text-muted-foreground">
            {boundGoogleGrant("delete_user", pendingDelete.userId)
              ? dc("googleConfirmed")
              : dc("googleConfirmHint")}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={
                busy || !matchesDeleteConfirmation(deleteConfirm, pendingDelete.identifiers)
              }
              onClick={() =>
                void startGoogleReauth({
                  kind: "delete",
                  userId: pendingDelete.userId,
                  label: pendingDelete.label,
                  identifiers: pendingDelete.identifiers,
                })
              }
            >
              <ShieldCheck /> {dc("googleConfirm")}
            </Button>
            <Button
              type="submit"
              variant="destructive"
              disabled={
                busy ||
                !matchesDeleteConfirmation(deleteConfirm, pendingDelete.identifiers) ||
                (!boundGoogleGrant("delete_user", pendingDelete.userId) && !showReauthPassword)
              }
            >
              {dc("deleteUser")}
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setPendingDelete(null);
                setDeleteConfirm("");
                setGoogleGrant(null);
              }}
            >
              {dc("cancel")}
            </Button>
          </div>
        </form>
      )}
      {pendingReset && (
        <form
          onSubmit={confirmResetPassword}
          className="mt-6 grid gap-3 rounded-lg border border-border bg-card p-5 sm:grid-cols-2"
        >
          <h2 className="text-lg font-semibold sm:col-span-2">
            {dc("resetPassword")}: <span dir="ltr">{pendingReset.identifier}</span>
          </h2>
          <TemporaryPasswordField
            id="reset-team-password"
            value={resetPassword}
            identifier={pendingReset.identifier}
            error={errors["resetPassword"]}
            onChange={(value) => {
              setResetPassword(value);
              setErrors((prev) => clearFieldErrors(prev, ["resetPassword"]));
            }}
          />
          {showReauthPassword && (
            <label className="text-sm">
              {dc("passwordConfirm")}
              <input
                type="password"
                required={!boundGoogleGrant("reset_password", pendingReset.userId)}
                maxLength={128}
                value={reauthPassword}
                onChange={(e) => setReauthPassword(e.target.value)}
                className={inputCls + " mt-1"}
                autoComplete="current-password"
              />
            </label>
          )}
          <label className="flex items-center gap-2 text-sm sm:col-span-2">
            <input
              type="checkbox"
              checked={resetMustChange}
              onChange={(e) => setResetMustChange(e.target.checked)}
            />
            {dc("mustChangePassword")}
          </label>
          <div className="flex flex-wrap gap-2 sm:col-span-2">
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() =>
                void startGoogleReauth({
                  kind: "reset",
                  userId: pendingReset.userId,
                  identifier: pendingReset.identifier,
                })
              }
            >
              <ShieldCheck /> {dc("googleConfirm")}
            </Button>
            <Button
              type="submit"
              disabled={
                busy ||
                (!boundGoogleGrant("reset_password", pendingReset.userId) && !showReauthPassword) ||
                !teamPasswordAcceptable(resetPassword, [pendingReset.identifier])
              }
            >
              {dc("resetPassword")}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => {
                setPendingReset(null);
                setResetPassword("");
                setGoogleGrant(null);
              }}
            >
              {dc("cancel")}
            </Button>
          </div>
          <p className="text-xs text-muted-foreground sm:col-span-2">
            {boundGoogleGrant("reset_password", pendingReset.userId)
              ? dc("googleConfirmed")
              : dc("googleConfirmHint")}
          </p>
        </form>
      )}
      {pendingStatusChange && (
        <form
          key={`${pendingStatusChange.userId}-${pendingStatusChange.disabled ? "disable" : "enable"}`}
          autoComplete="off"
          onSubmit={confirmStatusChange}
          className={`mt-6 grid gap-3 rounded-lg border bg-card p-5 ${
            pendingStatusChange.disabled ? "border-destructive/50" : "border-border"
          }`}
        >
          <p className="text-sm font-medium">
            {dc(pendingStatusChange.disabled ? "disableAccount" : "enableAccount")}:{" "}
            <span dir="ltr">{pendingStatusChange.email}</span>
          </p>
          <p className="text-sm text-muted-foreground">
            {dc(pendingStatusChange.disabled ? "disableAccountWarning" : "enableAccountWarning")}
          </p>
          {showReauthPassword && (
            <label className="text-sm">
              {dc("passwordConfirm")}
              <input
                type="password"
                autoComplete="current-password"
                maxLength={128}
                className="mt-1 w-full rounded-md border border-border bg-background px-3 py-2"
                value={reauthPassword}
                aria-invalid={errors["password"] ? true : undefined}
                aria-describedby={errors["password"] ? "status-password-error" : undefined}
                onChange={(e) => setReauthPassword(e.target.value)}
                required={
                  !boundGoogleGrant(
                    pendingStatusChange.disabled ? "disable_user" : "enable_user",
                    pendingStatusChange.userId,
                  )
                }
              />
              <FieldError id="status-password-error" message={errors["password"]} />
            </label>
          )}
          <p className="text-xs text-muted-foreground">
            {boundGoogleGrant(
              pendingStatusChange.disabled ? "disable_user" : "enable_user",
              pendingStatusChange.userId,
            )
              ? dc("googleConfirmed")
              : dc("googleConfirmHint")}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() =>
                void startGoogleReauth({
                  kind: pendingStatusChange.disabled ? "disable" : "enable",
                  userId: pendingStatusChange.userId,
                  email: pendingStatusChange.email,
                })
              }
            >
              <ShieldCheck /> {dc("googleConfirm")}
            </Button>
            <Button
              type="submit"
              variant={pendingStatusChange.disabled ? "destructive" : "default"}
              disabled={
                busy ||
                (!boundGoogleGrant(
                  pendingStatusChange.disabled ? "disable_user" : "enable_user",
                  pendingStatusChange.userId,
                ) &&
                  !showReauthPassword)
              }
            >
              {pendingStatusChange.disabled ? <UserX /> : <UserCheck />}
              {dc(pendingStatusChange.disabled ? "disableAccount" : "enableAccount")}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => {
                setPendingStatusChange(null);
                setReauthPassword("");
                setGoogleGrant(null);
              }}
            >
              {dc("cancel")}
            </Button>
          </div>
        </form>
      )}
      <div className="mt-8 flex flex-wrap items-end gap-3">
        <label className="text-sm">
          {dc("accountStatus")}
          <select
            id="account-status-filter"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as "all" | ApiAccountStatus)}
            className={inputCls + " mt-1 min-w-52"}
          >
            <option value="all">{dc("accountStatusAll")}</option>
            <option value="active">{dc("accountStatusActive")}</option>
            <option value="disabled">{dc("accountStatusDisabled")}</option>
            {role.isAdmin && (
              <>
                <option value="must_change_password">
                  {dc("accountStatusMustChangePassword")}
                </option>
                <option value="unverified">{dc("accountStatusUnverified")}</option>
              </>
            )}
          </select>
        </label>
        <p className="pb-2 text-sm text-muted-foreground" role="status">
          {team.length + guests.length + pending.length}
        </p>
      </div>
      {pending.length > 0 && (
        <section className="mt-8">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-lg font-semibold">{dc("pendingInvites")}</h2>
            <Button
              type="button"
              size="sm"
              className="ms-auto"
              disabled={busy}
              onClick={() => setConfirmResendAll(true)}
            >
              <Send />
              {dc("resendAllInvites")}
            </Button>
          </div>
          {resendSummary && (
            <p role="status" className="mt-2 text-sm text-muted-foreground">
              {resendSummary}
            </p>
          )}
          {manualInviteLinks.length > 0 && (
            <ul className="mt-3 space-y-2">
              {manualInviteLinks.map((link) => (
                <li key={link.email} className="text-sm">
                  <span className="font-medium">{link.email}</span>
                  <input
                    readOnly
                    value={link.inviteUrl}
                    onFocus={(e) => e.target.select()}
                    className={inputCls + " mt-1 font-mono text-xs"}
                    dir="ltr"
                    aria-label={`${dc("inviteManualLink")}: ${link.email}`}
                  />
                </li>
              ))}
            </ul>
          )}
          <ul className="mt-3 divide-y divide-border rounded-lg border border-border bg-card">
            {pending.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center gap-3 p-4 text-sm">
                <span className="font-medium">{i.email}</span>
                <span className="text-muted-foreground">{dc(i.role)}</span>
                <Button
                  variant="outline"
                  size="sm"
                  className="ms-auto"
                  disabled={busy}
                  onClick={() => void resendOneInvitation(i.id)}
                >
                  <Send />
                  {dc("resendInvite")}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-destructive"
                  disabled={busy}
                  onClick={() => setPendingInviteRevoke({ id: i.id, email: i.email })}
                >
                  <Trash2 />
                  {dc("revoke")}
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className="mt-8">
        <h2 className="text-lg font-semibold">{dc("teamProfiles")}</h2>
        <p className="mt-1 text-sm text-muted-foreground">{dc("teamProfilesHint")}</p>
        <div className="mt-4 overflow-x-auto rounded-lg border border-border bg-card">
          <table className="w-full min-w-[980px] border-collapse text-sm">
            <caption className="sr-only">{dc("teamProfiles")}</caption>
            <thead className="bg-muted/50 text-start">
              <tr>
                <th scope="col" className="px-4 py-3 text-start font-semibold">
                  {dc("fullName")}
                </th>
                <th scope="col" className="px-4 py-3 text-start font-semibold">
                  {dc("saveFieldEmail")} / {dc("username")}
                </th>
                <th scope="col" className="px-4 py-3 text-start font-semibold">
                  {dc("role")}
                </th>
                <th scope="col" className="px-4 py-3 text-start font-semibold">
                  {dc("phone")}
                </th>
                <th scope="col" className="px-4 py-3 text-start font-semibold">
                  {dc("country")}
                </th>
                <th scope="col" className="px-4 py-3 text-start font-semibold">
                  {dc("accountStatus")}
                </th>
                <th scope="col" className="px-4 py-3 text-start font-semibold">
                  <span className="sr-only">{dc("editProfile")}</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {team.map((profile) => {
                const identifier = teamProfileIdentifier(profile);
                const displayName = profile.fullName || profile.name || identifier;
                const initials = displayName
                  .split(/\s+/)
                  .filter(Boolean)
                  .slice(0, 2)
                  .map((part) => part[0]?.toUpperCase())
                  .join("");
                const canEdit = role.isAdmin || (role.canWrite && profile.id === role.userId);
                return (
                  <tr
                    key={profile.id}
                    id={`team-profile-${profile.id}`}
                    data-newly-created={profile.id === createdUser?.id || undefined}
                    className={`align-top ${profile.id === createdUser?.id ? "bg-copper/10 outline outline-2 outline-copper/50" : ""}`}
                  >
                    <th scope="row" className="px-4 py-4 text-start font-normal">
                      <div className="flex items-start gap-3">
                        {profile.avatarDisplayUrl ? (
                          <img
                            src={profile.avatarDisplayUrl}
                            alt={displayName}
                            className="h-12 w-12 shrink-0 rounded-full object-cover"
                          />
                        ) : (
                          <span
                            aria-hidden
                            className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-secondary font-semibold"
                          >
                            {initials || "SP"}
                          </span>
                        )}
                        <div className="min-w-0">
                          <p className="flex items-center gap-2 font-semibold">
                            <span>{displayName}</span>
                            {profile.id === createdUser?.id && (
                              <span className="shrink-0 rounded-full bg-copper px-2 py-0.5 text-[11px] font-bold text-copper-foreground">
                                {dc("newlyCreated")}
                              </span>
                            )}
                          </p>
                          <p className="mt-1 text-muted-foreground">
                            {[profile.jobTitle, profile.department].filter(Boolean).join(" · ") ||
                              "—"}
                          </p>
                          {profile.bio && (
                            <p className="mt-2 max-w-sm whitespace-pre-wrap text-muted-foreground">
                              {profile.bio}
                            </p>
                          )}
                        </div>
                      </div>
                    </th>
                    <td className="px-4 py-4">
                      <p className="break-all" dir="ltr">
                        {profile.username ? `@${profile.username}` : profile.email || "—"}
                      </p>
                      {role.isAdmin && (
                        <p className="mt-2 text-xs text-muted-foreground">
                          {dc("signInMethods")}:{" "}
                          {profile.providers.length ? profile.providers.join(", ") : "—"} ·{" "}
                          {profile.credentialKind === "username"
                            ? dc("usernameLogin")
                            : profile.emailVerified
                              ? dc("emailVerified")
                              : dc("emailNotVerified")}
                          {profile.mustChangePassword
                            ? ` · ${dc("mustChangePasswordPending")}`
                            : ""}
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-4">
                      <div className="flex flex-wrap gap-2">
                        {profile.roles.map((profileRole) => (
                          <span
                            key={profileRole}
                            className="inline-flex items-center gap-1 rounded-md bg-secondary px-2 py-1 text-xs"
                          >
                            {dc(profileRole)}
                            {role.isAdmin && (
                              <button
                                type="button"
                                aria-label={`${dc("revoke")} ${dc(profileRole)}: ${identifier}`}
                                disabled={busy}
                                className="text-destructive"
                                onClick={() =>
                                  setPendingRevoke({ userId: profile.id, role: profileRole })
                                }
                              >
                                <Trash2 size={12} />
                              </button>
                            )}
                          </span>
                        ))}
                      </div>
                      <p className="mt-2 text-xs text-muted-foreground">
                        {dc("permissions")}:{" "}
                        {profile.roles.includes("admin")
                          ? dc("adminPermissions")
                          : profile.roles.includes("staff")
                            ? dc("staffPermissions")
                            : dc("viewerPermissions")}
                      </p>
                    </td>
                    <td className="px-4 py-4" dir="ltr">
                      {profile.phone || "—"}
                    </td>
                    <td className="px-4 py-4">{profile.country || "—"}</td>
                    <td className="px-4 py-4">{statusBadge(profile.accountStatus)}</td>
                    <td className="px-4 py-4">
                      <div className="flex flex-wrap gap-2">
                        {canEdit && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={busy}
                            onClick={() => openProfileEditor(profile)}
                          >
                            <Pencil /> {dc("editProfile")}
                          </Button>
                        )}
                        {role.isAdmin && profile.credentialKind && profile.id !== role.userId && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={busy}
                            onClick={() => {
                              setPendingReset({
                                userId: profile.id,
                                identifier,
                              });
                              setResetPassword("");
                              setGoogleGrant(null);
                            }}
                          >
                            {dc("resetPassword")}
                          </Button>
                        )}
                        {role.isAdmin && profile.id !== role.userId && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className={
                              profile.accountStatus === "disabled" ? undefined : "text-destructive"
                            }
                            disabled={busy}
                            onClick={() => {
                              setPendingStatusChange({
                                userId: profile.id,
                                email: identifier,
                                disabled: profile.accountStatus !== "disabled",
                              });
                              setReauthPassword("");
                              setGoogleGrant(null);
                            }}
                          >
                            {profile.accountStatus === "disabled" ? <UserCheck /> : <UserX />}
                            {dc(
                              profile.accountStatus === "disabled"
                                ? "enableAccount"
                                : "disableAccount",
                            )}
                          </Button>
                        )}
                        {role.isAdmin && profile.id !== role.userId && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="text-destructive"
                            disabled={busy}
                            onClick={() => {
                              setPendingDelete({
                                userId: profile.id,
                                label: profile.username ?? profile.email,
                                identifiers: deleteConfirmationIdentifiers(
                                  profile.username,
                                  profile.email,
                                ),
                              });
                              setDeleteConfirm("");
                              setGoogleGrant(null);
                            }}
                          >
                            {dc("deleteUser")}
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {!q.isLoading && team.length === 0 && (
          <p className="mt-4 rounded-md border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
            {dc("noAccountsForStatus")}
          </p>
        )}
        {q.isLoading && <p className="p-4 text-sm text-muted-foreground">…</p>}
      </section>
      {editingProfile && (
        <form
          onSubmit={saveProfile}
          className="mt-6 grid gap-4 rounded-lg border border-border bg-card p-5 sm:grid-cols-2"
        >
          <h2 className="text-lg font-semibold sm:col-span-2">
            {dc("editProfile")}: {teamProfileIdentifier(editingProfile)}
          </h2>
          <div className="flex items-center gap-4 sm:col-span-2">
            {avatarPreview ? (
              <img
                src={avatarPreview}
                alt={dc("avatar")}
                className="h-20 w-20 rounded-full object-cover"
              />
            ) : (
              <span className="grid h-20 w-20 place-items-center rounded-full bg-secondary font-semibold">
                SP
              </span>
            )}
            <label className="text-sm">
              {dc("avatar")}
              <span className="mt-2 flex cursor-pointer items-center gap-2 rounded-md border border-border px-3 py-2">
                <Upload size={16} /> {dc("upload")}
              </span>
              <span id="avatar-file-hint" className="mt-1 block text-xs text-muted-foreground">
                {dc("uploadAvatarHint")}
              </span>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp,image/avif"
                aria-describedby="avatar-file-hint"
                className="sr-only"
                disabled={busy}
                onChange={(e) => void uploadAvatar(e.target.files?.[0])}
              />
            </label>
          </div>
          {(
            [
              ["fullName", dc("fullName"), 120],
              ["phone", dc("phone"), 30],
              ["country", dc("country"), 80],
              ["jobTitle", dc("jobTitle"), 120],
              ["department", dc("department"), 120],
              ["avatarUrl", dc("avatarUrl"), 2048],
            ] as const
          ).map(([field, label, maxLength]) => (
            <label key={field} className="text-sm">
              {label}
              <input
                className={inputCls + " mt-1"}
                maxLength={maxLength}
                disabled={!role.isAdmin && (field === "jobTitle" || field === "department")}
                value={profileForm[field]}
                onChange={(e) => {
                  setProfileForm((form) => ({ ...form, [field]: e.target.value }));
                  if (field === "avatarUrl") setAvatarPreview(e.target.value);
                }}
              />
            </label>
          ))}
          <label className="text-sm sm:col-span-2">
            {dc("bio")}
            <textarea
              className={inputCls + " mt-1 min-h-24"}
              maxLength={1000}
              value={profileForm.bio}
              onChange={(e) => setProfileForm((form) => ({ ...form, bio: e.target.value }))}
            />
          </label>
          <div className="flex gap-2 sm:col-span-2">
            <Button type="submit" disabled={busy}>
              {dc("saveProfile")}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => setEditingProfile(null)}
            >
              {dc("cancel")}
            </Button>
          </div>
        </form>
      )}
      {role.isAdmin && (
        <section className="mt-8">
          <h2 className="text-lg font-semibold">{dc("guests")}</h2>
          {data && guests.length === 0 ? (
            <p className="mt-3 rounded-md border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
              {dc(statusFilter === "all" ? "noGuests" : "noAccountsForStatus")}
            </p>
          ) : (
            <div className="mt-3 overflow-x-auto rounded-lg border border-border bg-card">
              <table className="w-full min-w-[760px] text-sm">
                <thead>
                  <tr className="border-b border-border text-start text-xs text-muted-foreground">
                    <th scope="col" className="p-4 font-medium">
                      {dc("fullName")}
                    </th>
                    <th scope="col" className="p-4 font-medium">
                      {dc("phone")} · {dc("country")}
                    </th>
                    <th scope="col" className="p-4 font-medium">
                      {dc("history")}
                    </th>
                    <th scope="col" className="p-4 font-medium">
                      {dc("accountStatus")}
                    </th>
                    <th scope="col" className="p-4 text-end font-medium">
                      {dc("actions")}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {guests.map((p) => (
                    <tr key={p.id} className="border-t border-border first:border-0">
                      <td className="p-4">
                        <span className="font-medium">{p.full_name || "—"}</span>
                        <span className="block text-xs text-muted-foreground">{p.email}</span>
                      </td>
                      <td className="p-4 text-muted-foreground">
                        {p.phone || "—"} · {p.country || "—"}
                      </td>
                      <td className="p-4 tabular-nums">{bookingsByEmail.get(p.email) ?? 0}</td>
                      <td className="p-4">{statusBadge(p.accountStatus)}</td>
                      <td className="p-4 text-end">
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={busy || !p.email || p.accountStatus === "disabled"}
                          onClick={() => void createInvitation(p.email, "staff")}
                        >
                          {dc("staff")}
                        </Button>{" "}
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className={
                            p.accountStatus === "disabled" ? undefined : "text-destructive"
                          }
                          disabled={busy}
                          onClick={() => {
                            setPendingStatusChange({
                              userId: p.id,
                              email: p.email,
                              disabled: p.accountStatus !== "disabled",
                            });
                            setReauthPassword("");
                            setGoogleGrant(null);
                          }}
                        >
                          {p.accountStatus === "disabled" ? <UserCheck /> : <UserX />}
                          {dc(p.accountStatus === "disabled" ? "enableAccount" : "disableAccount")}
                        </Button>{" "}
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="text-destructive"
                          onClick={() => {
                            setPendingDelete({
                              userId: p.id,
                              label: p.email,
                              identifiers: deleteConfirmationIdentifiers(null, p.email),
                            });
                            setDeleteConfirm("");
                            setGoogleGrant(null);
                            setReauthPassword("");
                          }}
                        >
                          {dc("deleteUser")}
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
      {confirmResendAll && (
        <ConfirmDialog
          message={dc("resendAllInvitesConfirm")}
          busy={busy}
          onCancel={() => setConfirmResendAll(false)}
          onConfirm={() => void resendAllPendingInvitations()}
        />
      )}
      {pendingInviteRevoke && (
        <ConfirmDialog
          message={`${dc("revoke")} — ${pendingInviteRevoke.email}`}
          busy={busy}
          onCancel={() => setPendingInviteRevoke(null)}
          onConfirm={() =>
            void run(async () => {
              await apiRevokeInvitation(pendingInviteRevoke.id);
              return { error: null };
            }, "revoke-invitation").then((ok) => {
              if (ok) setPendingInviteRevoke(null);
            })
          }
        />
      )}
    </div>
  );
}
