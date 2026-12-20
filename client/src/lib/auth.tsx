import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ReactNode, createContext, useContext, useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { api } from './api';

export type Area = 'members' | 'workshops' | 'treatments' | 'requests' | 'socialWork' | 'settings' | 'intake' | 'forms' | 'family' | 'vendors' | 'finance' | 'orders' | 'reports';
/** 0 אין גישה, 1 צפייה, 2 עריכה, 3 ניהול */
export type Level = 0 | 1 | 2 | 3;
export const LEVEL = { VIEW: 1, EDIT: 2, MANAGE: 3 } as const;

export interface Me {
  /** role הוא התפקיד הפעיל. כשעוד לא נבחר (roleRequired) הוא ריק ואין הרשאות */
  user: { id: number; name: string; role: string; roleLabel: string; roles: { role: string; label: string }[] } | null;
  roleRequired?: boolean;
  permissions: Record<Area, Level> | null;
  authDisabled: boolean;
  /** demo: בחירת משתמש בלי סיסמה. test: מיילים מורשים וסיסמה. real: כניסה אמיתית */
  authMode: 'demo' | 'test' | 'real';
}

interface AuthValue {
  me: Me | undefined;
  loading: boolean;
  level: (area: Area) => Level;
  can: (area: Area, min?: Level) => boolean;
}
const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['auth', 'me'], queryFn: () => api.get<Me>('/auth/me') });
  // תוקף ההתחברות פג (401 מהשרת): נטען מחדש את המשתמש, ויוצג מסך הכניסה
  useEffect(() => {
    const h = () => void qc.invalidateQueries({ queryKey: ['auth', 'me'] });
    window.addEventListener('crm-auth-expired', h);
    return () => window.removeEventListener('crm-auth-expired', h);
  }, [qc]);

  const level = (area: Area): Level => q.data?.permissions?.[area] ?? 0;
  const value: AuthValue = { me: q.data, loading: q.isLoading, level, can: (area, min = LEVEL.VIEW) => level(area) >= min };
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const v = useContext(AuthContext);
  if (!v) throw new Error('useAuth must be used inside AuthProvider');
  return v;
}

/** הרשאה לאזור: האם לתפקיד הנוכחי יש לפחות את הרמה הנתונה */
export const useCan = (area: Area, min: Level = LEVEL.EDIT) => useAuth().can(area, min);

export const AREA_PREFIX: [string, Area][] = [
  ['/members', 'members'],
  ['/workshops', 'workshops'],
  ['/events', 'workshops'],
  ['/shabbat-meals', 'workshops'],
  ['/series-programs', 'workshops'],
  ['/scholarships', 'workshops'],
  ['/study', 'workshops'],
  ['/treatments', 'treatments'],
  ['/requests', 'requests'],
  ['/social-work', 'socialWork'],
  ['/plans', 'socialWork'],
  ['/consultations', 'socialWork'],
  ['/complaints', 'socialWork'],
  ['/intake', 'intake'],
  ['/mediations', 'family'],
  ['/settings', 'settings'],
  ['/staff', 'settings'],
  ['/contact-messages', 'settings'],
  ['/reports', 'reports'],
  ['/forms', 'forms'],
  ['/family', 'family'],
  ['/bureaucracy', 'socialWork'],
  ['/partnerships', 'socialWork'],
  ['/social-events', 'socialWork'],
  ['/vendors', 'vendors'],
  ['/finance', 'finance'],
  ['/income', 'finance'],
  ['/expense-orders', 'orders'],
];
export const areaOfPathname = (pathname: string): Area | null => AREA_PREFIX.find(([p]) => pathname === p || pathname.startsWith(`${p}/`))?.[1] ?? null;

// ---------- מצב צפייה בלבד: לפי ההרשאה באזור ----------
const ReadOnlyContext = createContext<{ readOnly: boolean; reason?: string }>({ readOnly: false });

export function ReadOnlyScope({ readOnly, reason, children }: { readOnly: boolean; reason?: string; children: ReactNode }) {
  return <ReadOnlyContext.Provider value={{ readOnly, reason }}>{children}</ReadOnlyContext.Provider>;
}

export function useEditState(): { readOnly: boolean; reason?: string } {
  const { level } = useAuth();
  const { pathname } = useLocation();
  const scope = useContext(ReadOnlyContext);
  const area = areaOfPathname(pathname);
  if (area && level(area) < LEVEL.EDIT) return { readOnly: true, reason: 'אין לך הרשאת עריכה באזור זה. התפקיד שלך מאפשר צפייה בלבד.' };
  return scope;
}
