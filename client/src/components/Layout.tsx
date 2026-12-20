import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';
import clsx from 'clsx';
import { BarChart3, BookOpen, CalendarDays, CalendarHeart, ChevronDown, ClipboardCheck, ClipboardList, FileCheck2, GraduationCap, HandCoins, HandHeart, HeartHandshake, Home, LifeBuoy, LineChart, LogOut, Mail, Menu, MessagesSquare, Receipt, Repeat, Settings, ShieldAlert, ShieldCheck, Sparkles, Store, UserCog, UserPlus, Users, UsersRound, Utensils, Wallet } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { Area, useAuth } from '../lib/auth';
import { RoleSwitcher, useLogout } from './RolePicker';
import Automations from './Automations';

/** soon: אזור שעוד לא פותח. מוצג עם תווית "בקרוב" למי שיש לו הרשאה לאזור, ובלי קישור. מסירים את הסימון כשהאזור עולה */
type NavItem = { to: string; label: string; icon: typeof Users; area?: Area; hideForRoles?: string[]; also?: string[]; soon?: boolean; end?: boolean };
type NavGroup = { key: string; title?: string; items: NavItem[] };

/** החלוקה והסדר לפי כרטיסיות-העל במסמך האפיון. קבוצה בלי כותרת היא קישור שעומד בפני עצמו */
const NAV: NavGroup[] = [
  { key: 'home', items: [{ to: '/', label: 'מסך ראשי', icon: Home, end: true }] },
  { key: 'membership', title: 'חברות בחצר', items: [
    { to: '/members', label: 'חברים', icon: Users, area: 'members' },
    { to: '/intake', label: 'קבלת חברים', icon: UserPlus, area: 'intake' },
  ] },
  { key: 'community', title: 'חברתי', items: [
    { to: '/workshops', label: 'סדנאות', icon: CalendarDays, area: 'workshops' },
    { to: '/events', label: 'אירועים', icon: CalendarHeart, area: 'workshops' },
    { to: '/shabbat-meals', label: 'סעודות שבת', icon: Utensils, area: 'workshops' },
    { to: '/scholarships', label: 'תכנית מלגות', icon: GraduationCap, area: 'workshops' },
    { to: '/study', label: 'צא ולמד', icon: BookOpen, area: 'workshops' },
    { to: '/series-programs', label: 'תכניות סדרה', icon: Repeat, area: 'workshops' },
    { to: '/soon/mutual', label: 'אלו לאלו', icon: HandHeart, area: 'workshops', soon: true },
  ] },
  { key: 'social', title: 'סוציאלי', items: [
    { to: '/requests', label: 'פניות ובקשות סיוע', icon: ClipboardList, area: 'requests' },
    { to: '/bureaucracy', label: 'הפנינג בירוקרטיה', icon: FileCheck2, area: 'socialWork' },
    { to: '/plans', label: 'תכניות אישיות', icon: LifeBuoy, area: 'socialWork' },
    { to: '/consultations', label: 'ייעוץ קצר', icon: MessagesSquare, area: 'socialWork' },
    { to: '/treatments', label: 'ליווי טיפול פסיכולוגי (שפ"ח)', icon: HeartHandshake, area: 'treatments' },
    { to: '/social-events', label: 'אירועים סוציאליים', icon: Sparkles, area: 'socialWork' },
    { to: '/complaints', label: 'דיווחים ותלונות', icon: ShieldAlert, area: 'socialWork' },
    { to: '/partnerships', label: 'שיתופי פעולה', icon: HandHeart, area: 'socialWork' },
  ] },
  { key: 'family', title: 'קשר משפחתי', items: [
    { to: '/family', label: 'אירועי קשר משפחתי', icon: UsersRound, area: 'family', end: true },
    { to: '/mediations', label: 'גישור משפחתי', icon: MessagesSquare, area: 'family', also: ['/family/external-meetings'] },
    { to: '/family/people', label: 'תכניות ואנשים', icon: LifeBuoy, area: 'family' },
  ] },
  { key: 'forms', items: [{ to: '/forms', label: 'שאלונים ומשובים', icon: ClipboardCheck, area: 'forms' }] },
  { key: 'national-insurance', items: [{ to: '/soon/national-insurance', label: 'ביטוח לאומי', icon: ShieldCheck, area: 'reports', soon: true }] },
  { key: 'finance', title: 'כספים', items: [
    { to: '/finance', label: 'כספים', icon: Wallet, area: 'finance' },
    { to: '/income', label: 'הכנסות', icon: HandCoins, area: 'finance' },
    // למי שאין לו את אזור קשר משפחתי: הכניסה לסכומים שלו
    { to: '/family/finance', label: 'כספי קשר משפחתי', icon: UsersRound, area: 'finance', hideForRoles: ['DEMO_ADMIN'] },
    { to: '/expense-orders', label: 'הזמנת הוצאות', icon: Receipt, area: 'orders' },
    { to: '/soon/budget', label: 'רווח, תקציב ותזרים', icon: LineChart, area: 'finance', soon: true },
    { to: '/vendors', label: 'ספקים', icon: Store, area: 'vendors' },
  ] },
  { key: 'office', title: 'משרדי', items: [
    { to: '/staff', label: 'אנשי צוות', icon: UserCog, area: 'settings' },
    { to: '/reports', label: 'דוחות', icon: BarChart3, area: 'reports' },
    { to: '/contact-messages', label: 'יצירת קשר', icon: Mail, area: 'settings' },
    { to: '/settings', label: 'הגדרות', icon: Settings, area: 'settings' },
  ] },
];

const DEFAULT_OPEN: Record<string, boolean> = { membership: true, community: true };

const readOpenGroups = (): Record<string, boolean> => {
  try {
    return { ...DEFAULT_OPEN, ...JSON.parse(localStorage.getItem('navGroups') ?? '{}') };
  } catch {
    return DEFAULT_OPEN;
  }
};

const isUnder = (pathname: string, base: string) => pathname === base || pathname.startsWith(`${base}/`);
const containsPath = (g: NavGroup, pathname: string) => g.items.some((i) => [i.to, ...(i.also ?? [])].some((p) => isUnder(pathname, p)));

const readCollapsed = () => {
  try {
    return localStorage.getItem('sidebarCollapsed') === '1';
  } catch {
    return false;
  }
};

const ContactBadge = ({ count }: { count: number }) => (
  <span className="ms-auto rounded-full bg-red-600 px-1.5 text-xs font-bold text-white" title="פניות חדשות">
    {count}<span className="sr-only"> פניות חדשות</span>
  </span>
);

export default function Layout() {
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const [mobileOpen, setMobileOpen] = useState(false);
  const location = useLocation();
  const { me, can } = useAuth();
  const newContacts = useQuery({
    queryKey: ['contact-new-count'],
    queryFn: () => api.get<{ count: number }>('/contact-messages/new-count'),
    enabled: can('settings'),
    refetchInterval: 60_000,
  }).data?.count ?? 0;
  const nav = NAV
    .map((g) => ({ ...g, items: g.items.filter((n) => (!n.area || can(n.area)) && !n.hideForRoles?.includes(me?.user?.role ?? '')) }))
    .filter((g) => g.items.length);
  const [openGroups, setOpenGroups] = useState(readOpenGroups);
  const setGroup = (key: string, open: boolean) =>
    setOpenGroups((prev) => {
      const next = { ...prev, [key]: open };
      try {
        localStorage.setItem('navGroups', JSON.stringify(next));
      } catch {
        /* ignore */
      }
      return next;
    });
  const real = !!me && me.authMode !== 'demo';
  const logout = useLogout();

  useEffect(() => setMobileOpen(false), [location.pathname]);

  // מעבר למסך פותח את הקבוצה שלו, כדי שתמיד רואים איפה נמצאים. אפשר לסגור אותה אחר כך
  useEffect(() => {
    const current = NAV.find((g) => g.title && containsPath(g, location.pathname));
    if (current) setGroup(current.key, true);
  }, [location.pathname]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggle = () => {
    if (window.matchMedia('(min-width: 768px)').matches) {
      const next = !collapsed;
      setCollapsed(next);
      try {
        localStorage.setItem('sidebarCollapsed', next ? '1' : '0');
      } catch {
        /* ignore */
      }
    } else setMobileOpen((o) => !o);
  };

  return (
    <div className="flex min-h-screen flex-col">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-white focus:p-2">
        דילוג לתוכן
      </a>
      <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-slate-200 bg-white px-4">
        <button
          type="button"
          onClick={toggle}
          aria-label="פתיחה או סגירה של תפריט הצד"
          aria-expanded={mobileOpen || !collapsed}
          className="rounded-md p-2 text-slate-600 hover:bg-slate-100"
        >
          <Menu className="size-5" aria-hidden />
        </button>
        <div className="flex items-center gap-2">
          <img src="/brand/logo.jpg" alt="" className="size-10 rounded-md" />
          <span className="hidden text-lg font-bold text-slate-900 sm:inline">החצר של יודה</span>
        </div>
        {me?.user && (
          <div className="ms-auto flex items-center gap-2 text-sm">
            <RoleSwitcher user={me.user} />
            {real && me.authMode !== 'test' && <Link to="/account" className="rounded-md px-2 py-1.5 text-teal-700 hover:underline">החשבון שלי</Link>}
            {!me.authDisabled && (
              <button type="button" onClick={() => logout.mutate(undefined)} aria-label={real ? 'התנתקות' : 'החלפת משתמש'} className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 px-2.5 py-1.5 text-slate-700 hover:bg-slate-50">
                <LogOut className="size-4" aria-hidden /> <span className="hidden sm:inline">{real ? 'התנתקות' : 'החלפת משתמש'}</span>
              </button>
            )}
          </div>
        )}
      </header>

      <div className="relative flex flex-1">
        {mobileOpen && <div className="fixed inset-0 top-14 z-20 bg-slate-900/30 md:hidden" onClick={() => setMobileOpen(false)} aria-hidden />}
        <aside
          className={clsx(
            'fixed bottom-0 top-14 z-20 w-60 shrink-0 overflow-y-auto border-e border-slate-200 bg-white p-2 transition-[width] md:sticky md:top-14 md:h-[calc(100vh-3.5rem)] md:self-start',
            mobileOpen ? 'block' : 'hidden md:block',
            collapsed ? 'md:w-16' : 'md:w-60',
          )}
        >
          <nav aria-label="תפריט ראשי" className="flex flex-col gap-1">
            {nav.map((g) => {
              const open = !g.title || !!openGroups[g.key];
              const hiddenContacts = !open && g.items.some((i) => i.to === '/contact-messages') ? newContacts : 0;
              return (
                <div key={g.key} className={clsx('flex flex-col gap-1', !g.title && 'mt-2', collapsed && 'md:mt-0 md:border-b md:border-slate-100 md:pb-1')}>
                  {g.title && (
                    <button
                      type="button"
                      onClick={() => setGroup(g.key, !open)}
                      aria-expanded={open}
                      aria-controls={`nav-group-${g.key}`}
                      className={clsx('mt-2 flex items-center gap-2 rounded-md px-3 py-2 text-sm font-bold text-slate-900 hover:bg-slate-100', collapsed && 'md:hidden')}
                    >
                      <span>{g.title}</span>
                      {hiddenContacts > 0 && <ContactBadge count={hiddenContacts} />}
                      <ChevronDown className={clsx('ms-auto size-4 shrink-0 text-slate-500 transition-transform', !open && 'rotate-90')} aria-hidden />
                    </button>
                  )}
                  {/* בתפריט המכווץ (אייקונים בלבד) אין כותרות, ולכן כל הפריטים מוצגים */}
                  <div id={`nav-group-${g.key}`} className={clsx('flex-col gap-1', open ? 'flex' : 'hidden', collapsed && 'md:flex')}>
                    {g.items.map(({ to, label, icon: Icon, also, soon, end }) => soon ? (
                      <div
                        key={to}
                        title={collapsed ? `${label} (בקרוב)` : undefined}
                        className={clsx('flex cursor-default items-center gap-3 rounded-md py-2 pe-3 text-sm text-slate-500', g.title ? 'ps-6 font-medium' : 'ps-3 font-bold', collapsed && 'md:justify-center md:pe-0 md:ps-0')}
                      >
                        <Icon className="size-5 shrink-0" aria-hidden />
                        <span className={clsx(collapsed && 'md:sr-only')}>{label}</span>
                        <span className={clsx('ms-auto rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800', collapsed && 'md:sr-only')}>בקרוב</span>
                      </div>
                    ) : (
                      <NavLink
                        key={to}
                        to={to}
                        end={end}
                        title={collapsed ? label : undefined}
                        className={({ isActive }) =>
                          clsx(
                            'flex items-center gap-3 rounded-md py-2 pe-3 text-sm',
                            // פריט בתוך קבוצה מוזח; קישור עצמאי עומד בשורה של כותרות הקבוצות ומודגש כמותן
                            g.title ? 'ps-6 font-medium' : 'ps-3 font-bold',
                            isActive || also?.some((p) => isUnder(location.pathname, p)) ? 'bg-teal-50 text-teal-800' : g.title ? 'text-slate-600 hover:bg-slate-100' : 'text-slate-900 hover:bg-slate-100',
                            collapsed && 'md:justify-center md:pe-0 md:ps-0',
                          )
                        }
                      >
                        <Icon className="size-5 shrink-0" aria-hidden />
                        <span className={clsx(collapsed && 'md:sr-only')}>{label}</span>
                        {to === '/contact-messages' && newContacts > 0 && <ContactBadge count={newContacts} />}
                      </NavLink>
                      ))}
                  </div>
                </div>
              );
            })}
          </nav>
        </aside>
        <main id="main" className="min-w-0 flex-1 p-4 md:p-6">
          <div className="mx-auto max-w-7xl">
            <Outlet />
            <Automations />
          </div>
        </main>
      </div>
    </div>
  );
}
