import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useMemo, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { UserPlus, Trash2, Send } from "lucide-react";
import { brandImageMetadata } from "@/lib/social-metadata";
import { useDashboardCopy } from "@/lib/dashboard-copy";
import { useStaffRole } from "@/lib/backend/roles";
import { useBooking } from "@/lib/booking/db";
import { useI18n } from "@/lib/i18n";
import { clientSaveError, showSaveErrorToast } from "@/lib/save-errors";
import { inviteSchema } from "@/lib/staff-rules";
import { Button } from "@/components/ui/button";
import { AdminDataGate, ConfirmDialog, FieldError, inputCls } from "@/components/admin/AdminUI";
import {
  apiCreateInvitation,
  apiListInvitations,
  apiListUsers,
  apiReauth,
  apiDeleteUser,
  apiRevokeInvitation,
  apiResendInvitation,
  apiResendPendingInvitations,
  apiRevokeRole,
} from "@/lib/api/contracts";
import { useGuestCopy } from "@/lib/guest-copy";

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

type Role = "admin" | "staff";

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
  const [pendingDelete, setPendingDelete] = useState<{ userId: string; email: string } | null>(
    null,
  );
  const [deleteConfirm, setDeleteConfirm] = useState("");
  const [reauthPassword, setReauthPassword] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const gc = useGuestCopy();

  const q = useQuery({
    queryKey: ["admin-users", "api"],
    enabled: role.isAdmin,
    queryFn: async () => {
      {
        const [users, invitations] = await Promise.all([apiListUsers(), apiListInvitations()]);
        return {
          profiles: users.map((u) => ({
            id: u.id,
            email: u.email,
            full_name: u.name,
            phone: "",
            country: "",
            created_at: u.createdAt,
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
      }
    },
  });

  const bookingsByEmail = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of booking.reservations) m.set(r.guest.email, (m.get(r.guest.email) ?? 0) + 1);
    return m;
  }, [booking.reservations]);

  if (!role.isAdmin) return <p className="text-sm text-muted-foreground">{dc("adminOnly")}</p>;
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
      await refresh();
      return true;
    } catch (error) {
      const info = showSaveErrorToast(error, lang, {
        context: "invite",
        fieldPath: "email",
      });
      setErrors((prev) => ({ ...prev, email: info.fieldErrors["email"] ?? info.message }));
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
      setErrors((prev) => ({ ...prev, email: info.fieldErrors["email"]! }));
      document.getElementById("invite-email")?.focus();
      return;
    }
    setErrors((prev) => ({ ...prev, email: "" }));
    if (await createInvitation(parsed.data.email, parsed.data.role)) setEmail("");
  };

  const confirmDelete = async (e: FormEvent) => {
    e.preventDefault();
    if (!pendingDelete) return;
    if (deleteConfirm.trim().toLowerCase() !== pendingDelete.email.toLowerCase()) {
      setErrors((prev) => ({
        ...prev,
        deleteConfirm: dc("saveErrorDeleteConfirmEmail"),
      }));
      document.getElementById("delete-confirm-email")?.focus();
      return;
    }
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
      const grant = await apiReauth(reauthPassword, "admin");
      await apiDeleteUser(pendingDelete.userId, grant);
      setPendingDelete(null);
      setDeleteConfirm("");
      setReauthPassword("");
      toast.success(dc("userDeleted"));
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
      busyRef.current = false;
      setBusy(false);
    }
  };

  const data = q.data;
  const team = data ? data.profiles.filter((p) => data.roles.some((r) => r.user_id === p.id)) : [];
  const guests = data
    ? data.profiles.filter((p) => !data.roles.some((r) => r.user_id === p.id))
    : [];
  const pending = data ? data.invites.filter((i) => !i.accepted_at) : [];

  return (
    <div className="max-w-5xl">
      <h1 className="font-display text-3xl font-semibold">{dc("users")}</h1>
      <form
        onSubmit={invite}
        className="mt-6 grid gap-3 rounded-lg border border-border bg-card p-5 sm:grid-cols-[1fr_160px_auto] sm:items-end"
      >
        <label className="text-sm">
          {dc("invite")}
          <input
            id="invite-email"
            type="email"
            required
            maxLength={254}
            value={email}
            aria-invalid={errors["email"] ? true : undefined}
            aria-describedby={errors["email"] ? "invite-email-error" : undefined}
            onChange={(e) => setEmail(e.target.value)}
            className={inputCls + " mt-1"}
            autoComplete="off"
          />
          <FieldError id="invite-email-error" message={errors["email"]} />
        </label>
        <label className="text-sm">
          {dc("role")}
          <select
            value={newRole}
            onChange={(e) => setNewRole(e.target.value as Role)}
            className={inputCls + " mt-1"}
          >
            <option value="staff">{dc("staff")}</option>
            <option value="admin">{dc("admin")}</option>
          </select>
        </label>
        <Button type="submit" disabled={busy}>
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
      {q.isLoading && <AdminDataGate state="loading" />}
      {q.isError && <AdminDataGate state="error" onRetry={() => q.refetch()} />}
      {pendingRevoke && (
        <form
          className="mt-6 flex flex-wrap items-end gap-3 rounded-lg border border-border bg-card p-5"
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => {
              const grant = await apiReauth(reauthPassword, "admin");
              await apiRevokeRole(pendingRevoke.userId, pendingRevoke.role, grant);
              return { error: null };
            }, "revoke-role").then((ok) => {
              if (ok) {
                setPendingRevoke(null);
                setReauthPassword("");
              }
            });
          }}
        >
          <label className="text-sm">
            {gc("password")}
            <input
              type="password"
              required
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
          <Button type="submit" variant="destructive" disabled={busy}>
            {dc("revoke")} {dc(pendingRevoke.role)}
          </Button>
        </form>
      )}
      {pendingDelete && (
        <form
          onSubmit={confirmDelete}
          className="mt-6 grid gap-3 rounded-lg border border-destructive/50 bg-card p-5"
        >
          <p className="text-sm font-medium">
            {dc("deleteUser")}: {pendingDelete.email}
          </p>
          <p className="text-sm text-muted-foreground">{dc("deleteUserWarning")}</p>
          <label className="text-sm">
            {dc("deleteUserTypeEmail")}
            <input
              id="delete-confirm-email"
              className="mt-1 w-full rounded-md border border-border bg-background px-3 py-2"
              value={deleteConfirm}
              aria-invalid={errors["deleteConfirm"] ? true : undefined}
              aria-describedby={errors["deleteConfirm"] ? "delete-confirm-error" : undefined}
              onChange={(e) => setDeleteConfirm(e.target.value)}
              required
            />
            <FieldError id="delete-confirm-error" message={errors["deleteConfirm"]} />
          </label>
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
              required
            />
            <FieldError id="delete-password-error" message={errors["password"]} />
          </label>
          <div className="flex gap-2">
            <Button
              type="submit"
              variant="destructive"
              disabled={
                busy || deleteConfirm.trim().toLowerCase() !== pendingDelete.email.toLowerCase()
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
              }}
            >
              {dc("cancel")}
            </Button>
          </div>
        </form>
      )}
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
        <h2 className="text-lg font-semibold">{dc("workspace")}</h2>
        <div className="mt-3 overflow-x-auto rounded-lg border border-border bg-card">
          <table className="w-full min-w-[560px] text-sm">
            <tbody>
              {team.map((p) => {
                const roles = data!.roles.filter((r) => r.user_id === p.id);
                return (
                  <tr key={p.id} className="border-t border-border first:border-0">
                    <td className="p-4">
                      <span className="font-medium">{p.full_name || p.email}</span>
                      <span className="block text-xs text-muted-foreground">{p.email}</span>
                    </td>
                    <td className="p-4">
                      {roles.map((r) => (
                        <span
                          key={r.id}
                          className="me-2 inline-flex items-center gap-1 rounded-md bg-secondary px-2 py-1 text-xs"
                        >
                          {dc(r.role)}
                          <button
                            type="button"
                            aria-label={`${dc("revoke")} ${dc(r.role)}: ${p.email}`}
                            disabled={busy}
                            className="text-destructive"
                            onClick={() => setPendingRevoke({ userId: p.id, role: r.role })}
                          >
                            <Trash2 size={12} />
                          </button>
                        </span>
                      ))}
                    </td>
                    <td className="px-4 py-3">
                      {p.id !== role.userId && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="text-destructive"
                          onClick={() => {
                            setPendingDelete({ userId: p.id, email: p.email });
                            setDeleteConfirm("");
                          }}
                        >
                          {dc("deleteUser")}
                        </Button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {q.isLoading && <p className="p-4 text-sm text-muted-foreground">…</p>}
        </div>
      </section>
      <section className="mt-8">
        <h2 className="text-lg font-semibold">{dc("guests")}</h2>
        {data && guests.length === 0 ? (
          <p className="mt-3 rounded-md border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
            {dc("noGuests")}
          </p>
        ) : (
          <div className="mt-3 overflow-x-auto rounded-lg border border-border bg-card">
            <table className="w-full min-w-[640px] text-sm">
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
                    <td className="p-4 text-end">
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={busy || !p.email}
                        onClick={() => void createInvitation(p.email, "staff")}
                      >
                        {dc("staff")}
                      </Button>{" "}
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="text-destructive"
                        onClick={() => {
                          setPendingDelete({ userId: p.id, email: p.email });
                          setDeleteConfirm("");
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
