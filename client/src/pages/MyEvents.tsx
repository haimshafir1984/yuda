import BrandLogo from '../components/BrandLogo';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { Button, Card, Dialog, EmptyState, ErrorBlock, Field, InlineAlert, Input, Tabs, TabsContent, TabsList } from '../components/ui';
import { api, ApiError } from '../lib/api';
import { fmtDateRange, kindLabel } from '../lib/format';
import MyStudy, { StudyArea } from './MyStudy';
import MyTreatment from './MyTreatment';

interface EventRow { registrationId: number; workshopId: number; name: string; kind: 'WORKSHOP' | 'EVENT'; startDate: string | null; endDate: string | null; startTime: string | null; isPaid: boolean }
interface ProgramRow { participantId: number; name: string; startDate: string | null; endDate: string | null }
interface Activities { events: EventRow[]; programs: ProgramRow[]; study: StudyArea | null }
interface Lookup extends Activities { name: string; phone: string; demoCode: string }
/** מה מבטלים: הרשמה לאירוע או לסדנה, או השתתפות בתכנית */
interface Cancelling { name: string; isPaid: boolean; path: string; id: { registrationId: number } | { participantId: number } }

/**
 * דף החבר "האירועים והסדנאות שאני רשום אליהם". צפייה בטלפון בלבד, וביטול דורש קוד חד-פעמי.
 * בהדגמה אין שליחת הודעות: הקוד מוצג על המסך.
 */
/** עדכון מייל וערוץ מועדף. לפי האפיון נדרש קוד חד-פעמי. הפרטים הקיימים לא מוצגים */
function UpdateDetails({ phone, demoCode }: { phone: string; demoCode: string }) {
  const [email, setEmail] = useState('');
  const [channel, setChannel] = useState('');
  const [code, setCode] = useState('');
  const [open, setOpen] = useState(false);
  const save = useMutation({ mutationFn: () => api.post('/me/update', { phone, code, email, preferredChannel: channel || undefined }) });
  // הטופס מוצג רק אחרי לחיצה על הכפתור (בקשת המאפיינת)
  if (!open) return <div><Button onClick={() => setOpen(true)}>עדכון פרטים והעדפות</Button></div>;
  return (
    <Card className="space-y-3 p-4">
      <h2 className="font-semibold text-slate-900">עדכון פרטים והעדפות</h2>
      <Field label="מייל חדש (לא חובה)"><Input ltr type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
      <fieldset className="flex gap-5 text-sm">
        <legend className="mb-1 font-medium text-slate-700">איך לשלוח לך הודעות?</legend>
        {[['SMS', 'SMS לטלפון'], ['EMAIL', 'מייל']].map(([k, l]) => (
          <label key={k} className="inline-flex items-center gap-2"><input type="radio" name="channel" className="size-4 accent-teal-600" checked={channel === k} onChange={() => setChannel(k)} /> {l}</label>
        ))}
      </fieldset>
      <Field label="קוד אימות" hint={`בהדגמה הקוד הוא ${demoCode}`}><Input ltr inputMode="numeric" value={code} onChange={(e) => setCode(e.target.value)} /></Field>
      {save.error && <InlineAlert tone="red">{save.error instanceof ApiError ? save.error.message : 'אירעה שגיאה'}</InlineAlert>}
      {save.isSuccess && <InlineAlert tone="green">הפרטים עודכנו.</InlineAlert>}
      <div className="flex gap-2">
        <Button variant="primary" loading={save.isPending} disabled={!code.trim() || (!email.trim() && !channel)} onClick={() => save.mutate()}>שמירה</Button>
        <Button onClick={() => setOpen(false)} disabled={save.isPending}>סגירה</Button>
      </div>
    </Card>
  );
}

export default function MyEvents() {
  const [phone, setPhone] = useState('');
  const [data, setData] = useState<Lookup | null>(null);
  const [error, setError] = useState('');
  const [cancelRow, setCancelRow] = useState<Cancelling | null>(null);
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState('');
  const [done, setDone] = useState('');

  const lookup = useMutation({
    mutationFn: () => api.post<Lookup>('/me/lookup', { phone }),
    onSuccess: (d) => { setData(d); setError(''); setDone(''); },
    onError: (e) => { setData(null); setError(e instanceof ApiError ? e.message : 'אירעה שגיאה. נסו שוב'); },
  });
  const cancel = useMutation({
    mutationFn: (row: Cancelling) => api.post<Activities>(row.path, { phone, code, ...row.id }),
    onSuccess: (d, row) => {
      setData((p) => (p ? { ...p, ...d } : p));
      setCancelRow(null);
      setCode('');
      setDone(`ההשתתפות ב"${row.name}" בוטלה. תודה שפינית מקום למישהו אחר.`);
    },
    onError: (e) => setCodeError(e instanceof ApiError ? e.message : 'אירעה שגיאה. נסו שוב'),
  });
  const ask = (row: Cancelling) => { setCodeError(''); setCode(''); setCancelRow(row); };
  const logout = () => { setData(null); setPhone(''); setError(''); setDone(''); };

  const row = (key: string, name: string, details: string, cancelling: Cancelling) => (
    <li key={key} className="flex flex-wrap items-center justify-between gap-2 p-4">
      <span>
        <span className="block font-medium text-slate-900">{name}</span>
        <span className="text-sm text-slate-600">{details}</span>
      </span>
      <Button size="sm" variant="danger" aria-label={`ביטול השתתפות ב${name}`} onClick={() => ask(cancelling)}>ביטול השתתפות</Button>
    </li>
  );

  return (
    <div className="min-h-screen bg-slate-50">
      <div className="bg-amber-100 px-4 py-2 text-center text-sm text-amber-900">דף הדגמה (POC): קוד האימות מוצג על המסך ואינו נשלח בהודעה</div>
      <main className="mx-auto max-w-2xl px-4 py-8">
        <BrandLogo className="mx-auto mb-4 size-28" />
        {!data ? (
          // מסך זיהוי לפני הדף עצמו
          <Card className="space-y-4 p-6">
            <h1 className="text-xl font-bold text-slate-900">כניסה לדף האישי</h1>
            <p className="text-sm text-slate-600">הקלידו את מספר הטלפון כדי לראות את מה שנרשמתם אליו.</p>
            <form noValidate onSubmit={(e) => { e.preventDefault(); if (!lookup.isPending) lookup.mutate(); }} className="space-y-3">
              <Field label="מספר טלפון" error={error}>
                <Input ltr type="tel" autoFocus value={phone} onChange={(e) => { setPhone(e.target.value); setError(''); }} placeholder="050-0000000" />
              </Field>
              <Button type="submit" variant="primary" loading={lookup.isPending}>כניסה</Button>
            </form>
            {lookup.error && !error && <ErrorBlock error={lookup.error} />}
          </Card>
        ) : (
          <div className="space-y-4">
            <Card className="flex flex-wrap items-center justify-between gap-2 p-4">
              <span>
                <span className="block font-semibold text-slate-900">{data.name}</span>
                <span className="text-sm text-slate-600" dir="ltr">{data.phone}</span>
              </span>
              <Button size="sm" onClick={logout}>התנתקות</Button>
            </Card>
            <Tabs defaultValue="events">
            <TabsList tabs={[{ value: 'events', label: 'אירועים וסדנאות' }, ...(data.study ? [{ value: 'study', label: 'צא ולמד' }] : []), { value: 'treatment', label: 'הטיפול שלי' }]} />
            <TabsContent value="events">
            <div className="space-y-4">
            <Card>
              <h1 className="border-b border-slate-200 p-4 text-lg font-bold text-slate-900">אירועים וסדנאות שאני רשום/ה אליהם</h1>
              {done && <div className="p-3"><InlineAlert tone="green">{done}</InlineAlert></div>}
              {!data.events.length ? <EmptyState title="אינך רשום/ה לאף אירוע או סדנה כרגע" /> : (
                // רשימה ולא טבלה: בטלפון כפתור הביטול חייב להיראות
                <ul aria-label="אירועים וסדנאות שלי" className="divide-y divide-slate-100">
                  {data.events.map((r) => row(
                    `e${r.registrationId}`, r.name,
                    `${kindLabel[r.kind]} · ${fmtDateRange(r.startDate, r.endDate)}${r.startTime ? ` · ${r.startTime}` : ''}`,
                    { name: r.name, isPaid: r.isPaid, path: '/me/cancel', id: { registrationId: r.registrationId } },
                  ))}
                </ul>
              )}
            </Card>
            <h2 className="pt-2 text-lg font-bold text-slate-900">תכניות שאני משתתף/ת בהן</h2>
            {!data.programs.length && <Card><EmptyState title="אינך משתתף/ת באף תכנית כרגע" /></Card>}
            {data.programs.length > 0 && (
              <Card>
                <ul aria-label="תכניות שלי" className="divide-y divide-slate-100">
                  {data.programs.map((r) => row(
                    `p${r.participantId}`, r.name,
                    `תכנית מלגות${r.startDate ? ` · ${fmtDateRange(r.startDate, r.endDate)}` : ''}`,
                    { name: r.name, isPaid: false, path: '/me/leave-program', id: { participantId: r.participantId } },
                  ))}
                </ul>
              </Card>
            )}
            </div>
            </TabsContent>
            {data.study && <TabsContent value="study"><MyStudy area={data.study} phone={phone} demoCode={data.demoCode} onChange={(d) => setData((p) => (p ? { ...p, ...d } : p))} /></TabsContent>}
            <TabsContent value="treatment"><MyTreatment phone={phone} demoCode={data.demoCode} /></TabsContent>
            </Tabs>
            <UpdateDetails phone={phone} demoCode={data.demoCode} />
          </div>
        )}
      </main>
      <Dialog
        open={!!cancelRow}
        onOpenChange={(o) => !o && !cancel.isPending && setCancelRow(null)}
        title="ביטול השתתפות"
        description={cancelRow ? `לבטל את ההשתתפות ב"${cancelRow.name}"?${cancelRow.isPaid ? ' לצערנו אין החזר על דמי רישום.' : ''}` : ''}
        footer={<><Button variant="danger" loading={cancel.isPending} onClick={() => (code.trim() ? cancel.mutate(cancelRow!) : setCodeError('יש להזין את קוד האימות'))}>אישור ביטול</Button><Button onClick={() => setCancelRow(null)} disabled={cancel.isPending}>חזרה</Button></>}
      >
        <Field label="קוד אימות" error={codeError} hint={data ? `בהדגמה הקוד הוא ${data.demoCode}` : undefined}>
          <Input ltr inputMode="numeric" value={code} onChange={(e) => { setCode(e.target.value); setCodeError(''); }} />
        </Field>
      </Dialog>
    </div>
  );
}
