import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import MemberPicker, { PickedMember } from '../../components/MemberPicker';
import { useAction } from '../../components/toast';
import { Badge, Button, Card, Checkbox, Column, DataTable, Dialog, EmptyState, ErrorBlock, Field, InlineAlert, Input, PageHeader, Select, Spinner, Tabs, TabsContent, TabsList, Textarea, MemberCardLink } from '../../components/ui';
import { api } from '../../lib/api';
import { useCan } from '../../lib/auth';
import { weekdayMismatch, fmtDate, fmtMoney, todayStr } from '../../lib/format';
import ContentTab from './ContentTab';
import { ReminderNotice } from './Reminders';
import QuestionsTab from './QuestionsTab';
import SessionPlanner from './SessionPlanner';
import {
  Candidate, CycleDetail, CycleStatus, Participant, Participation, ProgramMain, Session, Task,
  candidateStatusLabel, cycleStatusLabel, fmtMonth, monthStateLabel, participationLabel, participationShort, sessionKindLabel, weekdayLabel,
} from './types';
import { LecturersEditor } from './util';
import { ExpenseEditor } from '../finance/ExpenseDialogs';
import { FinanceMeta } from '../finance/financeShared';

type Props = { c: CycleDetail; canEdit: boolean };

const Info = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div><dt className="text-xs text-slate-500">{label}</dt><dd className="mt-0.5 text-sm text-slate-900">{children}</dd></div>
);

/* ---------- הוצאות ---------- */

const kindLabel: Record<string, string> = { COHESION: 'יום גיבוש', REFRESHMENTS: 'כיבוד', MISC: 'שונות' };

function CostsTab({ c }: { c: CycleDetail }) {
  const qc = useQueryClient();
  const canFinance = useCan('finance');
  const [adding, setAdding] = useState(false);
  const meta = useQuery({ queryKey: ['finance-meta'], queryFn: () => api.get<FinanceMeta>('/finance/meta'), enabled: canFinance });
  const days = c.sessions.filter((s) => s.kind === 'BONDING');
  const cols: Column<CycleDetail['expenses'][number]>[] = [
    { key: 'k', header: 'סוג', cell: (e) => kindLabel[e.cycleKind ?? ''] ?? '' },
    { key: 'd', header: 'יום גיבוש', cell: (e) => { const d = days.find((x) => x.id === e.cycleSessionId); return d ? d.name ?? fmtDate(d.date) : '—'; } },
    { key: 'p', header: 'למי', cell: (e) => e.payeeName },
    { key: 'x', header: 'פירוט', cell: (e) => e.description ?? '—' },
    { key: 'a', header: 'סכום', cell: (e) => (e.amount === null ? 'טרם נקבע' : fmtMoney(e.amount)) },
    { key: 's', header: 'מצב', cell: (e) => e.statusLabel },
  ];
  return (
    <div className="space-y-4">
      <Card className="p-4">
        <dl className="grid gap-4 sm:grid-cols-3 lg:grid-cols-6">
          <Info label="מפגשי לימוד">{fmtMoney(c.costs.sessions)}</Info>
          <Info label="מלגות">{fmtMoney(c.costs.scholarships)}</Info>
          <Info label="ימי גיבוש">{fmtMoney(c.costs.cohesion)}</Info>
          <Info label="כיבוד">{fmtMoney(c.costs.refreshments)}</Info>
          <Info label="שונות">{fmtMoney(c.costs.misc)}</Info>
          <Info label="סה״כ עד עכשיו"><strong>{fmtMoney(c.costs.total)}</strong></Info>
        </dl>
        <p className="mt-3 text-sm text-slate-500">מפגשי הלימוד והמלגות מחושבים לבד. ימי גיבוש, כיבוד ושונות מוזנים באזור הכספים ומשויכים למחזור.</p>
      </Card>
      {days.length > 0 && (
        <Card className="p-4">
          <h3 className="mb-2 text-sm font-semibold text-slate-900">ימי גיבוש</h3>
          <ul className="space-y-1 text-sm">{days.map((d) => <li key={d.id}>{d.name ?? 'יום גיבוש'}, {fmtDate(d.date)}: {fmtMoney(d.expensesTotal ?? 0)}</li>)}</ul>
        </Card>
      )}
      {canFinance && (
        <Card className="p-4">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900">הוצאות שנרשמו למחזור</h3>
            <Button variant="primary" disabled={!meta.data} onClick={() => setAdding(true)}>הוספת הוצאה למחזור</Button>
          </div>
          <DataTable caption="הוצאות המחזור" columns={cols} rows={c.expenses} rowKey={(e) => e.id} empty={<EmptyState title="עוד לא נרשמו הוצאות" text="ימי גיבוש, כיבוד וציוד נרשמים כאן באמצעות הוספת הוצאה." />} />
        </Card>
      )}
      {adding && meta.data && <ExpenseEditor meta={meta.data} current={null} presetCycleId={c.id} onClose={() => { setAdding(false); qc.invalidateQueries({ queryKey: ['cycle', c.id] }); qc.invalidateQueries(); }} />}
    </div>
  );
}

/* ---------- פרטים בסיסיים ---------- */

function DetailsTab({ c, canEdit }: Props) {
  const [v, setV] = useState({
    name: c.name, year: String(c.year), weekday: c.weekday === null ? '' : String(c.weekday), startDate: c.startDate ?? '', nationalInsurance: c.nationalInsurance,
    marketingUrl: c.marketingUrl ?? '', bonusMinPercent: c.bonusMinPercent ? String(c.bonusMinPercent) : '', bonusAmount: c.bonusAmount ? String(c.bonusAmount) : '',
  });
  const save = useAction(
    () => api.put(`/scholarships/cycles/${c.id}`, {
      name: v.name, year: Number(v.year), weekday: v.weekday === '' ? null : Number(v.weekday), startDate: v.startDate || null, nationalInsurance: v.nationalInsurance,
      marketingUrl: v.marketingUrl, bonusMinPercent: v.bonusMinPercent ? Number(v.bonusMinPercent) : null, bonusAmount: v.bonusAmount ? Number(v.bonusAmount) : null,
    }),
    { success: 'הפרטים נשמרו' },
  );
  const registration = useAction((body: { registrationOpen?: boolean; sitePublished?: boolean }) => api.put(`/scholarships/cycles/${c.id}`, body), { success: 'נשמר' });
  const [missing, setMissing] = useState<string[]>([]);
  // לפרסום באתר נדרשים הפרטים הבסיסיים. "תוכן לאתר" עוד לא נדרש, כי הלשונית ריקה
  const publish = () => {
    const m = [!c.name.trim() && 'שם', !c.year && 'שנה', c.weekday === null && 'יום בשבוע', !c.startDate && 'תאריך התחלה', !c.content.shortDescription && 'תיאור קצר (תוכן לאתר)', !c.content.richDescription && 'תיאור מעוצב (תוכן לאתר)'].filter(Boolean) as string[];
    setMissing(m);
    if (!m.length) registration.mutate({ sitePublished: true });
  };
  const counts = c.participantCounts;
  const main = useQuery({ queryKey: ['scholarships'], queryFn: () => api.get<ProgramMain>('/scholarships') });
  return (
    <div className="space-y-4">
      {canEdit && c.registrationOpen && c.status !== 'FINISHED' && <ReminderNotice requests={main.data?.reminderRequests ?? []} cycle={c} />}
      <Card className="p-4">
        <dl className="grid gap-4 sm:grid-cols-5">
          <Info label="מפגשי לימוד שהתקיימו">{c.studySessionsHeld}</Info>
          <Info label="משתתפי שנה מלאה">{counts.full}</Info>
          <Info label="משתתפי חצי (חורף / קיץ)">{counts.winter} / {counts.summer}</Info>
          <Info label="פרסום באתר">{c.sitePublished ? 'מפורסם באתר' : 'טיוטה, לא מפורסם'} {canEdit && (c.sitePublished
            ? <button type="button" className="ms-2 text-teal-700 hover:underline" onClick={() => registration.mutate({ sitePublished: false })}>הסר פרסום</button>
            : <button type="button" className="ms-2 text-teal-700 hover:underline" onClick={publish}>פרסם באתר</button>)}</Info>
          {c.sitePublished && <Info label="הרשמה">{c.registrationOpen ? 'פתוחה' : 'סגורה'} {canEdit && c.status !== 'FINISHED' && (c.registrationOpen
            ? <button type="button" className="ms-2 text-teal-700 hover:underline" onClick={() => registration.mutate({ registrationOpen: false })}>סגור הרשמה</button>
            : <button type="button" className="ms-2 text-teal-700 hover:underline" onClick={() => registration.mutate({ registrationOpen: true })}>פתח הרשמה</button>)}</Info>}
        </dl>
        {missing.length > 0 && <div className="mt-3"><InlineAlert>כדי לפרסם באתר צריך למלא ולשמור את הפרטים הבאים: {missing.join(', ')}.</InlineAlert></div>}
      </Card>
      <Card className="p-4">
        <fieldset disabled={!canEdit} className="grid gap-3 sm:grid-cols-2">
          <Field label="שם המחזור" required><Input value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} /></Field>
          <Field label="שנה" required><Input type="number" value={v.year} onChange={(e) => setV({ ...v, year: e.target.value })} /></Field>
          <Field label="יום בשבוע"><Select value={v.weekday} onChange={(e) => setV({ ...v, weekday: e.target.value })}><option value="">טרם נקבע</option>{weekdayLabel.map((d, i) => <option key={d} value={i}>{d}</option>)}</Select></Field>
          <Field label="תאריך התחלה" error={weekdayMismatch(v.weekday, v.startDate) || undefined}><Input type="date" value={v.startDate} onChange={(e) => setV({ ...v, startDate: e.target.value })} /></Field>
          <Field label="תאריך סיום" hint="מתמלא כשהמחזור מסומן כהסתיים"><Input readOnly disabled value={c.endDate ? fmtDate(c.endDate) : ''} placeholder="—" /></Field>
          <Field label="לינק לדף השיווק באתר"><Input ltr value={v.marketingUrl} onChange={(e) => setV({ ...v, marketingUrl: e.target.value })} /></Field>
          <div className="flex items-end"><Checkbox label="המחזור משויך לביטוח לאומי" checked={v.nationalInsurance} onChange={(x) => setV({ ...v, nationalInsurance: x })} /></div>
          <div className="space-y-2 sm:col-span-2">
            <h3 className="text-sm font-semibold text-slate-900">בונוס מיוחד</h3>
            <div className="grid gap-3 sm:grid-cols-2">
          <Field label="אחוז השתתפות מינימלי" hint="לא חובה. מחושב כשהמחזור מסומן כהסתיים."><Input type="number" min={1} max={100} value={v.bonusMinPercent} onChange={(e) => setV({ ...v, bonusMinPercent: e.target.value })} /></Field>
          <Field label="סכום בש״ח"><Input type="number" min={0} value={v.bonusAmount} onChange={(e) => setV({ ...v, bonusAmount: e.target.value })} /></Field>
            </div>
          </div>
        </fieldset>
        {canEdit && <Button variant="primary" className="mt-3" disabled={!!weekdayMismatch(v.weekday, v.startDate)} loading={save.isPending} onClick={() => save.mutate(undefined)}>שמירה</Button>}
      </Card>
    </div>
  );
}

/* ---------- מועמדים ---------- */

function CandidatesTab({ c, canEdit }: Props) {
  const [filter, setFilter] = useState('');
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState<Candidate | null>(null);
  const rows = c.candidates.filter((x) => !filter || x.status === filter);
  const columns: Column<Candidate>[] = [
    { key: 'n', header: 'שם', cell: (x) => <span className="font-medium">{x.fullName}</span> },
    { key: 'd', header: 'תאריך הגשה', cell: (x) => fmtDate(x.submittedAt) },
    { key: 's', header: 'סטטוס', cell: (x) => <Badge tone={candidateStatusLabel[x.status].tone}>{candidateStatusLabel[x.status].text}</Badge> },
    { key: 'i', header: 'ראיון', cell: (x) => (x.interviewDate ? fmtDate(x.interviewDate) : '—') },
    // לפי האפיון: אם לא טופלה מועמדות תוך 3 ימים צריך להתריע
    { key: 'w', header: '', cell: (x) => (x.status === 'NEW' && Date.now() - new Date(x.submittedAt).getTime() > 3 * 86_400_000 ? <Badge tone="red">ממתין מעל 3 ימים</Badge> : null) },
    { key: 'o', header: 'פעולה', cell: (x) => <Button size="sm" onClick={() => setOpen(x)}>פתיחה</Button> },
  ];
  return (
    <Card>
      {c.status !== 'UPCOMING' && c.pendingCandidates > 0 && <div className="border-b border-slate-200 p-3"><InlineAlert>כדי שטאב מועמדים ייעלם מהתצוגה יש להסדיר את הסטטוס של המועמדים שטרם טופלו.</InlineAlert></div>}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 p-3">
        <Select aria-label="סינון לפי סטטוס" className="w-44" value={filter} onChange={(e) => setFilter(e.target.value)}>
          <option value="">כל הסטטוסים</option>
          {Object.entries(candidateStatusLabel).map(([k, l]) => <option key={k} value={k}>{l.text}</option>)}
        </Select>
        {canEdit && <Button variant="primary" onClick={() => setAdding(true)}>הוספת מועמד</Button>}
      </div>
      <DataTable caption="מועמדים" columns={columns} rows={rows} rowKey={(x) => x.id} empty={<EmptyState title="אין מועמדים" />} />
      {adding && <AddCandidate cycleId={c.id} onClose={() => setAdding(false)} />}
      {open && <CandidateDialog candidate={open} canEdit={canEdit} onClose={() => setOpen(null)} />}
    </Card>
  );
}

function AddCandidate({ cycleId, onClose }: { cycleId: number; onClose: () => void }) {
  const [member, setMember] = useState<PickedMember | null>(null);
  const save = useAction(() => api.post(`/scholarships/cycles/${cycleId}/candidates`, { memberId: member!.id }), { success: 'המועמדות נרשמה ונשלח אישור קבלה', onSuccess: onClose });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} wide title="הוספת מועמד" footer={<><Button onClick={onClose}>ביטול</Button><Button variant="primary" disabled={!member} loading={save.isPending} onClick={() => save.mutate(undefined)}>שמירה</Button></>}>
      <div className="space-y-3">
        <MemberPicker value={member} onChange={setMember} selectable />
      </div>
    </Dialog>
  );
}

function CandidateDialog({ candidate: x, canEdit, onClose }: { candidate: Candidate; canEdit: boolean; onClose: () => void }) {
  const decided = x.status === 'ACCEPTED' || x.status === 'REJECTED';
  const [interviewDate, setDate] = useState(x.interviewDate ?? '');
  const [interviewer, setInterviewer] = useState(x.interviewer ?? '');
  const [note, setNote] = useState(x.interviewNote ?? '');
  const [participation, setParticipation] = useState<Participation>('FULL');
  const [reason, setReason] = useState('');
  const [step, setStep] = useState<'accept' | 'reject' | 'wait' | 'form' | null>(x.status === 'INTERVIEW' ? 'wait' : null);
  const interviewFilled = !!(interviewDate && interviewer.trim() && note.trim());
  const main = useQuery({ queryKey: ['scholarships'], queryFn: () => api.get<ProgramMain>('/scholarships') });
  const needInterview = useAction(() => api.put(`/scholarships/candidates/${x.id}`, { status: 'INTERVIEW' }), { success: 'סומן שנדרש ראיון', onSuccess: () => setStep('wait') });
  const saveInterview = useAction(async (next: 'accept' | 'reject') => { await api.put(`/scholarships/candidates/${x.id}`, { status: 'INTERVIEW', interviewDate, interviewer, interviewNote: note }); return next; }, { success: 'פרטי הראיון נשמרו', onSuccess: (next) => setStep(next) });
  const accept = useAction(() => api.post(`/scholarships/candidates/${x.id}/accept`, { participation }), { success: 'המועמד התקבל ונשלחה לו הודעה', onSuccess: onClose });
  const reject = useAction(() => api.post(`/scholarships/candidates/${x.id}/reject`, { reason }), { success: 'המועמדות נדחתה ונשלחה הודעה', onSuccess: onClose });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} wide title={x.fullName} footer={<Button onClick={onClose}>סגירה</Button>}>
      <div className="space-y-4">
        <p className="text-sm text-slate-600"><Link className="text-teal-700 hover:underline" to={`/members/${x.memberId}`}>לכרטיס החבר</Link> · הוגש ב-{fmtDate(x.submittedAt)}</p>
        <div className="rounded-md bg-slate-50 p-3 text-sm whitespace-pre-wrap">{x.answers ?? <span className="text-slate-500">תשובות המועמד מהטופס באתר יוצגו כאן.</span>}</div>
        {decided ? (
          <InlineAlert tone={x.status === 'ACCEPTED' ? 'green' : 'amber'}>
            {candidateStatusLabel[x.status].text}{x.rejectionReason ? `: ${x.rejectionReason}` : ''}{x.decidedByName ? ` (${x.decidedByName})` : ''}
            {(x.interviewDate || x.interviewer) ? <span className="mt-1 block">ראיון{x.interviewDate ? ` ב-${fmtDate(x.interviewDate)}` : ''}{x.interviewer ? `, מראיין: ${x.interviewer}` : ''}</span> : <span className="mt-1 block">לא התקיים ראיון</span>}
            {x.interviewNote && <span className="mt-1 block">הערת המראיין: {x.interviewNote}</span>}
          </InlineAlert>
        ) : canEdit && (
          <>
            <div className="flex flex-wrap gap-2" role="group" aria-label="החלטה על המועמד">
              <Button variant={step === 'accept' ? 'primary' : 'secondary'} onClick={() => setStep('accept')}>קבל</Button>
              <Button variant={step === 'reject' ? 'primary' : 'secondary'} onClick={() => setStep('reject')}>דחה</Button>
              <Button variant={step === 'wait' || step === 'form' ? 'primary' : 'secondary'} loading={needInterview.isPending} onClick={() => needInterview.mutate(undefined)}>נדרש ראיון</Button>
            </div>
            {step === 'accept' && (
              <div className="flex flex-wrap items-end gap-2">
                <Field label="סוג השתתפות"><Select value={participation} onChange={(e) => setParticipation(e.target.value as Participation)}>{Object.entries(participationLabel).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
                <Button variant="primary" loading={accept.isPending} onClick={() => accept.mutate(undefined)}>אשר קבלה</Button>
              </div>
            )}
            {step === 'reject' && (
              <div className="flex flex-wrap items-end gap-2">
                <Field label="סיבת דחייה"><Select value={reason} onChange={(e) => setReason(e.target.value)}><option value="">בחירה</option>{main.data?.rejectionReasons.map((r) => <option key={r} value={r}>{r}</option>)}</Select></Field>
                <Button variant="primary" disabled={!reason} loading={reject.isPending} onClick={() => reject.mutate(undefined)}>אשר דחייה</Button>
              </div>
            )}
            {step === 'wait' && (
              <div className="space-y-2">
                <p className="text-sm text-slate-700">נא לחזור לכאן לאחר הראיון ולעדכן את התוצאות.</p>
                <Button onClick={() => setStep('form')}>עדכן תוצאות ראיון</Button>
              </div>
            )}
            {step === 'form' && (
              <fieldset className="space-y-2 rounded-md border border-slate-200 p-3">
                <legend className="px-1 text-sm font-medium">תוצאות הראיון</legend>
                <div className="grid gap-2 sm:grid-cols-2">
                  <Field label="תאריך ראיון"><Input type="date" value={interviewDate} onChange={(e) => setDate(e.target.value)} /></Field>
                  <Field label="המראיין"><Input value={interviewer} onChange={(e) => setInterviewer(e.target.value)} /></Field>
                </div>
                <Field label="הערה בסוף הראיון"><Textarea value={note} onChange={(e) => setNote(e.target.value)} /></Field>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-medium">החלטה:</span>
                  <Button variant="primary" disabled={!interviewFilled} loading={saveInterview.isPending} onClick={() => saveInterview.mutate('accept')}>קבל</Button>
                  <Button disabled={!interviewFilled} loading={saveInterview.isPending} onClick={() => saveInterview.mutate('reject')}>דחה</Button>
                  {!interviewFilled && <span className="text-xs text-slate-500">כדי להחליט יש למלא את כל שדות הראיון.</span>}
                </div>
              </fieldset>
            )}
          </>
        )}
      </div>
    </Dialog>
  );
}

/* ---------- משתתפים וזכאות ---------- */

function ParticipantsTab({ c, canEdit }: Props) {
  const [openId, setOpenId] = useState<number | null>(null);
  const open = c.participants.find((p) => p.id === openId);
  const [showIntake, setShowIntake] = useState(false);
  const intake = open ? c.candidates.find((x) => x.memberId === open.memberId) : undefined;
  const rejected = c.candidates.filter((x) => x.status === 'REJECTED');
  const [openRejected, setOpenRejected] = useState<Candidate | null>(null);
  const update = useAction((v: { id: number; status: 'ACTIVE' | 'LEFT' }) => api.put(`/scholarships/participants/${v.id}`, { status: v.status }), { success: 'נשמר' });
  const columns: Column<Participant>[] = [
    { key: 'n', header: 'שם', cell: (p) => <span className="font-medium">{p.fullName}</span> },
    { key: 't', header: 'סוג השתתפות', cell: (p) => participationShort[p.participation] },
    { key: 'a', header: 'נוכחות', cell: (p) => (<>{`${p.eligibility.attended} מתוך ${p.eligibility.held} (${p.eligibility.percent}%)`}{p.missedInRow >= 3 && <span className="mr-2"><Badge tone="red">לא הגיע ל-{p.missedInRow} מפגשים ברצף</Badge></span>}</>) },
    { key: 'm', header: 'זכאות עד עכשיו', cell: (p) => fmtMoney(p.eligibility.total) },
    { key: 's', header: 'סטטוס', cell: (p) => (p.status === 'ACTIVE' ? <Badge tone="green">משתתף כעת</Badge> : <Badge>יצא מהמחזור{p.leftAt ? ` ב-${fmtDate(p.leftAt)}` : ''}</Badge>) },
    { key: 'o', header: 'פעולה', cell: (p) => <span className="flex items-center gap-3"><Button size="sm" onClick={() => setOpenId(p.id)}>פרטים</Button><MemberCardLink id={p.memberId} /></span> },
  ];
  return (
    <Card>
      <DataTable caption="משתתפים" columns={columns} rows={c.participants} rowKey={(p) => p.id} empty={<EmptyState title="אין עדיין משתתפים" text="משתתפים מתווספים כשמקבלים מועמדים." />} />
      {rejected.length > 0 && (
        <div className="border-t border-slate-200">
          <h3 className="p-3 text-sm font-semibold text-slate-900">מועמדים שנדחו</h3>
          <DataTable
            caption="מועמדים שנדחו" rowKey={(x) => x.id} rows={rejected}
            columns={[
              { key: 'n', header: 'שם', cell: (x: Candidate) => <span className="font-medium">{x.fullName}</span> },
              { key: 'r', header: 'סיבת הדחייה', cell: (x: Candidate) => x.rejectionReason ?? '—' },
              { key: 'b', header: 'נדחה על ידי', cell: (x: Candidate) => x.decidedByName ?? '—' },
              { key: 'o', header: 'כרטיס מועמדות', cell: (x: Candidate) => <span className="flex items-center gap-3"><Button size="sm" onClick={() => setOpenRejected(x)}>פתיחה</Button><MemberCardLink id={x.memberId} /></span> },
            ]}
          />
          {openRejected && <CandidateDialog candidate={openRejected} canEdit={false} onClose={() => setOpenRejected(null)} />}
        </div>
      )}
      {showIntake && intake && <CandidateDialog candidate={intake} canEdit={false} onClose={() => setShowIntake(false)} />}
      {open && (
        <Dialog
          open onOpenChange={(o) => { if (!o) { setOpenId(null); setShowIntake(false); } }} wide title={open.fullName} description={participationLabel[open.participation]}
          footer={<>
            {canEdit && <Button loading={update.isPending} onClick={() => update.mutate({ id: open.id, status: open.status === 'ACTIVE' ? 'LEFT' : 'ACTIVE' })}>{open.status === 'ACTIVE' ? 'הוצאה מהמחזור' : 'החזרה למחזור'}</Button>}
            <Button onClick={() => setOpenId(null)}>סגירה</Button>
          </>}
        >
          <div className="space-y-3 text-sm">
            <p>סטטוס: {open.status === 'ACTIVE' ? 'משתתף כעת' : `יצא מהמחזור${open.leftAt ? ` ב-${fmtDate(open.leftAt)}` : ''}`}</p>
            <p>השתתף ב-{open.eligibility.attended} מפגשים מתוך {open.eligibility.held}, סה״כ {open.eligibility.percent}%.</p>
            <table className="w-full text-right">
              <caption className="sr-only">זכאות לפי חודש</caption>
              <thead><tr className="border-b border-slate-200 text-xs text-slate-500"><th className="py-1">חודש</th><th>התקיימו</th><th>השתתף</th><th>זכאות</th></tr></thead>
              <tbody>
                {open.eligibility.months.map((m) => (
                  <tr key={m.month} className="border-b border-slate-100"><td className="py-1">{fmtMonth(m.month)}</td><td>{m.held}</td><td>{m.attended}</td><td>{m.amount === null ? <span className="text-slate-500">{monthStateLabel[m.state]}</span> : fmtMoney(m.amount)}</td></tr>
                ))}
              </tbody>
            </table>
            <div>
              <h4 className="font-semibold">משימות</h4>
              {c.tasks.length === 0 ? <p className="text-slate-500">עוד לא הוגדרו משימות.</p> : (
                <ul className="mt-1 space-y-0.5">
                  {c.tasks.map((t) => <li key={t.id}>{t.name}: {t.submittedIds.includes(open.id) ? 'הוגשה' : 'לא הוגשה'}{t.bonusAmount ? ` (בונוס ${fmtMoney(t.bonusAmount)})` : ''}</li>)}
                </ul>
              )}
            </div>
            <p>בונוס סוף תכנית: {c.bonusAmount && c.bonusMinPercent ? `${fmtMoney(c.bonusAmount)} ל-${c.bonusMinPercent}% השתתפות. ${open.eligibility.specialBonus > 0 ? `הוענק: ${fmtMoney(open.eligibility.specialBonus)}` : 'יחושב כשהמחזור יסומן כהסתיים.'}` : 'לא הוגדר במחזור.'}</p>
            <p className="text-slate-500">משוב אמצע ומשוב סוף: יוצגו כאן כשיווצרו.</p>
            <p className="text-base font-semibold">סך המלגה עד עכשיו: {fmtMoney(open.eligibility.total)}</p>
            <p>{intake ? <button type="button" className="text-teal-700 hover:underline" onClick={() => setShowIntake(true)}>הצג פרטי קבלה לתכנית</button> : <span className="text-slate-500">אין כרטיס מועמדות למשתתף זה (נוסף ישירות).</span>}</p>
          </div>
        </Dialog>
      )}
    </Card>
  );
}

/* ---------- מפגשים ונוכחות ---------- */

/** מפגש עתידי שעוד לא סומן: מוצג באפור, בלי כפתור נוכחות */
const notYet = (s: Session) => s.held === null && s.date > todayStr();

function SessionsTab({ c, canEdit, focusId, onFocused }: Props & { focusId?: number | null; onFocused?: () => void }) {
  const [marking, setMarking] = useState<Session | null>(null);
  const [editing, setEditing] = useState<Session | null>(null);
  // מעבר מלשונית המרצים אל כרטיס מפגש מסוים
  useEffect(() => {
    if (focusId == null) return;
    const s = c.sessions.find((x) => x.id === focusId);
    if (s) (canEdit ? setEditing : setMarking)(s);
    onFocused?.();
  }, [focusId]); // eslint-disable-line react-hooks/exhaustive-deps
  const [planning, setPlanning] = useState(false);
  const started = c.status !== 'UPCOMING';
  const remove = useAction((id: number) => api.del(`/scholarships/sessions/${id}`), { success: 'המפגש נמחק' });
  const columns: Column<Session>[] = [
    { key: 'd', header: 'תאריך', cell: (s) => <span className={notYet(s) ? 'text-slate-400' : undefined}>{fmtDate(s.date)}{s.startTime ? ` ${s.startTime}${s.endTime ? `-${s.endTime}` : ''}` : ''}</span> },
    { key: 'k', header: 'סוג', cell: (s) => <span className={notYet(s) ? 'text-slate-400' : undefined}>{s.kind === 'BONDING' ? `${sessionKindLabel.BONDING}${s.name ? `: ${s.name}` : ''}` : sessionKindLabel.STUDY}</span> },
    { key: 't', header: 'נושא', cell: (s) => <span className={notYet(s) ? 'text-slate-400' : undefined}>{s.topic ?? '—'}</span> },
    { key: 'l', header: 'מרצה', cell: (s) => <span className={notYet(s) ? 'text-slate-400' : undefined}>{s.lecturerName ?? '—'}</span> },
    { key: 'h', header: 'נוכחות', cell: (s) => (notYet(s) ? <span className="text-slate-400">טרם התקיים</span> : s.held === null ? <Badge tone="amber">טרם סומנה</Badge> : s.held ? <Badge tone="green">{s.presentIds.length} נכחו</Badge> : <Badge>לא התקיים</Badge>) },
    ...(canEdit ? [{ key: 'o', header: 'פעולה', cell: (s: Session) => (
      <div className="flex gap-1">
        {!notYet(s) && <Button size="sm" onClick={() => setMarking(s)}>נוכחות</Button>}
        <Button size="sm" onClick={() => setEditing(s)}>עריכה</Button>
        {s.held === null && !s.paid && <Button size="sm" onClick={() => remove.mutate(s.id)}>מחיקה</Button>}
      </div>
    ) }] : []),
  ];
  return (
    <div className="space-y-3">
      <InlineAlert tone="blue">הנוכחות מסומנת ידנית. החיבור לשעון טביעת האצבע עוד לא קיים. לפי האפיון, איחור של 10 דקות ומעלה נחשב חיסור.</InlineAlert>
      <Card>
        {(c.weekday === null || !c.startDate) && <div className="border-b border-slate-200 p-3"><InlineAlert>רשימת המפגשים נוצרת אוטומטית כשמגדירים בפרטים הבסיסיים יום בשבוע ותאריך התחלה.</InlineAlert></div>}
        {canEdit && !started && <div className="border-b border-slate-200 p-3"><Button onClick={() => setPlanning(!planning)}>{planning ? 'סגירה' : 'הוספת מפגש'}</Button></div>}
        {planning && !started && <div className="border-b border-slate-200 p-3"><SessionPlanner cycleId={c.id} lecturers={c.lecturers} onSaved={() => setPlanning(false)} /></div>}
        <DataTable caption="מפגשים וימי גיבוש" columns={columns} rows={c.sessions} rowKey={(s) => s.id} empty={<EmptyState title="עוד לא הוגדרו מפגשים" />} />
        {/* אחרי שהמחזור התחיל, עריכת התכנית נשארת אפשרית אבל קטנה ובתחתית, כדי שלא ילחצו עליה בטעות */}
        {canEdit && started && (
          <div className="border-t border-slate-200 p-3">
            <button type="button" className="text-xs text-slate-500 underline hover:text-slate-700" aria-expanded={planning} onClick={() => (planning || window.confirm('המחזור כבר התחיל. להוסיף מפגש לתכנית?')) && setPlanning(!planning)}>{planning ? 'סגירת הוספת מפגש' : 'הוספת מפגש לתכנית שכבר התחילה'}</button>
            {planning && <div className="mt-3"><SessionPlanner cycleId={c.id} lecturers={c.lecturers} onSaved={() => setPlanning(false)} /></div>}
          </div>
        )}
      </Card>
      {marking && <AttendanceDialog session={marking} participants={c.participants} onClose={() => setMarking(null)} />}
      {editing && <SessionDialog session={editing} c={c} onClose={() => setEditing(null)} />}
    </div>
  );
}

function AttendanceDialog({ session, participants, onClose }: { session: Session; participants: Participant[]; onClose: () => void }) {
  const list = participants.filter((p) => p.status === 'ACTIVE' || session.presentIds.includes(p.id));
  const [present, setPresent] = useState(new Set(session.presentIds));
  const toggle = (id: number) => setPresent((s) => { const n = new Set(s); if (!n.delete(id)) n.add(id); return n; });
  const save = useAction((held: boolean) => api.put(`/scholarships/sessions/${session.id}/attendance`, { held, presentParticipantIds: [...present] }), { success: 'הנוכחות נשמרה', onSuccess: onClose });
  return (
    <Dialog
      open onOpenChange={(o) => !o && onClose()} title={`נוכחות: ${fmtDate(session.date)}`}
      footer={<><Button onClick={onClose}>ביטול</Button><Button loading={save.isPending} onClick={() => save.mutate(false)}>המפגש לא התקיים</Button><Button variant="primary" loading={save.isPending} onClick={() => save.mutate(true)}>שמירת נוכחות</Button></>}
    >
      {list.length === 0 ? <p className="text-sm text-slate-600">אין משתתפים במחזור.</p> : (
        <div className="space-y-2">
          <Button size="sm" onClick={() => setPresent(new Set(list.map((p) => p.id)))}>סימון כולם</Button>
          <ul className="space-y-1">{list.map((p) => <li key={p.id}><Checkbox label={`${p.fullName} (${participationShort[p.participation]})`} checked={present.has(p.id)} onChange={() => toggle(p.id)} /></li>)}</ul>
        </div>
      )}
    </Dialog>
  );
}

function SessionDialog({ session, c, onClose }: { session: Session; c: CycleDetail; onClose: () => void }) {
  const [v, setV] = useState({ date: session.date, startTime: session.startTime ?? '', endTime: session.endTime ?? '', topic: session.topic ?? '', name: session.name ?? '', vendorId: session.vendorId ? String(session.vendorId) : '', paid: session.paid });
  const save = useAction(
    () => api.put(`/scholarships/sessions/${session.id}`, { date: v.date, startTime: v.startTime || null, endTime: v.endTime || null, topic: v.topic, name: v.name, vendorId: v.vendorId ? Number(v.vendorId) : null, paid: v.paid }),
    { success: 'המפגש עודכן', onSuccess: onClose },
  );
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title="עריכת מפגש" footer={<><Button onClick={onClose}>ביטול</Button><Button variant="primary" loading={save.isPending} onClick={() => save.mutate(undefined)}>שמירה</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="תאריך" required><Input type="date" value={v.date} onChange={(e) => setV({ ...v, date: e.target.value })} /></Field>
        {session.kind === 'BONDING'
          ? <Field label="שם יום הגיבוש"><Input value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} /></Field>
          : <Field label="מרצה"><Select value={v.vendorId} onChange={(e) => setV({ ...v, vendorId: e.target.value })}><option value="">בלי מרצה</option>{c.lecturers.map((l) => <option key={l.vendorId} value={l.vendorId}>{l.name}</option>)}</Select></Field>}
        <Field label="שעת התחלה"><Input type="time" value={v.startTime} onChange={(e) => setV({ ...v, startTime: e.target.value })} /></Field>
        <Field label="שעת סיום"><Input type="time" value={v.endTime} onChange={(e) => setV({ ...v, endTime: e.target.value })} /></Field>
        <Field label="נושא"><Input value={v.topic} onChange={(e) => setV({ ...v, topic: e.target.value })} /></Field>
        {session.price !== null && <div className="flex items-end"><Checkbox label={`שולם למרצה (${fmtMoney(session.price)})`} checked={v.paid} onChange={(x) => setV({ ...v, paid: x })} /></div>}
      </div>
    </Dialog>
  );
}

/* ---------- משימות ---------- */

function TasksTab({ c, canEdit }: Props) {
  const [adding, setAdding] = useState(false);
  const [marking, setMarking] = useState<Task | null>(null);
  const columns: Column<Task>[] = [
    { key: 'n', header: 'שם המשימה', cell: (t) => <span className="font-medium">{t.name}</span> },
    { key: 'dd', header: 'תאריך הגדרה', cell: (t) => (t.definedDate ? fmtDate(t.definedDate) : '—') },
    { key: 'd', header: 'תיאור', cell: (t) => t.description ?? '—' },
    { key: 'g', header: 'פרטי / קבוצתי', cell: (t) => (t.isGroup ? 'קבוצתי' : 'פרטי') },
    { key: 'b', header: 'בונוס', cell: (t) => (t.bonusAmount ? fmtMoney(t.bonusAmount) : 'ללא') },
    { key: 's', header: 'הגישו', cell: (t) => `${t.submittedIds.length} מתוך ${c.participants.length}` },
    ...(canEdit ? [{ key: 'o', header: 'פעולה', cell: (t: Task) => <Button size="sm" onClick={() => setMarking(t)}>סימון הגשות</Button> }] : []),
  ];
  return (
    <Card>
      {canEdit && <div className="border-b border-slate-200 p-3"><Button onClick={() => setAdding(true)}>משימה חדשה</Button></div>}
      <DataTable caption="משימות ותוצרים" columns={columns} rows={c.tasks} rowKey={(t) => t.id} empty={<EmptyState title="אין משימות" />} />
      {adding && <TaskDialog cycleId={c.id} onClose={() => setAdding(false)} />}
      {marking && <SubmissionsDialog task={marking} participants={c.participants} onClose={() => setMarking(null)} />}
    </Card>
  );
}

function TaskDialog({ cycleId, onClose }: { cycleId: number; onClose: () => void }) {
  const [v, setV] = useState({ name: '', description: '', isGroup: false, bonusAmount: '' });
  const save = useAction(() => api.post(`/scholarships/cycles/${cycleId}/tasks`, { name: v.name, description: v.description, isGroup: v.isGroup, bonusAmount: v.bonusAmount ? Number(v.bonusAmount) : null }), { success: 'המשימה נוספה', onSuccess: onClose });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title="משימה חדשה" footer={<><Button onClick={onClose}>ביטול</Button><Button variant="primary" disabled={!v.name.trim()} loading={save.isPending} onClick={() => save.mutate(undefined)}>שמירה</Button></>}>
      <div className="space-y-3">
        <Field label="שם המשימה" required><Input value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} /></Field>
        <Field label="תיאור"><Textarea value={v.description} onChange={(e) => setV({ ...v, description: e.target.value })} /></Field>
        <Checkbox label="משימה קבוצתית" checked={v.isGroup} onChange={(x) => setV({ ...v, isGroup: x })} />
        <Field label="בונוס על הגשה (ש״ח)" hint="ריק = ההגשה לא מזכה בבונוס"><Input type="number" min={0} value={v.bonusAmount} onChange={(e) => setV({ ...v, bonusAmount: e.target.value })} /></Field>
      </div>
    </Dialog>
  );
}

function SubmissionsDialog({ task, participants, onClose }: { task: Task; participants: Participant[]; onClose: () => void }) {
  const [ids, setIds] = useState(new Set(task.submittedIds));
  const toggle = (id: number) => setIds((s) => { const n = new Set(s); if (!n.delete(id)) n.add(id); return n; });
  const save = useAction(() => api.put(`/scholarships/tasks/${task.id}/submissions`, { participantIds: [...ids] }), { success: 'נשמר', onSuccess: onClose });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={`מי הגיש: ${task.name}`} footer={<><Button onClick={onClose}>ביטול</Button><Button variant="primary" loading={save.isPending} onClick={() => save.mutate(undefined)}>שמירה</Button></>}>
      <ul className="space-y-1">{participants.map((p) => <li key={p.id}><Checkbox label={p.fullName} checked={ids.has(p.id)} onChange={() => toggle(p.id)} /></li>)}</ul>
    </Dialog>
  );
}

/* ---------- הדף ---------- */

export default function CyclePage() {
  const { id } = useParams();
  const canEdit = useCan('workshops');
  const [tab, setTab] = useState('details');
  const [focusId, setFocusId] = useState<number | null>(null);
  const q = useQuery({ queryKey: ['scholarship-cycle', Number(id)], queryFn: () => api.get<CycleDetail>(`/scholarships/cycles/${id}`) });
  const setStatus = useAction((status: CycleStatus) => api.put(`/scholarships/cycles/${id}`, { status }), { success: 'הסטטוס עודכן' });
  if (q.isLoading) return <Spinner />;
  if (q.error || !q.data) return <ErrorBlock error={q.error} onRetry={() => q.refetch()} />;
  const c = q.data;
  // בזמן רישום מוצגים רק הטאבים של התקופה. כל היתר נפתחים כשהמחזור מתקיים
  const running = c.status !== 'UPCOMING';
  // כשהמחזור מתקיים לשונית המועמדים נעלמת, אלא אם עוד יש מי שממתין להחלטה
  const showCandidates = !running || c.pendingCandidates > 0;
  const tabs = [
    { value: 'details', label: 'פרטים בסיסיים' },
    { value: 'content', label: 'תוכן לאתר' },
    { value: 'questions', label: 'שאלות מועמדות' },
    { value: 'lecturers', label: 'מרצים' },
    ...(showCandidates ? [{ value: 'candidates', label: c.pendingCandidates ? `מועמדים (${c.pendingCandidates} ממתינים)` : 'מועמדים' }] : []),
    { value: 'participants', label: 'משתתפים' },
    { value: 'sessions', label: running ? 'מפגשים וימי גיבוש' : 'מפגשים' },
    ...(running ? [{ value: 'tasks', label: 'משימות' }, { value: 'costs', label: 'הוצאות' }, { value: 'feedback', label: 'משובים', future: true }] : []),
  ];
  return (
    <>
      <PageHeader
        title={<span className="inline-flex flex-wrap items-center gap-2">{c.name} {c.year} <Badge tone={cycleStatusLabel[c.status].tone}>{cycleStatusLabel[c.status].text}</Badge></span>}
        breadcrumbs={[{ label: 'תכנית מלגות', to: '/scholarships' }, { label: `${c.name} ${c.year}` }]}
        actions={canEdit && (
          <>
            {c.status === 'UPCOMING' && <Button onClick={() => setStatus.mutate('RUNNING')}>סימון כ"מתקיים כעת"</Button>}
            {c.status === 'RUNNING' && <Button onClick={() => window.confirm('לסמן שהמחזור הסתיים? הרישום ייסגר והבונוס המיוחד יחושב.') && setStatus.mutate('FINISHED')}>סימון כ"הסתיים"</Button>}
            {c.status === 'FINISHED' && <Button onClick={() => setStatus.mutate('RUNNING')}>החזרה ל"מתקיים כעת"</Button>}
          </>
        )}
      />
      <Tabs value={tabs.some((t) => t.value === tab) ? tab : 'details'} onValueChange={setTab}>
        <TabsList tabs={tabs} />
        <TabsContent value="details"><DetailsTab key={c.id} c={c} canEdit={canEdit} /></TabsContent>
        <TabsContent value="content"><ContentTab key={c.id} c={c} canEdit={canEdit} /></TabsContent>
        <TabsContent value="questions"><QuestionsTab key={c.id} cycleId={c.id} canEdit={canEdit} /></TabsContent>
        <TabsContent value="lecturers">
          <Card className="space-y-4 p-4">
            <LecturersEditor cycleId={c.id} lecturers={c.lecturers} disabled={!canEdit} sessionsFor={!running ? undefined : (l) => {
              const taught = c.sessions.filter((s) => s.vendorId === l.vendorId);
              return {
                title: <><Link className="text-teal-700 hover:underline" to={`/vendors/${l.vendorId}`}>{l.name}</Link>: {taught.length} מפגשים</>,
                list: (
                  <ul className="space-y-2">{taught.map((s) => <li key={s.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md bg-slate-50 px-3 py-2">
                    <span>{fmtDate(s.date)}</span><Badge tone={s.kind === 'BONDING' ? 'blue' : 'gray'}>{sessionKindLabel[s.kind]}</Badge>
                    <span>{s.held === null ? 'טרם התקיים' : s.held ? 'התקיים' : 'לא התקיים'}</span><span>{fmtMoney(s.price)}</span><span>{s.paid ? 'שולם' : 'לא שולם'}</span>
                    <button type="button" className="text-teal-700 hover:underline" onClick={() => { setTab('sessions'); setFocusId(s.id); }}>כרטיס המפגש</button>
                  </li>)}</ul>
                ),
              };
            }} />
          </Card>
        </TabsContent>
        <TabsContent value="candidates"><CandidatesTab c={c} canEdit={canEdit} /></TabsContent>
        <TabsContent value="participants"><ParticipantsTab c={c} canEdit={canEdit} /></TabsContent>
        <TabsContent value="sessions"><SessionsTab c={c} canEdit={canEdit} focusId={focusId} onFocused={() => setFocusId(null)} /></TabsContent>
        <TabsContent value="tasks"><TasksTab c={c} canEdit={canEdit} /></TabsContent>
        <TabsContent value="costs"><CostsTab c={c} /></TabsContent>
        <TabsContent value="feedback"><InlineAlert>משוב אמצע ומשוב סוף עוד לא נבנו. באפיון לא הוחלט אם הם נשלחים ידנית או אוטומטית, ומה קורה למי שלא ממלא.</InlineAlert></TabsContent>
      </Tabs>
    </>
  );
}
