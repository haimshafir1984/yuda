import { useQuery } from '@tanstack/react-query';
import { Download, Plus } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAction } from '../../components/toast';
import { Badge, Button, Card, Column, DataTable, Dialog, EmptyState, ErrorBlock, Field, InlineAlert, Input, PageHeader, Spinner, Textarea } from '../../components/ui';
import { api } from '../../lib/api';
import { useCan } from '../../lib/auth';
import { fmtDate, fmtMoney, todayStr } from '../../lib/format';
import { ReminderNotice } from './Reminders';
import { CycleBasics, CycleDetail, MonthState, ProgramMain, cycleStatusLabel, fmtMonth, monthStateLabel } from './types';
import { RemovedList } from '../../components/Removed';

/** מחזור חדש: רק שם ושנה. אחר כך נפתח כרטיס המחזור הריק, ושם משלימים את היתר */
function NewCycleDialog({ onClose }: { onClose: () => void }) {
  const nav = useNavigate();
  const [v, setV] = useState({ name: '', year: String(new Date().getFullYear() + 1) });
  const create = useAction(
    () => api.post<CycleDetail>('/scholarships/cycles', { name: v.name, year: Number(v.year) }),
    { onSuccess: (c) => nav(`/scholarships/${c.id}`) },
  );
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title="מחזור חדש" footer={<><Button onClick={onClose}>ביטול</Button><Button variant="primary" disabled={!v.name.trim() || !v.year} loading={create.isPending} onClick={() => create.mutate(undefined)}>יצירת המחזור</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="שם" required><Input value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} /></Field>
        <Field label="שנה" required><Input type="number" value={v.year} onChange={(e) => setV({ ...v, year: e.target.value })} /></Field>
      </div>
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
      {<div className="mb-3"><ReminderNotice requests={main.reminderRequests} showEmpty /></div>}
      <Card>
        <h2 className="border-b border-slate-200 p-3 font-semibold text-slate-900">מחזורים</h2>
        <DataTable caption="מחזורי תכנית המלגות" columns={columns} rows={main.cycles} rowKey={(c) => c.id} onRowClick={(c) => nav(`/scholarships/${c.id}`)} empty={<EmptyState title="עוד לא הוגדרו מחזורים" />} />
      </Card>
      <RemovedList kind="scholarships" />
      {creating && <NewCycleDialog onClose={() => setCreating(false)} />}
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
