import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useMemo, useState, type FormEvent } from "react";
import { toast } from "sonner";
import {
  UserPlus,
  Trash2,
  Send,
  Pencil,
  Upload,
  UserX,
  UserCheck,
  Users,
  Mail,
  Clock3,
  KeyRound,
  Search,
  SlidersHorizontal,
  BadgeCheck,
  CalendarDays,
  TriangleAlert,
} from "lucide-react";
import { brandImageMetadata } from "@/lib/social-metadata";
import { useDashboardCopy } from "@/lib/dashboard-copy";
import { useStaffRole } from "@/lib/backend/roles";
import { useBooking } from "@/lib/booking/db";
import { useI18n } from "@/lib/i18n";
import { formatNumber } from "@/lib/locales";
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
  apiRevokeUserSessions,
  apiUploadStorageObject,
  type ApiAccountStatus,
  type ApiTeamProfile,
  type ApiTeamProfileInput,
  type ReauthAction,
} from "@/lib/api/contracts";
import { AdminExportButtons } from "@/components/admin/AdminExportButtons";
import { TrashUsersSection } from "@/components/admin/UserTrashSection";
import { SubTabs, useSubTab } from "@/components/admin/SubTabs";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { apiListTrashUsers } from "@/lib/api/user-management";
import { SiwaPasswordBanner } from "@/components/admin/SiwaPasswordBanner";
import { inExportRange } from "@/lib/admin-export";
import { apiJson } from "@/lib/api/client";
import { deleteConfirmationIdentifiers, matchesDeleteConfirmation } from "@/lib/reauth-methods";
import { teamUsernameIssue } from "@/lib/team-user-create";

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

// ---------- Users search / sort (Instinct 69) ----------

export type UsersSortField = "name" | "email" | "status" | "role" | "created";
export type UsersSortDirection = "asc" | "desc";

/** The fields search and sort read, shared by team, guests and invites. */
export interface UsersSearchSortRecord {
  name?: string | null;
  fullName?: string | null;
  email?: string | null;
  username?: string | null;
  phone?: string | null;
  jobTitle?: string | null;
  department?: string | null;
  accountStatus?: string | null;
  roles?: readonly string[] | null;
  role?: string | null;
  createdAt?: string | null;
  created_at?: string | null;
}

/**
 * Case and accent insensitive search text. Arabic vowel marks and
 * tatweel are dropped so a plain typed name still matches a decorated
 * stored one.
 */
export function normalizeUsersSearchText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[\u064b-\u065f\u0670\u0640]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Every whitespace separated token must match some searchable field
 * (name, email, username, phone, job title, department). Phone tokens
 * also match on digits only, so spacing and a leading + do not matter.
 */
export function userMatchesSearch(record: UsersSearchSortRecord, query: string): boolean {
  const normalizedQuery = normalizeUsersSearchText(query);
  if (!normalizedQuery) return true;
  const fields = [
    record.fullName,
    record.name,
    record.email,
    record.username,
    record.phone,
    record.jobTitle,
    record.department,
  ]
    .filter((field): field is string => Boolean(field))
    .map(normalizeUsersSearchText);
  const phoneDigits = (record.phone ?? "").replace(/\D/g, "");
  return normalizedQuery.split(" ").every((token) => {
    if (fields.some((field) => field.includes(token))) return true;
    const tokenDigits = token.replace(/\D/g, "");
    return tokenDigits.length >= 3 && phoneDigits.includes(tokenDigits);
  });
}

const STATUS_SORT_RANK: Record<string, number> = {
  active: 0,
  must_change_password: 1,
  unverified: 2,
  disabled: 3,
};
const ROLE_SORT_RANK: Record<string, number> = { admin: 0, staff: 1, viewer: 2, guest: 3 };

function usersSortName(record: UsersSearchSortRecord): string {
  return (record.fullName || record.name || record.username || record.email || "").trim();
}

/**
 * Comparator for the users sort control. Records missing the sorted
 * value (for example a pending invite sorted by status, or a profile
 * with no created date) always land last, in both directions. Ties
 * fall back to name, then email, so the order is deterministic.
 */
export function compareUsersForSort(
  a: UsersSearchSortRecord,
  b: UsersSearchSortRecord,
  field: UsersSortField,
  direction: UsersSortDirection,
  locale: string,
): number {
  const sign = direction === "desc" ? -1 : 1;
  const text = (x: string, y: string) =>
    x.localeCompare(y, locale, { sensitivity: "base", numeric: true });
  let primary = 0;
  if (field === "name" || field === "email") {
    const aValue = field === "name" ? usersSortName(a) : (a.email || a.username || "").trim();
    const bValue = field === "name" ? usersSortName(b) : (b.email || b.username || "").trim();
    if (!aValue && !bValue) primary = 0;
    else if (!aValue) return 1;
    else if (!bValue) return -1;
    else primary = text(aValue, bValue);
  } else if (field === "status" || field === "role") {
    const rank = (record: UsersSearchSortRecord): number | null => {
      if (field === "status") {
        return record.accountStatus != null && record.accountStatus in STATUS_SORT_RANK
          ? STATUS_SORT_RANK[record.accountStatus]!
          : null;
      }
      const roles = record.roles?.length ? record.roles : record.role ? [record.role] : [];
      if (!roles.length) return null;
      return Math.min(...roles.map((role) => ROLE_SORT_RANK[role] ?? ROLE_SORT_RANK["guest"]!));
    };
    const aRank = rank(a);
    const bRank = rank(b);
    if (aRank === null && bRank === null) primary = 0;
    else if (aRank === null) return 1;
    else if (bRank === null) return -1;
    else primary = aRank - bRank;
  } else {
    const time = (record: UsersSearchSortRecord): number | null => {
      const raw = record.createdAt || record.created_at;
      const parsed = raw ? Date.parse(raw) : Number.NaN;
      return Number.isNaN(parsed) ? null : parsed;
    };
    const aTime = time(a);
    const bTime = time(b);
    if (aTime === null && bTime === null) primary = 0;
    else if (aTime === null) return 1;
    else if (bTime === null) return -1;
    else primary = aTime - bTime;
  }
  if (primary !== 0) return primary * sign;
  return text(usersSortName(a), usersSortName(b)) || text(a.email ?? "", b.email ?? "");
}

/**
 * Whether the edit-profile form holds an actual change against the
 * snapshot taken when it opened (Instinct 90). Whitespace-only edits
 * do not count; an uploaded or replaced avatar changes avatarUrl, so
 * it counts like every other field.
 */
export function profileFormIsDirty(
  initial: ApiTeamProfileInput,
  current: ApiTeamProfileInput,
): boolean {
  return (Object.keys(initial) as Array<keyof ApiTeamProfileInput>).some(
    (field) => initial[field].trim() !== current[field].trim(),
  );
}

// ---------- Email change (Instinct 68) ----------
//
// Backend contract (Instinct 68): POST /api/admin/users/:id/email-change
// { email } with x-reauth-grant bound to change_email + subjectId.
// Admins mint with purpose "admin"; staff changing their own email
// mint with purpose "sensitive". Response { ok, status, email, expiresAt }.

export interface EmailChangeResult {
  pendingEmail: string;
  expiresAt: string;
}

function isRecordValue(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * A reauth grant for change_email. The binding is enforced by the
 * server when the grant is spent; here a response that names a
 * different action or subject is refused instead of being spent.
 */
export function parseChangeEmailGrant(value: unknown, subjectId: string): string {
  if (!isRecordValue(value) || typeof value["grant"] !== "string" || !value["grant"]) {
    throw new Error("invalid_response");
  }
  const action = value["action"];
  const subject = value["subjectId"];
  if ((action != null && action !== "change_email") || (subject != null && subject !== subjectId)) {
    throw new Error("invalid_response");
  }
  return value["grant"];
}

export async function apiMintChangeEmailGrant(
  password: string,
  subjectId: string,
  purpose: "admin" | "sensitive" = "admin",
): Promise<string> {
  const value = await apiJson<unknown>("/reauth", {
    json: { password, purpose, action: "change_email", subjectId },
  });
  return parseChangeEmailGrant(value, subjectId);
}

export async function apiRequestEmailChange(
  userId: string,
  email: string,
  grant: string,
): Promise<EmailChangeResult> {
  const value = await apiJson<unknown>(`/admin/users/${encodeURIComponent(userId)}/email-change`, {
    method: "POST",
    json: { email },
    headers: { "x-reauth-grant": grant },
  });
  if (
    !isRecordValue(value) ||
    value["ok"] !== true ||
    typeof value["email"] !== "string" ||
    !value["email"] ||
    typeof value["expiresAt"] !== "string" ||
    !value["expiresAt"]
  ) {
    throw new Error("invalid_response");
  }
  return { pendingEmail: value["email"], expiresAt: value["expiresAt"] };
}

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
    <label className="users-field">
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
  const [pendingRevoke, setPendingRevoke] = useState<{
    userId: string;
    role: Role;
    targetIsAdmin: boolean;
  } | null>(null);
  const [pendingDelete, setPendingDelete] = useState<{
    userId: string;
    label: string;
    identifiers: string[];
    targetIsAdmin: boolean;
  } | null>(null);
  const [pendingStatusChange, setPendingStatusChange] = useState<{
    userId: string;
    email: string;
    disabled: boolean;
    targetIsAdmin: boolean;
  } | null>(null);
  const [statusFilter, setStatusFilter] = useState<"all" | ApiAccountStatus>("all");
  const [userSearch, setUserSearch] = useState("");
  const [userSortField, setUserSortField] = useState<UsersSortField>("name");
  const [userSortDirection, setUserSortDirection] = useState<UsersSortDirection>("asc");
  const [deleteConfirm, setDeleteConfirm] = useState("");
  const [reauthPassword, setReauthPassword] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [inviteReauthPassword, setInviteReauthPassword] = useState("");
  const [pendingResendInvite, setPendingResendInvite] = useState<{
    id: string;
    email: string;
  } | null>(null);
  const [pendingRevokeSessions, setPendingRevokeSessions] = useState<{
    userId: string;
    label: string;
  } | null>(null);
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
  // Snapshot of the profile form as opened (or as last saved): Save
  // stays disabled until the form actually differs from it.
  const [initialProfileForm, setInitialProfileForm] = useState<ApiTeamProfileInput>({
    fullName: "",
    phone: "",
    country: "",
    avatarUrl: "",
    jobTitle: "",
    department: "",
    bio: "",
  });
  const [newEmail, setNewEmail] = useState("");
  const [emailChangePassword, setEmailChangePassword] = useState("");
  const [emailChangeResult, setEmailChangeResult] = useState<EmailChangeResult | null>(null);
  const [createMode, setCreateMode] = useState<"username" | "email">("username");
  const [createName, setCreateName] = useState("");
  const [createIdentifier, setCreateIdentifier] = useState("");
  const [createRole, setCreateRole] = useState<Role>("staff");
  const [createPassword, setCreatePassword] = useState("");
  const [createMustChange, setCreateMustChange] = useState(true);
  const [createJobTitle, setCreateJobTitle] = useState("");
  const [createDepartment, setCreateDepartment] = useState("");
  const [createReauthPassword, setCreateReauthPassword] = useState("");
  const [pendingReset, setPendingReset] = useState<{
    userId: string;
    identifier: string;
    targetIsAdmin: boolean;
  } | null>(null);
  const [resetPassword, setResetPassword] = useState("");
  const [resetMustChange, setResetMustChange] = useState(true);
  const [createdUser, setCreatedUser] = useState<{
    id: string;
    name: string;
    identifier: string;
  } | null>(null);
  const [usersTab, setUsersTab] = useSubTab<"team" | "invites" | "add" | "guests" | "trash">(
    "team",
  );
  // Same query key TrashUsersSection uses, so the trash tab badge
  // shares its cache instead of fetching twice.
  const trashCountQuery = useQuery({
    queryKey: ["admin-users", "trash"],
    enabled: role.isAdmin,
    queryFn: apiListTrashUsers,
  });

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
          username: u.username,
          full_name: u.fullName || u.name,
          name: u.name,
          phone: u.phone,
          country: u.country,
          jobTitle: u.jobTitle,
          department: u.department,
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

  /**
   * Open the profile editor on a fresh snapshot, so Save starts
   * disabled.
   */
  const applyProfileEditor = (profile: ApiTeamProfile, draftForm?: ApiTeamProfileInput) => {
    const snapshot: ApiTeamProfileInput = {
      fullName: profile.fullName || profile.name,
      phone: profile.phone,
      country: profile.country,
      avatarUrl: profile.avatarUrl,
      jobTitle: profile.jobTitle,
      department: profile.department,
      bio: profile.bio,
    };
    setEditingProfile(profile);
    setInitialProfileForm(snapshot);
    setProfileForm(draftForm ?? snapshot);
    setAvatarPreview(
      draftForm && draftForm.avatarUrl !== snapshot.avatarUrl
        ? draftForm.avatarUrl
        : profile.avatarDisplayUrl,
    );
    setNewEmail("");
    setEmailChangePassword("");
    setEmailChangeResult(null);
    setErrors((prev) => clearFieldErrors(prev, ["newEmail", "emailChangePassword"]));
  };

  const bookingsByEmail = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of booking.reservations) m.set(r.guest.email, (m.get(r.guest.email) ?? 0) + 1);
    return m;
  }, [booking.reservations]);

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
  const createInvitation = async (
    inviteEmail: string,
    inviteRole: Role,
    confirmPassword = "",
  ): Promise<boolean> => {
    if (busyRef.current) return false;
    busyRef.current = true;
    setBusy(true);
    setInviteLink("");
    setInviteDelivery(null);
    try {
      // Inviting an admin creates a privileged account, so it spends
      // a fresh create_user grant minted with the admin's own Siwa
      // password. Staff/viewer invitations need only the session.
      const grant =
        inviteRole === "admin"
          ? await apiReauth(confirmPassword, "admin", undefined, { action: "create_user" })
          : undefined;
      const created = await apiCreateInvitation(inviteEmail, inviteRole, grant);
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
      setErrors((prev) => clearFieldErrors(prev, ["inviteEmail", "invitePassword"]));
      await refresh();
      return true;
    } catch (error) {
      const info = saveErrorInfo(error, lang, { context: "invite", fieldPath: "email" });
      const fieldMessage = info.fieldErrors["email"];
      if (inviteRole === "admin" && (info.code.includes("reauth") || info.status === 403)) {
        setErrors((prev) => ({ ...prev, invitePassword: info.message }));
        document.getElementById("invite-reauth-password")?.focus();
      } else if (fieldMessage) {
        // One message, under the invite field only: no toast copy and
        // no leak into the create-user identifier field.
        setErrors((prev) => ({ ...prev, inviteEmail: fieldMessage }));
      } else {
        showSaveErrorToast(error, lang, { context: "invite", fieldPath: "email" });
      }
      return false;
    } finally {
      setInviteReauthPassword("");
      busyRef.current = false;
      setBusy(false);
    }
  };
  const resendOneInvitation = async (id: string, inviteRole?: Role, confirmPassword = "") => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setInviteLink("");
    setInviteDelivery(null);
    setManualInviteLinks([]);
    try {
      // Re-issuing an admin invitation spends the same create_user
      // grant as creating one; other roles need only the session.
      const grant =
        inviteRole === "admin"
          ? await apiReauth(confirmPassword, "admin", undefined, { action: "create_user" })
          : undefined;
      const resent = await apiResendInvitation(id, grant);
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
      setPendingResendInvite(null);
      await refresh();
    } catch (error) {
      const info = showSaveErrorToast(error, lang, { context: "invite" });
      if (inviteRole === "admin" && (info.code.includes("reauth") || info.status === 403)) {
        setErrors((prev) => ({ ...prev, resendPassword: info.message }));
      }
    } finally {
      setReauthPassword("");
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
        `${dc("invitesResent")}: ${result.resent} (${result.sent} sent, ${result.manual} manual)${result.skippedAdmin ? ` · ${dc("invitesSkippedAdmin").replace("{count}", formatNumber(lang, result.skippedAdmin))}` : ""}${result.origin ? ` · ${result.origin}` : ""}`,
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
    if (parsed.data.role === "admin" && !inviteReauthPassword) {
      setErrors((prev) => ({
        ...prev,
        invitePassword: clientSaveError(lang, "reauth_required", "password").fieldErrors[
          "password"
        ]!,
      }));
      document.getElementById("invite-reauth-password")?.focus();
      return;
    }
    setErrors((prev) => clearFieldErrors(prev, ["inviteEmail", "invitePassword"]));
    if (await createInvitation(parsed.data.email, parsed.data.role, inviteReauthPassword)) {
      setEmail("");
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
    // Every direct creation, any role, spends a fresh create_user
    // grant minted with the admin's own Siwa password.
    if (!createReauthPassword) {
      setErrors((prev) => ({ ...prev, create: dc("passwordConfirm") }));
      document.getElementById("create-reauth-password")?.focus();
      return;
    }
    busyRef.current = true;
    setBusy(true);
    try {
      const grant = await apiReauth(createReauthPassword, "admin", undefined, {
        action: "create_user",
      });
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
      setErrors((prev) =>
        clearFieldErrors(prev, ["create", "createIdentifier", "password", "email", "username"]),
      );
      // A leftover search, status filter or sort must not hide the
      // new user or move it away from the highlighted first card.
      setUserSearch("");
      setStatusFilter("all");
      setUserSortField("name");
      setUserSortDirection("asc");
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
      setUsersTab("team");
      requestAnimationFrame(() => {
        document
          .getElementById(`team-profile-${created.id}`)
          ?.scrollIntoView({ behavior: "smooth", block: "center" });
      });
    } catch (error) {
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
      } else if (info.code.includes("reauth") || info.status === 401 || info.status === 403) {
        setErrors((prev) => ({ ...prev, create: info.message }));
        document.getElementById("create-reauth-password")?.focus();
      } else {
        showSaveErrorToast(error, lang, { context: "users" });
      }
    } finally {
      setCreateReauthPassword("");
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
    if (!reauthPassword) return;
    busyRef.current = true;
    setBusy(true);
    try {
      const grant = await apiReauth(reauthPassword, "admin", undefined, {
        action: "reset_password",
        subjectId: pendingReset.userId,
      });
      await apiResetTeamPassword(pendingReset.userId, resetPassword, resetMustChange, grant);
      setPendingReset(null);
      setResetPassword("");
      setErrors((prev) => clearFieldErrors(prev, ["resetPassword", "password"]));
      toast.success(dc("passwordResetDone"));
      await refresh();
    } catch (error) {
      const info = saveErrorInfo(error, lang, { context: "users" });
      const resetMessage = info.fieldErrors["password"];
      if (info.code.includes("reauth") || info.status === 401 || info.status === 403) {
        setErrors((prev) => ({ ...prev, password: info.message }));
      } else if (resetMessage) {
        setErrors((prev) => ({ ...prev, resetPassword: resetMessage }));
      } else {
        showSaveErrorToast(error, lang, { context: "users" });
      }
    } finally {
      setReauthPassword("");
      busyRef.current = false;
      setBusy(false);
    }
  };

  const openProfileEditor = (profile: ApiTeamProfile) => {
    applyProfileEditor(profile);
  };

  const profileDirty = profileFormIsDirty(initialProfileForm, profileForm);

  const saveProfile = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingProfile || busyRef.current || !profileDirty) return;
    busyRef.current = true;
    setBusy(true);
    try {
      await apiUpdateTeamProfile(editingProfile.id, profileForm);
      // The saved values become the new snapshot, so the form is
      // clean again before it closes.
      setInitialProfileForm(profileForm);
      setEditingProfile(null);
      setNewEmail("");
      setEmailChangePassword("");
      setEmailChangeResult(null);
      toast.success(dc("profileSaved"));
      await refresh();
    } catch (error) {
      showSaveErrorToast(error, lang, { context: "users" });
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const newEmailNormalized = newEmail.trim().toLowerCase();
  const newEmailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newEmailNormalized);
  const newEmailSameAsCurrent =
    Boolean(editingProfile?.email) &&
    newEmailNormalized === editingProfile!.email.trim().toLowerCase();

  const requestEmailChange = async () => {
    if (!editingProfile || busyRef.current) return;
    if (!newEmailValid) {
      setErrors((prev) => ({ ...prev, newEmail: dc("emailChangeInvalid") }));
      document.getElementById("profile-new-email")?.focus();
      return;
    }
    if (newEmailSameAsCurrent) {
      setErrors((prev) => ({ ...prev, newEmail: dc("emailChangeSame") }));
      document.getElementById("profile-new-email")?.focus();
      return;
    }
    if (!emailChangePassword) {
      setErrors((prev) => ({
        ...prev,
        emailChangePassword: clientSaveError(lang, "reauth_required", "password").fieldErrors[
          "password"
        ]!,
      }));
      document.getElementById("profile-email-reauth-password")?.focus();
      return;
    }
    busyRef.current = true;
    setBusy(true);
    try {
      const grant = await apiMintChangeEmailGrant(
        emailChangePassword,
        editingProfile.id,
        role.isAdmin ? "admin" : "sensitive",
      );
      const result = await apiRequestEmailChange(editingProfile.id, newEmailNormalized, grant);
      setEmailChangeResult(result);
      setNewEmail("");
      setErrors((prev) => clearFieldErrors(prev, ["newEmail", "emailChangePassword"]));
      toast.success(dc("emailChangeSent"));
      await refresh();
    } catch (error) {
      const info = saveErrorInfo(error, lang, { context: "users" });
      const emailMessage = info.fieldErrors["email"];
      if (info.code.includes("reauth") || info.status === 401 || info.status === 403) {
        setErrors((prev) => ({ ...prev, emailChangePassword: info.message }));
      } else if (emailMessage) {
        setErrors((prev) => ({ ...prev, newEmail: emailMessage }));
        document.getElementById("profile-new-email")?.focus();
      } else {
        showSaveErrorToast(error, lang, { context: "users" });
      }
    } finally {
      setEmailChangePassword("");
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
    // Every move to Trash spends a fresh grant bound to the target:
    // delete_admin_user for another admin, delete_user otherwise.
    const deleteAction = pendingDelete.targetIsAdmin ? "delete_admin_user" : "delete_user";
    if (!reauthPassword) {
      setErrors((prev) => ({
        ...prev,
        password: clientSaveError(lang, "reauth_required", "password").fieldErrors["password"]!,
      }));
      return;
    }
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      const grant = await apiReauth(reauthPassword, "admin", undefined, {
        action: deleteAction,
        subjectId: pendingDelete.userId,
      });
      await apiDeleteUser(pendingDelete.userId, grant);
      setPendingDelete(null);
      setDeleteConfirm("");
      toast.success(dc("userMovedToTrash"));
      await refresh();
    } catch (error) {
      const info = showSaveErrorToast(error, lang, { context: "delete-user" });
      setErrors((prev) => ({
        ...prev,
        ...info.fieldErrors,
        ...(info.code.includes("reauth") || info.status === 401 || info.status === 403
          ? { password: info.message }
          : {}),
      }));
    } finally {
      setReauthPassword("");
      busyRef.current = false;
      setBusy(false);
    }
  };

  const confirmStatusChange = async (e: FormEvent) => {
    e.preventDefault();
    if (!pendingStatusChange || busyRef.current) return;
    const statusAction = pendingStatusChange.disabled ? "disable_user" : "enable_user";
    if (!reauthPassword) {
      setErrors((prev) => ({
        ...prev,
        password: clientSaveError(lang, "reauth_required", "password").fieldErrors["password"]!,
      }));
      return;
    }
    busyRef.current = true;
    setBusy(true);
    try {
      const grant = await apiReauth(reauthPassword, "admin", undefined, {
        action: statusAction,
        subjectId: pendingStatusChange.userId,
      });
      if (pendingStatusChange.disabled) {
        await apiDisableUser(pendingStatusChange.userId, grant);
      } else {
        await apiEnableUser(pendingStatusChange.userId, grant);
      }
      toast.success(
        dc(pendingStatusChange.disabled ? "accountDisabledDone" : "accountEnabledDone"),
      );
      setPendingStatusChange(null);
      await refresh();
    } catch (error) {
      const info = showSaveErrorToast(error, lang, { context: "users" });
      setErrors((prev) => ({
        ...prev,
        ...info.fieldErrors,
        ...(info.code.includes("reauth") || info.status === 401 || info.status === 403
          ? { password: info.message }
          : {}),
      }));
    } finally {
      setReauthPassword("");
      busyRef.current = false;
      setBusy(false);
    }
  };

  const confirmRevokeSessions = async (e: FormEvent) => {
    e.preventDefault();
    if (!pendingRevokeSessions || busyRef.current || !reauthPassword) return;
    busyRef.current = true;
    setBusy(true);
    try {
      const grant = await apiReauth(reauthPassword, "admin", undefined, {
        action: "revoke_sessions",
        subjectId: pendingRevokeSessions.userId,
      });
      await apiRevokeUserSessions(pendingRevokeSessions.userId, grant);
      setPendingRevokeSessions(null);
      toast.success(dc("revokeSessionsDone"));
      await refresh();
    } catch (error) {
      const info = showSaveErrorToast(error, lang, { context: "users" });
      if (info.code.includes("reauth") || info.status === 401 || info.status === 403) {
        setErrors((prev) => ({ ...prev, password: info.message }));
      }
    } finally {
      setReauthPassword("");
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
      className={`users-status-pill ${
        status === "disabled" ? "is-disabled" : status === "active" ? "is-active" : "is-pending"
      }`}
    >
      {statusLabel(status)}
    </span>
  );

  const roleDescription = (id: string, selected: Role) => (
    <span
      id={id}
      className="mt-2 block rounded-xl border border-copper/45 bg-copper/10 px-2.5 py-2 text-xs font-bold leading-relaxed text-foreground"
    >
      <strong>{dc(selected)}:</strong> {dc(`${selected}Permissions`)}
    </span>
  );

  const data = q.data;
  const teamAll = data?.teamProfiles ?? [];
  const guestsAll = data
    ? data.profiles.filter((p) => !data.roles.some((r) => r.user_id === p.id))
    : [];
  const pendingAll = data ? data.invites.filter((i) => !i.accepted_at) : [];
  // Search, status filter and sort apply together to every list.
  // Guests carry no team role and pending invites only an email, role
  // and created date, so those fields simply do not match or rank
  // last instead of hiding the controls.
  const searchQuery = userSearch.trim();
  const sortUsers = <T extends UsersSearchSortRecord>(rows: T[]): T[] =>
    [...rows].sort((a, b) => compareUsersForSort(a, b, userSortField, userSortDirection, lang));
  const teamSorted = sortUsers(
    teamAll.filter(
      (profile) =>
        (statusFilter === "all" || profile.accountStatus === statusFilter) &&
        userMatchesSearch(profile, searchQuery),
    ),
  );
  // In the default view a just-created user stays the highlighted
  // first card; any search, status filter or sort change the admin
  // makes afterwards applies purely.
  const team =
    createdUser &&
    !searchQuery &&
    statusFilter === "all" &&
    userSortField === "name" &&
    userSortDirection === "asc"
      ? [...teamSorted].sort((a, b) =>
          a.id === createdUser?.id ? -1 : b.id === createdUser?.id ? 1 : 0,
        )
      : teamSorted;
  const guests = sortUsers(
    guestsAll
      .filter(
        (p) =>
          (statusFilter === "all" || p.accountStatus === statusFilter) &&
          userMatchesSearch({ ...p, fullName: p.full_name }, searchQuery),
      )
      .map((p) => ({ ...p, fullName: p.full_name })),
  );
  // Pending invitations are not accounts yet, so they only list under
  // the unfiltered status view; search and sort still apply there.
  const pending =
    statusFilter === "all"
      ? sortUsers(pendingAll.filter((i) => userMatchesSearch(i, searchQuery)))
      : [];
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
    <div data-deep-premium="users" className="premium-page users-premium-page">
      <div className="premium-hero flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 items-start gap-3.5">
          <span className="users-section-icon size-12 rounded-2xl" aria-hidden>
            <Users size={22} />
          </span>
          <div className="min-w-0">
            <span className="premium-eyebrow">{dc("workspace")}</span>
            <h1 className="mt-2.5 font-display text-3xl font-extrabold tracking-tight sm:text-4xl">
              {dc(role.isAdmin ? "users" : "teamProfiles")}
            </h1>
            <p className="mt-1.5 max-w-2xl text-sm font-semibold leading-6 text-muted-foreground">
              {dc("teamProfilesHint")}
            </p>
          </div>
        </div>
        <AdminExportButtons
          section="users"
          title={dc(role.isAdmin ? "users" : "teamProfiles")}
          filename="siwa-palace-users"
          sheets={(range) => [
            {
              name: dc("teamProfiles"),
              columns:
                lang === "ar"
                  ? [
                      "الاسم",
                      "الإيميل",
                      "اسم المستخدم",
                      "الأدوار",
                      "الحالة",
                      "الموبايل",
                      "الدولة",
                      "المسمى",
                      "القسم",
                      "تاريخ الإنشاء",
                    ]
                  : [
                      "Name",
                      "Email",
                      "Username",
                      "Roles",
                      "Status",
                      "Phone",
                      "Country",
                      "Job title",
                      "Department",
                      "Created",
                    ],
              rows: team
                .filter((u) => inExportRange(u.createdAt, range))
                .map((u) => [
                  u.fullName || u.name,
                  u.email,
                  u.username ?? "",
                  u.roles.join(", "),
                  u.accountStatus,
                  u.phone,
                  u.country,
                  u.jobTitle,
                  u.department,
                  u.createdAt,
                ]),
            },
            ...(role.isAdmin
              ? [
                  {
                    name: lang === "ar" ? "الضيوف" : "Guests",
                    columns:
                      lang === "ar"
                        ? ["الاسم", "الإيميل", "الموبايل", "الدولة", "الحالة", "تاريخ الإنشاء"]
                        : ["Name", "Email", "Phone", "Country", "Status", "Created"],
                    rows: guests
                      .filter((u) => inExportRange(u.created_at, range))
                      .map((u) => [
                        u.full_name || u.name,
                        u.email,
                        u.phone,
                        u.country,
                        u.accountStatus,
                        u.created_at,
                      ]),
                  },
                  {
                    name: lang === "ar" ? "الدعوات المعلقة" : "Pending invitations",
                    columns:
                      lang === "ar"
                        ? ["الإيميل", "الدور", "تاريخ الإنشاء"]
                        : ["Email", "Role", "Created"],
                    rows: pending
                      .filter((i) => inExportRange(i.created_at, range))
                      .map((i) => [i.email, i.role, i.created_at]),
                  },
                ]
              : []),
          ]}
        />
      </div>
      <section className="premium-kpis" aria-label={dc("teamProfiles")}>
        {[
          [dc("teamProfiles"), teamAll.length, dc("accountStatusActive")],
          [dc("guests"), guestsAll.length, dc("usersResultsLabel")],
          [dc("pendingInvites"), pendingAll.length, dc("inviteHint")],
          [
            dc("accountStatusActive"),
            teamAll.filter((profile) => profile.accountStatus === "active").length +
              guestsAll.filter((profile) => profile.accountStatus === "active").length,
            dc("accountStatus"),
          ],
        ].map(([label, value, hint]) => (
          <article key={String(label)} className="premium-kpi">
            <p className="premium-kpi-label">{label}</p>
            <p className="premium-kpi-value">{formatNumber(lang, Number(value))}</p>
            <p className="premium-kpi-hint line-clamp-2">{hint}</p>
          </article>
        ))}
      </section>
      {role.isAdmin && <SiwaPasswordBanner />}
      {role.isAdmin && (
        <SubTabs
          value={usersTab}
          onChange={setUsersTab}
          tabs={[
            { id: "team", label: dc("teamProfiles"), count: teamAll.length },
            { id: "invites", label: dc("pendingInvites"), count: pendingAll.length },
            { id: "add", label: dc("createTeamUser") },
            { id: "guests", label: dc("guests"), count: guestsAll.length },
            { id: "trash", label: dc("trashTitle"), count: trashCountQuery.data?.length ?? 0 },
          ]}
        />
      )}
      {role.isAdmin && usersTab === "add" && (
        <form
          onSubmit={createTeamUser}
          className="premium-panel grid gap-3.5 p-4 sm:grid-cols-2 sm:p-5"
        >
          <div className="users-section-head sm:col-span-2">
            <span className="users-section-icon" aria-hidden>
              <UserPlus size={19} />
            </span>
            <div className="min-w-0">
              <h2 className="users-section-title">{dc("createTeamUser")}</h2>
              <p className="users-section-subtitle">{dc("createTeamUserHint")}</p>
            </div>
          </div>
          <div className="users-segmented sm:col-span-2" role="group">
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
                className="h-auto whitespace-normal px-3 py-2 text-sm"
              >
                {dc(mode === "username" ? "usernameLogin" : "emailLogin")}
              </Button>
            ))}
          </div>
          <label className="users-field">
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
          <label className="users-field">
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
          <label className="users-field">
            {dc("role")}
            <select
              value={createRole}
              onChange={(e) => setCreateRole(e.target.value as Role)}
              aria-describedby="create-role-description"
              className={inputCls + " mt-1"}
            >
              <option value="viewer">{dc("viewer")}</option>
              <option value="staff">{dc("staff")}</option>
              <option value="admin">{dc("admin")}</option>
            </select>
            {roleDescription("create-role-description", createRole)}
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
          <label className="users-field">
            {dc("jobTitle")}
            <input
              maxLength={120}
              value={createJobTitle}
              onChange={(e) => setCreateJobTitle(e.target.value)}
              className={inputCls + " mt-1"}
            />
          </label>
          <label className="users-field">
            {dc("department")}
            <input
              maxLength={120}
              value={createDepartment}
              onChange={(e) => setCreateDepartment(e.target.value)}
              className={inputCls + " mt-1"}
            />
          </label>
          <label className="premium-switch-row sm:col-span-2">
            <input
              type="checkbox"
              checked={createMustChange}
              onChange={(e) => setCreateMustChange(e.target.checked)}
            />
            {dc("mustChangePassword")}
          </label>
          <label className="users-field">
            {dc("passwordConfirm")}
            <input
              id="create-reauth-password"
              type="password"
              required
              maxLength={128}
              value={createReauthPassword}
              onChange={(e) => {
                setCreateReauthPassword(e.target.value);
                setErrors((prev) => clearFieldErrors(prev, ["create"]));
              }}
              className={inputCls + " mt-1"}
              autoComplete="current-password"
            />
            <span className="mt-1 block text-xs text-muted-foreground">
              {dc("passwordConfirmHint")}
            </span>
          </label>
          <div className="flex flex-wrap items-end gap-2">
            <Button
              type="submit"
              disabled={
                busy ||
                !createName.trim() ||
                !createIdentifierValid ||
                !teamPasswordAcceptable(createPassword, [createIdentifier]) ||
                !createReauthPassword
              }
            >
              <UserPlus /> {dc("createUser")}
            </Button>
          </div>
          {errors["create"] && (
            <p role="alert" className="text-sm text-destructive sm:col-span-2">
              {errors["create"]}
            </p>
          )}
          {createdUser && (
            <p role="status" className="users-alert users-alert-success sm:col-span-2">
              {dc("userCreated")} <strong>{createdUser.name}</strong>{" "}
              <span dir="ltr">({createdUser.identifier})</span>
            </p>
          )}
        </form>
      )}
      {role.isAdmin && usersTab === "invites" && (
        <form
          onSubmit={invite}
          className="premium-panel grid gap-3.5 p-4 sm:grid-cols-[1fr_260px_auto] sm:items-start sm:p-5"
        >
          <div className="users-section-head sm:col-span-3">
            <span className="users-section-icon" aria-hidden>
              <Mail size={19} />
            </span>
            <div className="min-w-0">
              <h2 className="users-section-title">{dc("invite")}</h2>
              <p className="users-section-subtitle">{dc("inviteHint")}</p>
            </div>
            <span className="users-count-pill ms-auto">
              <Clock3 size={13} aria-hidden />
              {formatNumber(lang, pendingAll.length)}
            </span>
          </div>
          <label className="users-field">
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
          <label className="users-field">
            {dc("role")}
            <select
              value={newRole}
              onChange={(e) => {
                setNewRole(e.target.value as Role);
                setInviteReauthPassword("");
                setErrors((prev) => clearFieldErrors(prev, ["invitePassword"]));
              }}
              aria-describedby="invite-role-description"
              className={inputCls + " mt-1"}
            >
              <option value="viewer">{dc("viewer")}</option>
              <option value="staff">{dc("staff")}</option>
              <option value="admin">{dc("admin")}</option>
            </select>
            {roleDescription("invite-role-description", newRole)}
          </label>
          <Button
            type="submit"
            disabled={busy || (newRole === "admin" && !inviteReauthPassword)}
            className="min-h-11 rounded-full px-5 font-extrabold sm:mt-6"
          >
            <UserPlus />
            {dc("invite")}
          </Button>
          {newRole === "admin" && (
            <label className="users-field sm:col-span-3">
              {dc("passwordConfirm")}
              <input
                id="invite-reauth-password"
                type="password"
                required
                maxLength={128}
                value={inviteReauthPassword}
                aria-invalid={errors["invitePassword"] ? true : undefined}
                aria-describedby={
                  errors["invitePassword"] ? "invite-reauth-password-error" : undefined
                }
                onChange={(e) => {
                  setInviteReauthPassword(e.target.value);
                  setErrors((prev) => clearFieldErrors(prev, ["invitePassword"]));
                }}
                className={inputCls + " mt-1"}
                autoComplete="current-password"
              />
              <span className="mt-1 block text-xs text-muted-foreground">
                {dc("passwordConfirmHint")}
              </span>
              <FieldError id="invite-reauth-password-error" message={errors["invitePassword"]} />
            </label>
          )}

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
              <label className="users-field sm:col-span-3">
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
      {pendingResendInvite && (
        <form
          className="users-action-panel flex flex-wrap items-end gap-3"
          autoComplete="off"
          onSubmit={(e) => {
            e.preventDefault();
            void resendOneInvitation(pendingResendInvite.id, "admin", reauthPassword);
          }}
        >
          <p className="users-section-title w-full">
            {dc("resendInvite")}: <span dir="ltr">{pendingResendInvite.email}</span>
          </p>
          <label className="users-field">
            {dc("passwordConfirm")}
            <input
              id="resend-reauth-password"
              type="password"
              required
              autoComplete="current-password"
              maxLength={128}
              value={reauthPassword}
              aria-invalid={errors["resendPassword"] ? true : undefined}
              aria-describedby={errors["resendPassword"] ? "resend-password-error" : undefined}
              onChange={(e) => {
                setReauthPassword(e.target.value);
                setErrors((prev) => clearFieldErrors(prev, ["resendPassword"]));
              }}
              className={inputCls + " mt-1"}
            />
            <FieldError id="resend-password-error" message={errors["resendPassword"]} />
          </label>
          <Button type="submit" disabled={busy || !reauthPassword}>
            <Send /> {dc("resendInvite")}
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => {
              setPendingResendInvite(null);
              setReauthPassword("");
            }}
          >
            {dc("cancel")}
          </Button>
          <p className="w-full text-xs text-muted-foreground">{dc("passwordConfirmHint")}</p>
        </form>
      )}
      {pendingRevoke && (
        <form
          className="users-action-panel flex flex-wrap items-end gap-3"
          autoComplete="off"
          onSubmit={(e) => {
            e.preventDefault();
            if (!reauthPassword) return;
            void run(async () => {
              try {
                const grant = await apiReauth(reauthPassword, "admin", undefined, {
                  action: "revoke_role",
                  subjectId: pendingRevoke.userId,
                });
                await apiRevokeRole(pendingRevoke.userId, pendingRevoke.role, grant);
                return { error: null };
              } finally {
                setReauthPassword("");
              }
            }, "revoke-role").then((ok) => {
              if (ok) setPendingRevoke(null);
            });
          }}
        >
          <label className="users-field">
            {dc("passwordConfirm")}
            <input
              type="password"
              required
              autoComplete="current-password"
              maxLength={128}
              value={reauthPassword}
              aria-invalid={errors["password"] ? true : undefined}
              aria-describedby={errors["password"] ? "reauth-password-error" : undefined}
              onChange={(e) => {
                setReauthPassword(e.target.value);
                setErrors((prev) => clearFieldErrors(prev, ["password"]));
              }}
              className={inputCls + " mt-1"}
            />
            <FieldError id="reauth-password-error" message={errors["password"]} />
          </label>
          <Button type="submit" variant="destructive" disabled={busy || !reauthPassword}>
            {dc("revoke")} {dc(pendingRevoke.role)}
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => {
              setPendingRevoke(null);
              setReauthPassword("");
            }}
          >
            {dc("cancel")}
          </Button>
          <p className="w-full text-xs text-muted-foreground">{dc("passwordConfirmHint")}</p>
        </form>
      )}
      {pendingRevokeSessions && (
        <form
          className="users-action-panel grid gap-3.5"
          autoComplete="off"
          onSubmit={confirmRevokeSessions}
        >
          <p className="users-section-title">
            {dc("revokeSessions")}: <span dir="ltr">{pendingRevokeSessions.label}</span>
          </p>
          <p className="text-sm text-muted-foreground">{dc("revokeSessionsWarning")}</p>
          <label className="users-field">
            {dc("passwordConfirm")}
            <input
              type="password"
              required
              autoComplete="current-password"
              maxLength={128}
              value={reauthPassword}
              aria-invalid={errors["password"] ? true : undefined}
              aria-describedby={errors["password"] ? "revoke-sessions-password-error" : undefined}
              onChange={(e) => {
                setReauthPassword(e.target.value);
                setErrors((prev) => clearFieldErrors(prev, ["password"]));
              }}
              className={inputCls + " mt-1"}
            />
            <FieldError id="revoke-sessions-password-error" message={errors["password"]} />
          </label>
          <p className="text-xs text-muted-foreground">{dc("passwordConfirmHint")}</p>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="destructive" disabled={busy || !reauthPassword}>
              {dc("revokeSessions")}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => {
                setPendingRevokeSessions(null);
                setReauthPassword("");
              }}
            >
              {dc("cancel")}
            </Button>
          </div>
        </form>
      )}
      {pendingDelete && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open && !busy) {
              setPendingDelete(null);
              setDeleteConfirm("");
              setReauthPassword("");
            }
          }}
        >
          <DialogContent
            role="alertdialog"
            className="admin-shell max-h-[calc(100dvh-1rem)] w-[calc(100%-1rem)] max-w-lg overflow-y-auto bg-card bg-none shadow-none ring-0 sm:max-h-[calc(100dvh-2rem)]"
          >
            <form
              key={pendingDelete.userId}
              autoComplete="off"
              onSubmit={confirmDelete}
              className="grid gap-3.5"
            >
              <div className="flex items-start gap-3 pe-10">
                <span
                  aria-hidden
                  className="grid size-11 shrink-0 place-items-center rounded-2xl border border-destructive/45 bg-destructive/10 text-destructive"
                >
                  <TriangleAlert size={20} />
                </span>
                <div className="min-w-0">
                  <DialogTitle>
                    {dc("moveUserToTrash")}: <span dir="ltr">{pendingDelete.label}</span>
                  </DialogTitle>
                  <DialogDescription className="mt-1.5 font-semibold">
                    {dc("deleteUserWarning")}
                  </DialogDescription>
                </div>
              </div>
              <p className="text-xs font-semibold leading-5 text-muted-foreground">
                {dc("deleteConfirmHint")}
              </p>
              <label className="users-field">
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
                  className={inputCls + " mt-1"}
                  value={deleteConfirm}
                  aria-invalid={errors["deleteConfirm"] ? true : undefined}
                  aria-describedby={errors["deleteConfirm"] ? "delete-confirm-error" : undefined}
                  onChange={(e) => setDeleteConfirm(e.target.value)}
                  required
                />
                <FieldError id="delete-confirm-error" message={errors["deleteConfirm"]} />
              </label>
              <label className="users-field">
                {dc("passwordConfirm")}
                <input
                  type="password"
                  autoComplete="current-password"
                  maxLength={128}
                  className={inputCls + " mt-1"}
                  value={reauthPassword}
                  aria-invalid={errors["password"] ? true : undefined}
                  aria-describedby={errors["password"] ? "delete-password-error" : undefined}
                  onChange={(e) => {
                    setReauthPassword(e.target.value);
                    setErrors((prev) => clearFieldErrors(prev, ["password"]));
                  }}
                  required
                />
                <FieldError id="delete-password-error" message={errors["password"]} />
              </label>
              <p className="text-xs text-muted-foreground">{dc("passwordConfirmHint")}</p>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="submit"
                  variant="destructive"
                  disabled={
                    busy ||
                    !matchesDeleteConfirmation(deleteConfirm, pendingDelete.identifiers) ||
                    !reauthPassword
                  }
                >
                  {dc("moveUserToTrash")}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy}
                  onClick={() => {
                    setPendingDelete(null);
                    setDeleteConfirm("");
                    setReauthPassword("");
                  }}
                >
                  {dc("cancel")}
                </Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>
      )}
      {pendingReset && (
        <form
          onSubmit={confirmResetPassword}
          autoComplete="off"
          className="users-action-panel grid gap-3.5 sm:grid-cols-2"
        >
          <h2 className="users-section-title sm:col-span-2">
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
          <label className="users-field">
            {dc("passwordConfirm")}
            <input
              type="password"
              required
              maxLength={128}
              value={reauthPassword}
              aria-invalid={errors["password"] ? true : undefined}
              aria-describedby={errors["password"] ? "reset-reauth-password-error" : undefined}
              onChange={(e) => {
                setReauthPassword(e.target.value);
                setErrors((prev) => clearFieldErrors(prev, ["password"]));
              }}
              className={inputCls + " mt-1"}
              autoComplete="current-password"
            />
            <FieldError id="reset-reauth-password-error" message={errors["password"]} />
          </label>
          <label className="premium-switch-row sm:col-span-2">
            <input
              type="checkbox"
              checked={resetMustChange}
              onChange={(e) => setResetMustChange(e.target.checked)}
            />
            {dc("mustChangePassword")}
          </label>
          <div className="flex flex-wrap gap-2 sm:col-span-2">
            <Button
              type="submit"
              disabled={
                busy ||
                !reauthPassword ||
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
                setReauthPassword("");
              }}
            >
              {dc("cancel")}
            </Button>
          </div>
          <p className="text-xs text-muted-foreground sm:col-span-2">{dc("passwordConfirmHint")}</p>
        </form>
      )}
      {pendingStatusChange && (
        <form
          key={`${pendingStatusChange.userId}-${pendingStatusChange.disabled ? "disable" : "enable"}`}
          autoComplete="off"
          onSubmit={confirmStatusChange}
          className={`users-action-panel grid gap-3.5 ${
            pendingStatusChange.disabled ? "is-danger" : ""
          }`}
        >
          <p className="users-section-title">
            {dc(pendingStatusChange.disabled ? "disableAccount" : "enableAccount")}:{" "}
            <span dir="ltr">{pendingStatusChange.email}</span>
          </p>
          <p className="text-sm text-muted-foreground">
            {dc(pendingStatusChange.disabled ? "disableAccountWarning" : "enableAccountWarning")}
          </p>
          <label className="users-field">
            {dc("passwordConfirm")}
            <input
              type="password"
              autoComplete="current-password"
              maxLength={128}
              className={inputCls + " mt-1"}
              value={reauthPassword}
              aria-invalid={errors["password"] ? true : undefined}
              aria-describedby={errors["password"] ? "status-password-error" : undefined}
              onChange={(e) => {
                setReauthPassword(e.target.value);
                setErrors((prev) => clearFieldErrors(prev, ["password"]));
              }}
              required
            />
            <FieldError id="status-password-error" message={errors["password"]} />
          </label>
          <p className="text-xs text-muted-foreground">{dc("passwordConfirmHint")}</p>
          <div className="flex flex-wrap gap-2">
            <Button
              type="submit"
              variant={pendingStatusChange.disabled ? "destructive" : "default"}
              disabled={busy || !reauthPassword}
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
              }}
            >
              {dc("cancel")}
            </Button>
          </div>
        </form>
      )}
      {(!role.isAdmin ||
        usersTab === "team" ||
        usersTab === "invites" ||
        usersTab === "guests") && (
        <div className="premium-toolbar">
          <span className="users-section-icon mb-0.5" aria-hidden>
            <SlidersHorizontal size={18} />
          </span>
          <label className="users-field min-w-64 flex-1">
            {dc("usersSearch")}
            <span className="relative mt-1 block">
              <Search
                aria-hidden
                size={16}
                className="pointer-events-none absolute start-3.5 top-1/2 -translate-y-1/2 text-muted-foreground"
              />
              <input
                id="users-search"
                type="search"
                value={userSearch}
                placeholder={dc("usersSearchPlaceholder")}
                aria-label={dc("usersSearch")}
                onChange={(e) => setUserSearch(e.target.value)}
                className={inputCls + " ps-10"}
                autoComplete="off"
              />
            </span>
          </label>
          {userSearch && (
            <Button type="button" variant="outline" onClick={() => setUserSearch("")}>
              {dc("usersSearchClear")}
            </Button>
          )}
          <label className="users-field">
            {dc("usersSort")}
            <select
              id="users-sort"
              value={userSortField}
              aria-label={dc("usersSort")}
              onChange={(e) => setUserSortField(e.target.value as UsersSortField)}
              className={inputCls + " mt-1 min-w-44"}
            >
              <option value="name">{dc("usersSortName")}</option>
              <option value="email">{dc("usersSortEmail")}</option>
              <option value="status">{dc("usersSortStatus")}</option>
              <option value="role">{dc("usersSortRole")}</option>
              <option value="created">{dc("usersSortCreated")}</option>
            </select>
          </label>
          <label className="users-field">
            {dc("usersSortDirection")}
            <select
              id="users-sort-direction"
              value={userSortDirection}
              aria-label={dc("usersSortDirection")}
              onChange={(e) => setUserSortDirection(e.target.value as UsersSortDirection)}
              className={inputCls + " mt-1 min-w-40"}
            >
              <option value="asc">{dc("usersSortAscending")}</option>
              <option value="desc">{dc("usersSortDescending")}</option>
            </select>
          </label>
          <label className="users-field">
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
          <p className="users-count-pill mb-1.5" role="status" aria-live="polite">
            {dc("usersResultsLabel")}: {team.length + guests.length + pending.length}
          </p>
        </div>
      )}
      {usersTab === "invites" && pendingAll.length > 0 && statusFilter === "all" && (
        <section className="premium-panel p-4 sm:p-5">
          <div className="users-section-head">
            <span className="users-section-icon" aria-hidden>
              <Clock3 size={19} />
            </span>
            <div className="min-w-0">
              <h2 className="users-section-title">{dc("pendingInvites")}</h2>
              <p className="users-section-subtitle">{dc("inviteHint")}</p>
            </div>
            <span className="users-count-pill">{formatNumber(lang, pending.length)}</span>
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
          {pending.length === 0 && <p className="users-empty mt-3">{dc("usersSearchNoResults")}</p>}
          <ul className="mt-3 grid gap-2">
            {pending.map((i) => (
              <li key={i.id} className="users-invite-row text-sm">
                <span className="users-avatar size-9 text-xs" aria-hidden>
                  {(i.email || "?").trim().charAt(0).toUpperCase()}
                </span>
                <span dir="ltr" className="min-w-0 break-all font-extrabold">
                  {i.email}
                </span>
                <span className="users-role-pill">{dc(i.role)}</span>
                <Button
                  variant="outline"
                  size="sm"
                  className="ms-auto"
                  disabled={busy}
                  onClick={() => {
                    if (i.role === "admin") {
                      setPendingResendInvite({ id: i.id, email: i.email });
                      setReauthPassword("");
                      setErrors((prev) => clearFieldErrors(prev, ["resendPassword"]));
                    } else {
                      void resendOneInvitation(i.id, i.role);
                    }
                  }}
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
      {usersTab === "team" && (
        <section className="premium-panel team-profiles-panel p-4 sm:p-5">
          <div className="users-section-head">
            <span className="users-section-icon" aria-hidden>
              <BadgeCheck size={19} />
            </span>
            <div className="min-w-0">
              <h2 className="users-section-title">{dc("teamProfiles")}</h2>
              <p className="users-section-subtitle">{dc("teamProfilesHint")}</p>
            </div>
            <span className="users-count-pill ms-auto">{formatNumber(lang, team.length)}</span>
          </div>
          <div className="premium-table-wrap team-profiles-wrap mt-3.5">
            <table className="team-profiles-table w-full border-collapse text-sm">
              <caption className="sr-only">{dc("teamProfiles")}</caption>
              <thead className="bg-muted/50 text-start">
                <tr>
                  <th scope="col">{dc("profileDetails")}</th>
                  <th scope="col">
                    {dc("role")} · {dc("permissions")}
                  </th>
                  <th scope="col">
                    {dc("phone")} · {dc("country")}
                  </th>
                  <th scope="col">{dc("accountStatus")}</th>
                  <th scope="col">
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
                      className={`team-profile-row ${profile.id === createdUser?.id ? "is-new" : ""}`}
                    >
                      <th scope="row" className="team-profile-member">
                        <div className="flex items-center gap-3">
                          {profile.avatarDisplayUrl ? (
                            <img
                              src={profile.avatarDisplayUrl}
                              alt={displayName}
                              className="users-avatar object-cover"
                            />
                          ) : (
                            <span aria-hidden className="users-avatar">
                              {initials || "SP"}
                            </span>
                          )}
                          <div className="min-w-0">
                            <p className="flex flex-wrap items-center gap-2 font-extrabold">
                              <span>{displayName}</span>
                              {profile.id === createdUser?.id && (
                                <span className="shrink-0 rounded-full bg-copper px-2 py-0.5 text-[11px] font-bold text-copper-foreground">
                                  {dc("newlyCreated")}
                                </span>
                              )}
                            </p>
                            {[profile.jobTitle, profile.department].filter(Boolean).length > 0 && (
                              <p className="team-profile-meta">
                                {[profile.jobTitle, profile.department].filter(Boolean).join(" · ")}
                              </p>
                            )}
                            <p className="team-profile-identifier" dir="ltr">
                              {profile.username ? `@${profile.username}` : profile.email || "—"}
                            </p>
                            {role.isAdmin && (
                              <p className="team-profile-signin">
                                {profile.providers.length ? profile.providers.join(" · ") : "—"}
                                {" · "}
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
                            {profile.bio && <p className="team-profile-bio">{profile.bio}</p>}
                          </div>
                        </div>
                      </th>
                      <td className="team-profile-access">
                        <div className="flex flex-wrap gap-1.5">
                          {profile.roles.map((profileRole) => (
                            <span key={profileRole} className="users-role-pill">
                              {dc(profileRole)}
                            </span>
                          ))}
                        </div>
                        <p className="team-profile-permissions">
                          {profile.roles.includes("admin")
                            ? dc("adminPermissions")
                            : profile.roles.includes("staff")
                              ? dc("staffPermissions")
                              : dc("viewerPermissions")}
                        </p>
                      </td>
                      <td className="team-profile-contact">
                        <span dir="ltr">{profile.phone || "—"}</span>
                        <span>{profile.country || "—"}</span>
                      </td>
                      <td className="team-profile-status">{statusBadge(profile.accountStatus)}</td>
                      <td className="team-profile-actions-cell">
                        <div className="team-profile-actions">
                          {canEdit && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              className="team-profile-action is-edit"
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
                              className="team-profile-action"
                              disabled={busy}
                              onClick={() => {
                                setPendingReset({
                                  userId: profile.id,
                                  identifier,
                                  targetIsAdmin: profile.roles.includes("admin"),
                                });
                                setResetPassword("");
                                setReauthPassword("");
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
                              className={`team-profile-action ${profile.accountStatus === "disabled" ? "is-enable" : "is-disable"}`}
                              disabled={busy}
                              onClick={() => {
                                setPendingStatusChange({
                                  userId: profile.id,
                                  email: identifier,
                                  disabled: profile.accountStatus !== "disabled",
                                  targetIsAdmin: profile.roles.includes("admin"),
                                });
                                setReauthPassword("");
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
                              className="team-profile-action"
                              disabled={busy}
                              onClick={() => {
                                setPendingRevokeSessions({
                                  userId: profile.id,
                                  label: identifier,
                                });
                                setReauthPassword("");
                              }}
                            >
                              {dc("revokeSessions")}
                            </Button>
                          )}
                          {role.isAdmin &&
                            profile.roles.map((profileRole) => (
                              <Button
                                key={profileRole}
                                type="button"
                                size="sm"
                                variant="outline"
                                className="team-profile-action"
                                disabled={busy}
                                aria-label={`${dc("revoke")} ${dc(profileRole)}: ${displayName}`}
                                onClick={() => {
                                  setPendingRevoke({
                                    userId: profile.id,
                                    role: profileRole,
                                    targetIsAdmin: profile.roles.includes("admin"),
                                  });
                                  setReauthPassword("");
                                }}
                              >
                                {dc("revoke")} {dc(profileRole)}
                              </Button>
                            ))}
                          {role.isAdmin && profile.id !== role.userId && (
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              className="team-profile-action is-delete"
                              disabled={busy}
                              onClick={() => {
                                setPendingDelete({
                                  userId: profile.id,
                                  label: profile.username ?? profile.email,
                                  identifiers: deleteConfirmationIdentifiers(
                                    profile.username,
                                    profile.email,
                                  ),
                                  targetIsAdmin: profile.roles.includes("admin"),
                                });
                                setDeleteConfirm("");
                                setReauthPassword("");
                              }}
                            >
                              {dc("moveUserToTrash")}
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
            <p className="users-empty mt-3.5">
              {dc(searchQuery ? "usersSearchNoResults" : "noAccountsForStatus")}
            </p>
          )}
          {q.isLoading && <AdminDataGate state="loading" />}
        </section>
      )}
      {usersTab === "team" && editingProfile && (
        <form
          onSubmit={saveProfile}
          className="premium-panel grid gap-3.5 p-4 sm:grid-cols-2 sm:p-5"
        >
          <div className="users-section-head sm:col-span-2">
            <span className="users-section-icon" aria-hidden>
              <Pencil size={18} />
            </span>
            <div className="min-w-0">
              <h2 className="users-section-title">
                {dc("editProfile")}: <span dir="ltr">{teamProfileIdentifier(editingProfile)}</span>
              </h2>
              <p className="users-section-subtitle">{dc("teamProfilesHint")}</p>
            </div>
          </div>
          <div className="users-inset-panel flex flex-wrap items-center gap-4 sm:col-span-2">
            {avatarPreview ? (
              <img
                src={avatarPreview}
                alt={dc("avatar")}
                className="users-avatar size-16 object-cover"
              />
            ) : (
              <span className="users-avatar size-16 text-lg">SP</span>
            )}
            <label className="users-field">
              {dc("avatar")}
              <span className="mt-2 inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full border border-copper/40 bg-copper/10 px-4 py-2 font-extrabold transition hover:border-copper/70 hover:bg-copper/15">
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
          <label className="users-field sm:col-span-2">
            {dc("bio")}
            <textarea
              className={inputCls + " mt-1 min-h-24"}
              maxLength={1000}
              value={profileForm.bio}
              onChange={(e) => setProfileForm((form) => ({ ...form, bio: e.target.value }))}
            />
          </label>
          <div className="users-inset-panel grid gap-3.5 sm:col-span-2 sm:grid-cols-2">
            <div className="users-section-head sm:col-span-2">
              <span className="users-section-icon" aria-hidden>
                <KeyRound size={18} />
              </span>
              <h3 className="users-section-title">{dc("emailChangeTitle")}</h3>
            </div>
            {editingProfile.email && (
              <p className="text-sm text-muted-foreground sm:col-span-2">
                {dc("currentEmail")}: <span dir="ltr">{editingProfile.email}</span>
              </p>
            )}
            <label className="users-field">
              {dc("newEmail")}
              <input
                id="profile-new-email"
                type="email"
                maxLength={254}
                value={newEmail}
                aria-invalid={errors["newEmail"] ? true : undefined}
                aria-describedby={`profile-new-email-hint${errors["newEmail"] ? " profile-new-email-error" : ""}`}
                onChange={(e) => {
                  setNewEmail(e.target.value);
                  setEmailChangeResult(null);
                  setErrors((prev) => clearFieldErrors(prev, ["newEmail"]));
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void requestEmailChange();
                  }
                }}
                className={inputCls + " mt-1"}
                autoComplete="off"
                dir="ltr"
              />
              <span
                id="profile-new-email-hint"
                className="mt-1 block text-xs text-muted-foreground"
              >
                {dc("newEmailHint")}
              </span>
              <FieldError id="profile-new-email-error" message={errors["newEmail"]} />
            </label>
            <label className="users-field">
              {dc("passwordConfirm")}
              <input
                id="profile-email-reauth-password"
                type="password"
                maxLength={128}
                value={emailChangePassword}
                aria-invalid={errors["emailChangePassword"] ? true : undefined}
                aria-describedby={
                  errors["emailChangePassword"] ? "profile-email-reauth-error" : undefined
                }
                onChange={(e) => {
                  setEmailChangePassword(e.target.value);
                  setErrors((prev) => clearFieldErrors(prev, ["emailChangePassword"]));
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void requestEmailChange();
                  }
                }}
                className={inputCls + " mt-1"}
                autoComplete="current-password"
              />
              <span className="mt-1 block text-xs text-muted-foreground">
                {dc("passwordConfirmHint")}
              </span>
              <FieldError id="profile-email-reauth-error" message={errors["emailChangePassword"]} />
            </label>
            <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
              <Button
                type="button"
                disabled={busy || !newEmailValid || newEmailSameAsCurrent || !emailChangePassword}
                onClick={() => void requestEmailChange()}
              >
                <Send /> {dc("requestEmailChange")}
              </Button>
              <p className="text-xs text-muted-foreground">{dc("passwordConfirmHint")}</p>
            </div>
            {emailChangeResult && (
              <p role="status" className="users-alert users-alert-success sm:col-span-2">
                {dc("emailChangePending")} <span dir="ltr">{emailChangeResult.pendingEmail}</span>
                {" · "}
                {dc("emailChangeExpires")}{" "}
                {Number.isNaN(Date.parse(emailChangeResult.expiresAt))
                  ? emailChangeResult.expiresAt
                  : new Date(emailChangeResult.expiresAt).toLocaleString(lang)}
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
            <Button
              type="submit"
              disabled={busy || !profileDirty}
              aria-describedby={!profileDirty ? "profile-no-changes" : undefined}
            >
              {dc("saveProfile")}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => {
                setEditingProfile(null);
                setNewEmail("");
                setEmailChangePassword("");
                setEmailChangeResult(null);
                setErrors((prev) => clearFieldErrors(prev, ["emailChangePassword"]));
              }}
            >
              {dc("cancel")}
            </Button>
            {!profileDirty && (
              <p id="profile-no-changes" className="text-xs text-muted-foreground">
                {dc("profileNoChanges")}
              </p>
            )}
          </div>
        </form>
      )}
      {role.isAdmin && usersTab === "guests" && (
        <section className="premium-panel registered-guests-panel p-4 sm:p-5">
          <div className="users-section-head">
            <span className="users-section-icon" aria-hidden>
              <Users size={19} />
            </span>
            <div className="min-w-0">
              <h2 className="users-section-title">{dc("guests")}</h2>
            </div>
            <span className="users-count-pill ms-auto">{formatNumber(lang, guests.length)}</span>
          </div>
          {data && guests.length === 0 ? (
            <p className="users-empty mt-3.5">
              {dc(
                searchQuery
                  ? "usersSearchNoResults"
                  : statusFilter === "all"
                    ? "noGuests"
                    : "noAccountsForStatus",
              )}
            </p>
          ) : (
            <div className="premium-table-wrap registered-guests-wrap mt-3.5">
              <table className="registered-guests-table w-full border-collapse text-sm">
                <caption className="sr-only">{dc("guests")}</caption>
                <thead className="bg-muted/50 text-start">
                  <tr>
                    <th scope="col">{dc("fullName")}</th>
                    <th scope="col">
                      {dc("phone")} · {dc("country")}
                    </th>
                    <th scope="col">{dc("history")}</th>
                    <th scope="col">{dc("accountStatus")}</th>
                    <th scope="col">{dc("actions")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {guests.map((p) => {
                    const displayName = p.full_name || p.email || "—";
                    const initials = displayName
                      .split(/\s+/)
                      .filter(Boolean)
                      .slice(0, 2)
                      .map((part) => part[0]?.toUpperCase())
                      .join("");
                    const bookingCount = bookingsByEmail.get(p.email) ?? 0;
                    return (
                      <tr key={p.id} className="registered-guest-row">
                        <th scope="row" className="registered-guest-member">
                          <div className="flex items-center gap-3">
                            <span className="users-avatar" aria-hidden>
                              {initials || "SP"}
                            </span>
                            <div className="min-w-0">
                              <p className="registered-guest-name">{displayName}</p>
                              <p className="team-profile-identifier" dir="ltr">
                                {p.email || "—"}
                              </p>
                            </div>
                          </div>
                        </th>
                        <td className="team-profile-contact registered-guest-contact">
                          <span dir="ltr">{p.phone || "—"}</span>
                          <span>{p.country || "—"}</span>
                        </td>
                        <td className="registered-guest-history">
                          <span
                            className="registered-guest-history-pill"
                            aria-label={`${dc("history")}: ${formatNumber(lang, bookingCount)}`}
                          >
                            <CalendarDays size={14} aria-hidden />
                            {formatNumber(lang, bookingCount)}
                          </span>
                        </td>
                        <td className="team-profile-status registered-guest-status">
                          {statusBadge(p.accountStatus)}
                        </td>
                        <td className="registered-guest-actions-cell">
                          <div className="team-profile-actions registered-guest-actions">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="team-profile-action is-edit registered-guest-invite"
                              disabled={busy || !p.email || p.accountStatus === "disabled"}
                              onClick={() => {
                                setUsersTab("invites");
                                void createInvitation(p.email, "staff");
                              }}
                            >
                              <UserPlus /> {dc("invite")}
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              className={`team-profile-action ${p.accountStatus === "disabled" ? "is-enable" : "is-disable"}`}
                              disabled={busy}
                              onClick={() => {
                                setPendingStatusChange({
                                  userId: p.id,
                                  email: p.email,
                                  disabled: p.accountStatus !== "disabled",
                                  targetIsAdmin: false,
                                });
                                setReauthPassword("");
                              }}
                            >
                              {p.accountStatus === "disabled" ? <UserCheck /> : <UserX />}
                              {dc(
                                p.accountStatus === "disabled" ? "enableAccount" : "disableAccount",
                              )}
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              className="team-profile-action"
                              disabled={busy}
                              onClick={() => {
                                setPendingRevokeSessions({ userId: p.id, label: p.email });
                                setReauthPassword("");
                              }}
                            >
                              {dc("revokeSessions")}
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              className="team-profile-action is-delete"
                              disabled={busy}
                              onClick={() => {
                                setPendingDelete({
                                  userId: p.id,
                                  label: p.email,
                                  identifiers: deleteConfirmationIdentifiers(null, p.email),
                                  targetIsAdmin: false,
                                });
                                setDeleteConfirm("");
                                setReauthPassword("");
                              }}
                            >
                              {dc("moveUserToTrash")}
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
      {role.isAdmin && usersTab === "trash" && <TrashUsersSection />}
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
