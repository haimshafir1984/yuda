/** כניסה אמיתית, הפעלת חשבון מקישור אישי, והחלפת סיסמה */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ReactNode, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useAction } from '../../components/toast';
import { Button, Card, ErrorBlock, Field, InlineAlert, Input, PageHeader, Spinner } from '../../components/ui';
import { api, ApiError } from '../../lib/api';

function Shell({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="min-h-screen bg-slate-50">
      <main className="mx-auto max-w-md px-4 py-10">
        <div className="mb-6 flex items-center justify-center gap-2">
          <span className="grid size-10 place-items-center rounded-lg bg-teal-600 text-lg font-bold text-white" aria-hidden>י</span>
          <p className="text-2xl font-bold text-slate-900">החצר של יודה</p>
        </div>
        <Card className="space-y-4 p-5">
          <h1 className="text-lg font-bold text-slate-900">{title}</h1>
          {children}
        </Card>
      </main>
    </div>
  );
}

const errorsOf = (e: unknown): Record<string, string> =>
  e instanceof ApiError ? (e.code === 'VALIDATION' ? { ...e.fields, _: Object.values(e.fields)[0] ?? e.message } : { _: e.message }) : { _: 'אירעה שגיאה. נסו שוב' };

export function RealLogin() {
  const qc = useQueryClient();
  const [f, setF] = useState({ email: '', password: '', code: '' });
  const [error, setError] = useState('');
  const login = useMutation({
    mutationFn: () => api.post('/auth/login', f),
    // איפוס ולא מחיקה: השאילתות הפעילות (ובהן "מי אני") נטענות מחדש, בלי נתונים של משתמש קודם
    onSuccess: () => void qc.resetQueries(),
    onError: (e) => { setError(errorsOf(e)._); setF((p) => ({ ...p, code: '' })); },
  });
  return (
    <Shell title="כניסה למערכת">
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); setError(''); login.mutate(); }}>
        <Field label="מייל"><Input type="email" ltr autoComplete="username" autoFocus required value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
        <Field label="סיסמה"><Input type="password" ltr autoComplete="current-password" required value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></Field>
        <Field label="קוד מאפליקציית האימות" hint="6 ספרות. אם אין לך את הטלפון, אפשר להזין קוד שחזור"><Input ltr inputMode="numeric" autoComplete="one-time-code" required value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} /></Field>
        {error && <InlineAlert tone="red">{error}</InlineAlert>}
        <Button type="submit" variant="primary" className="w-full" loading={login.isPending}>כניסה</Button>
      </form>
      <p className="text-xs text-slate-500">שכחת סיסמה או החלפת טלפון? מנהל המערכת ישלח לך קישור הפעלה חדש.</p>
    </Shell>
  );
}

export function ActivatePage() {
  const { token } = useParams();
  const info = useQuery({ queryKey: ['activate', token], queryFn: () => api.get<{ name: string; email: string; minPassword: number }>(`/auth/activate/${token}`), retry: false, staleTime: Infinity });
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [code, setCode] = useState('');
  const [setup, setSetup] = useState<{ secret: string; uri: string } | null>(null);
  const [recovery, setRecovery] = useState<string[] | null>(null);
  const [error, setError] = useState('');
  const fail = (e: unknown) => setError(errorsOf(e)._);
  const choose = useMutation({ mutationFn: () => api.post<{ secret: string; uri: string }>(`/auth/activate/${token}/password`, { password }), onSuccess: (r) => { setSetup(r); setError(''); }, onError: fail });
  const confirm = useMutation({ mutationFn: () => api.post<{ recoveryCodes: string[] }>(`/auth/activate/${token}/confirm`, { code }), onSuccess: (r) => { setRecovery(r.recoveryCodes); setError(''); }, onError: fail });

  if (recovery)
    return (
      <Shell title="החשבון הופעל">
        <InlineAlert>קודי שחזור: כל קוד עובד פעם אחת, כשאין לך את הטלפון. שמרו אותם במקום בטוח. <b>הם לא יוצגו שוב.</b></InlineAlert>
        <ul dir="ltr" className="grid grid-cols-2 gap-1 rounded-md bg-slate-50 p-3 font-mono text-sm">{recovery.map((c) => <li key={c}>{c}</li>)}</ul>
        <Button onClick={() => void navigator.clipboard.writeText(recovery.join('\n'))}>העתקת הקודים</Button>
        <a href="/" className="block rounded-md bg-teal-600 px-3 py-2 text-center text-sm font-medium text-white">שמרתי, לכניסה למערכת</a>
      </Shell>
    );
  if (info.isLoading) return <Spinner />;
  if (info.error || !info.data) return <Shell title="הקישור לא תקף"><ErrorBlock error={info.error} /></Shell>;

  return (
    <Shell title={`הפעלת החשבון של ${info.data.name}`}>
      {!setup ? (
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (password !== repeat) return setError('הסיסמאות לא זהות'); setError(''); choose.mutate(); }}>
          <p className="text-sm text-slate-600" dir="ltr">{info.data.email}</p>
          <Field label="סיסמה חדשה" hint={`לפחות ${info.data.minPassword} תווים. משפט של כמה מילים הוא סיסמה טובה`}><Input type="password" ltr autoComplete="new-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
          <Field label="שוב את הסיסמה"><Input type="password" ltr autoComplete="new-password" required value={repeat} onChange={(e) => setRepeat(e.target.value)} /></Field>
          {error && <InlineAlert tone="red">{error}</InlineAlert>}
          <Button type="submit" variant="primary" className="w-full" loading={choose.isPending}>המשך</Button>
        </form>
      ) : (
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); setError(''); confirm.mutate(); }}>
          <ol className="list-decimal space-y-1 ps-5 text-sm text-slate-700">
            <li>התקינו בטלפון אפליקציית אימות (Google Authenticator, Microsoft Authenticator וכדומה).</li>
            <li>בחרו "הוספת חשבון" ואז "הזנת מפתח ידנית", והזינו את המפתח הזה:</li>
          </ol>
          <p dir="ltr" className="select-all rounded-md bg-slate-100 p-3 text-center font-mono text-base tracking-wider">{setup.secret.match(/.{1,4}/g)!.join(' ')}</p>
          <p className="text-xs text-slate-500">פתחתם את הדף בטלפון? <a className="text-teal-700 underline" href={setup.uri}>פתיחה באפליקציית האימות</a></p>
          <Field label="3. הקוד שמופיע עכשיו באפליקציה"><Input ltr inputMode="numeric" autoComplete="one-time-code" required value={code} onChange={(e) => setCode(e.target.value)} /></Field>
          {error && <InlineAlert tone="red">{error}</InlineAlert>}
          <Button type="submit" variant="primary" className="w-full" loading={confirm.isPending}>הפעלת החשבון</Button>
        </form>
      )}
    </Shell>
  );
}

export function AccountPage() {
  const [f, setF] = useState({ current: '', next: '', repeat: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const change = useAction(() => api.post('/auth/password', { current: f.current, next: f.next }), {
    success: 'הסיסמה הוחלפה, ומכשירים אחרים נותקו', silentCodes: ['VALIDATION'],
    onSuccess: () => { setF({ current: '', next: '', repeat: '' }); setErrors({}); },
    onError: (e: ApiError) => setErrors(e.fields),
  });
  return (
    <>
      <PageHeader title="החשבון שלי" breadcrumbs={[{ label: 'החשבון שלי' }]} />
      <Card className="max-w-md p-4">
        <h2 className="mb-3 font-semibold">החלפת סיסמה</h2>
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (f.next !== f.repeat) return setErrors({ repeat: 'הסיסמאות לא זהות' }); change.mutate(undefined); }}>
          <Field label="הסיסמה הנוכחית" error={errors.current}><Input type="password" ltr autoComplete="current-password" value={f.current} onChange={(e) => setF({ ...f, current: e.target.value })} /></Field>
          <Field label="סיסמה חדשה" error={errors.next}><Input type="password" ltr autoComplete="new-password" value={f.next} onChange={(e) => setF({ ...f, next: e.target.value })} /></Field>
          <Field label="שוב את הסיסמה החדשה" error={errors.repeat}><Input type="password" ltr autoComplete="new-password" value={f.repeat} onChange={(e) => setF({ ...f, repeat: e.target.value })} /></Field>
          <Button type="submit" variant="primary" loading={change.isPending}>החלפה</Button>
        </form>
        <p className="mt-3 text-xs text-slate-500">החלפת טלפון? בקשו ממנהל המערכת קישור הפעלה חדש. <Link to="/" className="text-teal-700 underline">חזרה</Link></p>
      </Card>
    </>
  );
}
