import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Fragment, useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import MemberPicker, { PickedMember } from '../../components/MemberPicker';
import { useAction } from '../../components/toast';
import { Badge, Button, Card, Column, DataTable, Dialog, EmptyState, ErrorBlock, Field, InlineAlert, Input, PageHeader, Checkbox, Select, Spinner, Tabs, TabsContent, TabsList, Textarea, MemberCardLink } from '../../components/ui';
import { api } from '../../lib/api';
import { siteSeriesUrl } from '../../lib/siteLinks';
import { useCan } from '../../lib/auth';
import { fmtDate, fmtMoney, weekdayMismatch } from '../../lib/format';
import { ExpenseEditor } from '../finance/ExpenseDialogs';
import { ExpenseLine, FinanceMeta } from '../finance/financeShared';
import QuestionsTab from '../scholarships/QuestionsTab';
import PointsControls from './PointsControls';
import VouchersTab from './VouchersTab';
import { IMAGE_SPECS, ImageCropField } from '../../components/ImageCrop';
import { RemoveButton, RemovedList } from '../../components/Removed';

const weekdayLabel = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
const seriesStatus: Record<string, { text: string; tone: 'gray' | 'green' | 'blue' | 'amber' }> = {
  DRAFT: { text: 'טיוטה', tone: 'gray' }, OPEN: { text: 'מפורסם באתר', tone: 'green' }, RUNNING: { text: 'מתקיים כעת', tone: 'blue' }, FINISHED: { text: 'הסתיים', tone: 'gray' },
};
const regStatus: Record<string, { text: string; tone: 'gray' | 'green' | 'red' | 'amber' }> = {
  PENDING: { text: 'ממתין לאישור', tone: 'amber' }, APPROVED: { text: 'משתתף', tone: 'green' }, REJECTED: { text: 'לא אושר', tone: 'red' }, LEFT: { text: 'עזב', tone: 'gray' },
};

interface Club {
  year: number; minSeries: number;
  reasons: { id: number; label: string; messageText: string | null; isDefault: boolean; active: boolean }[];
  members: { id: number; memberId: number; name: string; phone: string; status: string; joinedAt: string; leftAt: string | null; seriesThisYear: number; belowMinimum: boolean; points: number; removal: { noticeDate: string; removalDate: string } | null; keptThisYear: boolean }[];
  candidates: { id: number; memberId: number; name: string; phone: string; answers: string | null; status: string; submittedAt: string; decidedByName: string | null; rejectionReason: string | null; stale: boolean }[];
}
interface SeriesRow { published?: boolean; registrationOpen?: boolean; id: number; name: string; year: number; seasonLabel: string; status: string; startDate: string | null; participantsCount: number; registrantsPending: number; sessionsHeld: number; sessionsCount: number | null; lecturerName: string | null }
interface SeriesDetail extends SeriesRow {
  registrationFlag: boolean;
  season: string; weekday: number | null; minAge: number | null; maxAge: number | null; pageUrl: string | null; vendorId: number | null;
  startTime: string | null; endTime: string | null; description: string | null; participationGrant: number | null;
  excludeSeriesId: number | null; excludeSeriesName: string | null; lecturerFee: number | null;
  imageFileId: number | null; cardImageFileId: number | null; originalImages: { card: boolean; main: boolean };
  pointsClosedAt: string | null;
  sessions: { id: number; n: number; date: string; held: boolean | null; presentIds: number[]; onTimeIds: number[]; backOnTimeIds: number[]; lecturerFee: number | null }[];
  registrations: { answers: string | null; id: number; memberId: number; name: string; phone: string; status: string; attended: number; rejectionReason: string | null; bonusPoints: number | null; scholarship: number | null; points: number }[];
}
interface VoteItem { id: number; kind: string; name: string; description?: string | null; raisedBy?: string | null; openNow: boolean; votes: number; canDelete: boolean; canRename: boolean }
interface VoteUnit { id: number; memberName: string; date: string; options: string[]; topics: string[]; ideas: string[]; freeTitle: string | null; freeText: string | null }
interface Votes { options: VoteItem[]; topics: VoteItem[]; ideas: VoteItem[]; units: VoteUnit[]; freeTexts: { unitId: number; date: string; title: string | null; text: string }[] }

/* ---------- מועדון ---------- */

function CandidateDialog({ c, club, onClose }: { c: Club['candidates'][number]; club: Club; onClose: () => void }) {
  const qc = useQueryClient();
  const [reasonId, setReasonId] = useState<string>('');
  const decide = useAction((decision: 'APPROVE' | 'REJECT') => api.post(`/study/candidates/${c.id}/decide`, { decision, reasonId: reasonId ? Number(reasonId) : null }), {
    success: 'נשמר', onSuccess: () => { qc.invalidateQueries({ queryKey: ['study'] }); onClose(); },
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={`מועמדות: ${c.name}`} footer={<><Button onClick={onClose}>סגירה</Button>
      {c.status === 'PENDING' && <><Button disabled={decide.isPending} onClick={() => decide.mutate('REJECT')}>דחייה</Button><Button variant="primary" loading={decide.isPending} onClick={() => decide.mutate('APPROVE')}>קבלה למועדון</Button></>}</>}>
      <div className="space-y-3 text-sm">
        <p><Link className="text-teal-700 hover:underline" to={`/members/${c.memberId}`}>כרטיס החבר</Link> · {c.phone} · הוגשה {fmtDate(c.submittedAt.slice(0, 10))}</p>
        {c.answers && <p className="whitespace-pre-wrap rounded-md bg-slate-50 p-3">{c.answers}</p>}
        {c.status === 'PENDING'
          ? <Field label="סיבת דחייה (אם דוחים)" hint="הסיבה נכנסת להודעה למועמד. בלי בחירה: ברירת המחדל."><Select value={reasonId} onChange={(e) => setReasonId(e.target.value)}><option value="">ברירת מחדל</option>{club.reasons.filter((r) => r.active).map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}</Select></Field>
          : <p>{c.status === 'APPROVED' ? 'התקבל/ה' : `נדחתה: ${c.rejectionReason ?? ''}`} {c.decidedByName ? `(${c.decidedByName})` : ''}</p>}
      </div>
    </Dialog>
  );
}

function ReasonsDialog({ club, onClose }: { club: Club; onClose: () => void }) {
  const qc = useQueryClient();
  const [v, setV] = useState({ label: '', messageText: '' });
  const add = useAction(() => api.post('/study/club/reasons', { label: v.label, messageText: v.messageText || null }), { success: 'נוסף', onSuccess: () => { qc.invalidateQueries({ queryKey: ['study'] }); setV({ label: '', messageText: '' }); } });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title="סיבות דחייה למועדון" footer={<Button onClick={onClose}>סגירה</Button>}>
      <ul className="mb-4 space-y-1 text-sm">{club.reasons.map((r) => <li key={r.id}><strong>{r.label}</strong>{r.isDefault && ' (ברירת מחדל)'}{r.messageText && <span className="text-slate-500">: {r.messageText}</span>}</li>)}</ul>
      <div className="space-y-2"><Field label="סיבה חדשה"><Input value={v.label} onChange={(e) => setV({ ...v, label: e.target.value })} /></Field>
        <Field label="נוסח להודעה"><Textarea value={v.messageText} onChange={(e) => setV({ ...v, messageText: e.target.value })} /></Field>
        <Button variant="primary" disabled={!v.label.trim()} loading={add.isPending} onClick={() => add.mutate(undefined)}>הוספה</Button></div>
    </Dialog>
  );
}

function ClubTab({ canEdit }: { canEdit: boolean }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['study', 'club'], queryFn: () => api.get<Club>('/study/club') });
  const [open, setOpen] = useState<Club['candidates'][number] | null>(null);
  const [reasons, setReasons] = useState(false);
  const [adding, setAdding] = useState(false);
  const [picked, setPicked] = useState<PickedMember | null>(null);
  const toggle = useAction((a: { id: number; on: boolean }) => api.post(`/study/club/members/${a.id}/${a.on ? 'activate' : 'deactivate'}`, {}), { success: 'נשמר', onSuccess: () => qc.invalidateQueries({ queryKey: ['study'] }) });
  const keep = useAction((id: number) => api.post(`/study/club/members/${id}/keep`, {}), { success: 'סומן שממשיך במועדון', onSuccess: () => qc.invalidateQueries({ queryKey: ['study'] }) });
  const addCandidate = useAction(() => api.post('/study/club/candidates', { memberId: picked!.id }), { success: 'המועמדות נוספה', onSuccess: () => { setAdding(false); setPicked(null); qc.invalidateQueries({ queryKey: ['study'] }); qc.invalidateQueries({ queryKey: ['home'] }); } });
  if (q.isLoading) return <Spinner />;
  if (q.error || !q.data) return <ErrorBlock error={q.error} onRetry={() => q.refetch()} />;
  const club = q.data;
  const pending = club.candidates.filter((c) => c.status === 'PENDING');
  const cand: Column<Club['candidates'][number]>[] = [
    { key: 'n', header: 'שם', cell: (c) => <button type="button" className="font-medium text-teal-700 hover:underline" onClick={() => setOpen(c)}>{c.name}</button> },
    { key: 'd', header: 'הוגשה', cell: (c) => <span className={c.stale ? 'font-semibold text-red-700' : ''}>{fmtDate(c.submittedAt.slice(0, 10))}{c.stale && ' (מעל 3 ימים)'}</span> },
    { key: 's', header: 'סטטוס', cell: (c) => c.status === 'PENDING' ? <Badge tone="amber">ממתינה</Badge> : c.status === 'APPROVED' ? <Badge tone="green">התקבל/ה</Badge> : <Badge tone="red">נדחתה{c.rejectionReason ? `: ${c.rejectionReason}` : ''}</Badge> },
  ];
  const mem: Column<Club['members'][number]>[] = [
    { key: 'n', header: 'שם', cell: (m) => <span className="font-medium">{m.name}</span> },
    { key: 'j', header: 'הצטרף/ה', cell: (m) => fmtDate(m.joinedAt) },
    { key: 'y', header: `סדרות ב-${club.year}`, cell: (m) => <span className={m.belowMinimum ? 'text-amber-700' : ''}>{m.seriesThisYear}{m.belowMinimum && ` (פחות מ-${club.minSeries})`}</span> },
    { key: 'pt', header: 'נקודות', cell: (m) => m.points },
    { key: 's', header: 'סטטוס', cell: (m) => m.status === 'ACTIVE' ? <span className="flex flex-wrap gap-1"><Badge tone="green">פעיל</Badge>{m.removal && <Badge tone="amber">יוסר ב-{fmtDate(m.removal.removalDate)}</Badge>}{m.keptThisYear && <Badge tone="gray">סומן כממשיך</Badge>}</span> : <Badge tone="gray">לא פעיל{m.leftAt ? ` מ-${fmtDate(m.leftAt)}` : ''}</Badge> },
    ...(canEdit ? [{ key: 'a', header: '', cell: (m: Club['members'][number]) => <span className="flex gap-2">{m.removal && <Button onClick={() => keep.mutate(m.id)}>ממשיך במועדון</Button>}<Button onClick={() => toggle.mutate({ id: m.id, on: m.status !== 'ACTIVE' })}>{m.status === 'ACTIVE' ? 'סימון כלא פעיל' : 'החזרה לפעיל'}</Button></span> }] : []),
    { key: 'ml', header: '', cell: (m: Club['members'][number]) => <MemberCardLink id={m.memberId} /> },
  ];
  return (
    <div className="space-y-4">
      {canEdit && <div className="flex flex-wrap gap-2"><Button onClick={() => setAdding(true)}>הוספת מועמדות ידנית</Button><Button onClick={() => setReasons(true)}>סיבות דחייה</Button></div>}
      {pending.length > 0 && <InlineAlert>{pending.length} מועמדויות ממתינות להחלטה.</InlineAlert>}
      <Tabs defaultValue="members">
        <TabsList tabs={[{ value: 'members', label: 'חברי המועדון' }, { value: 'candidates', label: pending.length ? `מועמדים (${pending.length} ממתינים)` : 'מועמדים' }]} />
        <TabsContent value="members">
      <Card className="p-4"><h3 className="mb-3 text-sm font-semibold">חברי המועדון</h3><DataTable caption="חברי המועדון" columns={mem} rows={club.members} rowKey={(m) => m.id} empty={<EmptyState title="עוד אין חברי מועדון" text="חבר נכנס למועדון אחרי אישור מועמדות." />} /></Card>
        </TabsContent>
        <TabsContent value="candidates">
      <Card className="p-4"><h3 className="mb-3 text-sm font-semibold">מועמדויות</h3><DataTable caption="מועמדויות למועדון" columns={cand} rows={club.candidates} rowKey={(c) => c.id} empty={<EmptyState title="אין מועמדויות" text="מועמדויות מהאתר יופיעו כאן." />} /></Card>
        </TabsContent>
      </Tabs>
      {open && <CandidateDialog c={open} club={club} onClose={() => setOpen(null)} />}
      {reasons && <ReasonsDialog club={club} onClose={() => setReasons(false)} />}
      {adding && <Dialog open onOpenChange={(o) => !o && setAdding(false)} title="הוספת מועמדות" footer={<><Button onClick={() => setAdding(false)}>ביטול</Button><Button variant="primary" disabled={!picked} loading={addCandidate.isPending} onClick={() => addCandidate.mutate(undefined)}>שמירה</Button></>}><MemberPicker value={picked} onChange={setPicked} selectable /></Dialog>}
    </div>
  );
}

/* ---------- מיילים, נקודות ומלגות ---------- */

const mailKind: Record<string, string> = { BROADCAST: 'מייל ידני', REMINDER: 'תזכורת', MONTHLY: 'סיכום חודשי אוטומטי' };

function MailsTab({ canEdit }: { canEdit: boolean }) {
  const q = useQuery({ queryKey: ['study', 'mails'], queryFn: () => api.get<{ mails: { id: number; kind: string; subject: string | null; text: string | null; sentCount: number; totalCount: number; createdAt: string }[]; monthlyTemplate: { subject: string | null; body: string } | null; resetTemplate: { subject: string | null; body: string } | null }>('/study/club/mails') });
  if (q.isLoading) return <Spinner />;
  if (q.error || !q.data) return <ErrorBlock error={q.error} onRetry={() => q.refetch()} />;
  return (
    <div className="space-y-4">
      {canEdit && <div className="flex flex-wrap gap-2"><PointsControls part="mail" /></div>}
      <Card className="p-4">
        <h3 className="mb-2 text-sm font-semibold">נוסח הסיכום החודשי</h3>
        <p className="mb-2 text-xs text-slate-500">נשלח אוטומטית ב-1 לחודש לחבר מועדון שהשתתף בסדרה בחודש הקודם. עורכים אותו בהגדרות, בתבניות ההודעות (study.points.summary).</p>
        {q.data.monthlyTemplate ? <pre className="whitespace-pre-wrap rounded-md bg-slate-50 p-3 text-sm">{q.data.monthlyTemplate.subject ? `${q.data.monthlyTemplate.subject}\n\n` : ''}{q.data.monthlyTemplate.body}</pre> : <p className="text-sm text-slate-500">התבנית טרם נוצרה.</p>}
      </Card>
      <Card className="p-4">
        <h3 className="mb-2 text-sm font-semibold">נוסח התזכורת לפני איפוס הנקודות</h3>
        <p className="mb-2 text-xs text-slate-500">חודש לפני תאריך האיפוס נשלחת אוטומטית תזכורת לחברים שיש להם נקודות שעוד לא נוצלו, עם הודעה שהן יתאפסו בעוד חודש. עורכים בהגדרות, בתבניות ההודעות (study.points.reset).</p>
        {q.data.resetTemplate ? <pre className="whitespace-pre-wrap rounded-md bg-slate-50 p-3 text-sm">{q.data.resetTemplate.subject ? `${q.data.resetTemplate.subject}\n\n` : ''}{q.data.resetTemplate.body}</pre> : <p className="text-sm text-slate-500">התבנית כבויה או חסרה.</p>}
      </Card>
      <Card className="p-4"><h3 className="mb-3 text-sm font-semibold">מיילים שנשלחו</h3>
        <DataTable caption="מיילים לחברי המועדון" rows={q.data.mails} rowKey={(m) => m.id} empty={<EmptyState title="עוד לא נשלחו מיילים" text="" />} columns={[
          { key: 'd', header: 'תאריך', cell: (m) => fmtDate(m.createdAt.slice(0, 10)) },
          { key: 'k', header: 'סוג', cell: (m) => mailKind[m.kind] ?? m.kind },
          { key: 's', header: 'כותרת', cell: (m) => m.subject ?? '—' },
          { key: 'n', header: 'נשלח ל', cell: (m) => `${m.sentCount} מתוך ${m.totalCount}` },
        ] as Column<typeof q.data.mails[number]>[]} /></Card>
    </div>
  );
}

interface KeyRow { name: string; label: string; points: number; applied?: boolean }
interface PointsKey { perAction: KeyRow[]; completion: KeyRow[]; engagement: KeyRow[]; misc: KeyRow[] }

function KeyLine({ row, canEdit }: { row: KeyRow; canEdit: boolean }) {
  const qc = useQueryClient();
  const [v, setV] = useState(String(row.points));
  const save = useAction(() => api.put('/study/points/key', { name: row.name, value: Number(v) }), { success: 'נשמר. השינוי חל מהיום והלאה', onSuccess: () => qc.invalidateQueries({ queryKey: ['study'] }) });
  return (
    <li className="flex flex-wrap items-center gap-2 py-1">
      <span className="min-w-72">{row.label}</span>
      <Input type="number" min={0} aria-label={row.label} className="w-24" value={v} disabled={!canEdit} onChange={(e) => setV(e.target.value)} />
      {canEdit && v !== String(row.points) && v !== '' && <Button size="sm" variant="primary" loading={save.isPending} onClick={() => save.mutate(undefined)}>שמירה</Button>}
      {row.applied === false && <span className="text-xs text-slate-500">הערך נשמר, אבל הצבירה האוטומטית של הבונוס הזה עוד לא מחוברת</span>}
    </li>
  );
}

function PointsTab({ canEdit }: { canEdit: boolean }) {
  const q = useQuery({ queryKey: ['study', 'points-key'], queryFn: () => api.get<PointsKey>('/study/points/key') });
  if (q.isLoading) return <Spinner />;
  if (q.error || !q.data) return <ErrorBlock error={q.error} onRetry={() => q.refetch()} />;
  const k = q.data;
  const group = (title: string, rows: KeyRow[]) => (<><h4 className="mb-1 mt-4 text-sm font-semibold first:mt-0">{title}</h4><ul className="text-sm">{rows.map((r) => <KeyLine key={r.name + r.points} row={r} canEdit={canEdit} />)}</ul></>);
  return (
    <div className="space-y-4">
      {canEdit && <div className="flex flex-wrap gap-2"><PointsControls part="settings" /></div>}
      <Card className="p-4"><h3 className="mb-3 text-sm font-semibold">מפתח צבירת הנקודות</h3>
        {group('צבירה במפגשים', k.perAction)}
        {group('בונוס סיום סדרה', k.completion)}
        {group('בונוס מעורבות', k.engagement)}
        {group('שונות', k.misc)}
        <p className="mt-3 text-xs text-slate-500">שינוי במספר הנקודות חל מהיום והלאה בלבד. נקודות שכבר נצברו נשארות כפי שנצברו.</p>
      </Card>
    </div>
  );
}

function GrantsTab() {
  const q = useQuery({ queryKey: ['study', 'grants'], queryFn: () => api.get<{ sessions: number; rows: { attended: number; grant: number }[] }[]>('/study/grants') });
  if (q.isLoading) return <Spinner />;
  if (q.error || !q.data) return <ErrorBlock error={q.error} onRetry={() => q.refetch()} />;
  return (
    <Card className="p-4"><h3 className="mb-3 text-sm font-semibold">מפתח חישוב המלגות של צא ולמד (לקריאה בלבד)</h3>
      <div className="grid gap-4 sm:grid-cols-2">{q.data.map((c) => (
        <div key={c.sessions}><h4 className="mb-1 text-sm font-semibold">סדרה של {c.sessions} מפגשים</h4>
          <ul className="text-sm">{c.rows.map((r) => <li key={r.attended}>השתתפות ב-{r.attended} מפגשים: <b>{fmtMoney(r.grant)}</b></li>)}</ul></div>
      ))}</div>
      <p className="mt-3 text-xs text-slate-500">מי שהשתתף בפחות מהמפגשים שמופיעים בשורות של הסדרה: אין מלגה. סדרה עם מספר מפגשים שאינו בטבלה (1, 2, 7, 8, 9 או מעל 10) לא מקבלת מלגה אוטומטית.</p>
    </Card>
  );
}

/* ---------- סדרות ---------- */

type SeriesForm = {
  name: string; year: string; season: string; weekday: string; startDate: string; sessionsCount: string; vendorId: string; pageUrl: string;
  startTime: string; endTime: string; description: string; participationGrant: string; lecturerFee: string; excludeSeriesId: string;
};
const emptySeriesForm = (): SeriesForm => ({
  name: '', year: String(new Date().getFullYear()), season: 'WINTER', weekday: '', startDate: '', sessionsCount: '', vendorId: '', pageUrl: '',
  startTime: '', endTime: '', description: '', participationGrant: '', lecturerFee: '', excludeSeriesId: '',
});
const seriesFormOf = (s: SeriesDetail): SeriesForm => ({
  name: s.name, year: String(s.year), season: s.season === 'ELUL' ? 'SUMMER' : s.season, weekday: s.weekday === null ? '' : String(s.weekday), startDate: s.startDate ?? '',
  sessionsCount: s.sessionsCount ? String(s.sessionsCount) : '', vendorId: s.vendorId ? String(s.vendorId) : '', pageUrl: s.pageUrl ?? '',
  startTime: s.startTime ?? '', endTime: s.endTime ?? '', lecturerFee: s.lecturerFee === null ? '' : String(s.lecturerFee), excludeSeriesId: s.excludeSeriesId ? String(s.excludeSeriesId) : '',
  description: s.description ?? '', participationGrant: s.participationGrant === null ? '' : String(s.participationGrant),
});
const numOrNull = (x: string) => (x.trim() === '' ? null : Number(x));
const seriesPayload = (v: SeriesForm) => ({
  name: v.name.trim(), year: Number(v.year), season: v.season, weekday: numOrNull(v.weekday), startDate: v.startDate || null, sessionsCount: numOrNull(v.sessionsCount),
  vendorId: numOrNull(v.vendorId), pageUrl: v.pageUrl.trim() || null, lecturerFee: numOrNull(v.lecturerFee), excludeSeriesId: numOrNull(v.excludeSeriesId),
  startTime: v.startTime || null, endTime: v.endTime || null, description: v.description.trim() || null,
});

/** כל נתוני הסדרה, כולל מה שמוצג בכרטיס באתר */
function SeriesFields({ v, setV, grant = null, showGrant = false, siteUrl }: { v: SeriesForm; setV: (v: SeriesForm) => void; grant?: number | null; showGrant?: boolean; siteUrl?: string }) {
  const lecturers = useQuery({ queryKey: ['study', 'lecturers'], queryFn: () => api.get<{ id: number; name: string }[]>('/study/lecturers') });
  const grants = useQuery({ queryKey: ['study', 'grants'], queryFn: () => api.get<{ sessions: number; rows: { attended: number; grant: number }[] }[]>('/study/grants') });
  const [criterion, setCriterion] = useState(false);
  const all = useQuery({ queryKey: ['study', 'series'], queryFn: () => api.get<SeriesRow[]>('/study/series') });
  const previous = (all.data ?? []).filter((x) => x.status === 'FINISHED' || x.status === 'RUNNING');
  const set = (k: keyof SeriesForm) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="שם" required><Input value={v.name} onChange={set('name')} /></Field>
        <Field label="מרצה" hint="ספק מהרשימה בלשונית ספקים. מוצג באתר כ&quot;בהנחיית&quot;"><Select value={v.vendorId} onChange={set('vendorId')}><option value="">טרם נקבע</option>{(lecturers.data ?? []).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</Select></Field>
        <Field label="שנה" required><Input type="number" value={v.year} onChange={set('year')} /></Field>
        <Field label="עונה" required><Select value={v.season} onChange={set('season')}><option value="WINTER">חורף</option><option value="SUMMER">קיץ-אלול</option></Select></Field>
        <Field label="יום בשבוע"><Select value={v.weekday} onChange={set('weekday')}><option value="">טרם נקבע</option>{weekdayLabel.map((d, i) => <option key={d} value={i}>{d}</option>)}</Select></Field>
        <Field label="תאריך התחלה" error={weekdayMismatch(v.weekday, v.startDate) || undefined}><Input type="date" value={v.startDate} onChange={set('startDate')} /></Field>
        <Field label="שעת התחלה"><Input type="time" value={v.startTime} onChange={set('startTime')} /></Field>
        <Field label="שעת סיום"><Input type="time" value={v.endTime} onChange={set('endTime')} /></Field>
        <Field label="מספר מפגשים"><Input type="number" value={v.sessionsCount} onChange={set('sessionsCount')} /></Field>
        {(() => {
          const auto = grants.data?.find((c) => c.sessions === Number(v.sessionsCount))?.rows.reduce<number | null>((m, r) => (m === null || r.grant > m ? r.grant : m), null) ?? null;
          const shown = auto ?? (showGrant ? grant : null);
          return <Field label="מלגה מרבית (₪)" hint={shown === null ? 'אין בטבלת החישוב שורה למספר המפגשים הזה' : 'מתמלאת לבד לפי מספר המפגשים וטבלת החישוב (טאב "מלגות"). כך היא מוצגת באתר'}><Input disabled value={shown === null ? '—' : String(shown)} /></Field>;
        })()}
        <Field label="שכר המרצה למפגש (₪)" hint="נרשם בכל מפגש בסדרה ומוצג בתיעוד המפגש. בסדרה מרצה אחד"><Input type="number" min={0} value={v.lecturerFee} onChange={set('lecturerFee')} /></Field>
      </div>
      <div>
        <button type="button" className="text-sm text-teal-700 underline hover:text-teal-900" onClick={() => setCriterion(true)}>הגבלת משתתפים לפי קריטריון{v.excludeSeriesId ? ' (מוגדרת)' : ''}</button>
        {criterion && (
          <Dialog open onOpenChange={(o) => !o && setCriterion(false)} title="הגבלת משתתפים לפי קריטריון" footer={<Button variant="primary" onClick={() => setCriterion(false)}>סגירה</Button>}>
            <Checkbox label="רק מי שלא השתתף בסדרה" checked={!!v.excludeSeriesId} onChange={(c) => setV({ ...v, excludeSeriesId: c ? (previous[0] ? String(previous[0].id) : '') : '' })} />
            {!!v.excludeSeriesId && <Field label="הסדרה" hint="סדרות שהסתיימו או שמתקיימות כעת"><Select value={v.excludeSeriesId} onChange={set('excludeSeriesId')}>{previous.map((p) => <option key={p.id} value={p.id}>{p.name} {p.year}</option>)}</Select></Field>}
            {!previous.length && <p className="text-sm text-slate-500">עוד אין סדרות שהסתיימו או שמתקיימות כעת.</p>}
          </Dialog>
        )}
      </div>
      {siteUrl && <Field label="קישור לעמוד הסדרה" hint={v.pageUrl ? 'קישור שהוזן ידנית. מחיקה שלו מחזירה את הקישור האוטומטי' : 'נוצר אוטומטית עם הפרסום באתר'}><Input ltr readOnly={!v.pageUrl} value={v.pageUrl || siteUrl} onChange={set('pageUrl')} /></Field>}
      <Field label="תיאור לאתר" hint="פסקאות נפרדות בשורה ריקה ביניהן"><Textarea rows={6} value={v.description} onChange={set('description')} /></Field>
    </div>
  );
}

function NewSeriesDialog({ onClose, onCreated }: { onClose: () => void; onCreated: (id: number) => void }) {
  const [v, setV] = useState<SeriesForm>(emptySeriesForm);
  const save = useAction(() => api.post<{ id: number }>('/study/series', seriesPayload(v)), { onSuccess: (s) => onCreated(s.id) });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} wide title="סדרה חדשה" footer={<><Button onClick={onClose}>ביטול</Button><Button variant="primary" disabled={!v.name.trim() || !!weekdayMismatch(v.weekday, v.startDate)} loading={save.isPending} onClick={() => save.mutate(undefined)}>יצירה</Button></>}>
      <SeriesFields v={v} setV={setV} />
      <p className="mt-2 text-xs text-slate-500">עם יום, תאריך ומספר מפגשים נוצרת לבד רשימת מפגשים שבועית, בשעות שהוגדרו.</p>
    </Dialog>
  );
}

/** תמונות הסדרה לאתר: כמו בסדנה, עם חיתוך. השמירה מיידית */
function SeriesImages({ s, onChanged }: { s: SeriesDetail; onChanged: () => void }) {
  const remove = useAction((kind: 'card' | 'main') => api.del(`/study/series/${s.id}/images/${kind}`), { success: 'התמונה הוסרה', onSuccess: onChanged });
  return (
    <div className="mt-4 grid gap-4 border-t border-slate-200 pt-4 sm:grid-cols-2">
      {(['card', 'main'] as const).map((kind) => {
        const path = `/study/series/${s.id}/images/${kind}`;
        const fileId = kind === 'card' ? s.cardImageFileId : s.imageFileId;
        return <ImageCropField key={kind} spec={IMAGE_SPECS[kind]} path={path} imageUrl={fileId ? `/api${path}?v=${fileId}` : null} hasOriginal={s.originalImages[kind]} onChanged={onChanged} onRemove={() => remove.mutate(kind)} removing={remove.isPending} />;
      })}
    </div>
  );
}

/** עריכת פרטי הסדרה. מפגשים שכבר נוצרו לא משתנים */
function SeriesDetails({ s, onSaved }: { s: SeriesDetail; onSaved: () => void }) {
  const [v, setV] = useState<SeriesForm>(() => seriesFormOf(s));
  const save = useAction(() => api.put(`/study/series/${s.id}`, seriesPayload(v)), { success: 'נשמר', onSuccess: onSaved });
  return (
    <div className="rounded-md border border-slate-200 p-3">
      <div className="space-y-3"><SeriesFields v={v} setV={setV} grant={s.participationGrant} showGrant siteUrl={s.published ? siteSeriesUrl(s.id) : undefined} />
        <Button variant="primary" disabled={!v.name.trim() || !!weekdayMismatch(v.weekday, v.startDate)} loading={save.isPending} onClick={() => save.mutate(undefined)}>שמירה</Button></div>
      <SeriesImages s={s} onChanged={onSaved} />
    </div>
  );
}

function SeriesFeedback({ seriesId }: { seriesId: number }) {
  const q = useQuery({ queryKey: ['study', 'series', seriesId, 'feedback'], queryFn: () => api.get<{ id: number; name: string }[]>(`/study/series/${seriesId}/feedback`) });
  if (q.isLoading) return <Spinner />;
  if (q.error) return <ErrorBlock error={q.error} onRetry={() => q.refetch()} />;
  if (!q.data?.length) return <p className="text-slate-600">טרם שויך משוב לסדרה זו. יש ליצור משוב בלשונית &quot;שאלונים ומשובים&quot;.</p>;
  return <ul className="list-disc space-y-1 ps-5">{q.data.map((f) => <li key={f.id}><Link className="text-teal-700 hover:underline" to={`/forms/${f.id}`}>{f.name}</Link></li>)}</ul>;
}

function SeriesFinance({ seriesId }: { seriesId: number }) {
  const qc = useQueryClient();
  const canFinance = useCan('finance');
  const [adding, setAdding] = useState(false);
  const meta = useQuery({ queryKey: ['finance-meta'], queryFn: () => api.get<FinanceMeta>('/finance/meta'), enabled: canFinance });
  const q = useQuery({ queryKey: ['study', 'series', seriesId, 'finance'], queryFn: () => api.get<{ items: ExpenseLine[]; expensesTotal: number; lecturersTotal: number; total: number }>(`/study/series/${seriesId}/finance`) });
  if (q.isLoading) return <Spinner />;
  if (q.error || !q.data) return <ErrorBlock error={q.error} onRetry={() => q.refetch()} />;
  const d = q.data;
  return (
    <div className="space-y-4">
      <Card className="p-4">
        <dl className="grid gap-4 sm:grid-cols-3">
          <div><dt className="text-xs text-slate-500">שכר מרצה (לפי המפגשים)</dt><dd>{fmtMoney(d.lecturersTotal)}</dd></div>
          <div><dt className="text-xs text-slate-500">הוצאות שנרשמו לסדרה</dt><dd>{fmtMoney(d.expensesTotal)}</dd></div>
          <div><dt className="text-xs text-slate-500">סה״כ עד עכשיו</dt><dd><strong>{fmtMoney(d.total)}</strong></dd></div>
        </dl>
      </Card>
      {canFinance && (
        <Card className="p-4">
          <div className="mb-3 flex items-center justify-between"><h3 className="text-sm font-semibold">הוצאות שנרשמו לסדרה</h3><Button variant="primary" disabled={!meta.data} onClick={() => setAdding(true)}>הוספת הוצאה לסדרה</Button></div>
          <DataTable caption="הוצאות הסדרה" rows={d.items} rowKey={(e) => e.id} empty={<EmptyState title="עוד לא נרשמו הוצאות" />} columns={[
            { key: 'd', header: 'מועד', cell: (e) => fmtDate(e.dueDate) },
            { key: 'c', header: 'קטגוריה', cell: (e) => e.subcategoryName },
            { key: 'p', header: 'למי', cell: (e) => e.payeeName },
            { key: 'a', header: 'סכום', cell: (e) => (e.amount === null ? 'טרם נקבע' : fmtMoney(e.amount)) },
            { key: 's', header: 'מצב', cell: (e) => e.statusLabel },
          ] as Column<ExpenseLine>[]} />
        </Card>
      )}
      {adding && meta.data && <ExpenseEditor meta={meta.data} current={null} presetSeriesId={seriesId} onClose={() => { setAdding(false); qc.invalidateQueries(); }} />}
    </div>
  );
}

/** כרטיס סדרה: עמוד עם לשוניות, כמו כרטיס סדנה וכרטיס מחזור */
export function SeriesCardPage() {
  const id = Number(useParams().id);
  const canEdit = useCan('workshops');
  const nav = useNavigate();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['study', 'series', id], queryFn: () => api.get<SeriesDetail>(`/study/series/${id}`) });
  const refresh = () => { qc.invalidateQueries({ queryKey: ['study'] }); qc.invalidateQueries({ queryKey: ['home'] }); };
  const status = useAction((body: { status?: string; registrationOpen?: boolean }) => api.put(`/study/series/${id}`, body), { success: 'נשמר', onSuccess: refresh });
  const decide = useAction((a: { rid: number; decision: 'APPROVE' | 'REJECT' }) => api.post(`/study/registrations/${a.rid}/decide`, { decision: a.decision }), { success: 'נשמר', onSuccess: refresh });
  const [adding, setAdding] = useState<PickedMember | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const addReg = useAction(() => api.post(`/study/series/${id}/registrations`, { memberId: adding!.id }), { success: 'ההרשמה נוספה', onSuccess: () => { setAdding(null); setAddOpen(false); refresh(); } });
  const bonus = useAction((a: { rid: number; points: number | null }) => api.put(`/study/registrations/${a.rid}/bonus`, { points: a.points }), { success: 'הבונוס נשמר', onSuccess: refresh });
  const close = useAction((closed: boolean) => api.post(`/study/series/${id}/points-${closed ? 'close' : 'reopen'}`, {}), { success: 'נשמר', onSuccess: refresh });
  const s = q.data;
  const today = new Date().toISOString().slice(0, 10);
  const approved = s?.registrations.filter((r) => r.status === 'APPROVED') ?? [];
  return (
    <div>
      <PageHeader title={s ? `${s.name} (${s.seasonLabel} ${s.year})` : 'סדרה'} breadcrumbs={[{ label: 'צא ולמד', to: '/study?tab=series' }, { label: s?.name ?? 'סדרה' }]}
        actions={<>{s?.published && <Button onClick={() => window.open(siteSeriesUrl(s.id), '_blank', 'noopener')}>לעמוד באתר ↗</Button>}<Button onClick={() => nav('/study?tab=series')}>חזרה לרשימת הסדרות</Button>{s && <RemoveButton kind="series" id={s.id} name={s.name} onDone={() => nav('/study?tab=series')} />}</>} />
      {!s ? (q.error ? <ErrorBlock error={q.error} onRetry={() => q.refetch()} /> : <Spinner />) : (
        <div className="space-y-4 text-sm">
          <div className="flex flex-wrap items-center gap-2"><Badge tone={seriesStatus[s.status].tone}>{seriesStatus[s.status].text}</Badge>
            {s.weekday !== null && <span>יום {weekdayLabel[s.weekday]}</span>}{s.startDate && <span>מ-{fmtDate(s.startDate)}</span>}
            {s.published && s.status !== 'FINISHED' && <Badge tone={s.registrationOpen ? 'green' : 'amber'}>{s.registrationOpen ? 'רישום פתוח' : 'רישום סגור'}</Badge>}
            {canEdit && s.status === 'DRAFT' && <Button variant="primary" loading={status.isPending} onClick={() => status.mutate({ status: 'OPEN' })}>פרסם באתר</Button>}
            {canEdit && (s.status === 'OPEN' || s.status === 'RUNNING') && <Button onClick={() => status.mutate({ registrationOpen: !s.registrationFlag })}>{s.registrationFlag ? 'סגירת רישום' : 'פתיחת רישום'}</Button>}
            {canEdit && s.status === 'OPEN' && !approved.length && <Button onClick={() => status.mutate({ status: 'DRAFT' })}>הסרה מהאתר (חזרה לטיוטה)</Button>}
            {canEdit && (s.status === 'OPEN' || s.status === 'RUNNING') && <Button onClick={() => status.mutate({ status: 'FINISHED' })}>סימון כהסתיים</Button>}</div>
          {canEdit && s.status === 'DRAFT' && <p className="text-xs text-slate-500">הפרסום באתר דורש למלא את פרטי הבסיס (שם, יום, תאריך התחלה, מספר מפגשים, מרצה, שעות) ואת התיאור לאתר.</p>}
          <Tabs defaultValue="details">
            <TabsList tabs={[{ value: 'details', label: 'פרטי הסדרה והנתונים לאתר' }, { value: 'questions', label: 'שאלות הרשמה' }, { value: 'registrants', label: `נרשמים (${s.registrations.length})` }, { value: 'sessions', label: 'מפגשים ונוכחות' }, { value: 'finance', label: 'כספים' }, { value: 'feedback', label: 'משובים' }, ...(approved.length ? [{ value: 'points', label: 'נקודות' }] : [])]} />
            <TabsContent value="details">{canEdit ? <SeriesDetails key={s.id + (s.description ?? '') + s.name} s={s} onSaved={refresh} /> : <p className="text-slate-500">אין הרשאת עריכה.</p>}</TabsContent>
            <TabsContent value="questions"><QuestionsTab key={s.id} cycleId={s.id} canEdit={canEdit} base="/study/series" itemBase="/study/series-questions" title="שאלות בטופס ההרשמה לסדרה" /></TabsContent>
            <TabsContent value="finance"><SeriesFinance seriesId={s.id} /></TabsContent>
            <TabsContent value="feedback"><SeriesFeedback seriesId={s.id} /></TabsContent>
            <TabsContent value="registrants">
          <section><h4 className="mb-1 font-semibold">נרשמים</h4>
            <table className="w-full"><tbody>{[...s.registrations].sort((a, b) => (['PENDING', 'APPROVED'].includes(a.status) ? ['PENDING', 'APPROVED'].indexOf(a.status) : 2) - (['PENDING', 'APPROVED'].includes(b.status) ? ['PENDING', 'APPROVED'].indexOf(b.status) : 2)).map((r, i, all) => (<Fragment key={r.id}>
              {(i === 0 || group(all[i - 1].status) !== group(r.status)) && <tr><th colSpan={6} className="pb-1 pt-3 text-start text-xs font-semibold text-slate-600">{group(r.status) === 0 ? 'ממתינים לאישור' : group(r.status) === 1 ? 'נרשמים מאושרים' : 'נרשמים שלא אושרו'}</th></tr>}
              <tr className="border-b border-slate-100"><td className="py-1">{r.name}{r.answers && <details className="text-xs text-slate-600"><summary className="cursor-pointer">תשובות לשאלות ההרשמה</summary><p className="whitespace-pre-wrap">{r.answers}</p></details>}</td><td><Badge tone={regStatus[r.status].tone}>{regStatus[r.status].text}</Badge></td>
                <td>{r.status === 'APPROVED' ? `נוכחות: ${r.attended}` : ''}</td>
                <td>{r.status === 'APPROVED' ? `נקודות: ${r.points}` : ''}</td>
                <td>{r.status === 'APPROVED' ? (r.scholarship === null ? (s.status === 'FINISHED' ? 'מלגה: אין שורה בטבלה' : 'מלגה: תחושב בסיום הסדרה') : `מלגה: ${fmtMoney(r.scholarship)}`) : ''}</td>
                <td className="text-end">{canEdit && r.status === 'PENDING' && <><Button variant="primary" onClick={() => decide.mutate({ rid: r.id, decision: 'APPROVE' })}>אישור</Button> <Button onClick={() => decide.mutate({ rid: r.id, decision: 'REJECT' })}>דחייה</Button></>}</td></tr>
            </Fragment>))}</tbody></table>
            {!s.registrations.length && <p className="text-slate-500">עוד אין נרשמים.</p>}
            {canEdit && s.status !== 'FINISHED' && <div className="mt-3 flex justify-end"><Button onClick={() => setAddOpen(true)}>הוסף נרשם</Button></div>}
            {addOpen && <Dialog open onOpenChange={(o) => { if (!o) { setAddOpen(false); setAdding(null); } }} title="הוספת נרשם" footer={<><Button onClick={() => { setAddOpen(false); setAdding(null); }}>ביטול</Button><Button variant="primary" disabled={!adding} loading={addReg.isPending} onClick={() => addReg.mutate(undefined)}>הוספה</Button></>}><MemberPicker value={adding} onChange={setAdding} selectable /></Dialog>}
          </section>
            </TabsContent>
            <TabsContent value="sessions">
          <section><h4 className="mb-1 font-semibold">מפגשים ונוכחות</h4>
            {!s.sessions.length ? <p className="text-slate-500">אין מפגשים. הגדירו יום, תאריך ומספר מפגשים.</p> : <SeriesAttendance s={s} approved={approved} canEdit={canEdit} today={today} onChanged={refresh} />}
          </section>
            </TabsContent>
            <TabsContent value="points">
          {!!approved.length && (
            <section>
              <h4 className="mb-1 font-semibold">נקודות</h4>
              {approved.map((r) => <BonusRow key={r.id} name={r.name} value={r.bonusPoints} disabled={!canEdit} onSave={(points) => bonus.mutate({ rid: r.id, points })} />)}
              {canEdit && (s.pointsClosedAt
                ? <p className="mt-2">הסימון הידני הסתיים, ובונוס סיום הסדרה חושב. <Button size="sm" onClick={() => close.mutate(false)}>פתיחה מחדש</Button></p>
                : <p className="mt-2"><Button onClick={() => close.mutate(true)}>סיימתי לסמן: חשב בונוס סיום סדרה</Button></p>)}
            </section>
          )}
            </TabsContent>
          </Tabs>
        </div>
      )}
    </div>
  );
}

const group = (status: string) => (status === 'PENDING' ? 0 : status === 'APPROVED' ? 1 : 2);

/** מסך נוכחות אחד לכל המפגשים: שורה לכל משתתף ועמודה לכל מפגש שהגיע. נכח, הגיע בזמן וחזר מההפסקה בזמן. אפשר לשלוח קישור לנייד */
function SeriesAttendance({ s, approved, canEdit, today, onChanged }: { s: SeriesDetail; approved: SeriesDetail['registrations']; canEdit: boolean; today: string; onChanged: () => void }) {
  const started = s.sessions.filter((x) => x.date <= today);
  const upcoming = s.sessions.filter((x) => x.date > today);
  const [linkFor, setLinkFor] = useState<number | null>(null);
  const [email, setEmail] = useState('');
  const mark = useAction((v: { sid: number; registrationId: number; present: boolean; onTime?: boolean; backOnTime?: boolean }) => api.put(`/study/sessions/${v.sid}/attendance-mark`, { registrationId: v.registrationId, present: v.present, onTime: v.onTime, backOnTime: v.backOnTime }), { success: 'הנוכחות נשמרה', onSuccess: onChanged });
  const sendLink = useAction(() => api.post(`/study/sessions/${linkFor}/attendance-link`, email.trim() ? { email: email.trim() } : {}), { success: 'הקישור נשלח למייל', onSuccess: () => { setLinkFor(null); setEmail(''); } });
  if (!started.length) return <p className="text-slate-500">עוד לא התקיים מפגש. סימון נוכחות נפתח מיום המפגש הראשון ({fmtDate(upcoming[0].date)}).</p>;
  if (!approved.length) return <p className="text-slate-500">אין משתתפים מאושרים. יש לאשר נרשמים בטאב "נרשמים".</p>;
  const tag = (on: boolean) => (on ? 'border-emerald-600 bg-emerald-50 text-emerald-700' : 'border-slate-300 bg-white text-slate-500');
  return (
    <div>
      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
        <table aria-label="נוכחות בכל המפגשים" className="w-full min-w-max text-sm">
          <thead><tr className="border-b border-slate-200 bg-slate-50 align-bottom">
            <th scope="col" className="px-3 py-2 text-start font-semibold text-slate-700">משתתף/ת</th>
            {started.map((x) => (
              <th key={x.id} scope="col" className="px-3 py-2 text-start font-normal">
                <div className="font-semibold text-slate-900">מפגש {x.n}</div>
                <div className="text-xs text-slate-500">{fmtDate(x.date)}</div>
                {x.lecturerFee != null && <div className="text-xs text-slate-500">שכר המרצה: {fmtMoney(x.lecturerFee)}</div>}
                <div className="mt-1 flex flex-wrap gap-1"><Badge tone="green">נוכחים {x.presentIds.length}/{approved.length}</Badge></div>
                {canEdit && <div className="mt-1"><Button size="sm" onClick={() => setLinkFor(x.id)}>קישור לנייד</Button></div>}
              </th>
            ))}
          </tr></thead>
          <tbody className="divide-y divide-slate-100">
            {approved.map((p) => (
              <tr key={p.id}>
                <th scope="row" className="px-3 py-2 text-start font-medium text-slate-900">{p.name}</th>
                {started.map((x) => {
                  const present = x.presentIds.includes(p.id);
                  return (
                    <td key={x.id} className="px-3 py-2 align-top">
                      <button type="button" disabled={!canEdit || mark.isPending} aria-label={`נוכחות של ${p.name} במפגש ${x.n}: ${present ? 'הגיע' : 'טרם סומן'}. לחיצה משנה`}
                        onClick={() => mark.mutate({ sid: x.id, registrationId: p.id, present: !present })}
                        className={`flex size-10 items-center justify-center rounded-lg border text-lg disabled:opacity-60 ${present ? 'border-emerald-600 bg-emerald-50 text-emerald-700' : 'border-slate-300 bg-white text-slate-300'}`}>{present ? '✓' : '·'}</button>
                      {present && (
                        <div className="mt-1 flex flex-col gap-1">
                          <button type="button" disabled={!canEdit || mark.isPending} aria-pressed={x.onTimeIds.includes(p.id)} onClick={() => mark.mutate({ sid: x.id, registrationId: p.id, present: true, onTime: !x.onTimeIds.includes(p.id) })} className={`rounded border px-1.5 py-0.5 text-xs ${tag(x.onTimeIds.includes(p.id))}`}>בזמן</button>
                          <button type="button" disabled={!canEdit || mark.isPending} aria-pressed={x.backOnTimeIds.includes(p.id)} onClick={() => mark.mutate({ sid: x.id, registrationId: p.id, present: true, backOnTime: !x.backOnTimeIds.includes(p.id) })} className={`rounded border px-1.5 py-0.5 text-xs ${tag(x.backOnTimeIds.includes(p.id))}`}>חזר בזמן</button>
                        </div>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-xs text-slate-500">לחיצה על הריבוע מסמנת "הגיע". אחרי הסימון אפשר להוסיף "בזמן" ו"חזר בזמן" מההפסקה.{upcoming.length > 0 && ` מפגשים שעוד לא התקיימו: ${upcoming.map((x) => `מפגש ${x.n}, ${fmtDate(x.date)}`).join(' · ')}`}</p>
      {linkFor !== null && (
        <Dialog open onOpenChange={(o) => !o && !sendLink.isPending && setLinkFor(null)} title="קישור לסימון נוכחות מהנייד" description="נשלח קישור לדף פשוט שנפתח יפה בנייד: שם הסדרה, המפגש, התאריך והשעות, ורשימת המשתתפים לסימון. הקישור פג יומיים אחרי המפגש."
          footer={<><Button variant="primary" loading={sendLink.isPending} onClick={() => sendLink.mutate(undefined)}>שליחה</Button><Button onClick={() => setLinkFor(null)} disabled={sendLink.isPending}>ביטול</Button></>}>
          <Field label="למייל אחר (לא חובה)" hint="ריק: נשלח למייל שמוגדר למשתמש שלך"><Input ltr type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
        </Dialog>
      )}
    </div>
  );
}


function BonusRow({ name, value, disabled, onSave }: { name: string; value: number | null; disabled: boolean; onSave: (points: number | null) => void }) {
  const [v, setV] = useState(value === null ? '' : String(value));
  return (
    <div className="flex flex-wrap items-center gap-2 py-1">
      <span className="min-w-32">{name}</span>
      <Input type="number" min={15} max={25} aria-label={`בונוס מעורבות ל${name}`} placeholder="15–25" className="w-24" value={v} disabled={disabled} onChange={(e) => setV(e.target.value)} />
      {!disabled && <Button size="sm" onClick={() => onSave(v ? Number(v) : null)}>שמירת בונוס מעורבות</Button>}
    </div>
  );
}

function SeriesTab({ canEdit }: { canEdit: boolean }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['study', 'series'], queryFn: () => api.get<SeriesRow[]>('/study/series') });
  const [creating, setCreating] = useState(false);
  const [statusFilter, setStatusFilter] = useState('');
  const [params] = useSearchParams();
  const nav = useNavigate();
  // קישור ישיר מהאתר: /study?tab=series&series=7 פותח את כרטיס הסדרה
  const direct = Number(params.get('series')) || null;
  useEffect(() => { if (direct) nav(`/study/series/${direct}`, { replace: true }); }, [direct, nav]);
  const setOpen = (id: number) => nav(`/study/series/${id}`);
  if (q.isLoading) return <Spinner />;
  if (q.error || !q.data) return <ErrorBlock error={q.error} onRetry={() => q.refetch()} />;
  const cols: Column<SeriesRow>[] = [
    { key: 'n', header: 'שם', cell: (s) => <button type="button" className="font-medium text-teal-700 hover:underline" onClick={() => setOpen(s.id)}>{s.name}</button> },
    { key: 'y', header: 'עונה', cell: (s) => `${s.seasonLabel} ${s.year}` },
    { key: 's', header: 'סטטוס', cell: (s) => <Badge tone={seriesStatus[s.status].tone}>{seriesStatus[s.status].text}</Badge> },
    { key: 'p', header: 'משתתפים', cell: (s) => s.participantsCount },
    { key: 'w', header: 'ממתינים לאישור', cell: (s) => s.registrantsPending || '' },
    { key: 'h', header: 'מפגשים שהתקיימו', cell: (s) => s.sessionsHeld },
  ];
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-3">
        <Field label="סינון לפי סטטוס"><Select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}><option value="">כל הסטטוסים</option>{Object.entries(seriesStatus).map(([k, st]) => <option key={k} value={k}>{st.text}</option>)}</Select></Field>
        {canEdit && <Button variant="primary" className="ms-auto" onClick={() => setCreating(true)}>סדרה חדשה</Button>}
      </div>
      <DataTable caption="סדרות צא ולמד" columns={cols} rows={statusFilter ? q.data.filter((s) => s.status === statusFilter) : q.data} rowKey={(s) => s.id} empty={<EmptyState title="עוד אין סדרות" text="סדרה נפתחת להרשמה לחברי המועדון אחרי פרסום." />} />
      <RemovedList kind="series" />
      {creating && <NewSeriesDialog onClose={() => setCreating(false)} onCreated={(id) => { setCreating(false); qc.invalidateQueries({ queryKey: ['study'] }); setOpen(id); }} />}
    </div>
  );
}

/* ---------- הצבעות ---------- */

function VotesTab({ canEdit }: { canEdit: boolean }) {
  const qc = useQueryClient();
  const [sort, setSort] = useState('votes');
  const q = useQuery({ queryKey: ['study', 'votes', sort], queryFn: () => api.get<Votes>(`/study/votes?sort=${sort}`) });
  const [add, setAdd] = useState({ kind: 'TOPIC', name: '', description: '', raisedBy: '' });
  const refresh = () => qc.invalidateQueries({ queryKey: ['study'] });
  const [picking, setPicking] = useState(false);
  const [addingTopic, setAddingTopic] = useState(false);
  const [addingIdea, setAddingIdea] = useState(false);
  const create = useAction(() => api.post('/study/votes/items', add), { success: 'נוסף', onSuccess: () => { setAdd({ ...add, name: '', description: '', raisedBy: '' }); setAddingTopic(false); setAddingIdea(false); refresh(); } });
  const open = useAction((a: { id: number; on: boolean }) => api.put(`/study/votes/items/${a.id}`, { openNow: a.on }), { success: 'נשמר', onSuccess: refresh });
  const del = useAction((id: number) => api.del(`/study/votes/items/${id}`), { success: 'נמחק', onSuccess: refresh });
  if (q.isLoading) return <Spinner />;
  if (q.error || !q.data) return <ErrorBlock error={q.error} onRetry={() => q.refetch()} />;
  const table = (title: string, rows: VoteItem[], extra?: React.ReactNode) => (
    <Card className="p-4"><div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h3 className="text-sm font-semibold">{title}</h3>{extra}</div>
      <DataTable caption={title} rows={rows} rowKey={(r) => r.id} empty={<EmptyState title="אין פריטים" text="" />} columns={[
        { key: 'n', header: 'שם', cell: (r) => <>{r.name}{r.description ? <span className="block text-xs text-slate-500">{r.description}</span> : null}</> },
        ...(rows.some((r) => r.kind === 'IDEA') ? [{ key: 'r', header: 'מעלה הרעיון', cell: (r: VoteItem) => r.raisedBy || '—' }] : []),
        { key: 'v', header: 'הצבעות', cell: (r) => r.votes },
        { key: 'o', header: 'פתוח להצבעה', cell: (r) => r.openNow ? <Badge tone="green">פתוח</Badge> : <Badge>סגור</Badge> },
        ...(canEdit ? [{ key: 'a', header: '', cell: (r: VoteItem) => <span className="flex gap-2"><Button onClick={() => open.mutate({ id: r.id, on: !r.openNow })}>{r.openNow ? 'סגירה' : 'פתיחה'}</Button>{r.canDelete && <Button onClick={() => del.mutate(r.id)}>מחיקה</Button>}</span> }] : []),
      ] as Column<VoteItem>[]} /></Card>
  );
  // ברשימה הגלויה רק סדרות שסומנו כמועמדות להצבעה, או כאלה שכבר קיבלו הצבעות
  const visibleOptions = q.data.options.filter((o) => o.openNow || o.votes > 0);
  return (
    <div className="space-y-4">
      <Tabs defaultValue="options">
        <TabsList tabs={[{ value: 'options', label: 'אפשרויות הצבעה' }, { value: 'free', label: 'הצעות חופשיות' }, { value: 'units', label: 'חברים שהצביעו' }]} />
        <TabsContent value="options">
          <div className="space-y-4">
            <div className="flex flex-wrap items-end gap-2">
              <Field label="מיון"><Select value={sort} onChange={(e) => setSort(e.target.value)}><option value="votes">לפי מספר הצבעות</option><option value="open">פתוחים קודם</option><option value="last">הצבעה אחרונה</option></Select></Field>
            </div>
            {table('סדרות שהסתיימו - מועמדות להצבעה', visibleOptions, canEdit && <Button onClick={() => setPicking(true)}>בחר סדרות שיוצגו להצבעה</Button>)}
            {table('נושאים', q.data.topics, canEdit && <Button variant="primary" onClick={() => { setAdd({ kind: 'TOPIC', name: '', description: '', raisedBy: '' }); setAddingTopic(true); }}>הוסף נושא להצבעה</Button>)}
            {table('רעיונות לסדרות חדשות', q.data.ideas, canEdit && <Button variant="primary" onClick={() => { setAdd({ kind: 'IDEA', name: '', description: '', raisedBy: '' }); setAddingIdea(true); }}>הוסף רעיון להצבעה</Button>)}
          </div>
        </TabsContent>
        <TabsContent value="free">
          <Card className="p-4"><h3 className="mb-3 text-sm font-semibold">הצעות חופשיות</h3>
            {q.data.freeTexts.length ? <ul className="space-y-5">{q.data.freeTexts.map((f) => (
              <li key={f.unitId} className="text-sm"><p className="font-semibold text-slate-900">{q.data.units.find((u) => u.id === f.unitId)?.memberName ?? ''}</p>
                <p className="text-xs text-slate-500">{fmtDate(f.date.slice(0, 10))}</p>
                <p className="mt-1 whitespace-pre-wrap">{f.title ? <strong>{f.title} </strong> : null}{f.text}</p></li>
            ))}</ul> : <p className="text-sm text-slate-500">עוד לא נשלחו הצעות חופשיות.</p>}
          </Card>
        </TabsContent>
        <TabsContent value="units">
          <Card className="p-4"><h3 className="mb-3 text-sm font-semibold">חברים שהצביעו</h3>
            {q.data.units.length ? <ul className="space-y-4">{q.data.units.map((u) => (
              <li key={u.id} className="rounded-md border border-slate-200 p-4 text-sm leading-relaxed">
                <p className="flex flex-wrap items-baseline gap-x-3"><strong className="text-slate-900">{u.memberName}</strong><span className="text-xs text-slate-500">{fmtDate(u.date.slice(0, 10))}</span></p>
                <p className="mt-2"><span className="text-slate-500">סדרות: </span>{u.options.join(', ') || '—'}</p>
                <p><span className="text-slate-500">נושאים: </span>{u.topics.join(', ') || '—'}</p>
                <p><span className="text-slate-500">רעיונות: </span>{u.ideas.join(', ') || '—'}</p>
                {u.freeText && <p><span className="text-slate-500">הצעה חופשית: </span>{u.freeTitle ? <strong>{u.freeTitle} </strong> : null}{u.freeText}</p>}
              </li>
            ))}</ul> : <p className="text-sm text-slate-500">עוד לא הצביעו. הצבעות מהאתר יופיעו כאן.</p>}
          </Card>
        </TabsContent>
      </Tabs>
      {picking && (
        <Dialog open onOpenChange={(o) => !o && setPicking(false)} title="בחירת סדרות שיוצגו להצבעה" footer={<Button onClick={() => setPicking(false)}>סגירה</Button>}>
          <p className="mb-2 text-xs text-slate-500">כל הסדרות שהסתיימו. מי שמסומנת תוצג ברשימה ותהיה פתוחה להצבעה. סדרה שכבר קיבלה הצבעות נשארת ברשימה, ואפשר רק לסגור אותה להצבעה.</p>
          <ul className="space-y-1">{q.data.options.map((o) => (
            <li key={o.id}><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={o.openNow} disabled={open.isPending} onChange={(e) => open.mutate({ id: o.id, on: e.target.checked })} />{o.name}{o.votes > 0 && <span className="text-xs text-slate-500">({o.votes} הצבעות)</span>}</label></li>
          ))}</ul>
        </Dialog>
      )}
      {addingIdea && (
        <Dialog open onOpenChange={(o) => !o && setAddingIdea(false)} title="הוספת רעיון לסדרה חדשה" footer={<><Button onClick={() => setAddingIdea(false)}>ביטול</Button><Button variant="primary" disabled={!add.name.trim()} loading={create.isPending} onClick={() => create.mutate(undefined)}>הוספה</Button></>}>
          <div className="space-y-3">
            <Field label="שם הרעיון"><Input value={add.name} onChange={(e) => setAdd({ ...add, name: e.target.value })} /></Field>
            <Field label="מעלה הרעיון"><Input value={add.raisedBy} onChange={(e) => setAdd({ ...add, raisedBy: e.target.value })} /></Field>
            <Field label="טקסט חופשי"><Textarea value={add.description} onChange={(e) => setAdd({ ...add, description: e.target.value })} rows={4} /></Field>
          </div>
        </Dialog>
      )}
      {addingTopic && (
        <Dialog open onOpenChange={(o) => !o && setAddingTopic(false)} title="הוספת נושא להצבעה" footer={<><Button onClick={() => setAddingTopic(false)}>ביטול</Button><Button variant="primary" disabled={!add.name.trim()} loading={create.isPending} onClick={() => create.mutate(undefined)}>הוספה</Button></>}>
          <Field label="שם הנושא"><Input value={add.name} onChange={(e) => setAdd({ ...add, name: e.target.value })} /></Field>
        </Dialog>
      )}
    </div>
  );
}

export default function StudyPage() {
  const canEdit = useCan('workshops');
  const [params] = useSearchParams();
  const tab = ['club', 'series', 'votes', 'vouchers', 'mails', 'points', 'grants'].includes(params.get('tab') ?? '') ? params.get('tab')! : 'club';
  return (
    <div>
      <PageHeader title="צא ולמד" subtitle="מועדון סגור, סדרות, נקודות, הצבעות ושוברים." />
      <Tabs defaultValue={tab}>
        <TabsList tabs={[{ value: 'club', label: 'המועדון' }, { value: 'series', label: 'סדרות' }, { value: 'votes', label: 'הצבעות' }, { value: 'vouchers', label: 'שוברים' }, { value: 'mails', label: 'מיילים לחברי המועדון' }, { value: 'points', label: 'נקודות' }, { value: 'grants', label: 'מלגות' }]} />
        <TabsContent value="club"><ClubTab canEdit={canEdit} /></TabsContent>
        <TabsContent value="series"><SeriesTab canEdit={canEdit} /></TabsContent>
        <TabsContent value="votes"><VotesTab canEdit={canEdit} /></TabsContent>
        <TabsContent value="vouchers"><VouchersTab canEdit={canEdit} /></TabsContent>
        <TabsContent value="mails"><MailsTab canEdit={canEdit} /></TabsContent>
        <TabsContent value="points"><PointsTab canEdit={canEdit} /></TabsContent>
        <TabsContent value="grants"><GrantsTab /></TabsContent>
      </Tabs>
    </div>
  );
}
