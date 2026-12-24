import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useAction } from '../../components/toast';
import { Button, Dialog, Field, InlineAlert, Input, Spinner, Textarea } from '../../components/ui';
import { api, ApiError } from '../../lib/api';

interface Settings { launchStart: string | null; launchEnd: string | null; resetDay: string | null; yearEndDay: string | null; launchHistory?: { start: string; end: string }[] }

function SettingsForm({ initial, onClose }: { initial: Settings; onClose: () => void }) {
  const qc = useQueryClient();
  const [v, setV] = useState({ launchStart: initial.launchStart ?? '', launchEnd: initial.launchEnd ?? '', day: initial.resetDay?.slice(3) ?? '', month: initial.resetDay?.slice(0, 2) ?? '', endDay: initial.yearEndDay?.slice(3) ?? '', endMonth: initial.yearEndDay?.slice(0, 2) ?? '' });
  const [error, setError] = useState('');
  const [newLaunch, setNewLaunch] = useState(!initial.launchStart);
  const save = useAction(
    () => api.put('/study/points/settings', {
      launchStart: v.launchStart || null, launchEnd: v.launchEnd || null,
      resetDay: v.day && v.month ? `${v.month.padStart(2, '0')}-${v.day.padStart(2, '0')}` : null,
      yearEndDay: v.endDay && v.endMonth ? `${v.endMonth.padStart(2, '0')}-${v.endDay.padStart(2, '0')}` : null,
    }),
    { success: 'נשמר', silentCodes: ['VALIDATION'], onError: (e: ApiError) => e.code === 'VALIDATION' && setError(Object.values(e.fields)[0] ?? e.message), onSuccess: () => { qc.invalidateQueries({ queryKey: ['study'] }); onClose(); } },
  );
  return (
    <div className="space-y-5">
      <section className="space-y-2">
        <h3 className="text-sm font-semibold text-slate-900">תקופות השקה</h3>
        {initial.launchStart && !newLaunch && <p className="text-sm">התקופה הנוכחית: {initial.launchStart.split('-').reverse().join('/')} עד {initial.launchEnd?.split('-').reverse().join('/')}</p>}
        {!!initial.launchHistory?.length && <ul className="text-sm text-slate-600">{initial.launchHistory.map((h, i) => <li key={i}>תקופה קודמת: {h.start.split('-').reverse().join('/')} עד {h.end.split('-').reverse().join('/')}</li>)}</ul>}
        {!newLaunch && <Button onClick={() => { setV({ ...v, launchStart: '', launchEnd: '' }); setNewLaunch(true); }}>תקופת השקה חדשה</Button>}
        {newLaunch && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="תחילת תקופת ההשקה"><Input type="date" value={v.launchStart} onChange={(e) => setV({ ...v, launchStart: e.target.value })} /></Field>
            <Field label="סוף תקופת ההשקה"><Input type="date" value={v.launchEnd} onChange={(e) => setV({ ...v, launchEnd: e.target.value })} /></Field>
          </div>
        )}
        <p className="text-xs text-slate-500">מי שמגיש מועמדות בתקופת ההשקה ומתקבל, מקבל נקודות הצטרפות, פעם אחת בחיים.</p>
      </section>
      <section className="space-y-2">
        <h3 className="text-sm font-semibold text-slate-900">איפוס נקודות</h3>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="יום"><Input type="number" min={1} max={31} value={v.day} onChange={(e) => setV({ ...v, day: e.target.value })} /></Field>
          <Field label="חודש"><Input type="number" min={1} max={12} value={v.month} onChange={(e) => setV({ ...v, month: e.target.value })} /></Field>
        </div>
        <details className="text-xs text-slate-500"><summary className="cursor-pointer text-teal-700">פרטים נוספים</summary><p className="mt-1">בתאריך האיפוס יתרת הנקודות של כל חבר מתאפסת, ומתחיל חשבון חדש. נקודות שלא נוצלו עד אז הולכות לאיבוד. בלי תאריך איפוס הנקודות לא מתאפסות.</p></details>
      </section>
      <section className="space-y-2">
        <h3 className="text-sm font-semibold text-slate-900">בדיקת סוף שנה במועדון</h3>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="יום"><Input type="number" min={1} max={31} value={v.endDay} onChange={(e) => setV({ ...v, endDay: e.target.value })} /></Field>
          <Field label="חודש"><Input type="number" min={1} max={12} value={v.endMonth} onChange={(e) => setV({ ...v, endMonth: e.target.value })} /></Field>
        </div>
        <details className="text-xs text-slate-500"><summary className="cursor-pointer text-teal-700">פרטים נוספים</summary><p className="mt-1">בתאריך הבדיקה חבר שלא השתתף בשתי סדרות השנה מקבל הודעה, ויש לו שבוע לדבר עם מנהל. אחר כך הוא מוסר מהמועדון אוטומטית, אלא אם סומן "ממשיך במועדון". בלי תאריך הבדיקה כבויה.</p></details>
      </section>
      {error && <InlineAlert tone="red">{error}</InlineAlert>}
      <Button variant="primary" loading={save.isPending} onClick={() => save.mutate(undefined)}>שמירה</Button>
    </div>
  );
}

/** הגדרות נקודות וכפתור "שלח תזכורת" */
export default function PointsControls({ part }: { part: 'mail' | 'settings' }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState<'settings' | 'remind' | 'mail' | null>(null);
  const [mail, setMail] = useState({ subject: '', text: '', url: '' });
  const [mailError, setMailError] = useState('');
  const send = useAction(() => api.post<{ sent: number; skipped: number; total: number }>('/study/club/broadcast', { subject: mail.subject, text: mail.text, url: mail.url || null }), {
    success: (r: { sent: number; skipped: number; total: number }) => `נשלח ל-${r.sent} מתוך ${r.total} חברי מועדון${r.skipped ? `. ${r.skipped} לא נשלחו (אין כתובת או שגיאה)` : ''}`,
    silentCodes: ['VALIDATION'], onError: (e: ApiError) => e.code === 'VALIDATION' && setMailError(Object.values(e.fields)[0] ?? e.message),
    onSuccess: () => { setOpen(null); setMail({ subject: '', text: '', url: '' }); setMailError(''); qc.invalidateQueries({ queryKey: ['study', 'mails'] }); },
  });
  const settings = useQuery({ queryKey: ['study', 'points-settings'], queryFn: () => api.get<Settings>('/study/points/settings'), enabled: open === 'settings' });
  const remind = useAction((kind: 'NONE' | 'ONE') => api.post<{ sent: number }>('/study/club/remind', { kind }), {
    success: (r: { sent: number }) => `נשלחו ${r.sent} תזכורות`, onSuccess: () => { setOpen(null); qc.invalidateQueries({ queryKey: ['study', 'mails'] }); },
  });
  return (
    <>
      {part === 'mail' && <><Button variant="primary" onClick={() => setOpen('mail')}>שלח מייל לחברים</Button></>}
      {part === 'settings' && <Button onClick={() => setOpen('settings')}>הגדרות נקודות</Button>}
      {open === 'remind' && (
        <Dialog open onOpenChange={(o) => !o && setOpen(null)} title="תזכורת לחברי המועדון" footer={<Button onClick={() => setOpen(null)}>סגירה</Button>}>
          <div className="flex flex-col gap-2">
            <Button disabled={remind.isPending} onClick={() => remind.mutate('NONE')}>לחברים שלא השתתפו בשום סדרה השנה</Button>
            <Button disabled={remind.isPending} onClick={() => remind.mutate('ONE')}>לחברים שהשתתפו רק בסדרה אחת השנה</Button>
          </div>
        </Dialog>
      )}
      {open === 'mail' && (
        <Dialog open onOpenChange={(o) => !o && setOpen(null)} title="מייל לחברי המועדון"
          footer={<><Button onClick={() => setOpen(null)}>ביטול</Button><Button variant="primary" disabled={!mail.subject.trim() || !mail.text.trim()} loading={send.isPending} onClick={() => send.mutate(undefined)}>שליחה לכל חברי המועדון</Button></>}>
          <div className="space-y-3">
            <Field label="כותרת" required><Input value={mail.subject} onChange={(e) => setMail({ ...mail, subject: e.target.value })} /></Field>
            <Field label="נוסח" required><Textarea rows={5} value={mail.text} onChange={(e) => setMail({ ...mail, text: e.target.value })} /></Field>
            <Field label={`קישור ל"לסדרות החדשות" (דף הסדרות באתר)`}><Input dir="ltr" placeholder="https://" value={mail.url} onChange={(e) => setMail({ ...mail, url: e.target.value })} /></Field>
            <div className="rounded-md border border-slate-200 bg-slate-50 p-3 text-sm"><p className="mb-1 text-xs font-semibold text-slate-600">כך ייראה המייל לחבר</p>
              <p>שלום [שם החבר],</p>
              {mail.url.trim() && <p className="font-semibold text-teal-700">[לסדרות החדשות] {mail.url}</p>}
              <p className="whitespace-pre-wrap">{mail.text || '[הפסקה החופשית שתכתבו למעלה]'}</p>
              <p className="font-semibold text-teal-700">[צא ולמד שלי]</p>
              <p className="text-slate-600">[אוטומטי: בכמה סדרות השתתף השנה, ותזכורת שצריך שתי סדרות בשנה למי שמתחת]</p></div>
            <p className="text-xs text-slate-500">לכל חבר נוסף אוטומטית: בכמה סדרות השתתף השנה, תזכורת שצריך להשתתף בשתי סדרות בשנה (למי שמתחת), וקישור לדף האישי שלו. ההודעות נשמרות בתיבת היוצאות.</p>
            {mailError && <InlineAlert tone="red">{mailError}</InlineAlert>}
          </div>
        </Dialog>
      )}
      {open === 'settings' && (
        <Dialog open onOpenChange={(o) => !o && setOpen(null)} title="הגדרת נקודות">
          {settings.data ? <SettingsForm initial={settings.data} onClose={() => setOpen(null)} /> : <Spinner />}
        </Dialog>
      )}
    </>
  );
}
