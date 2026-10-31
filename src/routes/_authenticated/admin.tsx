import { useInterfaceCopy } from "@/lib/interface-copy";
import { createFileRoute, Link, Outlet, useRouterState } from '@tanstack/react-router';
import { useState } from 'react';
import { LayoutDashboard, CalendarCheck, BedDouble, Banknote, CreditCard, Images, FileText, Settings, FlaskConical, Plug, PanelLeftClose, PanelLeftOpen, ExternalLink, Moon, Sun, Hotel } from 'lucide-react';
import { useI18n } from '@/lib/i18n';
import { bookingCopy } from '@/lib/booking/copy';
import { useDashboardCopy } from '@/lib/dashboard-copy';
import { useTheme } from '@/lib/theme';
import { LanguageSwitcher, CurrencySwitcher } from '@/components/SiteChrome';
import { Button } from '@/components/ui/button';
import lightLogo from '@/assets/siwa-logo-light.png.asset.json';
import darkLogo from '@/assets/siwa-logo-dark.png.asset.json';

export const Route = createFileRoute('/_authenticated/admin')({ component: AdminLayout });
const NAV = [
  {to:'/admin',key:'admin.overview',icon:LayoutDashboard,group:'operations'},
  {to:'/admin/reservations',key:'adm.res.title',icon:CalendarCheck,group:'operations'},
  {to:'/admin/inventory',key:'adm.inv.title',icon:BedDouble,group:'operations'},
  {to:'/admin/rates',key:'adm.rates.title',icon:Banknote,group:'operations'},
  {to:'/admin/payments',key:'adm.pay.title',icon:CreditCard,group:'operations'},
  {to:'/admin/rooms',key:'admin.rooms',icon:Hotel,group:'website'},
  {to:'/admin/content',key:'admin.content',icon:FileText,group:'website'},
  {to:'/admin/gallery',key:'admin.gallery',icon:Images,group:'website'},
  {to:'/admin/settings',key:'admin.settings',icon:Settings,group:'tools'},
  {to:'/admin/devtools',key:'adm.dev.title',icon:FlaskConical,group:'tools'},
  {to:'/admin/integrations',key:'admin.integrations',icon:Plug,group:'tools'},
] as const;
function AdminLayout() {
  const ui = useInterfaceCopy();
  const {t,lang} = useI18n();
  const dc = useDashboardCopy();
  const {dark,toggle} = useTheme();
  const [collapsed,setCollapsed] = useState(false);
  const pathname = useRouterState({select:s=>s.location.pathname});
  const label = (key:string) => key.startsWith('adm.') ? bookingCopy(lang,key) : t(key);
  const active = NAV.find(n => n.to === pathname || n.to + '/' === pathname);
  return <div className="admin-shell flex min-h-screen bg-background">
    <aside className={`admin-sidebar sticky top-0 hidden h-screen shrink-0 flex-col border-e border-border bg-card md:flex ${collapsed?'w-20':'w-64'}`}>
      <Link to="/admin" className="flex h-24 items-center gap-3 border-b border-border px-5">
        <img src={lightLogo.url} alt={ui("Siwa Palace")} className="h-14 w-14 object-contain dark:hidden"/>
        <img src={darkLogo.url} alt={ui("Siwa Palace")} className="hidden h-14 w-14 object-contain dark:block"/>
        {!collapsed && <span><span className="block text-sm font-semibold">{ui("Siwa Palace")}</span><span className="text-xs text-muted-foreground">{dc('workspace')}</span></span>}
      </Link>
      <nav className="flex-1 overflow-y-auto p-3" aria-label={dc('workspace')}>
        {(['operations','website','tools'] as const).map(group=><div key={group} className="mb-5">
          {!collapsed&&<p className="mb-2 px-3 text-[11px] font-medium uppercase text-muted-foreground">{dc(group)}</p>}
          {NAV.filter(n=>n.group===group).map(n=><Link key={n.to} to={n.to} activeOptions={{exact:true}} title={label(n.key)}
            className="mb-1 flex min-h-11 items-center gap-3 rounded-md px-3 text-sm text-muted-foreground hover:bg-secondary hover:text-foreground data-[status=active]:bg-primary data-[status=active]:font-medium data-[status=active]:text-primary-foreground"><n.icon size={18} className="shrink-0"/>{!collapsed&&<span>{label(n.key)}</span>}</Link>)}
        </div>)}
      </nav>
      <Button asChild variant="ghost" className="mx-3 mb-4 justify-start"><Link to="/"><ExternalLink/>{!collapsed&&t('admin.backToSite')}</Link></Button>
    </aside>
    <div className="min-w-0 flex-1">
      <header className="sticky top-0 z-30 flex min-h-20 flex-wrap items-center justify-between gap-3 border-b border-border bg-card px-4 py-3 lg:px-8">
        <div className="flex items-center gap-3"><Button variant="ghost" size="icon" title={dc(collapsed?'expand':'collapse')} aria-label={dc(collapsed?'expand':'collapse')} onClick={()=>setCollapsed(!collapsed)} className="hidden md:inline-flex">{collapsed?<PanelLeftOpen/>:<PanelLeftClose/>}</Button><div><p className="text-xs text-muted-foreground">{ui("Siwa Palace")} / {dc('workspace')}</p><p className="mt-1 text-sm font-semibold">{active?label(active.key):t('admin.title')}</p></div></div>
        <div className="flex items-center gap-2"><Button variant="ghost" size="icon" onClick={toggle} title={dc('theme')} aria-label={dc('theme')}>{dark?<Sun/>:<Moon/>}</Button><LanguageSwitcher/><CurrencySwitcher/><Button asChild variant="outline" className="hidden lg:inline-flex"><Link to="/">{t('admin.backToSite')}<ExternalLink/></Link></Button></div>
      </header>
      <nav className="flex gap-1 overflow-x-auto border-b border-border bg-card p-2 md:hidden" aria-label={dc('workspace')}>{NAV.map(n=><Link key={n.to} to={n.to} activeOptions={{exact:true}} className="flex shrink-0 items-center gap-2 rounded-md px-3 py-2 text-sm text-muted-foreground data-[status=active]:bg-primary data-[status=active]:text-primary-foreground"><n.icon size={16}/>{label(n.key)}</Link>)}</nav>
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2 text-xs text-muted-foreground lg:px-8"><FlaskConical size={14} className="text-copper"/><span>{dc('local')}</span><span className="ms-auto text-copper">{dc('sample')} · {bookingCopy(lang,'bk.pay.testMode')}</span></div>
      <main className="admin-content mx-auto max-w-[1500px] p-4 lg:p-8"><Outlet/></main>
    </div>
  </div>;
}
