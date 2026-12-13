/** כמה תפקידים לאדם אחד: מסך הבחירה אחרי הכניסה, והמעבר בין תפקידים מהכותרת */
import { useQueryClient } from '@tanstack/react-query';
import { LogOut } from 'lucide-react';
import { api } from '../lib/api';
import { Me, useAuth } from '../lib/auth';
import BrandLogo from './BrandLogo';
import { useAction } from './toast';
import { Button, Card } from './ui';

/** התנתקות. בהדגמה: חזרה למסך בחירת המשתמש */
export function useLogout() {
  const { me } = useAuth();
  const qc = useQueryClient();
  const real = !!me && me.authMode !== 'demo';
  // בהדגמה: הסימון "להציג את מסך הבחירה" נשמר לפני ההתנתקות. אם הוא נשמר אחריה, הכניסה האוטומטית מקדימה אותו והמסך נתקע
  return useAction(() => {
    if (!real) { try { sessionStorage.setItem('crm-pick-user', '1'); } catch { /* ignore */ } }
    return api.post('/auth/logout');
  }, {
    onSuccess: () => {
      // במצב אמיתי טוענים את הדף מחדש, כדי ששום מידע של המשתמש לא יישאר בזיכרון
      if (real) return window.location.assign('/');
      qc.removeQueries({ predicate: (q) => q.queryKey[0] !== 'auth' });
      void qc.invalidateQueries({ queryKey: ['auth', 'me'] });
    },
  });
}

/** בחירת תפקיד טוענת את הדף מחדש מדף הבית, כדי ששום מידע מהתפקיד הקודם לא יישאר על המסך או בזיכרון */
const useSelectRole = () => useAction((role: string) => api.post('/auth/role', { role }), { onSuccess: () => window.location.assign('/') });

export function RolePickerPage({ user }: { user: NonNullable<Me['user']> }) {
  const select = useSelectRole();
  const logout = useLogout();
  const real = useAuth().me?.authMode !== 'demo';
  return (
    <div className="min-h-screen bg-slate-50">
      <main className="mx-auto max-w-md px-4 py-10">
        <h1 className="mb-6"><BrandLogo className="mx-auto size-36" /></h1>
        <Card className="p-5">
          <h2 className="text-lg font-semibold text-slate-900">שלום {user.name}</h2>
          <p className="mt-1 text-sm text-slate-600">באיזה תפקיד להיכנס עכשיו? אפשר להחליף בכל רגע מהכותרת למעלה.</p>
          <div className="mt-4 flex flex-col gap-2">
            {user.roles.map((r) => (
              <Button key={r.role} variant="primary" className="justify-center !py-3" disabled={select.isPending} loading={select.isPending && select.variables === r.role} onClick={() => select.mutate(r.role)}>
                {r.label}
              </Button>
            ))}
          </div>
          <button type="button" onClick={() => logout.mutate(undefined)} className="mt-4 inline-flex items-center gap-1.5 text-sm text-slate-600 hover:underline">
            <LogOut className="size-4" aria-hidden /> {real ? 'התנתקות' : 'החלפת משתמש'}
          </button>
        </Card>
      </main>
    </div>
  );
}

/** בכותרת: למי שיש תפקיד אחד מוצג שמו בלבד, ולמי שיש כמה מוצגת בחירה */
export function RoleSwitcher({ user }: { user: NonNullable<Me['user']> }) {
  const select = useSelectRole();
  if (user.roles.length < 2) {
    return <span className="hidden text-slate-600 sm:inline">{user.name} <span className="text-slate-400">·</span> {user.roleLabel}</span>;
  }
  return (
    <span className="flex items-center gap-2">
      <span className="hidden text-slate-600 sm:inline">{user.name} <span className="text-slate-400">·</span></span>
      <select
        aria-label="התפקיד הפעיל"
        className="max-w-[10rem] rounded-md border border-teal-600 bg-teal-50 px-2 py-1.5 text-sm font-medium text-teal-800"
        value={user.role}
        disabled={select.isPending}
        onChange={(e) => select.mutate(e.target.value)}
      >
        {user.roles.map((r) => <option key={r.role} value={r.role}>{r.label}</option>)}
      </select>
    </span>
  );
}
