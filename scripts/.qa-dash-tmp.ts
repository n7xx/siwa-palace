import { createClient } from '@supabase/supabase-js';
const url = process.env['SUPABASE_URL']!, svc = process.env['SUPABASE_SERVICE_ROLE_KEY']!, anonKey = process.env['SUPABASE_PUBLISHABLE_KEY'] ?? process.env['VITE_SUPABASE_PUBLISHABLE_KEY']!;
const kf = (key: string): typeof fetch => (i, init) => { const h = new Headers(init?.headers); if (key.startsWith('sb_') && h.get('Authorization') === `Bearer ${key}`) h.delete('Authorization'); h.set('apikey', key); return fetch(i, { ...init, headers: h }); };
const service = createClient(url, svc, { auth: { persistSession: false }, global: { fetch: kf(svc) } });
const mode = process.argv[2];
const email = 'qa-dash@siwapalace-qa.invalid';
if (mode === 'create') {
  const password = crypto.randomUUID() + 'Aa1!';
  const u = await service.auth.admin.createUser({ email, password, email_confirm: true });
  if (u.error) throw u.error;
  const r = await service.from('user_roles').insert({ user_id: u.data.user.id, role: 'admin' });
  if (r.error) throw r.error;
  const anon = createClient(url, anonKey, { auth: { persistSession: false }, global: { fetch: kf(anonKey) } });
  const s = await anon.auth.signInWithPassword({ email, password });
  if (s.error) throw s.error;
  const ref = new URL(url).hostname.split('.')[0];
  await Bun.write('/tmp/browser/dash/session.json', JSON.stringify({ key: `sb-${ref}-auth-token`, session: s.data.session, id: u.data.user.id }));
  console.log('created');
} else if (mode === 'flip') {
  const v = process.argv[3] === 'on';
  const r = await service.from('room_categories').update({ active: v }).eq('id', 'room-61w29'); console.log('flip', v, r.error?.message ?? 'ok');
} else {
  const list = await service.auth.admin.listUsers({ perPage: 200 });
  for (const u of list.data.users.filter(x => x.email === email)) {
    await service.from('user_roles').delete().eq('user_id', u.id);
    await service.from('profiles').delete().eq('id', u.id);
    const d = await service.auth.admin.deleteUser(u.id); console.log('deleted', d.error?.message ?? 'ok');
  }
}
