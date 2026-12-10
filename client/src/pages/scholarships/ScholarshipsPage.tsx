import { useQuery } from '@tanstack/react-query';
import { Download, Plus } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAction } from '../../components/toast';
import { Badge, Button, Card, Checkbox, Column, DataTable, Dialog, EmptyState, ErrorBlock, Field, InlineAlert, Input, PageHeader, Select, Spinner, Textarea } from '../../components/ui';
import { api } from '../../lib/api';
import { useCan } from '../../lib/auth';
import { fmtDate, fmtMoney, todayStr } from '../../lib/format';
import { ReminderList, ReminderNotice, missingLinkText, useSendReminders } from './Reminders';
import SessionPlanner from './SessionPlanner';
import { CycleBasics, CycleDetail, MonthState, ProgramMain, cycleStatusLabel, fmtMonth, monthStateLabel, weekdayLabel } from './types';
import { LecturersEditor } from './util';

/** אשף הקמת מחזור, לפי המסכים באפיון: פרטים, מרצים, מועדי מפגשים, פתיחת רישום, שליחת תזכורות, סיום */
function NewCycleWizard({ onClose }: { onClose: () => void }) {
  const nav = useNavigate();
  const [step, setStep] = useState(1);
  const [cycleId, setCycleId] = useState<number | null>(null);
  const [v, setV] = useState({ name: '', year: String(new Date().getFullYear() + 1), weekday: '', startDate: '', nationalInsurance: false });
  const cycle = useQuery({ queryKey: ['scholarship-cycle', cycleId], queryFn: () => api.get<CycleDetail>(`/scholarships/cycles/${cycleId}`), enabled: !!cycleId });
  const create = useAction(
    () => api.post<CycleDetail>('/scholarships/cycles', { name: v.name, year: Number(v.year), weekday: v.weekday === '' ? null : Number(v.weekday), startDate: v.startDate || null, nationalInsurance: v.nationalInsurance }),
    { onSuccess: (c) => { setCycleId(c.id); setStep(2); } },
  );
  const openRegistration = useAction(() => api.put(`/scholarships/cycles/${cycleId}`, { registrationOpen: true }), { success: 'הרישום נפתח' });
  const main = useQuery({ queryKey: ['scholarships'], queryFn: () => api.get<ProgramMain>('/scholarships') });
  const requests = main.data?.reminderRequests ?? [];
  const sendReminders = useSendReminders(cycleId, () => setStep(6));
  const titles = ['פרטים בסיסיים', 'מרצים', 'מועדי מפגשים', 'פתיחת רישום', 'שליחת תזכורות', 'סיום'];
  const c = cycle.data;
  // מסך התזכורות מוצג רק כשיש מי שביקש
  const next = () => setStep(step === 4 && !requests.length ? 6 : step + 1);
  const footer = step === 1
    ? <><Button onClick={onClose}>ביטול</Button><Button variant="primary" disabled={!v.name.trim() || !v.year} loading={create.isPending} onClick={() => create.mutate(undefined)}>המשך</Button></>
    : step === 6
      ? <Button variant="primary" onClick={() => nav(`/scholarships/${cycleId}`)}>לכרטיס המחזור</Button>
      : step === 5
        ? <>
            <Button onClick={() => setStep(6)}>דלג והגדר בהמשך</Button>
            <Button variant="primary" disabled={!requests.length} loading={sendReminders.isPending} onClick={() => sendReminders.mutate(undefined)}>שלח תזכורת לכולם</Button>
          </>
        : <>
            <Button onClick={onClose}>סגירה (המחזור נשמר)</Button>
            {step < 4 && <Button onClick={next}>דלג והגדר בהמשך</Button>}
            <Button variant="primary" disabled={step === 4 && !c?.registrationOpen} onClick={next}>המשך</Button>
          </>;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} wide title={`מחזור חדש: ${titles[step - 1]}`} description={step < 6 ? `שלב ${step} מתוך 5` : undefined} footer={footer}>
      {step === 1 && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="שם" required><Input value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} /></Field>
          <Field label="שנה" required><Input type="number" value={v.year} onChange={(e) => setV({ ...v, year: e.target.value })} /></Field>
          <Field label="יום בשבוע"><Select value={v.weekday} onChange={(e) => setV({ ...v, weekday: e.target.value })}><option value="">טרם נקבע</option>{weekdayLabel.map((d, i) => <option key={d} value={i}>{d}</option>)}</Select></Field>
          <Field label="תאריך התחלה"><Input type="date" value={v.startDate} onChange={(e) => setV({ ...v, startDate: e.target.value })} /></Field>
          <Checkbox label="משויך לביטוח לאומי" checked={v.nationalInsurance} onChange={(x) => setV({ ...v, nationalInsurance: x })} />
        </div>
      )}
      {step === 2 && (c ? <LecturersEditor cycleId={c.id} lecturers={c.lecturers} /> : <Spinner />)}
      {step === 3 && (c ? (
        <div className="space-y-3">
          {c.sessions.length > 0 && <InlineAlert tone="green">נשמרו {c.sessions.length} מועדים.</InlineAlert>}
          <SessionPlanner cycleId={c.id} startDate={c.startDate} lecturers={c.lecturers} onSaved={() => setStep(4)} />
        </div>
      ) : <Spinner />)}
      {step === 4 && (
        <div className="space-y-3">
          <p className="text-sm text-slate-700">שימו בדף התכנית באתר כפתור "הגשת מועמדות", חברו אותו לכרטיס המחזור, ורק כשזה מוכן לחצו על הכפתור.</p>
          <p className="text-sm text-slate-700">מספר המחזור לבונה האתר: <strong>{cycleId}</strong></p>
          <Button variant="primary" disabled={c?.registrationOpen} loading={openRegistration.isPending} onClick={() => openRegistration.mutate(undefined)}>{c?.registrationOpen ? 'הרישום פתוח' : 'פתח רישום דרך האתר'}</Button>
        </div>
      )}
      {step === 5 && (
        <div className="space-y-3">
          <p className="text-slate-800">{requests.length === 1 ? 'אדם אחד ביקש' : `${requests.length} אנשים ביקשו`} לקבל תזכורת כשהמחזור ייפתח לרישום.</p>
          <ReminderList requests={requests} />
          {!c?.marketingUrl && <InlineAlert>{missingLinkText}</InlineAlert>}
        </div>
      )}
      {step === 6 && <p className="text-slate-800">המחזור החדש הוגדר!</p>}
    </Dialog>
  );
}

function SettingsDialog({ main, onClose }: { main: ProgramMain; onClose: () => void }) {
  const [coordinatorName, setCoordinator] = useState(main.coordinatorName ?? '');
  const [contentManagerName, setContent] = useState(main.contentManagerName ?? '');
  const [reasons, setReasons] = useState(main.rejectionReasons.join('\n'));
  const list = reasons.split('\n').map((r) => r.trim()).filter(Boolean);
  const save = useAction(() => api.put('/scholarships/settings', { coordinatorName, contentManagerName, rejectionReasons: list }), { success: 'נשמר', onSuccess: onClose });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title="הגדרות התכנית" footer={<><Button onClick={onClose}>ביטול</Button><Button variant="primary" disabled={!list.length} loading={save.isPending} onClick={() => save.mutate(undefined)}>שמירה</Button></>}>
      <div className="space-y-3">
        <Field label="רכז התכנית"><Input value={coordinatorName} onChange={(e) => setCoordinator(e.target.value)} /></Field>
        <Field label="מנהל התוכן של התכנית"><Input value={contentManagerName} onChange={(e) => setContent(e.target.value)} /></Field>
        <Field label="סיבות דחייה למועמדים" hint="סיבה אחת בכל שורה. הסיבה נכנסת להודעה שהמועמד מקבל."><Textarea value={reasons} onChange={(e) => setReasons(e.target.value)} /></Field>
      </div>
    </Dialog>
  );
}

export default function ScholarshipsPage() {
  const nav = useNavigate();
  const canEdit = useCan('workshops');
  const [creating, setCreating] = useState(false);
  const [settings, setSettings] = useState(false);
  const q = useQuery({ queryKey: ['scholarships'], queryFn: () => api.get<ProgramMain>('/scholarships') });
  if (q.isLoading) return <Spinner />;
  if (q.error || !q.data) return <ErrorBlock error={q.error} onRetry={() => q.refetch()} />;
  const main = q.data;
  const columns: Column<CycleBasics>[] = [
    { key: 'n', header: 'שם המחזור', cell: (c) => <span className="font-medium">{c.name}</span> },
    { key: 'y', header: 'שנה', cell: (c) => c.year },
    { key: 's', header: 'סטטוס', cell: (c) => <Badge tone={cycleStatusLabel[c.status].tone}>{cycleStatusLabel[c.status].text}</Badge> },
    { key: 'd', header: 'תאריך התחלה', cell: (c) => (c.startDate ? fmtDate(c.startDate) : '—') },
    { key: 'p', header: 'משתתפים', cell: (c) => c.participantCounts.full + c.participantCounts.winter + c.participantCounts.summer },
    { key: 'w', header: 'מועמדים שממתינים', cell: (c) => (c.pendingCandidates ? <Badge tone="red">{c.pendingCandidates}</Badge> : 0) },
  ];
  return (
    <>
      <PageHeader
        title="תכנית מלגות לסטודנטים" breadcrumbs={[{ label: 'תכנית מלגות' }]}
        subtitle={<>רכז התכנית: {main.coordinatorName ?? 'לא הוגדר'} · מנהל התוכן: {main.contentManagerName ?? 'לא הוגדר'}</>}
        actions={<>
          <Link to="/scholarships/report" className="text-sm font-medium text-teal-700 hover:underline">דוח זכאות למלגות</Link>
          <Button disabled={!canEdit} onClick={() => setSettings(true)}>הגדרות התכנית</Button>
          <Button variant="primary" disabled={!canEdit} onClick={() => setCreating(true)}><Plus className="size-4" aria-hidden /> מחזור חדש</Button>
        </>}
      />
      {main.reminderRequests.length > 0 && <div className="mb-3"><ReminderNotice requests={main.reminderRequests} /></div>}
      <Card>
        <h2 className="border-b border-slate-200 p-3 font-semibold text-slate-900">מחזורים</h2>
        <DataTable caption="מחזורי תכנית המלגות" columns={columns} rows={main.cycles} rowKey={(c) => c.id} onRowClick={(c) => nav(`/scholarships/${c.id}`)} empty={<EmptyState title="עוד לא הוגדרו מחזורים" />} />
      </Card>
      {creating && <NewCycleWizard onClose={() => setCreating(false)} />}
      {settings && <SettingsDialog main={main} onClose={() => setSettings(false)} />}
    </>
  );
}

interface ReportRow { memberId: number; fullName: string; cycleName: string; held: number; attended: number; amount: number | null; state: MonthState }

/** דוח זכאות למלגות לחודש, להנהלת החשבונות. נשלח ידנית: באפיון לא הוחלט אם לשלוח אוטומטית */
export function ScholarshipReportPage() {
  const [month, setMonth] = useState(() => {
    const [y, m] = todayStr().split('-').map(Number);
    return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
  });
  const q = useQuery({ queryKey: ['scholarship-report', month], queryFn: () => api.get<{ rows: ReportRow[]; total: number; incomplete: number }>('/scholarships/report', { month }), enabled: !!month });
  const rows = q.data?.rows ?? [];
  const download = () => {
    // תא שמתחיל בתו של נוסחה מקבל גרש, כדי שאקסל לא יריץ אותו
    const cell = (v: string | number) => `"${String(v).replace(/^([=+\-@])/, "'$1").replace(/"/g, '""')}"`;
    const lines = [['שם', 'מחזור', 'מפגשים בחודש', 'השתתף', 'סכום', 'הערה'], ...rows.map((r) => [r.fullName, r.cycleName, r.held, r.attended, r.amount ?? '', monthStateLabel[r.state]])];
    const url = URL.createObjectURL(new Blob(['﻿' + lines.map((l) => l.map(cell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: `scholarships-${month}.csv` });
    a.click();
    URL.revokeObjectURL(url);
  };
  const columns: Column<ReportRow>[] = [
    { key: 'n', header: 'שם', cell: (r) => <Link className="font-medium text-teal-700 hover:underline" to={`/members/${r.memberId}`}>{r.fullName}</Link> },
    { key: 'c', header: 'מחזור', cell: (r) => r.cycleName },
    { key: 'h', header: 'מפגשים בחודש', cell: (r) => r.held },
    { key: 'a', header: 'השתתף', cell: (r) => r.attended },
    { key: 's', header: 'זכאות', cell: (r) => (r.amount === null ? <Badge tone="amber">{monthStateLabel[r.state]}</Badge> : fmtMoney(r.amount)) },
  ];
  return (
    <>
      <PageHeader title="דוח זכאות למלגות" subtitle="לפי המפגשים של החודש. בונוסים מוצגים בכרטיס המחזור." breadcrumbs={[{ label: 'תכנית מלגות', to: '/scholarships' }, { label: 'דוח זכאות' }]} />
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <Input type="month" aria-label="חודש" className="w-48" value={month} onChange={(e) => setMonth(e.target.value)} />
        <Button disabled={!rows.length} onClick={download}><Download className="size-4" aria-hidden /> הורדה לאקסל (CSV)</Button>
        {q.data && <span className="text-sm text-slate-700">סה״כ {fmtMonth(month)}: <strong>{fmtMoney(q.data.total)}</strong></span>}
      </div>
      {!!q.data?.incomplete && <div className="mb-3"><InlineAlert>ב-{q.data.incomplete} שורות אין עדיין סכום. לא כדאי לשלוח את הדוח לפני שמשלימים אותן.</InlineAlert></div>}
      <Card>
        {q.isLoading ? <Spinner /> : q.error ? <ErrorBlock error={q.error} onRetry={() => q.refetch()} /> : (
          <DataTable caption="זכאות למלגות" columns={columns} rows={rows} rowKey={(r) => `${r.memberId}-${r.cycleName}`} empty={<EmptyState title="אין מפגשים בחודש זה" />} />
        )}
      </Card>
    </>
  );
}
