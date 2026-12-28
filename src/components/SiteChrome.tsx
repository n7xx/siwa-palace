import { useInterfaceCopy } from "@/lib/interface-copy";
import { skipToMainLabel } from "@/lib/skip-label";
import { Link, useRouterState } from "@tanstack/react-router";
import { Suspense, lazy, useEffect, useRef, useState } from "react";
import {
  ArrowUpRight,
  ArrowUp,
  MapPin,
  Mail,
  Phone,
  Instagram,
  Facebook,
  Menu,
  X,
  Sun,
  Moon,
  House,
  BedDouble,
  CalendarDays,
  Info,
  Heart,
  MessageCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { ALL_LANGUAGES, useI18n } from "@/lib/i18n";
import { flagUrl, loadFlagUrl } from "@/lib/flag-assets";
import { useStore } from "@/lib/store-context";
import { useCopy, type CopyKey } from "@/lib/site-copy";
import { useBc } from "@/lib/booking/copy";
import brandLogo from "@/assets/siwa-logo-128.webp";
import developerLogo from "@/assets/4-creative-logo.webp";
import { useTheme } from "@/lib/theme";
import { useListingCopy } from "@/lib/booking-listing-copy";
import { localizePhotoCredit, ownerAddressOrNull } from "@/lib/photo-credit";
import { AccountControl } from "@/components/AccountControl";
import { GuestNotificationBell } from "@/components/GuestNotificationBell";
import { BookingJourney } from "@/components/booking/BookingJourney";
import { langSearch } from "@/lib/lang-search";

export { langSearch };

const selectCls =
  "rounded-md border border-current/20 bg-transparent px-2.5 py-1.5 text-xs focus:outline-none focus:ring-1 focus:ring-ring [&>option]:bg-card [&>option]:text-foreground";

function ThemeToggle() {
  const { dark, toggle } = useTheme();
  const c = useCopy();
  const label = c(dark ? "theme.light" : "theme.dark");
  return (
    <Button
      variant="ghost"
      size="icon"
      onClick={toggle}
      aria-label={label}
      className="h-11 w-11 shrink-0 rounded-lg border border-current/25 text-current hover:bg-current/10 hover:text-current"
    >
      {dark ? <Sun aria-hidden className="size-4" /> : <Moon aria-hidden className="size-4" />}
    </Button>
  );
}

export function BrandLogo({ className }: { className: string }) {
  const { lang } = useI18n();
  return (
    <span className={`inline-grid shrink-0 place-items-center ${className}`}>
      <img
        src={brandLogo}
        alt={lang === "ar" ? "شعار سيوة بالاس" : "Siwa Palace logo"}
        className="h-full w-full rounded-md object-contain"
        width={80}
        height={80}
        decoding="async"
        fetchPriority="low"
      />
    </span>
  );
}

// The language dialog (Radix Dialog + full language list) loads only
// when a visitor actually opens it; public pages ship just this
// trigger button, which is also the server-rendered fallback so there
// is no layout shift when the dialog chunk arrives.
const LazyLanguagePickerDialog = lazy(() =>
  import("@/components/LanguagePickerDialog").then((m) => ({
    default: m.LanguagePickerDialog,
  })),
);

export function LanguageSwitcher() {
  const { lang } = useI18n();
  const c = useCopy();
  const [requested, setRequested] = useState(false);
  const [extraFlag, setExtraFlag] = useState<{ code: string; src: string | undefined } | undefined>(
    undefined,
  );
  const current =
    ALL_LANGUAGES.find((l) => l.code === lang) ?? ALL_LANGUAGES.find((l) => l.code === "en");
  const currentFlag = current
    ? (flagUrl(current.flag) ?? (extraFlag?.code === current.flag ? extraFlag.src : undefined))
    : undefined;
  useEffect(() => {
    if (!current || flagUrl(current.flag)) return;
    let live = true;
    const code = current.flag;
    void loadFlagUrl(code).then((url) => {
      if (live) setExtraFlag({ code, src: url });
    });
    return () => {
      live = false;
    };
  }, [current]);
  const trigger = (
    <Button
      type="button"
      variant="ghost"
      aria-label={current ? `${current.label}, ${c("common.language")}` : c("common.language")}
      title={c("common.language")}
      aria-haspopup="dialog"
      aria-expanded={false}
      onClick={() => setRequested(true)}
      className="h-11 gap-2 rounded-lg border border-current/25 px-2.5 text-xs text-current hover:bg-current/10 hover:text-current"
    >
      {current && currentFlag && (
        <img
          src={currentFlag}
          alt=""
          width={22}
          height={22}
          loading="lazy"
          className="size-[22px] shrink-0 rounded-full border border-border object-cover"
        />
      )}
      <span className="max-w-24 truncate">{current?.label}</span>
    </Button>
  );
  if (!requested) return trigger;
  return (
    <Suspense fallback={trigger}>
      <LazyLanguagePickerDialog initialOpen />
    </Suspense>
  );
}

export const NAV: {
  to: "/" | "/rooms" | "/destination" | "/gallery" | "/about" | "/faq" | "/contact";
  key: CopyKey;
}[] = [
  { to: "/", key: "nav.home" },
  { to: "/rooms", key: "nav.stay" },
  { to: "/destination", key: "nav.destination" },
  { to: "/gallery", key: "nav.gallery" },
  { to: "/about", key: "nav.about" },
  { to: "/faq", key: "nav.faq" },
  { to: "/contact", key: "nav.contact" },
];

export function Header({ overlay = false }: { overlay?: boolean }) {
  const { lang } = useI18n();
  const ui = useInterfaceCopy();
  const c = useCopy();
  const bc = useBc();
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  const headerRef = useRef<HTMLElement>(null);
  const onBookingPage = useRouterState({
    select: (state) =>
      state.location.pathname === "/book" || state.location.pathname.startsWith("/book/"),
  });

  useEffect(() => {
    const header = headerRef.current;
    if (!header) return;
    const measure = () =>
      document.documentElement.style.setProperty(
        "--site-header-height",
        `${header.getBoundingClientRect().height}px`,
      );
    const observer = new ResizeObserver(measure);
    observer.observe(header);
    measure();
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        menuButton.current?.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previous;
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 40);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);

  const transparent = overlay && !scrolled && !open;
  return (
    <header
      ref={headerRef}
      className={`site-header fixed inset-x-0 top-0 z-50 transition-colors duration-300 ${
        transparent
          ? "header-overlay text-ink-foreground"
          : "border-b border-border bg-background/95 text-foreground backdrop-blur-xl"
      }`}
    >
      <div
        className={`header-utilities hidden border-b border-current/15 ${scrolled ? "" : "lg:block"}`}
      >
        <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-4 px-8">
          <span className="flex min-w-0 items-center gap-2 text-[13px] font-medium">
            <MapPin size={14} className="shrink-0 text-copper" aria-hidden />
            <span className="truncate">{c("hero.eyebrow")}</span>
          </span>
          <div className="flex shrink-0 items-center gap-1">
            <GuestNotificationBell />
            <AccountControl />
            <Button
              asChild
              variant="ghost"
              className="h-auto min-h-9 max-w-44 whitespace-normal px-3 text-xs text-current hover:bg-current/10 hover:text-current"
            >
              <Link to="/manage" search={langSearch(lang)}>
                <CalendarDays aria-hidden />
                {bc("bk.manage.title")}
              </Link>
            </Button>
            <div className="ms-3 flex items-center gap-2 border-s border-current/15 ps-3">
              <LanguageSwitcher />
              <ThemeToggle />
            </div>
          </div>
        </div>
      </div>
      <div className="header-main mx-auto grid max-w-[1440px] grid-cols-[minmax(0,1fr)_auto] items-center gap-4 px-5 lg:grid-cols-[auto_minmax(0,1fr)_auto] lg:gap-8 lg:px-8">
        <Link to="/" search={langSearch(lang)} className="flex min-w-0 items-center gap-3">
          <BrandLogo className="h-12 w-12 lg:h-14 lg:w-14" />
          <span className="flex min-w-0 flex-col leading-none">
            <span className="whitespace-nowrap font-display text-lg font-semibold min-[380px]:text-2xl">
              {ui("Siwa Palace")}
            </span>
            <span className="mt-1 truncate text-[11px] font-medium uppercase opacity-85">
              {ui("Ecolodges Houses")}
            </span>
          </span>
        </Link>

        <nav
          className="hidden min-w-0 flex-wrap items-center justify-center gap-x-4 gap-y-1 lg:flex xl:gap-x-5"
          aria-label={c("nav.menu")}
        >
          {NAV.map((n) => (
            <Button
              key={n.to}
              asChild
              variant="ghost"
              className="header-nav-link h-auto min-h-11 rounded-md px-2 py-2 text-current hover:text-current"
            >
              <Link
                to={n.to}
                search={langSearch(lang)}
                activeOptions={{ exact: n.to === "/" }}
                activeProps={{ "aria-current": "page" }}
              >
                {c(n.key)}
              </Link>
            </Button>
          ))}
        </nav>

        <div className="hidden shrink-0 items-center lg:flex">
          {!onBookingPage && (
            <Button
              asChild
              variant="hospitality"
              className="h-auto min-h-12 max-w-48 whitespace-normal px-5 py-3 text-sm"
            >
              <Link to="/book" search={langSearch(lang)}>
                {c("nav.enquire")} <ArrowUpRight className="rtl:-scale-x-100" aria-hidden />
              </Link>
            </Button>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-2 lg:hidden">
          <GuestNotificationBell />
          <AccountControl compact />
          <ThemeToggle />
          <Button
            ref={menuButton}
            variant="ghost"
            size="icon"
            className="h-11 w-11 border border-current/30 bg-transparent text-current hover:bg-current/10 lg:hidden"
            onClick={() => setOpen(!open)}
            aria-expanded={open}
            aria-controls="mobile-navigation"
            aria-label={open ? c("nav.close") : c("nav.menu")}
          >
            {open ? <X aria-hidden /> : <Menu aria-hidden />}
          </Button>
        </div>
      </div>

      {open && (
        <div
          id="mobile-navigation"
          className="max-h-[calc(100svh-190px)] overflow-y-auto border-t border-border bg-background px-5 pb-8 pt-4 text-foreground lg:hidden"
        >
          <nav className="flex flex-col" aria-label={c("nav.menu")}>
            {NAV.map((n) => (
              <Link
                key={n.to}
                to={n.to}
                activeOptions={{ exact: n.to === "/" }}
                activeProps={{ "aria-current": "page" }}
                onClick={() => setOpen(false)}
                className="border-b border-border py-3 font-display text-2xl data-[status=active]:text-copper"
              >
                {c(n.key)}
              </Link>
            ))}
          </nav>
          <div className="mt-5 flex flex-wrap items-center gap-2">
            <LanguageSwitcher />
          </div>
          {!onBookingPage && (
            <Button asChild variant="hospitality" className="mt-6 h-12 w-full">
              <Link to="/book" search={langSearch(lang)} onClick={() => setOpen(false)}>
                {c("nav.enquire")} <ArrowUpRight aria-hidden className="rtl:-scale-x-100" />
              </Link>
            </Button>
          )}
          <Link
            to="/manage"
            search={langSearch(lang)}
            onClick={() => setOpen(false)}
            className="mt-3 block text-center text-sm uppercase tracking-[0.16em] opacity-80"
          >
            {bc("bk.manage.title")}
          </Link>
        </div>
      )}
    </header>
  );
}

export const SOCIAL = [
  { label: "Instagram", href: "https://www.instagram.com/siwa_palace/" },
  { label: "Facebook", href: "https://www.facebook.com/siwapalace/" },
];

function MobileBottomNav() {
  const { lang } = useI18n();
  const c = useCopy();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const items = [
    { to: "/", key: "nav.home", icon: House },
    { to: "/rooms", key: "nav.stay", icon: BedDouble },
    { to: "/book", key: "nav.enquire", icon: CalendarDays },
    { to: "/about", key: "nav.about", icon: Info },
    { to: "/contact", key: "nav.contact", icon: Phone },
  ] as const;
  return (
    <nav className="mobile-bottom-nav md:hidden" aria-label={c("nav.menu")}>
      {items.map(({ to, key, icon: Icon }, i) => {
        const active =
          to === "/" ? pathname === "/" : pathname === to || pathname.startsWith(`${to}/`);
        return (
          <Button
            key={to}
            asChild
            variant="ghost"
            className={`mobile-nav-item ${i === 2 ? "mobile-nav-book" : ""}`}
          >
            <Link
              to={to}
              search={langSearch(lang)}
              aria-label={c(key)}
              aria-current={active ? "page" : undefined}
              title={c(key)}
            >
              <span className="mobile-nav-symbol">
                <Icon size={21} strokeWidth={1.7} aria-hidden />
              </span>
              <span className="mobile-nav-label">{c(key)}</span>
            </Link>
          </Button>
        );
      })}
    </nav>
  );
}

export function Footer({ showBookingCta = true }: { showBookingCta?: boolean }) {
  const { lang } = useI18n();
  const ui = useInterfaceCopy();
  const l = useListingCopy();
  const c = useCopy();
  const bc = useBc();
  const { data } = useStore();
  const ct = data.settings.contact;
  const footerLink =
    "inline-flex min-h-11 items-center gap-2 text-sm text-footer-muted transition-colors hover:text-footer-accent focus-visible:rounded-sm focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-footer-accent";
  return (
    <footer className="support-safe-footer bg-footer text-footer-foreground [&_select>option]:bg-footer [&_select>option]:text-footer-foreground">
      {showBookingCta && (
        <div className="mx-auto max-w-7xl px-5 lg:px-8">
          <div className="flex flex-col justify-between gap-6 border-b border-footer-border py-10 md:flex-row md:items-center md:py-12">
            <div>
              <h2 className="footer-plan-title font-display text-3xl leading-tight md:text-4xl">
                {c("footer.plan")}
              </h2>
              <p className="mt-3 max-w-xl text-sm leading-relaxed text-footer-muted">
                {c("footer.planNote")}
              </p>
            </div>
            <Button
              asChild
              variant="link"
              className="h-auto min-h-11 shrink-0 px-0 text-footer-accent underline-offset-4 hover:text-footer-foreground"
            >
              <Link to="/book" search={langSearch(lang)}>
                {c("nav.enquire")}
                <ArrowUpRight aria-hidden className="rtl:-scale-x-100" />
              </Link>
            </Button>
          </div>
        </div>
      )}
      <div className="mx-auto grid max-w-7xl grid-cols-1 gap-x-10 gap-y-10 px-5 py-12 sm:grid-cols-2 lg:grid-cols-12 lg:px-8">
        <div className="sm:col-span-2 lg:col-span-4">
          <Link to="/" search={langSearch(lang)} className="inline-flex items-center gap-4">
            <img
              src={brandLogo}
              alt={lang === "ar" ? "شعار سيوة بالاس" : "Siwa Palace logo"}
              width={80}
              height={80}
              loading="lazy"
              decoding="async"
              fetchPriority="low"
              className="h-20 w-20 shrink-0 object-contain"
            />
            <div>
              <p className="font-display text-3xl">{ui("Siwa Palace")}</p>
              <p className="mt-1 text-xs uppercase text-footer-muted">{ui("Ecolodges Houses")}</p>
            </div>
          </Link>
          <p className="mt-5 max-w-sm text-sm leading-relaxed text-footer-muted">
            {c("footer.tagline")}
          </p>
          <div className="mt-6 flex gap-3" role="group" aria-label={c("footer.follow")}>
            {SOCIAL.map((s, i) => (
              <Button
                key={s.label}
                asChild
                variant="outline"
                size="icon"
                className="size-11 rounded-full border-footer-border bg-transparent text-footer-foreground hover:border-footer-accent hover:bg-footer-accent/10 hover:text-footer-accent"
              >
                <a
                  href={s.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={ui(s.label)}
                  title={ui(s.label)}
                >
                  {i === 0 ? (
                    <Instagram aria-hidden size={19} />
                  ) : (
                    <Facebook aria-hidden size={19} />
                  )}
                </a>
              </Button>
            ))}
          </div>
        </div>
        <nav className="lg:col-span-2" aria-label={c("footer.explore")}>
          <h2 className="footer-heading">{c("footer.explore")}</h2>
          <ul className="mt-3">
            {NAV.filter((n) => n.to !== "/faq" && n.to !== "/contact").map((n) => (
              <li key={n.to}>
                <Link to={n.to} search={langSearch(lang)} className={footerLink}>
                  {c(n.key)}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <nav className="lg:col-span-3" aria-label={c("footer.guest")}>
          <h2 className="footer-heading">{c("footer.guest")}</h2>
          <ul className="mt-3">
            <li>
              <Link to="/book" search={langSearch(lang)} className={footerLink}>
                {c("nav.enquire")}
              </Link>
            </li>
            <li>
              <Link to="/manage" search={langSearch(lang)} className={footerLink}>
                {bc("bk.manage.title")}
              </Link>
            </li>
            <li>
              <Link to="/faq" search={langSearch(lang)} className={footerLink}>
                {c("nav.faq")}
              </Link>
            </li>
            <li>
              <Link to="/contact" search={langSearch(lang)} className={footerLink}>
                {c("nav.contact")}
              </Link>
            </li>
            <li>
              <Link to="/privacy" search={langSearch(lang)} className={footerLink}>
                {c("footer.privacy")}
              </Link>
            </li>
            <li>
              <Link to="/terms" search={langSearch(lang)} className={footerLink}>
                {c("footer.terms")}
              </Link>
            </li>
          </ul>
        </nav>
        <div className="min-w-0 lg:col-span-3">
          <h2 className="footer-heading">{c("contact.title")}</h2>
          <ul className="mt-3 space-y-3">
            <li className="flex items-start gap-3 pt-3 text-sm leading-relaxed text-footer-muted">
              <MapPin aria-hidden className="mt-0.5 size-4 shrink-0 text-footer-accent" />
              <span>
                {ownerAddressOrNull(ct.address) ??
                  (lang === "ar"
                    ? "شارع الشحايم، واحة سيوة، مطروح 51714"
                    : "El-Shahayem Street, Siwa Oasis, Matrouh 51714")}
              </span>
            </li>
            {ct.phone && (
              <li>
                <a href={`tel:${ct.phone}`} className={footerLink}>
                  <Phone aria-hidden className="size-4 shrink-0 text-footer-accent" />
                  <bdi>{ct.phone}</bdi>
                </a>
              </li>
            )}
            {ct.phone && (
              <li>
                <a
                  href={`https://wa.me/${ct.phone.replace(/[^0-9]/g, "")}`}
                  target="_blank"
                  rel="noreferrer"
                  className={footerLink}
                >
                  <MessageCircle aria-hidden className="size-4 shrink-0 text-footer-accent" />
                  <span>WhatsApp</span>
                  <bdi>{ct.phone}</bdi>
                </a>
              </li>
            )}
            {
              <li>
                <a
                  href={
                    ct.mapUrl && !ct.mapUrl.includes("29.181864308132,25.502430156557")
                      ? ct.mapUrl
                      : "https://www.google.com/maps/search/?api=1&query=Siwa+Palace+Eco-Lodge&query_place_id=ChIJT5-LFFOvehQRFcbLvtw2lMY"
                  }
                  target="_blank"
                  rel="noreferrer"
                  className={footerLink}
                >
                  <MapPin aria-hidden className="size-4 shrink-0 text-footer-accent" />
                  {c("contact.map")}
                </a>
              </li>
            }
            {ct.email && (
              <li>
                <a href={`mailto:${ct.email}`} className={`${footerLink} break-all`}>
                  <Mail aria-hidden className="size-4 shrink-0 text-footer-accent" />
                  <bdi>{ct.email}</bdi>
                </a>
              </li>
            )}
            <li className="pt-1 text-sm leading-relaxed text-footer-muted">
              {lang === "ar"
                ? "الوصول من 2 ظهرا، والمغادرة حتى 12 ظهرا"
                : "Check-in from 2 PM, check-out until 12 PM"}
            </li>
          </ul>
        </div>
      </div>
      <div className="mx-auto max-w-7xl px-5 lg:px-8">
        <div className="flex flex-wrap items-center justify-between gap-4 border-t border-footer-border py-5">
          <div
            className="flex flex-wrap items-center gap-3"
            role="group"
            aria-label={c("footer.preferences")}
          >
            <LanguageSwitcher />
          </div>
          <Button
            variant="ghost"
            onClick={() =>
              window.scrollTo({
                top: 0,
                behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
                  ? "instant"
                  : "smooth",
              })
            }
            className="text-footer-muted hover:bg-footer-accent/10 hover:text-footer-accent"
          >
            {c("footer.backTop")}
            <ArrowUp aria-hidden size={16} />
          </Button>
        </div>
        <p className="max-w-3xl pb-5 text-xs leading-relaxed text-footer-muted">
          {c("footer.imagery")}{" "}
          <Link
            to="/image-sources"
            search={langSearch(lang)}
            className="font-medium text-footer-accent underline-offset-4 hover:underline"
          >
            {c("footer.imageSources")}
          </Link>
        </p>
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-4 border-t border-footer-border py-5 pe-20 text-xs text-footer-muted min-[1368px]:pe-0">
          <span>
            © {new Date().getFullYear()} {ui("Siwa Palace")}. {c("footer.rights")}
          </span>
          <a
            href="https://www.facebook.com/4crevtive"
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`${c("footer.developedBy")} 4 Creative — Facebook`}
            className="group inline-flex min-h-11 max-w-full flex-wrap items-center justify-center gap-x-3 gap-y-1 rounded-lg px-2 py-1 text-center transition-colors hover:bg-footer-accent/10 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-footer-accent"
          >
            <Heart
              aria-hidden
              size={15}
              className="shrink-0 fill-footer-accent text-footer-accent transition-transform duration-300 group-hover:scale-110"
            />
            <span className="text-[13px] font-medium tracking-[0.01em] text-footer-muted transition-colors group-hover:text-footer-foreground">
              {c("footer.developedBy")}
            </span>
            <span className="text-[13px] font-semibold text-footer-foreground">4 Creative</span>
            <img
              src={developerLogo}
              alt="4 Creative"
              width={489}
              height={399}
              loading="lazy"
              decoding="async"
              fetchPriority="low"
              className="h-10 w-auto max-w-16 shrink-0 object-contain transition-transform duration-300 group-hover:scale-[1.04] sm:h-11"
            />
          </a>
        </div>
      </div>
    </footer>
  );
}

export function PageShell({
  children,
  overlay = false,
  footerBookingCta = true,
}: {
  children: React.ReactNode;
  overlay?: boolean;
  footerBookingCta?: boolean;
}) {
  const { lang } = useI18n();
  const skipLabel = skipToMainLabel(lang);
  const path = useRouterState({ select: (state) => state.location.pathname });
  const booking = path === "/book" || path.startsWith("/book/");
  return (
    <div className="public-page-shell flex min-h-screen flex-col">
      <a href="#main-content" className="skip-link">
        {skipLabel}
      </a>
      <Header overlay={overlay} />
      <main
        id="main-content"
        tabIndex={-1}
        className={`flex-1 outline-none ${overlay ? "" : "pt-[var(--site-header-height)]"}`}
      >
        {booking && <BookingJourney />}
        {children}
      </main>
      <Footer showBookingCta={booking ? false : footerBookingCta} />
      <MobileBottomNav />
    </div>
  );
}

/** Editorial page header used on interior pages. */
export function PageIntro({
  eyebrow,
  title,
  lead,
  image,
  hero = false,
}: {
  eyebrow?: string;
  title: string;
  lead?: string;
  image?: { src: string; srcSet?: string | undefined; alt: string } | undefined;
  hero?: boolean;
}) {
  if (image || hero) {
    return (
      <section className="interior-hero relative -mt-[var(--site-header-height)] flex min-h-[62vh] items-end overflow-hidden bg-ink text-ink-foreground">
        {image ? (
          <img
            src={image.src}
            srcSet={image.srcSet}
            sizes="100vw"
            alt={image.alt}
            width={1600}
            height={900}
            className="absolute inset-0 h-full w-full object-cover object-[center_38%] md:object-center"
            decoding="async"
            fetchPriority="high"
          />
        ) : (
          <div
            aria-hidden
            className="absolute inset-0 bg-[radial-gradient(circle_at_75%_20%,color-mix(in_oklch,var(--copper)_38%,transparent),transparent_42%),linear-gradient(135deg,var(--ink),var(--primary))]"
          />
        )}
        <div className="hero-overlay absolute inset-0" />
        <div className="relative mx-auto w-full max-w-7xl px-5 pb-14 pt-40 lg:px-8">
          {eyebrow && (
            <p className="animate-fade-up text-xs uppercase tracking-[0.3em] text-sand">
              {eyebrow}
            </p>
          )}
          <h1 className="animate-fade-up-late mt-3 max-w-3xl font-display text-5xl font-medium leading-[1.05] md:text-7xl">
            {title}
          </h1>
          {lead && (
            <p className="animate-fade-up-latest mt-5 max-w-2xl text-base opacity-85 md:text-lg">
              {lead}
            </p>
          )}
        </div>
      </section>
    );
  }
  return (
    <section className="mx-auto max-w-7xl px-5 pb-10 pt-16 lg:px-8">
      {eyebrow && <p className="text-xs uppercase tracking-[0.3em] text-copper">{eyebrow}</p>}
      <h1 className="mt-3 max-w-3xl font-display text-5xl font-medium leading-[1.05] md:text-6xl">
        {title}
      </h1>
      {lead && <p className="mt-5 max-w-2xl text-lg text-muted-foreground">{lead}</p>}
    </section>
  );
}
