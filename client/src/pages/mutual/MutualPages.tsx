import { useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import MemberPicker, { PickedMember } from '../../components/MemberPicker';
import { useAction } from '../../components/toast';
import { Badge, Button, Card, Checkbox, Column, DataTable, Dialog, EmptyState, ErrorBlock, Field, InlineAlert, Input, PageHeader, Select, Spinner, Tabs, TabsContent, TabsList, Textarea } from '../../components/ui';
import { api, ApiError } from '../../lib/api';
import { useCan } from '../../lib/auth';
import { fmtDate, fmtMoney } from '../../lib/format';
import QuestionsTab from '../scholarships/QuestionsTab';
import MutualContentTab from './MutualContentTab';
import { RemoveButton, RemovedList } from '../../components/Removed';

/** תכנית "אלו לאלו": תכנית גג ומחזורים שנתיים, דומה לתכנית המלגות וקצרה ממנה */

interface CycleRow { id: number; name: string; year: number; status: Status; registrationOpen: boolean; plannedSessions: number; sessions: number; capacity: number; participants: number; newCandidates: number }
interface Main { capacityDefault: number; amountDefault: number; cycles: CycleRow[] }
type Status = 'UPCOMING' | 'RUNNING' | 'FINISHED';
interface Session { id: number; date: string; topic: string | null; held: boolean | null; unmarked: boolean; attendedIds: number[] }
interface Candidate { id: number; memberId: number; fullName: string; status: 'NEW' | 'ACCEPTED' | 'REJECTED'; submittedAt: string; answers: string | null; rejectionReason: string | null; decidedByName: string | null }
interface Participant { id: number; memberId: number; fullName: string; status: 'ACTIVE' | 'LEFT'; leftAt: string | null; held: number; attended: number; absences: number; scholarship: number }
interface Cycle {
  id: number; name: string; year: number; status: Status; scholarshipAmount: number; deductionPerAbsence: number; plannedSessions: number; capacity: number; registrationOpen: boolean; sitePublished: boolean; content: { subtitle: string | null; shortDescription: string | null; richDescription: string | null; audienceNote: string | null; uniqueTrait1: string | null; uniqueTrait2: string | null; registrationOpensAt: string | null; applyUntil: string | null; closedNote: string | null; applyNote: string | null };
  startDate: string | null; endDate: string | null; activeParticipants: number; freePlaces: number; rejectionReasons: string[]; sessions: Session[]; candidates: Candidate[]; participants: Participant[]; totalScholarships: number;
}
const statusLabel: Record<Status, { text: string; tone: 'blue' | 'green' | 'gray' }> = { UPCOMING: { text: 'עתידי', tone: 'blue' }, RUNNING: { text: 'מתקיים', tone: 'green' }, FINISHED: { text: 'הסתיים', tone: 'gray' } };

function NewCycleDialog({ main, onClose }: { main: Main; onClose: () => void }) {
  const nav = useNavigate();
  const [v, setV] = useState({ name: 'אלו לאלו', year: String(new Date().getFullYear() + 1), scholarshipAmount: String(main.amountDefault), deductionPerAbsence: '', plannedSessions: '', capacity: String(main.capacityDefault) });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (k: keyof typeof v, x: string) => { setV((p) => ({ ...p, [k]: x })); setErrors((p) => ({ ...p, [k]: '' })); };
  const create = useAction(
    () => api.post<Cycle>('/mutual/cycles', { name: v.name, year: Number(v.year), scholarshipAmount: Number(v.scholarshipAmount), deductionPerAbsence: Number(v.deductionPerAbsence || 0), plannedSessions: Number(v.plannedSessions) || undefined, capacity: Number(v.capacity) }),
    { silentCodes: ['VALIDATION'], onError: (e: ApiError) => setErrors(e.code === 'VALIDATION' ? e.fields : { _: e.message }), onSuccess: (c) => nav(`/mutual/${c.id}`) },
  );
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title="מחזור חדש של אלו לאלו" wide footer={<><Button onClick={onClose}>ביטול</Button><Button variant="primary" loading={create.isPending} onClick={() => create.mutate(undefined)}>יצירת המחזור</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="שם" required error={errors.name}><Input value={v.name} onChange={(e) => set('name', e.target.value)} /></Field>
        <Field label="שנה" required error={errors.year}><Input type="number" value={v.year} onChange={(e) => set('year', e.target.value)} /></Field>
        <Field label="גובה המלגה השנה, בש״ח" hint="ברירת מחדל 1,200" error={errors.scholarshipAmount}><Input type="number" min={0} value={v.scholarshipAmount} onChange={(e) => set('scholarshipAmount', e.target.value)} /></Field>
        <Field label="כמה יורד על כל היעדרות, בש״ח" hint="תנאי קבלת המלגה" error={errors.deductionPerAbsence}><Input type="number" min={0} value={v.deductionPerAbsence} onChange={(e) => set('deductionPerAbsence', e.target.value)} /></Field>
        <Field label="מספר מפגשים" required error={errors.plannedSessions}><Input type="number" min={1} value={v.plannedSessions} onChange={(e) => set('plannedSessions', e.target.value)} /></Field>
        <Field label="מספר מקומות" hint="עד 40 לפי האפיון" error={errors.capacity}><Input type="number" min={1} value={v.capacity} onChange={(e) => set('capacity', e.target.value)} /></Field>
      </div>
      {errors._ && <div className="mt-3"><InlineAlert tone="red">{errors._}</InlineAlert></div>}
    </Dialog>
  );
}

export default function MutualPage() {
  const nav = useNavigate();
  const canEdit = useCan('workshops');
  const [creating, setCreating] = useState(false);
  const q = useQuery({ queryKey: ['mutual'], queryFn: () => api.get<Main>('/mutual') });
  if (q.isLoading) return <Spinner />;
  if (q.error || !q.data) return <ErrorBlock error={q.error} onRetry={() => q.refetch()} />;
  const columns: Column<CycleRow>[] = [
    { key: 'n', header: 'שם המחזור', cell: (c) => <span className="font-medium">{c.name}</span> },
    { key: 'y', header: 'שנה', cell: (c) => c.year },
    { key: 's', header: 'סטטוס', cell: (c) => <Badge tone={statusLabel[c.status].tone}>{statusLabel[c.status].text}</Badge> },
    { key: 'r', header: 'הרשמה', cell: (c) => (c.registrationOpen ? <Badge tone="green">פתוחה</Badge> : 'סגורה') },
    { key: 'p', header: 'משתתפים', cell: (c) => `${c.participants} מתוך ${c.capacity}` },
    { key: 'm', header: 'מפגשים', cell: (c) => `${c.sessions} מתוך ${c.plannedSessions}` },
    { key: 'w', header: 'מועמדים שממתינים', cell: (c) => (c.newCandidates ? <Badge tone="red">{c.newCandidates}</Badge> : 0) },
  ];
  return (
    <>
      <PageHeader title="אלו לאלו" breadcrumbs={[{ label: 'אלו לאלו' }]} subtitle="תכנית מלגות שנתית: הגשת מועמדות, עד 40 משתתפים, ומלגה שיורדת על כל היעדרות." actions={canEdit ? <Button variant="primary" onClick={() => setCreating(true)}><Plus className="size-4" aria-hidden /> מחזור חדש</Button> : undefined} />
      <Card><DataTable caption="מחזורי אלו לאלו" columns={columns} rows={q.data.cycles} rowKey={(c) => c.id} onRowClick={(c) => nav(`/mutual/${c.id}`)} empty={<EmptyState title="עוד אין מחזורים" text="מחזור חדש מגדירים עם גובה המלגה, הניכוי על היעדרות ומספר המפגשים." />} /></Card>
      <RemovedList kind="mutual" />
      {creating && <NewCycleDialog main={q.data} onClose={() => setCreating(false)} />}
    </>
  );
}

function DetailsTab({ c, canEdit }: { c: Cycle; canEdit: boolean }) {
  const [v, setV] = useState({ name: c.name, year: String(c.year), scholarshipAmount: String(c.scholarshipAmount), deductionPerAbsence: String(c.deductionPerAbsence), plannedSessions: String(c.plannedSessions), capacity: String(c.capacity), startDate: c.startDate ?? '', status: c.status, registrationOpen: c.registrationOpen });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = useAction(
    () => api.put(`/mutual/cycles/${c.id}`, { name: v.name, year: Number(v.year), scholarshipAmount: Number(v.scholarshipAmount), deductionPerAbsence: Number(v.deductionPerAbsence || 0), plannedSessions: Number(v.plannedSessions), capacity: Number(v.capacity), startDate: v.startDate || null, status: v.status, registrationOpen: v.registrationOpen }),
    { success: 'נשמר', silentCodes: ['VALIDATION'], onError: (e: ApiError) => setErrors(e.code === 'VALIDATION' ? e.fields : { _: e.message }), onSuccess: () => setErrors({}) },
  );
  const set = (k: keyof typeof v, x: string | boolean) => setV((p) => ({ ...p, [k]: x }));
  return (
    <Card className="space-y-4 p-5">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Field label="שם"><Input disabled={!canEdit} value={v.name} onChange={(e) => set('name', e.target.value)} /></Field>
        <Field label="שנה"><Input disabled={!canEdit} type="number" value={v.year} onChange={(e) => set('year', e.target.value)} /></Field>
        <Field label="תאריך התחלה"><Input disabled={!canEdit} type="date" value={v.startDate} onChange={(e) => set('startDate', e.target.value)} /></Field>
        <Field label="גובה המלגה השנה, בש״ח"><Input disabled={!canEdit} type="number" min={0} value={v.scholarshipAmount} onChange={(e) => set('scholarshipAmount', e.target.value)} /></Field>
        <Field label="כמה יורד על כל היעדרות, בש״ח"><Input disabled={!canEdit} type="number" min={0} value={v.deductionPerAbsence} onChange={(e) => set('deductionPerAbsence', e.target.value)} /></Field>
        <Field label="מספר מפגשים"><Input disabled={!canEdit} type="number" min={1} value={v.plannedSessions} onChange={(e) => set('plannedSessions', e.target.value)} /></Field>
        <Field label="מספר מקומות" error={errors.capacity}><Input disabled={!canEdit} type="number" min={1} value={v.capacity} onChange={(e) => set('capacity', e.target.value)} /></Field>
        <Field label="סטטוס"><Select disabled={!canEdit} value={v.status} onChange={(e) => set('status', e.target.value)}>{(Object.keys(statusLabel) as Status[]).map((s) => <option key={s} value={s}>{statusLabel[s].text}</option>)}</Select></Field>
      </div>
      <Checkbox label="ההרשמה פתוחה (הגשת מועמדות)" checked={v.registrationOpen} disabled={!canEdit || v.status === 'FINISHED'} onChange={(x) => set('registrationOpen', x)} />
      <p className="text-xs text-slate-500">המלגה של כל משתתף: {fmtMoney(Number(v.scholarshipAmount) || 0)} פחות {fmtMoney(Number(v.deductionPerAbsence) || 0)} על כל מפגש שהתקיים והוא לא הגיע אליו. סיום המחזור מכניס את המלגות לדוח הזכאות של החודש.</p>
      {errors._ && <InlineAlert tone="red">{errors._}</InlineAlert>}
      {canEdit && <Button variant="primary" loading={save.isPending} onClick={() => save.mutate(undefined)}>שמירה</Button>}
    </Card>
  );
}

function SessionsTab({ c, canEdit }: { c: Cycle; canEdit: boolean }) {
  const [adding, setAdding] = useState(false);
  const [dates, setDates] = useState('');
  const [marking, setMarking] = useState<Session | null>(null);
  const [went, setWent] = useState<number[]>([]);
  const [held, setHeld] = useState(true);
  const active = c.participants.filter((p) => p.status === 'ACTIVE');
  const add = useAction(() => api.post(`/mutual/cycles/${c.id}/sessions`, { dates: dates.split(/[\s,]+/).filter(Boolean) }), { success: 'המפגשים נוספו', onSuccess: () => { setAdding(false); setDates(''); } });
  const mark = useAction(() => api.put(`/mutual/sessions/${marking!.id}/attendance`, { held, participantIds: held ? went : [] }), { success: 'הנוכחות נשמרה', onSuccess: () => setMarking(null) });
  const del = useAction((id: number) => api.del(`/mutual/sessions/${id}`), { success: 'המפגש נמחק' });
  const columns: Column<Session>[] = [
    { key: 'd', header: 'תאריך', cell: (s) => fmtDate(s.date) },
    { key: 's', header: 'מצב', cell: (s) => (s.held === null ? (s.unmarked ? <Badge tone="red">טרם סומנה נוכחות</Badge> : 'עתידי') : s.held ? <Badge tone="green">התקיים</Badge> : <Badge tone="gray">לא התקיים</Badge>) },
    { key: 'a', header: 'הגיעו', cell: (s) => (s.held ? `${s.attendedIds.length} מתוך ${active.length}` : '—') },
    { key: 'x', header: '', cell: (s) => canEdit && (
      <span className="flex gap-2">
        <Button size="sm" onClick={() => { setMarking(s); setHeld(s.held !== false); setWent(s.attendedIds); }}>סימון נוכחות</Button>
        {s.held === null && <Button size="sm" onClick={() => del.mutate(s.id)}>מחיקה</Button>}
      </span>
    ) },
  ];
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-slate-600">{c.sessions.length} מפגשים מתוך {c.plannedSessions} שהוגדרו. נוכחות מסומנת ידנית עד שיחובר שעון הנוכחות.</p>
        {canEdit && <Button onClick={() => setAdding(true)}><Plus className="size-4" aria-hidden /> הוספת מפגשים</Button>}
      </div>
      <Card><DataTable caption="מפגשים" columns={columns} rows={c.sessions} rowKey={(s) => s.id} empty={<EmptyState title="עוד לא נוספו מפגשים" />} /></Card>
      <Dialog open={adding} onOpenChange={(o) => !o && setAdding(false)} title="הוספת מפגשים" footer={<><Button onClick={() => setAdding(false)}>ביטול</Button><Button variant="primary" disabled={!dates.trim()} loading={add.isPending} onClick={() => add.mutate(undefined)}>הוספה</Button></>}>
        <Field label="תאריכים" hint="תאריך בכל שורה, בפורמט 2027-01-31"><Textarea className="min-h-28" dir="ltr" value={dates} onChange={(e) => setDates(e.target.value)} /></Field>
      </Dialog>
      <Dialog open={!!marking} onOpenChange={(o) => !o && setMarking(null)} title={marking ? `נוכחות: ${fmtDate(marking.date)}` : ''} footer={<><Button onClick={() => setMarking(null)}>ביטול</Button><Button variant="primary" loading={mark.isPending} onClick={() => mark.mutate(undefined)}>שמירה</Button></>}>
        <div className="space-y-2">
          <Checkbox label="המפגש התקיים" checked={held} onChange={setHeld} />
          {held && active.map((p) => <Checkbox key={p.id} label={p.fullName} checked={went.includes(p.id)} onChange={(x) => setWent(x ? [...went, p.id] : went.filter((i) => i !== p.id))} />)}
          {!held && <p className="text-xs text-slate-500">מפגש שלא התקיים לא נספר כהיעדרות.</p>}
        </div>
      </Dialog>
    </div>
  );
}

function CandidatesTab({ c, canEdit }: { c: Cycle; canEdit: boolean }) {
  const [adding, setAdding] = useState(false);
  const [member, setMember] = useState<PickedMember | null>(null);
  const [answers, setAnswers] = useState('');
  const [rejecting, setRejecting] = useState<Candidate | null>(null);
  const [reason, setReason] = useState(c.rejectionReasons[0] ?? '');
  const add = useAction(() => api.post(`/mutual/cycles/${c.id}/candidates`, { memberId: member!.id, answers }), { success: 'המועמדות נרשמה', onSuccess: () => { setAdding(false); setMember(null); setAnswers(''); } });
  const accept = useAction((id: number) => api.post(`/mutual/candidates/${id}/accept`), { success: 'המועמד התקבל למחזור' });
  const reject = useAction(() => api.post(`/mutual/candidates/${rejecting!.id}/reject`, { reason }), { success: 'המועמד נדחה', onSuccess: () => setRejecting(null) });
  const columns: Column<Candidate>[] = [
    { key: 'n', header: 'שם', cell: (x) => <Link className="text-teal-700 hover:underline" to={`/members/${x.memberId}`}>{x.fullName}</Link> },
    { key: 'd', header: 'הוגשה', cell: (x) => fmtDate(x.submittedAt) },
    { key: 'a', header: 'תשובות', cell: (x) => <span className="block max-w-sm whitespace-pre-line">{x.answers ?? '—'}</span> },
    { key: 's', header: 'סטטוס', cell: (x) => (x.status === 'NEW' ? <Badge tone="amber">ממתין להחלטה</Badge> : x.status === 'ACCEPTED' ? <Badge tone="green">התקבל</Badge> : <Badge tone="gray">נדחה{x.rejectionReason ? `: ${x.rejectionReason}` : ''}</Badge>) },
    { key: 'x', header: '', cell: (x) => canEdit && x.status === 'NEW' && <span className="flex gap-2"><Button size="sm" variant="primary" disabled={c.freePlaces === 0} onClick={() => accept.mutate(x.id)}>קבלה</Button><Button size="sm" onClick={() => setRejecting(x)}>דחייה</Button></span> },
  ];
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-slate-600">{c.activeParticipants} משתתפים מתוך {c.capacity} מקומות{c.freePlaces === 0 ? ' (המחזור מלא)' : ''}.</p>
        {canEdit && c.status !== 'FINISHED' && <Button onClick={() => setAdding(true)}><Plus className="size-4" aria-hidden /> הוספת מועמד</Button>}
      </div>
      <Card><DataTable caption="מועמדים" columns={columns} rows={c.candidates} rowKey={(x) => x.id} empty={<EmptyState title="עוד אין מועמדים" text="מועמדות מוסיפים כאן בידי הצוות. הגשה דרך האתר תתחבר כשבונה האתר יבנה את הטופס." />} /></Card>
      <Dialog open={adding} onOpenChange={(o) => !o && setAdding(false)} title="הוספת מועמד" footer={<><Button onClick={() => setAdding(false)}>ביטול</Button><Button variant="primary" disabled={!member} loading={add.isPending} onClick={() => add.mutate(undefined)}>הוספה</Button></>}>
        <div className="space-y-3">
          <MemberPicker value={member} onChange={setMember} selectable />
          <Field label="תשובות / הערות"><Textarea value={answers} onChange={(e) => setAnswers(e.target.value)} /></Field>
        </div>
      </Dialog>
      <Dialog open={!!rejecting} onOpenChange={(o) => !o && setRejecting(null)} title={rejecting ? `דחיית ${rejecting.fullName}` : ''} footer={<><Button onClick={() => setRejecting(null)}>ביטול</Button><Button variant="danger" loading={reject.isPending} onClick={() => reject.mutate(undefined)}>דחייה</Button></>}>
        <Field label="סיבה" required><Select value={reason} onChange={(e) => setReason(e.target.value)}>{c.rejectionReasons.map((r) => <option key={r} value={r}>{r}</option>)}</Select></Field>
      </Dialog>
    </div>
  );
}

function ParticipantsTab({ c, canEdit }: { c: Cycle; canEdit: boolean }) {
  const leave = useAction((id: number) => api.post(`/mutual/participants/${id}/leave`), { success: 'המשתתף הוצא מהמחזור' });
  const back = useAction((id: number) => api.post(`/mutual/participants/${id}/return`), { success: 'המשתתף חזר למחזור' });
  const columns: Column<Participant>[] = [
    { key: 'n', header: 'שם', cell: (p) => <Link className="text-teal-700 hover:underline" to={`/members/${p.memberId}`}>{p.fullName}</Link> },
    { key: 'a', header: 'השתתפות', cell: (p) => `${p.attended} מתוך ${p.held}` },
    { key: 'b', header: 'היעדרויות', cell: (p) => p.absences },
    { key: 'm', header: c.status === 'FINISHED' ? 'מלגה' : 'מלגה עד כה', cell: (p) => <b>{fmtMoney(p.scholarship)}</b> },
    { key: 's', header: 'סטטוס', cell: (p) => (p.status === 'ACTIVE' ? 'משתתף' : `יצא${p.leftAt ? ` ב-${fmtDate(p.leftAt)}` : ''}`) },
    { key: 'x', header: '', cell: (p) => canEdit && c.status !== 'FINISHED' && (p.status === 'ACTIVE' ? <Button size="sm" onClick={() => leave.mutate(p.id)}>הוצאה מהמחזור</Button> : <Button size="sm" onClick={() => back.mutate(p.id)}>החזרה</Button>) },
  ];
  return (
    <div className="space-y-3">
      <p className="text-sm text-slate-600">סך המלגות {c.status === 'FINISHED' ? '' : 'עד כה '}במחזור: <b>{fmtMoney(c.totalScholarships)}</b>. המלגה מחושבת מהמפגשים שהתקיימו בלבד.</p>
      <Card><DataTable caption="משתתפים" columns={columns} rows={c.participants} rowKey={(p) => p.id} empty={<EmptyState title="עוד אין משתתפים" text="מי שמתקבל בטאב מועמדים מופיע כאן." />} /></Card>
    </div>
  );
}

export function MutualCyclePage() {
  const nav = useNavigate();
  const id = Number(useParams().id);
  const canEdit = useCan('workshops');
  const [tab, setTab] = useState('details');
  const q = useQuery({ queryKey: ['mutual-cycle', id], queryFn: () => api.get<Cycle>(`/mutual/cycles/${id}`) });
  const publish = useAction((on: boolean) => api.put(`/mutual/cycles/${id}`, { sitePublished: on }), { success: 'נשמר', onSuccess: () => q.refetch() });
  if (q.isLoading) return <Spinner />;
  if (q.error || !q.data) return <ErrorBlock error={q.error} onRetry={() => q.refetch()} />;
  const c = q.data;
  const waiting = c.candidates.filter((x) => x.status === 'NEW').length;
  return (
    <>
      <PageHeader
        title={`${c.name} ${c.year}`} breadcrumbs={[{ label: 'אלו לאלו', to: '/mutual' }, { label: `${c.name} ${c.year}` }]}
        subtitle={<span className="flex flex-wrap items-center gap-x-3"><Badge tone={statusLabel[c.status].tone}>{statusLabel[c.status].text}</Badge><span>מלגה {fmtMoney(c.scholarshipAmount)}, ניכוי {fmtMoney(c.deductionPerAbsence)} להיעדרות</span><span>{c.activeParticipants} מתוך {c.capacity} משתתפים</span>{c.registrationOpen && <Badge tone="green">ההרשמה פתוחה</Badge>}<Badge tone={c.sitePublished ? 'green' : 'gray'}>{c.sitePublished ? 'מפורסם באתר' : 'לא מפורסם באתר'}</Badge></span>}
        actions={<>{canEdit && c.status !== 'FINISHED' && (c.sitePublished ? <Button loading={publish.isPending} onClick={() => publish.mutate(false)}>הסר מהאתר</Button> : <Button variant="primary" loading={publish.isPending} onClick={() => publish.mutate(true)}>פרסם באתר</Button>)}<RemoveButton kind="mutual" id={c.id} name={`${c.name} ${c.year}`} onDone={() => nav('/mutual')} /></>}
      />
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList tabs={[{ value: 'details', label: 'פרטי התכנית' }, { value: 'content', label: 'תוכן לאתר' }, { value: 'questions', label: 'שאלות מועמדות' }, { value: 'candidates', label: waiting ? `מועמדים (${waiting} ממתינים)` : 'מועמדים' }, { value: 'participants', label: 'משתתפים' }, { value: 'sessions', label: 'מפגשים ונוכחות' }, { value: 'finance', label: 'כספים' }]} />
        <TabsContent value="participants"><ParticipantsTab c={c} canEdit={canEdit} /></TabsContent>
        <TabsContent value="candidates"><CandidatesTab c={c} canEdit={canEdit} /></TabsContent>
        <TabsContent value="sessions"><SessionsTab c={c} canEdit={canEdit} /></TabsContent>
        <TabsContent value="finance"><Card className="p-4"><EmptyState title="כספים" text="שיוך הוצאות למחזור אלו לאלו יתווסף עם אזור הכספים. המחזור כבר מוכן לשיוך." /></Card></TabsContent>
        <TabsContent value="content"><MutualContentTab key={c.id + (c.content.shortDescription ?? '')} c={c} canEdit={canEdit} /></TabsContent>
        <TabsContent value="questions"><QuestionsTab key={c.id} cycleId={c.id} canEdit={canEdit} base="/mutual/cycles" itemBase="/mutual/questions" title="שאלות בטופס הגשת המועמדות" /></TabsContent>
        <TabsContent value="details"><DetailsTab key={`${c.id}-${c.status}-${c.capacity}`} c={c} canEdit={canEdit} /></TabsContent>
      </Tabs>
    </>
  );
}
