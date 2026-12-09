import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';
import clsx from 'clsx';
import { BarChart3, CalendarDays, ClipboardCheck, ClipboardList, FileCheck2, HandHeart, HeartHandshake, LifeBuoy, LogOut, Mail, Menu, Receipt, Settings, ShieldAlert, Sparkles, Store, UserPlus, Users, UsersRound, Utensils, Wallet } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { Area, useAuth } from '../lib/auth';
import { RoleSwitcher, useLogout } from './RolePicker';
import Automations from './Automations';

const NAV: { to: string; label: string; icon: typeof Users; area: Area; hideForRoles?: string[]; also?: string[] }[] = [
  { to: '/members', label: 'חברים', icon: Users, area: 'members' },
  { to: '/workshops', label: 'סדנאות ואירועים', icon: CalendarDays, area: 'workshops' },
  { to: '/shabbat-meals', label: 'סעודות שבת', icon: Utensils, area: 'workshops' },
  { to: '/treatments', label: 'ליווי טיפול פסיכולוגי (שפ"ח)', icon: HeartHandshake, area: 'treatments' },
  { to: '/requests', label: 'פניות ובקשות סיוע', icon: ClipboardList, area: 'requests' },
  { to: '/plans', label: 'תכניות אישיות וייעוץ', icon: LifeBuoy, area: 'socialWork' },
  { to: '/family', label: 'קשר משפחתי', icon: UsersRound, area: 'family', also: ['/mediations'] },
  { to: '/complaints', label: 'דיווחים ותלונות', icon: ShieldAlert, area: 'socialWork' },
  { to: '/social-events', label: 'אירועים סוציאליים', icon: Sparkles, area: 'socialWork' },
  { to: '/bureaucracy', label: 'הפנינג בירוקרטיה', icon: FileCheck2, area: 'socialWork' },
  { to: '/partnerships', label: 'שיתופי פעולה', icon: HandHeart, area: 'socialWork' },
  { to: '/intake', label: 'קבלת חברים', icon: UserPlus, area: 'intake' },
  { to: '/vendors', label: 'ספקים', icon: Store, area: 'vendors' },
  { to: '/finance', label: 'כספים', icon: Wallet, area: 'finance' },
  { to: '/expense-orders', label: 'הזמנת הוצאות', icon: Receipt, area: 'orders' },
  { to: '/forms', label: 'שאלונים ומשובים', icon: ClipboardCheck, area: 'forms' },
  { to: '/reports', label: 'דוחות', icon: BarChart3, area: 'reports' },
  { to: '/contact-messages', label: 'יצירת קשר', icon: Mail, area: 'settings' },
  { to: '/settings', label: 'הגדרות', icon: Settings, area: 'settings' },
];

const readCollapsed = () => {
  try {
    return localStorage.getItem('sidebarCollapsed') === '1';
  } catch {
    return false;
  }
};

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
  const nav = NAV.filter((n) => can(n.area) && !n.hideForRoles?.includes(me?.user?.role ?? ''));
  const real = me?.authMode === 'real';
  const logout = useLogout();

  useEffect(() => setMobileOpen(false), [location.pathname]);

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
            {real && <Link to="/account" className="rounded-md px-2 py-1.5 text-teal-700 hover:underline">החשבון שלי</Link>}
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
            'fixed bottom-0 top-14 z-20 w-60 shrink-0 border-e border-slate-200 bg-white p-2 transition-[width] md:sticky md:top-14 md:h-[calc(100vh-3.5rem)] md:self-start',
            mobileOpen ? 'block' : 'hidden md:block',
            collapsed ? 'md:w-16' : 'md:w-60',
          )}
        >
          <nav aria-label="תפריט ראשי" className="flex flex-col gap-1">
            {nav.map(({ to, label, icon: Icon, also }) => (
              <NavLink
                key={to}
                to={to}
                title={collapsed ? label : undefined}
                className={({ isActive }) =>
                  clsx(
                    'flex items-center gap-3 rounded-md px-3 py-2.5 text-sm font-medium',
                    isActive || also?.some((p) => location.pathname === p || location.pathname.startsWith(`${p}/`)) ? 'bg-teal-50 text-teal-800' : 'text-slate-600 hover:bg-slate-100',
                    collapsed && 'md:justify-center md:px-0',
                  )
                }
              >
                <Icon className="size-5 shrink-0" aria-hidden />
                <span className={clsx(collapsed && 'md:sr-only')}>{label}</span>
                {to === '/contact-messages' && newContacts > 0 && (
                  <span className="ms-auto rounded-full bg-red-600 px-1.5 text-xs font-bold text-white" title="פניות חדשות">
                    {newContacts}<span className="sr-only"> פניות חדשות</span>
                  </span>
                )}
              </NavLink>
            ))}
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
