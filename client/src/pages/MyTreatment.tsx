import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { Badge, Button, Card, EmptyState, Field, InlineAlert, Input } from '../components/ui';
import { api, ApiError } from '../lib/api';
import { fmtDate, fmtMoney } from '../lib/format';

interface MyTreatmentData {
  id: number; status: string; statusLabel: string; startDate: string; endDate: string | null;
  therapist: { name: string; phone: string | null } | null; socialWorker: string;
  approvedSessions: number; heldSessions: number; remainingSessions: number;
  months: { label: string; sessionsHeld: number; therapistName: string }[];
  copay: { perSession: number; payments: { label: string; amount: number; paid: boolean }[]; totalPaid: number };
  feedbacks: { kind: string; label: string; sentAt: string | null; submittedAt: string | null; link: string | null }[];
}

/**
 * "הטיפול שלי" בדף "החצר שלי". מידע טיפולי, ולכן מוצג רק אחרי קוד חד-פעמי (לפי האפיון).
 * בהדגמה הקוד מוצג על המסך.
 */
export default function MyTreatment({ phone, demoCode }: { phone: string; demoCode: string }) {
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const open = useMutation({
    mutationFn: () => api.post<{ treatments: MyTreatmentData[] }>('/me/treatment', { phone, code }),
    onError: (e) => setError(e instanceof ApiError ? e.message : 'אירעה שגיאה. נסו שוב'),
  });
  const list = open.data?.treatments;

  if (!list) {
    return (
      <Card className="space-y-3 p-5">
        <h2 className="text-lg font-bold text-slate-900">הטיפול שלי</h2>
        <p className="text-sm text-slate-600">זה מידע אישי, ולכן נדרש קוד אימות נוסף.</p>
        <form noValidate onSubmit={(e) => { e.preventDefault(); if (!code.trim()) return setError('יש להזין את קוד האימות'); setError(''); open.mutate(); }} className="space-y-3">
          <Field label="קוד אימות" error={error} hint={`בהדגמה הקוד הוא ${demoCode}`}>
            <Input ltr inputMode="numeric" value={code} onChange={(e) => { setCode(e.target.value); setError(''); }} />
          </Field>
          <Button type="submit" variant="primary" loading={open.isPending}>הצגת הטיפול שלי</Button>
        </form>
      </Card>
    );
  }
  if (!list.length) return <Card><EmptyState title="לא נמצא טיפול שמשויך אליך" /></Card>;

  return (
    <div className="space-y-4">
      {list.map((t) => (
        <Card key={t.id} className="space-y-5 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-bold text-slate-900">הטיפול שלי</h2>
            <Badge tone={t.status === 'FINISHED' ? 'gray' : t.status === 'PAUSED' || t.status === 'FROZEN' ? 'amber' : 'green'}>{t.statusLabel}</Badge>
          </div>

          <dl className="grid gap-3 text-sm sm:grid-cols-2">
            <div><dt className="text-xs font-medium text-slate-500">המטפל שלי</dt><dd>{t.therapist ? <>{t.therapist.name}{t.therapist.phone && <> · <span dir="ltr">{t.therapist.phone}</span></>}</> : 'טרם שויך מטפל'}</dd></div>
            <div><dt className="text-xs font-medium text-slate-500">העו״סית המלווה שלי</dt><dd>{t.socialWorker}</dd></div>
            <div><dt className="text-xs font-medium text-slate-500">פגישות מאושרות</dt><dd>{t.approvedSessions}</dd></div>
            <div><dt className="text-xs font-medium text-slate-500">התקיימו / נותרו</dt><dd>{t.heldSessions} התקיימו, {t.remainingSessions} נותרו</dd></div>
          </dl>

          <section aria-label="פגישות שהתקיימו">
            <h3 className="mb-1 font-semibold text-slate-900">פגישות שהתקיימו, לפי חודש</h3>
            {!t.months.length ? <p className="text-sm text-slate-500">עדיין לא התקבל דיווח על פגישות.</p> : (
              <ul className="divide-y divide-slate-100 text-sm">
                {t.months.map((m, i) => <li key={`${m.label}-${i}`} className="flex justify-between py-1.5"><span>{m.label}</span><span>{m.sessionsHeld} פגישות</span></li>)}
              </ul>
            )}
          </section>

          <section aria-label="ההשתתפות העצמית שלי">
            <h3 className="mb-1 font-semibold text-slate-900">ההשתתפות העצמית שלי</h3>
            <p className="text-sm">גובה ההשתתפות לפגישה: <strong>{fmtMoney(t.copay.perSession)}</strong></p>
            {!t.copay.payments.length ? <p className="text-sm text-slate-500">אין עדיין תשלומים.</p> : (
              <ul className="mt-1 divide-y divide-slate-100 text-sm">
                {t.copay.payments.map((p, i) => (
                  <li key={`${p.label}-${i}`} className="flex items-center justify-between py-1.5">
                    <span>{p.label}</span>
                    <span className="flex items-center gap-2">{fmtMoney(p.amount)} <Badge tone={p.paid ? 'green' : 'amber'}>{p.paid ? 'שולם' : 'ממתין לתשלום'}</Badge></span>
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-1 text-sm">סך הכל שולם: <strong>{fmtMoney(t.copay.totalPaid)}</strong></p>
          </section>

          <section aria-label="המשובים שלי">
            <h3 className="mb-1 font-semibold text-slate-900">המשובים שלי</h3>
            {!t.feedbacks.length ? <p className="text-sm text-slate-500">עדיין לא נשלח משוב.</p> : (
              <ul className="divide-y divide-slate-100 text-sm">
                {t.feedbacks.map((f) => (
                  <li key={f.kind} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
                    <span>{f.label}{f.sentAt && <span className="text-slate-500"> · נשלח {fmtDate(f.sentAt)}</span>}</span>
                    {f.submittedAt ? <Badge tone="green">מולא {fmtDate(f.submittedAt)}</Badge> : f.link ? <a className="font-medium text-teal-700 underline" href={f.link}>למילוי המשוב</a> : null}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </Card>
      ))}
      <InlineAlert>לשאלות על הטיפול אפשר לפנות לעו״סית המלווה.</InlineAlert>
    </div>
  );
}
