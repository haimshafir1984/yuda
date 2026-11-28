import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAction } from '../../components/toast';
import { Badge, Button, Card, Checkbox, Column, DataTable, EmptyState, ErrorBlock, Field, InlineAlert, Input, Ltr, Spinner, Textarea } from '../../components/ui';
import { api, ApiError } from '../../lib/api';
import { useEditState } from '../../lib/auth';
import { fmtDate } from '../../lib/format';

interface ReminderSettings { morningReminderTime: string | null; morningReminderText: string | null; dayBeforeReminder: boolean; dayBeforeTime: string | null; dayBeforeText: string | null }
interface ReportRow { registrationId: number; memberId: number; memberName: string; cancelledByReminder: boolean; confirmedSessionIds: number[]; sent: number; failed: number }
interface Report { recommendedOnly: boolean; defaultTime: string; settings: ReminderSettings; sessions: { id: number; date: string }[]; rows: ReportRow[] }

/** לשונית "תזכורות": שעה ונוסח לפעילות, ודוח אישורי השתתפות וביטולים */
export function RemindersTab({ workshopId }: { workshopId: number }) {
  const q = useQuery({ queryKey: ['workshop-reminders', workshopId], queryFn: () => api.get<Report>(`/workshops/${workshopId}/reminders`) });
  if (q.isLoading) return <Spinner />;
  if (q.error || !q.data) return <ErrorBlock error={q.error} onRetry={() => q.refetch()} />;
  const d = q.data;
  const cols: Column<ReportRow>[] = [
    { key: 'n', header: 'שם', cell: (r) => <Link to={`/members/${r.memberId}`} className="font-medium text-teal-700 hover:underline">{r.memberName}</Link> },
    ...d.sessions.map((s) => ({
      key: `s${s.id}`,
      header: `אישור ל-${fmtDate(s.date)}`,
      cell: (r: ReportRow) => (r.cancelledByReminder ? '—' : r.confirmedSessionIds.includes(s.id) ? <Badge tone="green">אישר/ה</Badge> : <span className="text-slate-400">לא ענה/תה</span>),
    })),
    { key: 'c', header: 'ביטול', cell: (r) => (r.cancelledByReminder ? <Badge tone="red">ביטל/ה מהקישור</Badge> : '—') },
    { key: 'm', header: 'תזכורות שנשלחו', cell: (r) => <span>{r.sent}{r.failed ? <Badge tone="amber">{r.failed} לא נשלחו</Badge> : null}</span> },
  ];
  return (
    <div className="space-y-4">
      {d.recommendedOnly && <InlineAlert tone="blue">באירוע שההרשמה אליו רק מומלצת לא נשלחות תזכורות.</InlineAlert>}
      <SettingsForm key={JSON.stringify(d.settings)} workshopId={workshopId} initial={d.settings} defaultTime={d.defaultTime} />
      <Card>
        <h2 className="border-b border-slate-200 p-3 font-semibold">דוח אישורי השתתפות וביטולים</h2>
        <DataTable caption="דוח אישורי השתתפות" columns={cols} rows={d.rows} rowKey={(r) => r.registrationId} empty={<EmptyState title="אין נרשמים" />} />
      </Card>
    </div>
  );
}

function SettingsForm({ workshopId, initial, defaultTime }: { workshopId: number; initial: ReminderSettings; defaultTime: string }) {
  const { readOnly } = useEditState();
  const [f, setF] = useState({
    morningReminderTime: initial.morningReminderTime ?? '', morningReminderText: initial.morningReminderText ?? '',
    dayBeforeReminder: initial.dayBeforeReminder, dayBeforeTime: initial.dayBeforeTime ?? '', dayBeforeText: initial.dayBeforeText ?? '',
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = useAction(() => api.put(`/workshops/${workshopId}/reminders`, f), { success: 'הגדרות התזכורות נשמרו', silentCodes: ['VALIDATION'], onSuccess: () => setErrors({}), onError: (e: ApiError) => setErrors(e.fields) });
  const hint = `ריק = לפי ההגדרות הכלליות (${defaultTime})`;
  const textHint = 'ריק = נוסח התבנית. אפשר {{שם}}, {{פעילות}}, {{תאריך}}, {{שעה}}. קישור אישי לאישור או ביטול מתווסף מעצמו';
  return (
    <Card className="max-w-3xl space-y-4 p-4">
      <fieldset className="space-y-3">
        <legend className="font-semibold">תזכורת בבוקר כל מפגש (נשלחת תמיד)</legend>
        <Field label="שעה" hint={hint} error={errors.morningReminderTime}><Input type="time" className="!w-36" value={f.morningReminderTime} onChange={(e) => setF({ ...f, morningReminderTime: e.target.value })} /></Field>
        <Field label="נוסח" hint={textHint}><Textarea className="!min-h-16" value={f.morningReminderText} onChange={(e) => setF({ ...f, morningReminderText: e.target.value })} /></Field>
      </fieldset>
      <fieldset className="space-y-3 border-t border-slate-100 pt-3">
        <legend className="font-semibold">תזכורת יום לפני</legend>
        <Checkbox label="לשלוח גם תזכורת יום לפני" checked={f.dayBeforeReminder} onChange={(v) => setF({ ...f, dayBeforeReminder: v })} />
        {f.dayBeforeReminder && (
          <>
            <Field label="שעה" hint={hint} error={errors.dayBeforeTime}><Input type="time" className="!w-36" value={f.dayBeforeTime} onChange={(e) => setF({ ...f, dayBeforeTime: e.target.value })} /></Field>
            <Field label="נוסח" hint={textHint}><Textarea className="!min-h-16" value={f.dayBeforeText} onChange={(e) => setF({ ...f, dayBeforeText: e.target.value })} /></Field>
          </>
        )}
      </fieldset>
      <Button variant="primary" disabled={readOnly} loading={save.isPending} onClick={() => save.mutate(undefined)}>שמירה</Button>
    </Card>
  );
}

interface Waitlist { enabled: boolean; canEnable: boolean; entries: { id: number; position: number; memberId: number; memberName: string; phone: string; since: string }[] }

export function WaitlistTab({ workshopId }: { workshopId: number }) {
  const { readOnly } = useEditState();
  const q = useQuery({ queryKey: ['workshop-waitlist', workshopId], queryFn: () => api.get<Waitlist>(`/workshops/${workshopId}/waitlist`) });
  const toggle = useAction((enabled: boolean) => api.put(`/workshops/${workshopId}/waitlist`, { enabled }), { success: 'עודכן' });
  const act = useAction((v: { id: number; what: 'register' | 'remove' }) => (v.what === 'register' ? api.post(`/workshops/${workshopId}/waitlist/${v.id}/register`) : api.del(`/workshops/${workshopId}/waitlist/${v.id}`)), { success: 'עודכן' });
  if (q.isLoading) return <Spinner />;
  if (q.error || !q.data) return <ErrorBlock error={q.error} onRetry={() => q.refetch()} />;
  const d = q.data;
  const cols: Column<Waitlist['entries'][number]>[] = [
    { key: 'p', header: 'מקום בתור', cell: (e) => e.position },
    { key: 'n', header: 'שם', cell: (e) => <Link to={`/members/${e.memberId}`} className="font-medium text-teal-700 hover:underline">{e.memberName}</Link> },
    { key: 't', header: 'טלפון', cell: (e) => <Ltr>{e.phone}</Ltr> },
    { key: 'd', header: 'הצטרף/ה', cell: (e) => fmtDate(e.since) },
    { key: 'a', header: 'פעולות', cell: (e) => (
      <span className="flex gap-2">
        <Button size="sm" variant="primary" disabled={readOnly} onClick={() => act.mutate({ id: e.id, what: 'register' })} aria-label={`רישום ${e.memberName}`}>רישום לפעילות</Button>
        <Button size="sm" variant="danger" disabled={readOnly} onClick={() => act.mutate({ id: e.id, what: 'remove' })} aria-label={`הסרת ${e.memberName}`}>הסרה</Button>
      </span>
    ) },
  ];
  return (
    <div className="space-y-3">
      <Card className="space-y-2 p-4">
        <Checkbox label="מצב רשימת המתנה פעיל" checked={d.enabled} disabled={readOnly || (!d.enabled && !d.canEnable)} onChange={(v) => toggle.mutate(v)} />
        {!d.canEnable && !d.enabled && <p className="text-sm text-slate-500">אפשר להפעיל רק בפעילות מפורסמת, אחרי שההרשמה נסגרה.</p>}
        <InlineAlert>כשמתפנה מקום לא נשלחת הודעה אוטומטית: מספר הנמענים והנוסח עדיין לא הוגדרו באפיון. אפשר לרשום ממתין מכאן, או לשלוח לו הודעה מכרטיס החבר.</InlineAlert>
      </Card>
      <Card><DataTable caption="רשימת המתנה" columns={cols} rows={d.entries} rowKey={(e) => e.id} empty={<EmptyState title="אין ממתינים" />} /></Card>
    </div>
  );
}
