import { createFileRoute } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { UserPlus, Trash2 } from 'lucide-react';
import { brandImageMetadata } from '@/lib/social-metadata';
import { supabase } from '@/lib/backend/supabase-client';
import { useDashboardCopy } from '@/lib/dashboard-copy';
import { useStaffRole } from '@/lib/backend/roles';
import { useBooking, saveErrorMessage } from '@/lib/booking/db';
import { backendErrorKey } from '@/lib/backend/booking-repo';
import { inviteSchema } from '@/lib/staff-rules';
import { Button } from '@/components/ui/button';
import { inputCls } from '@/components/admin/AdminUI';

export const Route = createFileRoute('/_authenticated/admin/users')({
  head: () => ({ meta: [...brandImageMetadata(), { title: 'Users & permissions — Siwa Palace owner workspace' },
    { name: 'description', content: 'Manage Siwa Palace staff roles, invitations and registered guests.' },
    { property: 'og:title', content: 'Users & permissions — Siwa Palace owner workspace' },
    { property: 'og:description', content: 'Manage Siwa Palace staff roles, invitations and registered guests.' },
    { property: 'og:type', content: 'website' }, { name: 'twitter:card', content: 'summary' }, { name: 'robots', content: 'noindex' }] }),
  component: UsersPage,
});

type Role = 'admin' | 'staff';

/** Re-inviting replaces any earlier invitation so the role is granted again on verified sign-in. */
async function reinvite(email: string, role: Role) {
  const removed = await supabase.from('staff_invitations').delete().eq('email', email);
  if (removed.error) return removed;
  return supabase.from('staff_invitations').insert({ email, role });
}

function UsersPage() {
  const dc = useDashboardCopy();
  const role = useStaffRole();
  const qc = useQueryClient();
  const { data: booking } = useBooking();
  const [email, setEmail] = useState('');
  const [newRole, setNewRole] = useState<Role>('staff');
  const [busy, setBusy] = useState(false);

  const q = useQuery({
    queryKey: ['admin-users'],
    enabled: role.isAdmin,
    queryFn: async () => {
      const [profiles, roles, invites] = await Promise.all([
        supabase.from('profiles').select('id, email, full_name, phone, country, created_at').order('created_at', { ascending: false }).limit(1000),
        supabase.from('user_roles').select('id, user_id, role'),
        supabase.from('staff_invitations').select('email, role, created_at, accepted_at').order('created_at', { ascending: false }),
      ]);
      for (const r of [profiles, roles, invites]) if (r.error) throw r.error;
      return { profiles: profiles.data ?? [], roles: roles.data ?? [], invites: invites.data ?? [] };
    },
  });

  const bookingsByEmail = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of booking.reservations) m.set(r.guest.email, (m.get(r.guest.email) ?? 0) + 1);
    return m;
  }, [booking.reservations]);

  if (!role.isAdmin) return <p className="text-sm text-muted-foreground">{dc('adminOnly')}</p>;
  const refresh = () => qc.invalidateQueries({ queryKey: ['admin-users'] });
  const run = async (fn: () => PromiseLike<{ error: unknown }>) => {
    setBusy(true);
    const { error } = await fn();
    setBusy(false);
    if (error) { toast.error(saveErrorMessage(backendErrorKey(error instanceof Error ? error : new Error(JSON.stringify(error))))); return false; }
    toast.success(dc('saved')); await refresh(); await qc.invalidateQueries({ queryKey: ['staff-role'] }); return true;
  };
  const invite = async (e: FormEvent) => {
    e.preventDefault();
    const parsed = inviteSchema.safeParse({ email, role: newRole });
    if (!parsed.success) { toast.error(saveErrorMessage('unknown')); return; }
    if (await run(() => reinvite(parsed.data.email, parsed.data.role))) setEmail('');
  };

  const data = q.data;
  const team = data ? data.profiles.filter(p => data.roles.some(r => r.user_id === p.id)) : [];
  const guests = data ? data.profiles.filter(p => !data.roles.some(r => r.user_id === p.id)) : [];
  const pending = data ? data.invites.filter(i => !i.accepted_at) : [];

  return <div className="max-w-5xl">
    <h1 className="font-display text-3xl font-semibold">{dc('users')}</h1>
    <form onSubmit={invite} className="mt-6 grid gap-3 rounded-lg border border-border bg-card p-5 sm:grid-cols-[1fr_160px_auto] sm:items-end">
      <label className="text-sm">{dc('invite')}<input type="email" required value={email} onChange={e => setEmail(e.target.value)} className={inputCls + ' mt-1'} autoComplete="off" /></label>
      <label className="text-sm">{dc('role')}<select value={newRole} onChange={e => setNewRole(e.target.value as Role)} className={inputCls + ' mt-1'}><option value="staff">{dc('staff')}</option><option value="admin">{dc('admin')}</option></select></label>
      <Button type="submit" disabled={busy}><UserPlus />{dc('invite')}</Button>
      <p className="text-xs text-muted-foreground sm:col-span-3">{dc('inviteHint')}</p>
    </form>
    {q.isError && <p role="alert" className="mt-4 text-sm text-destructive">{dc('loadError')}</p>}
    {pending.length > 0 && <section className="mt-8"><h2 className="text-lg font-semibold">{dc('pendingInvites')}</h2><ul className="mt-3 divide-y divide-border rounded-lg border border-border bg-card">{pending.map(i =>
      <li key={i.email} className="flex flex-wrap items-center gap-3 p-4 text-sm"><span className="font-medium">{i.email}</span><span className="text-muted-foreground">{dc(i.role)}</span>
        <Button variant="ghost" size="sm" className="ms-auto text-destructive" disabled={busy} onClick={() => void run(() => supabase.from('staff_invitations').delete().eq('email', i.email))}><Trash2 />{dc('revoke')}</Button></li>)}</ul></section>}
    <section className="mt-8"><h2 className="text-lg font-semibold">{dc('workspace')}</h2><div className="mt-3 overflow-x-auto rounded-lg border border-border bg-card"><table className="w-full min-w-[560px] text-sm"><tbody>{team.map(p => {
      const roles = data!.roles.filter(r => r.user_id === p.id);
      return <tr key={p.id} className="border-t border-border first:border-0"><td className="p-4"><span className="font-medium">{p.full_name || p.email}</span><span className="block text-xs text-muted-foreground">{p.email}</span></td>
        <td className="p-4">{roles.map(r => <span key={r.id} className="me-2 inline-flex items-center gap-1 rounded-md bg-secondary px-2 py-1 text-xs">{dc(r.role)}
          <button type="button" aria-label={`${dc('revoke')} ${dc(r.role)}`} disabled={busy} className="text-destructive" onClick={() => void run(() => supabase.from('user_roles').delete().eq('id', r.id))}><Trash2 size={12} /></button></span>)}</td></tr>;
    })}</tbody></table>{q.isLoading && <p className="p-4 text-sm text-muted-foreground">…</p>}</div></section>
    <section className="mt-8"><h2 className="text-lg font-semibold">{dc('guests')}</h2>
      {data && guests.length === 0 ? <p className="mt-3 rounded-md border border-dashed border-border p-8 text-center text-sm text-muted-foreground">{dc('noGuests')}</p> :
      <div className="mt-3 overflow-x-auto rounded-lg border border-border bg-card"><table className="w-full min-w-[640px] text-sm"><tbody>{guests.map(p =>
        <tr key={p.id} className="border-t border-border first:border-0"><td className="p-4"><span className="font-medium">{p.full_name || '—'}</span><span className="block text-xs text-muted-foreground">{p.email}</span></td>
          <td className="p-4 text-muted-foreground">{p.phone || '—'} · {p.country || '—'}</td><td className="p-4 tabular-nums">{bookingsByEmail.get(p.email) ?? 0}</td>
          <td className="p-4 text-end"><Button variant="outline" size="sm" disabled={busy || !p.email} onClick={() => void run(() => reinvite(p.email, 'staff'))}>{dc('staff')}</Button></td></tr>)}</tbody></table></div>}
    </section>
  </div>;
}
