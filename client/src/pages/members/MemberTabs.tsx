import { participationShort } from '../scholarships/types';
import { useCan } from '../../lib/auth';
import { useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { ReactNode, useState } from 'react';
import { todayStr } from '../../lib/format';
import { Link, useNavigate } from 'react-router-dom';
import { useAction } from '../../components/toast';
import {
  Badge, Button, Card, Column, ConfirmDialog, DataTable, Dialog, EmptyState, ErrorBlock, Field, InlineAlert, Select, Spinner, Textarea,
} from '../../components/ui';
import { api } from '../../lib/api';
import { activityTypeLabel, attendanceLabel, copayPaymentLabel, fmtDate, fmtDateRange, fmtDateTime, fmtMoney, kindLabel,  requestStatusLabel, requestStatusTone, requestTypeLabel, statusLabel, trackLabel, treatmentStatusLabel, treatmentStatusTone } from '../../lib/format';
import { ShabbatSection } from '../shabbat/ShabbatMemberSection';
import { MediationSection } from './MemberStatusTabs';
import CareSection from './CareSection';
import type { ActivityRow, ExceptionRow, Member, MemberCopayRow, MemberNote, Restriction, ServiceRequest, SocialProcess, Treatment, TreatmentExceptionRow, Workshop } from '../../lib/types';

const FILTERS = [
  { value: 'all', label: 'הכל' },
  { value: 'future', label: 'עתידיות' },
  { value: 'active', label: 'פעילות' },
  { value: 'history', label: 'היסטוריות' },
] as const;

const workshopTone = (s: string) => (s === 'ONGOING' ? 'green' : s === 'PUBLISHED' ? 'blue' : s === 'CANCELLED' ? 'red' : s === 'FINISHED' ? 'gray' : 'amber');

export function ActivityTab({ memberId }: { memberId: number }) {
  const nav = useNavigate();
  const [filter, setFilter] = useState<(typeof FILTERS)[number]['value']>('all');
  const [viewing, setViewing] = useState<ActivityRow | null>(null);
  const [sort, setSort] = useState<{ sort: string; order: 'asc' | 'desc' }>({ sort: 'date', order: 'desc' });
  const activity = useQuery({ queryKey: ['member-activity', memberId], queryFn: () => api.get<ActivityRow[]>(`/members/${memberId}/activity`) });

  if (activity.isLoading) return <Spinner />;
  if (activity.error) return <ErrorBlock error={activity.error} onRetry={() => activity.refetch()} />;
  const dir = sort.order === 'asc' ? 1 : -1;
  const rows = (activity.data ?? [])
    .filter((r) => filter === 'all' || r.category === filter)
    .sort((a, b) => {
      switch (sort.sort) {
        case 'name': return a.workshopName.localeCompare(b.workshopName, 'he') * dir;
        case 'kind': return (a.activityType.localeCompare(b.activityType) || a.kind.localeCompare(b.kind) || a.workshopName.localeCompare(b.workshopName, 'he')) * dir;
        case 'status': return a.workshopStatus.localeCompare(b.workshopStatus) * dir;
        default: return (a.startDate ?? '').localeCompare(b.startDate ?? '') * dir;
      }
    });
  const onSort = (key: string) => setSort((p) => (p.sort === key ? { sort: key, order: p.order === 'asc' ? 'desc' : 'asc' } : { sort: key, order: 'asc' }));
  // לפי האפיון, לחיצה על אירוע מציגה את הפרטים שלו שקשורים לחבר. משם אפשר לעבור לכרטיס הפעילות
  const open = (r: ActivityRow) => (r.details ? setViewing(r) : nav(`/workshops/${r.workshopId}`));

  const columns: Column<ActivityRow>[] = [
    { key: 'name', header: 'שם הסדנה', sortKey: 'name', cell: (r) => <span className="font-medium">{r.workshopName}</span> },
    { key: 'kind', header: 'סוג', sortKey: 'kind', cell: (r) => `${kindLabel[r.kind]} · ${activityTypeLabel[r.activityType] ?? r.activityType}` },
    { key: 'date', header: 'תאריך', sortKey: 'date', cell: (r) => fmtDateRange(r.startDate, r.endDate) },
    { key: 'ws', header: 'סטטוס הסדנה', sortKey: 'status', cell: (r) => <Badge tone={workshopTone(r.workshopStatus)}>{statusLabel[r.workshopStatus]}</Badge> },
    {
      key: 'rs',
      header: 'סטטוס הרשמה',
      cell: (r) => (r.registrationStatus === 'ACTIVE' ? <Badge tone="green">רשום</Badge> : <Badge tone="red">בוטלה {r.cancelledAt ? fmtDate(r.cancelledAt) : ''}</Badge>),
    },
    {
      key: 'att',
      header: 'נוכחות',
      cell: (r) =>
        (r.registrationStatus === 'CANCELLED' && !r.attendance.present && !r.attendance.absent) || r.attendance.totalSessions === 0 ? (
          '—'
        ) : (
          <span>
            {r.attendance.present} מתוך {r.attendance.totalSessions}
            {r.attendance.absent > 0 && <span className="text-slate-500"> ({r.attendance.absent === 1 ? 'היעדרות אחת' : `${r.attendance.absent} היעדרויות`})</span>}
          </span>
        ),
    },
    {
      key: 'open',
      header: 'פעולה',
      cell: (r) => (
        <Button size="sm" onClick={(e) => { e.stopPropagation(); open(r); }} aria-label={`פרטים על ${r.workshopName}`}>
          {r.details ? 'פרטים' : 'פתח סדנה'}
        </Button>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 p-3">
          <h2 className="font-semibold text-slate-900">סדנאות ואירועים של החבר</h2>
          <div role="group" aria-label="סינון לפי מצב" className="inline-flex overflow-hidden rounded-md border border-slate-300">
            {FILTERS.map((f) => (
              <button
                key={f.value}
                type="button"
                aria-pressed={filter === f.value}
                onClick={() => setFilter(f.value)}
                className={`px-3 py-1.5 text-sm ${filter === f.value ? 'bg-teal-600 text-white' : 'bg-white text-slate-700 hover:bg-slate-50'}`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>
        <DataTable
          caption="פעילות קבוצתית"
          columns={columns}
          rows={rows}
          rowKey={(r) => r.registrationId}
          onRowClick={open}
          sort={sort}
          onSort={onSort}
          empty={<EmptyState title="אין פעילות להצגה" text={filter === 'all' ? 'החבר טרם נרשם לסדנאות או לאירועים. ניתן לרשום אותו מכרטיס הסדנה.' : 'אין רשומות התואמות לסינון.'} />}
        />
      </Card>
      <Dialog open={!!viewing} onOpenChange={(o) => !o && setViewing(null)} title={viewing?.workshopName ?? ''} wide
        footer={<><Button variant="primary" onClick={() => viewing && nav(`/workshops/${viewing.workshopId}`)}>לכרטיס הפעילות</Button><Button onClick={() => setViewing(null)}>סגירה</Button></>}>
        {viewing?.details && (
          <div className="space-y-3 text-sm">
            <p>
              נרשם {fmtDateTime(viewing.registeredAt)} ({viewing.details.source === 'PUBLIC' ? 'דרך האתר' : 'בידי הצוות'}).
              {viewing.registrationStatus === 'CANCELLED' && ` בוטל ${fmtDate(viewing.cancelledAt)}${viewing.details.cancelReason ? `: ${viewing.details.cancelReason}` : ''}.`}
            </p>
            <div>
              <h3 className="font-semibold">מפגשים</h3>
              {!viewing.details.sessions.length && <p className="text-slate-500">מועד טרם נקבע.</p>}
              <ul>{viewing.details.sessions.map((s) => <li key={s.date}>{fmtDate(s.date)}: {attendanceLabel[s.attendance]}{s.confirmed ? ' · אישר/ה השתתפות' : ''}</li>)}</ul>
            </div>
            {viewing.details.answers.length > 0 && (
              <div>
                <h3 className="font-semibold">תשובות בהרשמה</h3>
                <dl>{viewing.details.answers.map((a, i) => <div key={i} className="py-1"><dt className="text-xs text-slate-500">{a.question}</dt><dd>{a.answer ?? '—'}</dd></div>)}</dl>
              </div>
            )}
          </div>
        )}
      </Dialog>
      <ScholarshipSection memberId={memberId} />
      <MutualSection memberId={memberId} />
      <ShabbatSection memberId={memberId} />
    </div>
  );
}

export function PreferencesTab({ member }: { member: Member }) {
  const [channel, setChannel] = useState<string>(member.preferredChannel);
  const save = useAction((c: string) => api.patch(`/members/${member.id}/preferences`, { preferredChannel: c }), { success: 'ההעדפה נשמרה' });
  return (
    <Card className="max-w-xl p-5">
      <fieldset>
        <legend className="mb-2 text-sm font-medium text-slate-700">ערוץ תקשורת מועדף</legend>
        <div className="flex gap-6">
          {[
            ['SMS', 'SMS'],
            ['EMAIL', 'מייל'],
          ].map(([v, l]) => (
            <label key={v} className="inline-flex cursor-pointer items-center gap-2 text-sm">
              <input type="radio" name="channel" className="size-4 accent-teal-600" checked={channel === v} onChange={() => setChannel(v)} />
              {l}
            </label>
          ))}
        </div>
      </fieldset>
      <p className="mt-3 text-xs text-slate-500">ההעדפה נשמרת בלבד. במערכת זו לא נשלחות הודעות בפועל.</p>
      <Button variant="primary" className="mt-4" loading={save.isPending} disabled={channel === member.preferredChannel} onClick={() => save.mutate(channel)}>
        שמירה
      </Button>
    </Card>
  );
}

export function RestrictionsTab({ memberId }: { memberId: number }) {
  const q = useQuery({ queryKey: ['member-restrictions', memberId], queryFn: () => api.get<Restriction[]>(`/members/${memberId}/restrictions`) });
  const workshops = useQuery({ queryKey: ['workshops', 'all'], queryFn: () => api.get<Workshop[]>('/workshops') });
  const [adding, setAdding] = useState(false);
  const [scope, setScope] = useState<'GENERAL' | 'KIND' | 'WORKSHOP'>('GENERAL');
  const [kind, setKind] = useState('WORKSHOP');
  const [workshopId, setWorkshopId] = useState('');
  const [reason, setReason] = useState('');
  const [formError, setFormError] = useState('');
  const [removing, setRemoving] = useState<Restriction | null>(null);

  const add = useAction(() => api.post(`/members/${memberId}/restrictions`, { workshopId: scope === 'WORKSHOP' ? Number(workshopId) : null, kind: scope === 'KIND' ? kind : null, reason }), {
    success: 'ההגבלה נוספה',
    onSuccess: () => { setAdding(false); setReason(''); setWorkshopId(''); setScope('GENERAL'); },
  });
  const remove = useAction((r: Restriction) => api.del(`/members/${memberId}/restrictions/${r.id}`), {
    success: 'ההגבלה הוסרה',
    onSuccess: () => setRemoving(null),
  });

  if (q.isLoading) return <Spinner />;
  if (q.error) return <ErrorBlock error={q.error} onRetry={() => q.refetch()} />;

  const columns: Column<Restriction>[] = [
    { key: 'scope', header: 'סוג הגבלה', cell: (r) => (r.scope === 'GENERAL' ? 'חסימה מכל הסדנאות והאירועים' : r.scope === 'KIND' ? `חסימה מכל ${r.kind === 'EVENT' ? 'האירועים' : 'הסדנאות'}` : `חסימה מהפעילות: ${r.workshopName}`) },
    { key: 'reason', header: 'סיבה', cell: (r) => r.reason ?? '—' },
    { key: 'created', header: 'נוספה בתאריך', cell: (r) => fmtDate(r.createdAt) },
    { key: 'status', header: 'מצב', cell: (r) => (r.active ? <Badge tone="red">פעילה</Badge> : <Badge>הוסרה {fmtDate(r.removedAt)}</Badge>) },
    { key: 'act', header: 'פעולה', cell: (r) => (r.active ? <Button size="sm" variant="danger" onClick={() => setRemoving(r)}>הסר הגבלה</Button> : null) },
  ];

  const submit = () => {
    if (scope === 'WORKSHOP' && !workshopId) return setFormError('יש לבחור סדנה');
    setFormError('');
    add.mutate();
  };

  return (
    <Card>
      <div className="flex items-center justify-between border-b border-slate-200 p-3">
        <h2 className="font-semibold text-slate-900">הגבלות הרשמה</h2>
        <Button variant="primary" size="sm" onClick={() => setAdding(true)}>
          <Plus className="size-4" aria-hidden /> הוסף הגבלה
        </Button>
      </div>
      <DataTable caption="הגבלות הרשמה" columns={columns} rows={q.data ?? []} rowKey={(r) => r.id} empty={<EmptyState title="אין הגבלות" text="לחבר אין הגבלות הרשמה." />} />

      <Dialog
        open={adding}
        onOpenChange={setAdding}
        title="הוספת הגבלת הרשמה"
        footer={
          <>
            <Button variant="primary" loading={add.isPending} onClick={submit}>הוספה</Button>
            <Button onClick={() => setAdding(false)} disabled={add.isPending}>ביטול</Button>
          </>
        }
      >
        <div className="space-y-4">
          <fieldset>
            <legend className="mb-1 text-sm font-medium text-slate-700">סוג ההגבלה</legend>
            <div className="space-y-1.5">
              <label className="flex items-center gap-2 text-sm"><input type="radio" name="scope" className="accent-teal-600" checked={scope === 'GENERAL'} onChange={() => setScope('GENERAL')} /> חסימה כללית מכל הסדנאות והאירועים</label>
              <label className="flex items-center gap-2 text-sm"><input type="radio" name="scope" className="accent-teal-600" checked={scope === 'KIND'} onChange={() => setScope('KIND')} /> חסימה מסוג פעילות (כל הסדנאות או כל האירועים)</label>
              <label className="flex items-center gap-2 text-sm"><input type="radio" name="scope" className="accent-teal-600" checked={scope === 'WORKSHOP'} onChange={() => setScope('WORKSHOP')} /> חסימה מפעילות ספציפית שטרם התקיימה</label>
            </div>
          </fieldset>
          {scope === 'KIND' && (
            <Field label="סוג הפעילות">
              <Select value={kind} onChange={(e) => setKind(e.target.value)}>
                <option value="WORKSHOP">סדנאות</option>
                <option value="EVENT">אירועים</option>
              </Select>
            </Field>
          )}
          {scope === 'WORKSHOP' && (
            <Field label="פעילות" required error={formError}>
              <Select value={workshopId} onChange={(e) => setWorkshopId(e.target.value)}>
                <option value="">בחירת סדנה...</option>
                {(workshops.data ?? [])
                  .filter((w) => w.status !== 'FINISHED' && w.status !== 'CANCELLED' && (!w.endDate || w.endDate >= todayStr()))
                  .map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
              </Select>
            </Field>
          )}
          <Field label="סיבה (אופציונלי)">
            <Textarea className="min-h-20" value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
        </div>
      </Dialog>
      <ConfirmDialog
        open={!!removing}
        onOpenChange={(o) => !o && setRemoving(null)}
        title="הסרת הגבלה"
        description="לאחר ההסרה החבר יוכל להירשם. ההגבלה תישמר בהיסטוריה."
        confirmLabel="הסר הגבלה"
        loading={remove.isPending}
        onConfirm={() => removing && remove.mutate(removing)}
      />
    </Card>
  );
}

type AnyException = {
  id: string;
  type: ExceptionRow['type'] | TreatmentExceptionRow['type'];
  title: string;
  date: string;
  details: string | null;
  treatmentId?: number;
};

const exceptionLabel: Record<AnyException['type'], { text: string; tone: 'amber' | 'red' | 'gray' }> = {
  CANCELLATION: { text: 'ביטול השתתפות (בידי החבר)', tone: 'amber' },
  ABSENCE: { text: 'אי-הגעה', tone: 'red' },
  TREATMENT_LATE_PAYMENT: { text: 'שפ״ח: איחור בתשלום', tone: 'amber' },
  TREATMENT_VIOLATION: { text: 'שפ״ח: השהיה בעקבות הפרה', tone: 'red' },
  TREATMENT_MANUAL: { text: 'שפ״ח: חריגה ידנית', tone: 'gray' },
  SHABBAT_DECLINED: { text: 'סעודת שבת: אישר וביטל', tone: 'amber' },
  SHABBAT_NO_SHOW: { text: 'סעודת שבת: אישר ולא הגיע', tone: 'red' },
  MANUAL: { text: 'חריגה ידנית', tone: 'gray' },
};

export function ExceptionsTab({ memberId }: { memberId: number }) {
  const nav = useNavigate();
  const q = useQuery({ queryKey: ['member-exceptions', memberId], queryFn: () => api.get<ExceptionRow[]>(`/members/${memberId}/exceptions`) });
  const canT = useCan('treatments', 1);
  const canAdd = useCan('members');
  const [adding, setAdding] = useState(false);
  const [text, setText] = useState('');
  const [date, setDate] = useState(todayStr());
  const add = useAction(() => api.post(`/members/${memberId}/manual-exceptions`, { text, date }), { success: 'החריגה נוספה', onSuccess: () => { setAdding(false); setText(''); } });
  const tq = useQuery({ queryKey: ['member-treatment-exceptions', memberId], queryFn: () => api.get<TreatmentExceptionRow[]>(`/members/${memberId}/treatment-exceptions`), enabled: canT });
  if (q.isLoading || tq.isLoading) return <Spinner />;
  if (q.error || tq.error) return <ErrorBlock error={q.error ?? tq.error} onRetry={() => { void q.refetch(); void tq.refetch(); }} />;

  const rows: AnyException[] = [
    ...(q.data ?? []).map((r) => ({ id: r.id, type: r.type, title: r.workshopName, date: r.date, details: r.details })),
    ...(tq.data ?? []).map((r) => ({ id: r.id, type: r.type, title: `תהליך שפ״ח #${r.treatmentId}`, date: r.date, details: r.details, treatmentId: r.treatmentId })),
  ].sort((a, b) => b.date.localeCompare(a.date));

  const columns: Column<AnyException>[] = [
    { key: 'w', header: 'שם הסדנה / התהליך', cell: (r) => r.title },
    { key: 'd', header: 'תאריך', cell: (r) => (r.type === 'ABSENCE' || r.type === 'MANUAL' || r.type.startsWith('SHABBAT') ? fmtDate(r.date) : fmtDateTime(r.date)) },
    { key: 't', header: 'סוג חריגה', cell: (r) => <Badge tone={exceptionLabel[r.type].tone}>{exceptionLabel[r.type].text}</Badge> },
    { key: 'x', header: 'פרטים נוספים', cell: (r) => r.details ?? '—' },
    { key: 'a', header: 'פעולה', cell: (r) => (r.treatmentId ? <Button size="sm" onClick={() => nav(`/treatments/${r.treatmentId}`)}>פתח כרטיס שפ״ח</Button> : null) },
  ];
  const count = (types: string[]) => rows.filter((r) => types.includes(r.type)).length;
  return (
    <Card>
      <div className="flex flex-wrap gap-2 border-b border-slate-200 p-3" aria-label="ספירת חריגות">
        <Badge tone="amber">ביטולים של החבר: {count(['CANCELLATION'])}</Badge>
        <Badge tone="red">אי-הגעות: {count(['ABSENCE'])}</Badge>
        <Badge tone="amber">סעודות שבת: {count(['SHABBAT_DECLINED', 'SHABBAT_NO_SHOW'])}</Badge>
        <Badge tone="gray">חריגות שפ״ח: {count(['TREATMENT_LATE_PAYMENT', 'TREATMENT_VIOLATION', 'TREATMENT_MANUAL'])}</Badge>
        <Badge tone="gray">ידניות: {count(['MANUAL'])}</Badge>
        <Button size="sm" className="ms-auto" disabled={!canAdd} onClick={() => { setDate(todayStr()); setAdding(true); }}><Plus className="size-4" aria-hidden /> הוסף חריגה</Button>
      </div>
      <InlineAlert tone="blue">
        <span className="block">החריגות נגזרות מביטולים שהחבר עשה בעצמו (מקישור התזכורת או מדף "האירועים שלי"), מהיעדרויות שסומנו בפועל במפגשים, ומחריגות שנרשמו בתהליכי שפ״ח. אי-הגעה נרשמת רק כשסומן "לא הגיע".</span>
      </InlineAlert>
      <DataTable caption="חריגות" columns={columns} rows={rows} rowKey={(r) => r.id} empty={<EmptyState title="אין חריגות" text="לא נרשמו ביטולים, היעדרויות או חריגות אחרות." />} />
      <Dialog open={adding} onOpenChange={(o) => !o && !add.isPending && setAdding(false)} title="חריגה ידנית"
        footer={<><Button variant="primary" loading={add.isPending} disabled={!text.trim()} onClick={() => add.mutate(undefined)}>שמירה</Button><Button onClick={() => setAdding(false)}>ביטול</Button></>}>
        <div className="space-y-3">
          <Field label="תאריך"><input type="date" className="rounded-md border border-slate-300 px-3 py-2 text-sm" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
          <Field label="תיאור החריגה" required><Textarea className="min-h-24" value={text} onChange={(e) => setText(e.target.value)} /></Field>
        </div>
      </Dialog>
    </Card>
  );
}

/** טאב "שירותים סוציאליים": שלושה אזורים, כל אחד טבלה: שפ״ח, ליווי עו״ס ופניות (כולל שהסתיימו) */
export function SocialServicesTab({ member }: { member: Member }) {
  const nav = useNavigate();
  const canT = useCan('treatments', 1);
  const canS = useCan('socialWork', 1);
  const canR = useCan('requests', 1);
  const canFamily = useCan('family', 1);
  const q = useQuery({ queryKey: ['member-treatments', member.id], queryFn: () => api.get<Treatment[]>(`/members/${member.id}/treatments`), enabled: canT });
  const sw = useQuery({ queryKey: ['member-social-work', member.id], queryFn: () => api.get<SocialProcess[]>(`/members/${member.id}/social-work`), enabled: canS });
  const rq = useQuery({ queryKey: ['member-service-requests', member.id], queryFn: () => api.get<ServiceRequest[]>(`/members/${member.id}/service-requests`), enabled: canR });
  const notes = useQuery({ queryKey: ['member-notes', member.id], queryFn: () => api.get<MemberNote[]>(`/members/${member.id}/notes`), enabled: canS });
  const intakes = useQuery({
    queryKey: ['member-intakes', member.id],
    queryFn: () => api.get<{ meta: { statuses?: Record<string, string> }; items: { id: number; date: string; socialWorker: string; status: string }[] }>(`/treatment-intakes?memberId=${member.id}`),
    enabled: canT,
  });
  const [noteOpen, setNoteOpen] = useState(false);
  const [noteText, setNoteText] = useState('');
  const [noteError, setNoteError] = useState('');
  const addNote = useAction(() => api.post(`/members/${member.id}/notes`, { text: noteText }), {
    success: 'ההערה נשמרה', onSuccess: () => { setNoteOpen(false); setNoteText(''); setNoteError(''); },
  });
  if (q.isLoading || sw.isLoading || rq.isLoading) return <Spinner />;
  const err = q.error ?? sw.error ?? rq.error;
  if (err) return <ErrorBlock error={err} onRetry={() => { void q.refetch(); void sw.refetch(); void rq.refetch(); }} />;
  if (!canT && !canS && !canR) return <Card><EmptyState title="אין הרשאה לצפות במידע הסוציאלי" text="המידע הסוציאלי של החבר מוצג רק לתפקידים עם גישה אליו." /></Card>;

  const openT = (t: Treatment) => nav(`/treatments/${t.id}`);
  const tCols: Column<Treatment>[] = [
    { key: 'id', header: 'מזהה תהליך', cell: (t) => `#${t.id}` },
    { key: 'th', header: 'מטפל', cell: (t) => t.therapist?.fullName ?? <span className="text-slate-400">טרם נבחר</span> },
    { key: 'tr', header: 'מסלול', cell: (t) => trackLabel[t.track] },
    { key: 'sd', header: 'תאריך התחלה', cell: (t) => fmtDate(t.startDate) },
    { key: 's', header: 'סטטוס', cell: (t) => <Badge tone={treatmentStatusTone(t.status)}>{treatmentStatusLabel[t.status]}</Badge> },
    { key: 'h', header: 'פגישות שהתקיימו', cell: (t) => t.heldSessions },
    { key: 'a', header: 'פגישות מאושרות', cell: (t) => t.approvedSessions },
    { key: 'o', header: 'פעולה', cell: (t) => <Button size="sm" onClick={(e) => { e.stopPropagation(); openT(t); }}>פתח כרטיס שפ״ח</Button> },
  ];
  const openR = (r: ServiceRequest) => nav(`/requests/${r.id}`);
  const rCols: Column<ServiceRequest>[] = [
    { key: 'id', header: 'מספר פנייה', cell: (r) => `#${r.id}` },
    { key: 'd', header: 'תאריך פתיחה', cell: (r) => fmtDate(r.openedAt) },
    { key: 't', header: 'סוג', cell: (r) => requestTypeLabel[r.type] },
    { key: 'su', header: 'נושא', cell: (r) => r.subject },
    { key: 'as', header: 'אחראי', cell: (r) => r.assignee ?? '—' },
    { key: 's', header: 'סטטוס', cell: (r) => <Badge tone={requestStatusTone(r.status)}>{requestStatusLabel[r.status]}</Badge> },
    { key: 'o', header: 'פעולה', cell: (r) => <Button size="sm" onClick={(e) => { e.stopPropagation(); openR(r); }}>פתח פנייה</Button> },
  ];
  const noteCols: Column<MemberNote>[] = [
    { key: 'd', header: 'תאריך', cell: (n) => fmtDateTime(n.createdAt) },
    { key: 'a', header: 'נכתב על ידי', cell: (n) => n.author ?? '—' },
    { key: 't', header: 'הערה', cell: (n) => <span className="whitespace-pre-line">{n.text}</span> },
  ];
  const hasOpenT = (q.data ?? []).some((t) => t.status !== 'FINISHED');

  const Section = ({ title, button, children, hidden }: { title: string; button: ReactNode; children: ReactNode; hidden?: boolean }) => hidden ? null : (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 p-3">
        <h2 className="font-semibold text-slate-900">{title}</h2>
        {button}
      </div>
      {children}
    </Card>
  );
  return (
    <div className="space-y-5">
      <Section hidden={!canT} title="תהליכי שפ״ח (ליווי טיפול פסיכולוגי חיצוני)" button={
        <Button variant="primary" size="sm" disabled={hasOpenT} title={hasOpenT ? 'לחבר כבר קיים תהליך שפ״ח שטרם הסתיים' : undefined} onClick={() => nav(`/treatments/new?memberId=${member.id}`)}>
          <Plus className="size-4" aria-hidden /> פתח תהליך שפ״ח חדש
        </Button>}>
        <DataTable caption="תהליכי שפ״ח של החבר" columns={tCols} rows={q.data ?? []} rowKey={(t) => t.id} onRowClick={openT} empty={<EmptyState title="אין תהליכי שפ״ח" text="לחבר לא נפתח תהליך ליווי טיפול פסיכולוגי." />} />
      </Section>
      <Section hidden={!canT || !intakes.data?.items.length} title="אינטייק לשפ״ח" button={null}>
        <ul className="divide-y divide-slate-100 text-sm">
          {intakes.data?.items.map((i) => (
            <li key={i.id} className="flex flex-wrap items-center gap-2 p-3">
              <Link className="font-medium text-teal-700 hover:underline" to={`/treatments/intakes/${i.id}`}>אינטייק מ-{fmtDate(i.date)}</Link>
              <span>עו״סית: {i.socialWorker}</span>
              <Badge>{intakes.data!.meta.statuses?.[i.status] ?? i.status}</Badge>
            </li>
          ))}
        </ul>
      </Section>
      {canS && <CareSection member={member} archived={sw.data ?? []} />}
      <Section hidden={!canR} title="פניות ובקשות סיוע" button={<Button variant="primary" size="sm" onClick={() => nav(`/requests/new?memberId=${member.id}`)}><Plus className="size-4" aria-hidden /> פנייה חדשה</Button>}>
        <DataTable caption="פניות ובקשות סיוע של החבר" columns={rCols} rows={rq.data ?? []} rowKey={(r) => r.id} onRowClick={openR} empty={<EmptyState title="אין פניות" />} />
      </Section>
      {canFamily && <MediationSection member={member} />}
      <Section hidden={!canS} title="הערות העו״סית בכרטיס החבר" button={<Button variant="primary" size="sm" onClick={() => { setNoteError(''); setNoteOpen(true); }}><Plus className="size-4" aria-hidden /> הוסף הערה</Button>}>
        <DataTable caption="הערות עו״סית" columns={noteCols} rows={notes.data ?? []} rowKey={(n) => n.id} empty={<EmptyState title="אין הערות" text="הערות שהעו״סית כותבת ישירות בכרטיס החבר." />} />
      </Section>
      <Dialog open={noteOpen} onOpenChange={(o) => !o && !addNote.isPending && setNoteOpen(false)} title="הערה חדשה"
        footer={<><Button variant="primary" loading={addNote.isPending} onClick={() => (noteText.trim() ? addNote.mutate(undefined) : setNoteError('יש להזין טקסט'))}>שמירה</Button><Button onClick={() => setNoteOpen(false)} disabled={addNote.isPending}>ביטול</Button></>}>
        <div className="space-y-4">
          <Field label="הערה" required error={noteError}><Textarea className="min-h-28" value={noteText} onChange={(e) => { setNoteText(e.target.value); setNoteError(''); }} /></Field>
          <p className="text-xs text-slate-500">ההערה נשמרת בטבלה נפרדת ואינה מופיעה בטבלת החברים הראשית.</p>
        </div>
      </Dialog>
    </div>
  );
}

interface ReceivedRow { key: string; kind: string; period: string; amount: number | null; state: string }

/** קוביה אחת "מלגות שקיבל", בלי חלוקה פנימית: מלגות סיוע (למי שרואה כספים) ותכנית המלגות לסטודנטים, בטבלה אחת */
function ScholarshipsReceived({ memberId }: { memberId: number }) {
  const canFinance = useCan('finance', 1);
  const canWorkshops = useCan('workshops', 1);
  const aid = useQuery({ queryKey: ['member-received', memberId], queryFn: () => api.get<{ id: number; month: string; kind: string; amount: number | null; paidDate: string | null; dueDate: string }[]>(`/finance/members/${memberId}/received`), enabled: canFinance });
  const program = useQuery({ queryKey: ['member-scholarships', memberId], queryFn: () => api.get<MemberScholarship[]>(`/members/${memberId}/scholarships`), enabled: canWorkshops });
  if (!canFinance && !canWorkshops) return null;
  const rows: ReceivedRow[] = [
    ...(aid.data ?? []).map((r) => ({ key: `a${r.id}`, kind: r.kind, period: r.month, amount: r.amount, state: r.paidDate ? `שולם ${fmtDate(r.paidDate)}` : `מתוכנן ל-${fmtDate(r.dueDate)}` })),
    ...(program.data ?? []).map((r) => ({ key: `p${r.cycleId}`, kind: 'תכנית מלגות לסטודנטים', period: `${r.cycleName} ${r.year}`, amount: r.total, state: r.status === 'ACTIVE' ? 'משתתף' : 'יצא מהמחזור' })),
  ];
  const loading = aid.isLoading || program.isLoading;
  const error = aid.error ?? program.error;
  return (
    <Card>
      <h2 className="border-b border-slate-200 p-3 font-semibold text-slate-900">מלגות שקיבל</h2>
      {loading ? <Spinner /> : error ? <ErrorBlock error={error} onRetry={() => { aid.refetch(); program.refetch(); }} /> : (
        <DataTable caption="מלגות שקיבל" rows={rows} rowKey={(r) => r.key} empty={<EmptyState title="לא קיבל מלגות" />} columns={[
          { key: 'k', header: 'סוג', cell: (r) => r.kind },
          { key: 'm', header: 'חודש / מחזור', cell: (r) => r.period },
          { key: 'a', header: 'סכום', cell: (r) => (r.amount === null ? '—' : fmtMoney(r.amount)) },
          { key: 's', header: 'מצב', cell: (r) => r.state },
        ]} />
      )}
    </Card>
  );
}

export function LedgerTab({ memberId }: { memberId: number }) {
  return (
    <div className="space-y-4">
      <WorkshopPaymentsSection memberId={memberId} />
      <CopaySection memberId={memberId} />
      <ScholarshipsReceived memberId={memberId} />
    </div>
  );
}

/** כספים ששילם: השתתפות עצמית בשפ״ח, נגזרת מדיווחים מאושרים */
function CopaySection({ memberId }: { memberId: number }) {
  const nav = useNavigate();
  const canT = useCan('treatments', 1);
  const q = useQuery({ queryKey: ['member-treatment-copay', memberId], queryFn: () => api.get<MemberCopayRow[]>(`/members/${memberId}/treatment-copay`), enabled: canT });
  if (!canT) return <Card><EmptyState title="אין הרשאה לצפות בנתוני שפ״ח" text="השתתפות עצמית בשפ״ח מוצגת רק לתפקידים עם גישה לשפ״ח." /></Card>;
  if (q.isLoading) return <Spinner />;
  if (q.error) return <ErrorBlock error={q.error} onRetry={() => q.refetch()} />;
  const rows = q.data ?? [];
  const pending = rows.filter((r) => r.status === 'PENDING').reduce((s, r) => s + r.amount, 0);
  const columns: Column<MemberCopayRow>[] = [
    { key: 'p', header: 'חודש', cell: (r) => r.period },
    { key: 't', header: 'תהליך', cell: (r) => `#${r.treatmentId}` },
    { key: 'th', header: 'מטפל', cell: (r) => r.therapistName },
    { key: 'a', header: 'סכום השתתפות עצמית', cell: (r) => fmtMoney(r.amount) },
    { key: 's', header: 'סטטוס תשלום', cell: (r) => <Badge tone={r.status === 'PAID' ? 'green' : 'amber'}>{copayPaymentLabel[r.status]}</Badge> },
    { key: 'o', header: 'פעולה', cell: (r) => <Button size="sm" onClick={() => nav(`/treatments/${r.treatmentId}`)}>פתח כרטיס שפ״ח</Button> },
  ];
  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 p-3">
        <h2 className="font-semibold text-slate-900">השתתפות עצמית בשפ״ח</h2>
        <Badge tone={pending > 0 ? 'amber' : 'green'}>יתרה שטרם שולמה: {fmtMoney(pending)}</Badge>
      </div>
      <DataTable caption="השתתפות עצמית בשפ״ח" columns={columns} rows={rows} rowKey={(r) => r.reportId} empty={<EmptyState title="אין נתוני השתתפות עצמית" text="הנתונים נגזרים מדיווחים חודשיים מאושרים בתהליכי שפ״ח." />} />
      <p className="border-t border-slate-100 px-3 py-2 text-xs text-slate-500">הסכומים כאן לצורכי מעקב בלבד.</p>
    </Card>
  );
}

interface MemberScholarship { cycleId: number; cycleName: string; year: number; participation: 'FULL' | 'WINTER' | 'SUMMER'; status: string; attended: number; held: number; percent: number; total: number }

/** השתתפות בתכנית המלגות לסטודנטים, כולל סכום הזכאות */
interface MemberStudy { isMember: boolean; club: { status: string; joinedAt: string; leftAt: string | null } | null; pendingCandidacy: boolean; points: { since: string | null; balance: number; items: { date: string; label: string; series: string | null; seriesId: number | null; points: number }[]; vouchers: { id: number; name: string; date: string; points: number; status: string }[] } | null; votes: { id: number; date: string; items: string[]; freeText: string | null }[]; series: { registrationId: number; name: string; year: number; seasonLabel: string; status: string; attended: number; held: number; seriesId: number; seriesStatus: string; scholarship: number | null; points: number }[] }

/** צא ולמד: מצב המועדון והסדרות של החבר */
export const useMemberStudy = (memberId: number, enabled: boolean) => useQuery({ queryKey: ['study', 'member', memberId], queryFn: () => api.get<MemberStudy>(`/members/${memberId}/study`), enabled });

const voucherState: Record<string, string> = { PENDING: 'ממתין', DELIVERED: 'נשלח לחבר', REDEEMED: 'מומש', EXPIRED: 'פג תוקף', CANCELLED: 'בוטל' };

/** לשונית "צא ולמד" בכרטיס חבר מועדון: פרטים, סדרות, חשבון נקודות, שוברים והצבעות */
export function StudyTab({ memberId }: { memberId: number }) {
  const q = useMemberStudy(memberId, true);
  const d = q.data;
  if (q.isLoading) return <Spinner />;
  if (q.error || !d) return <ErrorBlock error={q.error} onRetry={() => q.refetch()} />;
  const columns: Column<MemberStudy['series'][number]>[] = [
    { key: 'n', header: 'סדרה', cell: (r) => <Link className="text-teal-700 hover:underline" to={`/study/series/${r.seriesId}`}>{r.name}</Link> },
    { key: 'y', header: 'שנה ועונה', cell: (r) => `${r.seasonLabel} ${r.year}` },
    { key: 'a', header: 'נוכחות', cell: (r) => `${r.attended} מתוך ${r.held}` },
    { key: 'g', header: 'מלגה שקיבל', cell: (r) => (r.scholarship === null ? <span className="text-slate-500">{r.seriesStatus === 'FINISHED' ? 'אין שורה בטבלה' : 'תחושב בסיום הסדרה'}</span> : fmtMoney(r.scholarship)) },
    { key: 'p', header: 'נקודות שצבר', cell: (r) => {
      const rows = d.points?.items.filter((i) => i.seriesId === r.seriesId) ?? [];
      return rows.length ? <details><summary className="cursor-pointer text-teal-700">{r.points}</summary><ul className="mt-1 space-y-0.5 text-xs text-slate-600">{rows.map((i, n) => <li key={n}>{fmtDate(i.date)} · {i.label}: {i.points}</li>)}</ul></details> : r.points;
    } },
    { key: 's', header: 'סטטוס', cell: (r) => (r.status === 'APPROVED' ? 'משתתף' : 'ממתין לאישור') },
  ];
  const earned = d.points?.items.reduce((n, i) => n + i.points, 0) ?? 0;
  const spent = d.points?.vouchers.reduce((n, v) => n + v.points, 0) ?? 0;
  return (
    <div className="divide-y divide-slate-100">
      <section className="p-4">
        <h3 className="mb-2 text-sm font-semibold text-slate-900">פרטים</h3>
        {d.club && <p className="text-sm">{d.club.status === 'ACTIVE' ? 'חבר/ת מועדון פעיל/ה' : `חבר/ת מועדון לא פעיל/ה (עזב/ה ${fmtDate(d.club.leftAt)})`} · תאריך הצטרפות למועדון: {fmtDate(d.club.joinedAt)}</p>}
      </section>
      <section>
        <h3 className="p-4 pb-0 text-sm font-semibold text-slate-900">סדרות שלקח/ה בהן חלק</h3>
        <DataTable caption="סדרות צא ולמד" columns={columns} rows={d.series} rowKey={(r) => r.registrationId} empty={<EmptyState title="לא נרשם לסדרות" />} />
        <p className="px-4 pb-3 text-xs text-slate-500">נקודות הנוכחות והמשוב מחושבות אוטומטית. בונוס המעורבות ידני.</p>
      </section>
      {d.points && (
        <section className="p-4">
          <h3 className="mb-2 text-sm font-semibold text-slate-900">חשבון נקודות</h3>
          <ul className="space-y-0.5 text-sm">
            <li>נקודות שצבר: <b>{earned}</b></li>
            <li>נקודות שקנה בהן שוברים: <b>{spent}</b></li>
            <li>יתרה: <b>{d.points.balance}</b>{d.points.since ? ` (מאז ${fmtDate(d.points.since)})` : ''}</li>
          </ul>
          <p className="mt-2 text-xs text-slate-500">כאן מתועד גם איפוס הנקודות כשיתרחש, ומתחתיו מתחיל חשבון חדש. פירוט הצבירה של כל סדרה מופיע בטבלת הסדרות, ליד "נקודות שצבר".</p>
          {d.points.items.some((i) => i.seriesId === null) && (
            <div className="mt-2 text-sm"><h4 className="font-semibold text-slate-800">שונות</h4>
              <ul className="text-slate-700">{d.points.items.filter((i) => i.seriesId === null).map((i, n) => <li key={n}>{fmtDate(i.date)} · {i.label}: {i.points}</li>)}</ul></div>
          )}
        </section>
      )}
      {d.points && (
        <section className="p-4">
          <h3 className="mb-2 text-sm font-semibold text-slate-900">שוברים</h3>
          <ul className="space-y-1 text-sm">{d.points.vouchers.map((v) => <li key={v.id}>{fmtDate(v.date)} · {v.name} · {v.points} נקודות · {voucherState[v.status] ?? v.status}</li>)}{!d.points.vouchers.length && <li className="text-slate-500">עוד לא קנה שוברים</li>}</ul>
        </section>
      )}
      <section className="p-4">
        <h3 className="mb-2 text-sm font-semibold text-slate-900">הצבעות שהצביע</h3>
        <ul className="space-y-1 text-sm">{d.votes.map((v) => <li key={v.id}>{fmtDate(v.date.slice(0, 10))} · {v.items.join(', ') || '—'}{v.freeText ? ` · הצעה חופשית: ${v.freeText}` : ''}</li>)}{!d.votes.length && <li className="text-slate-500">עוד לא הצביע</li>}</ul>
      </section>
    </div>
  );
}

function ScholarshipSection({ memberId }: { memberId: number }) {
  const nav = useNavigate();
  const can = useCan('workshops', 1);
  const q = useQuery({ queryKey: ['member-scholarships', memberId], queryFn: () => api.get<MemberScholarship[]>(`/members/${memberId}/scholarships`), enabled: can });
  if (!can) return null;
  const columns: Column<MemberScholarship>[] = [
    { key: 'n', header: 'מחזור', cell: (r) => `${r.cycleName} ${r.year}` },
    { key: 't', header: 'סוג השתתפות', cell: (r) => participationShort[r.participation] },
    { key: 'a', header: 'נוכחות', cell: (r) => `${r.attended} מתוך ${r.held} (${r.percent}%)` },
    { key: 'm', header: 'זכאות למלגה', cell: (r) => fmtMoney(r.total) },
    { key: 's', header: 'סטטוס', cell: (r) => (r.status === 'ACTIVE' ? 'משתתף' : 'יצא מהמחזור') },
  ];
  return (
    <div>
      <h3 className="border-y border-slate-200 p-3 text-sm font-semibold text-slate-900">תכנית מלגות לסטודנטים (לימודים תמורת התנדבות)</h3>
      {q.isLoading ? <Spinner /> : q.error ? <ErrorBlock error={q.error} onRetry={() => q.refetch()} /> : (
        <DataTable caption="השתתפות בתכנית המלגות" columns={columns} rows={q.data ?? []} rowKey={(r) => r.cycleId} onRowClick={(r) => nav(`/scholarships/${r.cycleId}`)} empty={<EmptyState title="לא משתתף בתכנית המלגות" />} />
      )}
    </div>
  );
}

interface MemberMutual { cycleId: number; cycleName: string; year: number; cycleStatus: string; status: string; held: number; attended: number; absences: number; scholarship: number }
function MutualSection({ memberId }: { memberId: number }) {
  const nav = useNavigate();
  const can = useCan('workshops', 1);
  const q = useQuery({ queryKey: ['member-mutual', memberId], queryFn: () => api.get<MemberMutual[]>(`/members/${memberId}/mutual`), enabled: can });
  if (!can) return null;
  const columns: Column<MemberMutual>[] = [
    { key: 'n', header: 'מחזור', cell: (r) => `${r.cycleName} ${r.year}` },
    { key: 'a', header: 'נוכחות', cell: (r) => `${r.attended} מתוך ${r.held}` },
    { key: 'b', header: 'היעדרויות', cell: (r) => r.absences },
    { key: 'm', header: 'מלגה', cell: (r) => fmtMoney(r.scholarship) },
    { key: 's', header: 'סטטוס', cell: (r) => (r.status === 'ACTIVE' ? 'משתתף' : 'יצא מהמחזור') },
  ];
  return (
    <div>
      <h3 className="border-y border-slate-200 p-3 text-sm font-semibold text-slate-900">אלו לאלו</h3>
      {q.isLoading ? <Spinner /> : q.error ? <ErrorBlock error={q.error} onRetry={() => q.refetch()} /> : (
        <DataTable caption="השתתפות באלו לאלו" columns={columns} rows={q.data ?? []} rowKey={(r) => r.cycleId} onRowClick={(r) => nav(`/mutual/${r.cycleId}`)} empty={<EmptyState title="לא משתתף באלו לאלו" />} />
      )}
    </div>
  );
}

interface WorkshopPaymentRow { registrationId: number; workshopId: number; workshopName: string; amount: number; reference: string | null; reportedAt: string }

/** כספים ששילם: השתתפות עצמית בסדנאות ואירועים, כפי שדווחה בהרשמה */
function WorkshopPaymentsSection({ memberId }: { memberId: number }) {
  const nav = useNavigate();
  const q = useQuery({ queryKey: ['member-workshop-payments', memberId], queryFn: () => api.get<WorkshopPaymentRow[]>(`/members/${memberId}/workshop-payments`) });
  if (q.isLoading) return <Spinner />;
  if (q.error) return <ErrorBlock error={q.error} onRetry={() => q.refetch()} />;
  const rows = q.data ?? [];
  const total = rows.reduce((s, r) => s + r.amount, 0);
  const columns: Column<WorkshopPaymentRow>[] = [
    { key: 'd', header: 'תאריך', cell: (r) => fmtDate(r.reportedAt) },
    { key: 'w', header: 'סדנה או אירוע', cell: (r) => r.workshopName },
    { key: 'a', header: 'סכום השתתפות עצמית', cell: (r) => fmtMoney(r.amount) },
    { key: 'r', header: 'אסמכתה', cell: (r) => r.reference ?? '—' },
    { key: 'o', header: 'פעולה', cell: (r) => <Button size="sm" onClick={() => nav(`/workshops/${r.workshopId}`)}>פתח סדנה</Button> },
  ];
  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 p-3">
        <h2 className="font-semibold text-slate-900">השתתפות עצמית בסדנאות ואירועים</h2>
        <Badge tone="blue">סה״כ ששולם: {fmtMoney(total)}</Badge>
      </div>
      <DataTable caption="השתתפות עצמית בסדנאות ואירועים" columns={columns} rows={rows} rowKey={(r) => r.registrationId} empty={<EmptyState title="אין תשלומים מתועדים" text="תשלום מתועד כשהוא מדווח בהרשמה מהאתר. אין עדיין סליקה בתוך המערכת." />} />
    </Card>
  );
}
