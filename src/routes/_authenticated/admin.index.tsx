import { brandImageMetadata } from "@/lib/social-metadata";
import { formatDate } from "@/lib/currency";
import { useInterfaceCopy } from "@/lib/interface-copy";
import { usePriceDisplay } from '@/lib/use-price-display';
import { createFileRoute, Link } from '@tanstack/react-router';
import { CalendarCheck, LogIn, LogOut, BedDouble, ArrowUpRight, Wallet, Images, FileText, Hotel } from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import { useStore } from '@/lib/store-context';
import { useBooking } from '@/lib/booking/db';
import { calendarBookedRooms, todayISO } from '@/lib/booking/engine';
import { financeSummary } from '@/lib/booking/finance';
import { useBc } from '@/lib/booking/copy';
import { useDashboardCopy } from '@/lib/dashboard-copy';
import { Button } from '@/components/ui/button';
import { CurrencyAccounts } from '@/components/admin/CurrencyAccounts';
import { useCurrencyCopy } from '@/lib/booking/currency-copy';
export const Route = createFileRoute('/_authenticated/admin/')({
  head: () => ({ meta: [
      ...brandImageMetadata(),{"title": "Overview — Siwa Palace owner workspace"}, {"name": "description", "content": "Manage overview in the local Siwa Palace demonstration workspace."}, {"property": "og:title", "content": "Overview — Siwa Palace owner workspace"}, {"property": "og:description", "content": "Manage overview in the local Siwa Palace demonstration workspace."}, {"property": "og:type", "content": "website"}, {"name": "twitter:card", "content": "summary_large_image"}, {"name": "robots", "content": "noindex"}] }),
  component:AdminOverview});
function AdminOverview() {
  const ui = useInterfaceCopy();
  const { price, currency } = usePriceDisplay(true);
  const {t,lang} = useI18n(); const bc=useBc(); const dc=useDashboardCopy();
  const {data}=useStore(); const {data:bk}=useBooking(); const today=todayISO();
  const finance=financeSummary(bk); const cc=useCurrencyCopy();
  const occupied=bk.categories.reduce((sum,c)=>sum+calendarBookedRooms(bk,c.id,today),0);
  const physical=bk.rooms.filter(r=>r.active).length;
  const stats=[
    {label:bc('adm.dash.arrivals'),value:bk.reservations.filter(r=>r.status==='confirmed'&&r.checkIn===today).length,icon:LogIn},
    {label:bc('adm.dash.departures'),value:bk.reservations.filter(r=>r.status==='confirmed'&&r.checkOut===today).length,icon:LogOut},
    {label:dc('occupancy'),value:`${occupied} / ${physical}`,icon:BedDouble},
    {label:bc('adm.dash.upcoming'),value:bk.reservations.filter(r=>['pending','awaiting_payment','confirmed'].includes(r.status)&&r.checkIn>today).length,icon:CalendarCheck},
  ];
  const recent=[...bk.reservations].sort((a,b)=>b.createdAt.localeCompare(a.createdAt)).slice(0,5);
  return <div>
    <div className="flex flex-wrap items-end justify-between gap-4"><div><p className="mb-2 text-xs font-medium uppercase text-copper">{dc('today')} · {new Date(today+'T12:00:00Z').toLocaleDateString(lang,{weekday:'long',month:'short',day:'numeric'})}</p><h1>{t('admin.overview')}</h1></div><Button asChild><Link to="/admin/reservations">{bc('adm.res.title')}<ArrowUpRight/></Link></Button></div>
    <div className="mt-7 grid grid-cols-2 gap-3 xl:grid-cols-4">{stats.map(s=><div key={s.label} className="rounded-lg border border-border bg-card p-5"><div className="flex items-center justify-between gap-2"><p className="text-sm text-muted-foreground">{s.label}</p><s.icon className="shrink-0 text-primary" size={20}/></div><p className="mt-4 text-3xl font-semibold tabular-nums">{s.value}</p></div>)}</div>
    <CurrencyAccounts data={bk}/>
    <section className="mt-9"><div className="flex items-center justify-between gap-3"><h2>{dc('finance')}</h2><Button asChild variant="link"><Link to="/admin/payments">{dc('ledger')}<ArrowUpRight/></Link></Button></div><p className="mt-2 text-xs text-muted-foreground">{cc('base')} · {currency}</p><div className="mt-4 grid grid-cols-2 gap-5 xl:grid-cols-4">{[{label:bc('adm.dash.bookedValue'),value:finance.booked},{label:dc('net'),value:finance.net},{label:dc('balance'),value:finance.outstanding},{label:dc('refunds'),value:finance.refunded}].map((s,i)=><div key={s.label} className={`border-s-2 py-2 ps-4 ${i===1?'border-primary':'border-border'}`}><p className="flex items-center gap-2 text-xs text-muted-foreground">{i===1&&<Wallet size={14}/>} {s.label}</p><p className="mt-2 text-xl font-semibold tabular-nums">{price(s.value)}</p></div>)}</div></section>
    <section className="mt-10"><div className="flex items-center justify-between"><h2>{dc('recent')}</h2><Button asChild variant="link"><Link to="/admin/reservations">{dc('all')}<ArrowUpRight/></Link></Button></div><div className="mt-4 overflow-x-auto rounded-lg border border-border bg-card"><table className="w-full min-w-[620px] text-sm"><thead><tr><th>{bc('adm.res.guest')}</th><th>{bc('adm.res.dates')}</th><th>{bc('adm.res.filterStatus')}</th><th className="text-end">{bc('adm.res.total')}</th></tr></thead><tbody>{recent.map(r=><tr key={r.id}><td><Link to="/admin/reservations" className="font-medium text-primary">{r.guest.name}</Link><span className="mt-1 block text-xs text-muted-foreground">{r.reference} · {r.sample?dc('sample'):''}</span></td><td>{formatDate(r.checkIn, lang)} → {formatDate(r.checkOut, lang)}</td><td><span className={`admin-status ${r.status==='confirmed'?'bg-primary/10 text-primary':'bg-secondary text-secondary-foreground'}`}>{bc(`bk.status.${r.status}`)}</span></td><td className="text-end tabular-nums">{price(r.price.totalMinor)}</td></tr>)}</tbody></table>{!recent.length&&<p className="p-8 text-sm text-muted-foreground">{bc('adm.res.empty')}</p>}</div></section>
    <div className="mt-10 grid gap-8 xl:grid-cols-2"><section><h2>{dc('readiness')}</h2><div className="mt-4 divide-y divide-border">{[{label:t('admin.rooms'),value:data.rooms.length,to:'/admin/rooms' as const,icon:Hotel},{label:t('admin.gallery'),value:data.gallery.filter(g=>g.visible).length,to:'/admin/gallery' as const,icon:Images},{label:t('admin.content'),value:`${data.content.filter(c=>c.status==='published').length} / ${data.content.length}`,to:'/admin/content' as const,icon:FileText}].map(s=><Link key={s.to} to={s.to} className="flex items-center gap-4 py-4 text-sm hover:text-primary"><s.icon size={20} className="text-muted-foreground"/><span>{s.label}</span><span className="ms-auto font-semibold">{s.value}</span><ArrowUpRight size={16}/></Link>)}</div></section><section><h2>{dc('activity')}</h2><ul className="mt-4 divide-y divide-border">{[...bk.audit].sort((a,b)=>b.at.localeCompare(a.at)).slice(0,4).map(a=><li key={a.id} className="flex gap-3 py-3 text-sm"><CalendarCheck size={16} className="mt-1 shrink-0 text-primary"/><div><p>{/^SP-/.test(a.detail) ? a.detail : dc("activity")}</p><p className="mt-1 text-xs text-muted-foreground">{new Date(a.at).toLocaleString(lang)}</p></div></li>)}</ul></section></div>
  </div>;
}
