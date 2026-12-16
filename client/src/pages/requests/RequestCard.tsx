import ReadOnlyBanner from '../../components/ReadOnlyBanner';
import { useCan, useEditState } from '../../lib/auth';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Pencil } from 'lucide-react';
import { ReactNode, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { MemberCare } from '../care/careShared';
import { useAction } from '../../components/toast';
import {
  Badge, Button, Card, Column, DataTable, Dialog, EmptyState, ErrorBlock, Field, InlineAlert, Input, PageHeader, Select, Spinner, Tabs, TabsContent, TabsList, Textarea,
} from '../../components/ui';
import { api, ApiError } from '../../lib/api';
import {
  decisionLabel, fmtDate, fmtDateTime, modeLabel, priorityLabel, priorityTone, requestEventLabel, requestSourceLabel, requestStatusLabel,
  requestStatusTone, requestTypeLabel, socialStatusLabel, socialStatusTone, todayStr, trackLabel, treatmentStatusLabel, treatmentStatusTone, kindLabel2,
} from '../../lib/format';
import type { RequestEvent, RequestRelated, ServiceRequest, Treatment } from '../../lib/types';
import { useStaff } from './RequestsList';

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs font-medium text-slate-500">{label}</dt>
      <dd className="mt-0.5 whitespace-pre-line text-sm text-slate-900">{children || '—'}</dd>
    </div>
  );
}

// ----- טאב 1: פרטי פנייה -----
function DetailsTab({ r, editing, setEditing }: { r: ServiceRequest; editing: boolean; setEditing: (e: boolean) => void }) {
  const [v, setV] = useState({ type: r.type, subject: r.subject, description: r.description ?? '', openedAt: r.openedAt, source: r.source, priority: r.priority, internalNote: r.internalNote ?? '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = useAction(() => api.put(`/service-requests/${r.id}`, v), {
    success: 'פרטי הפנייה נשמרו',
    silentCodes: ['VALIDATION'],
    onSuccess: () => setEditing(false),
    onError: (e: ApiError) => e.code === 'VALIDATION' && setErrors(e.fields),
  });
  const set = (k: keyof typeof v, val: string) => { setV((p) => ({ ...p, [k]: val })); setErrors((p) => ({ ...p, [k]: '' })); };

  if (editing)
    return (
      <Card className="p-5">
        <form noValidate onSubmit={(e) => { e.preventDefault(); if (!v.subject.trim()) return setErrors({ subject: 'נושא הוא שדה חובה' }); if (!save.isPending) save.mutate(undefined); }} className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Field label="סוג פנייה"><Select value={v.type} onChange={(e) => set('type', e.target.value)}>{Object.entries(requestTypeLabel).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
            <Field label="נושא" required error={errors.subject} className="lg:col-span-2"><Input value={v.subject} onChange={(e) => set('subject', e.target.value)} /></Field>
            <Field label="תיאור" className="sm:col-span-2 lg:col-span-3"><Textarea value={v.description} onChange={(e) => set('description', e.target.value)} /></Field>
            <Field label="תאריך פתיחה"><Input type="date" value={v.openedAt} onChange={(e) => set('openedAt', e.target.value)} /></Field>
            <Field label="מקור"><Select value={v.source} onChange={(e) => set('source', e.target.value)}>{Object.entries(requestSourceLabel).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
            <Field label="עדיפות"><Select value={v.priority} onChange={(e) => set('priority', e.target.value)}>{Object.entries(priorityLabel).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
            <Field label="הערה פנימית" className="sm:col-span-2 lg:col-span-3"><Input value={v.internalNote} onChange={(e) => set('internalNote', e.target.value)} /></Field>
          </div>
          <div className="flex gap-2">
            <Button type="submit" variant="primary" loading={save.isPending}>שמירת שינויים</Button>
            <Button onClick={() => setEditing(false)} disabled={save.isPending}>ביטול</Button>
          </div>
        </form>
      </Card>
    );

  return (
    <Card className="p-5">
      <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
        <Detail label="מספר פנייה">#{r.id}</Detail>
        <Detail label="שם החבר"><Link className="font-medium text-teal-700 hover:underline" to={`/members/${r.memberId}`}>{r.memberName}</Link></Detail>
        <Detail label="תאריך פתיחה">{fmtDate(r.openedAt)}</Detail>
        <Detail label="סוג הפנייה">{requestTypeLabel[r.type]}</Detail>
        <Detail label="נושא">{r.subject}</Detail>
        <Detail label="מקור">{requestSourceLabel[r.source]}</Detail>
        <Detail label="אחראי">{r.assignee}</Detail>
        <Detail label="עדיפות"><Badge tone={priorityTone(r.priority)}>{priorityLabel[r.priority]}</Badge></Detail>
        <Detail label="סטטוס"><Badge tone={requestStatusTone(r.status)}>{requestStatusLabel[r.status]}</Badge></Detail>
        <Detail label="החלטה אחרונה">{r.decision ? decisionLabel[r.decision] : ''}</Detail>
        {r.closeReason && <Detail label="סיבת סגירה / סיכום טיפול">{r.closeReason}</Detail>}
        <div className="sm:col-span-2 lg:col-span-3"><Detail label="תיאור"><span className="whitespace-pre-wrap">{r.description}</span></Detail></div>
        <div className="sm:col-span-2 lg:col-span-3"><Detail label="הערה פנימית">{r.internalNote}</Detail></div>
      </dl>
      <Button className="mt-5" onClick={() => setEditing(true)}><Pencil className="size-4" aria-hidden /> עריכת פרטים</Button>
    </Card>
  );
}

// ----- טאב 2: טיפול בפנייה -----
type Action = 'assign' | 'status' | 'note' | 'contact' | 'decision' | 'link' | 'priority' | 'close' | null;

function HandlingDialogs({ r, action, onClose }: { r: ServiceRequest; action: Action; onClose: () => void }) {
  const staff = useStaff();
  const treatments = useQuery({ queryKey: ['member-treatments', r.memberId], queryFn: () => api.get<Treatment[]>(`/members/${r.memberId}/treatments`), enabled: action === 'link' });
  const [v, setV] = useState({
    assignee: r.assignee ?? '', status: r.status as string, reason: '', text: '', mode: 'PHONE', date: todayStr(), decision: 'SOCIAL_WORK_NEEDED', note: '',
    treatmentId: '', priority: r.priority as string, closeStatus: 'HANDLED',
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (k: keyof typeof v, val: string | boolean) => { setV((p) => ({ ...p, [k]: val })); setErrors((p) => ({ ...p, [k]: '' })); };

  const run = useAction(
    () => {
      const base = `/service-requests/${r.id}`;
      switch (action) {
        case 'assign': return api.post(`${base}/assign`, { assignee: v.assignee });
        case 'status': return api.post(`${base}/status`, { status: v.status, reason: v.reason });
        case 'close': return api.post(`${base}/status`, { status: v.closeStatus, reason: v.reason });
        case 'priority': return api.put(base, { priority: v.priority });
        case 'note': return api.post(`${base}/notes`, { text: v.text });
        case 'contact': return api.post(`${base}/contacts`, { text: v.text, mode: v.mode, date: v.date });
        case 'decision': return api.post(`${base}/decision`, { decision: v.decision, note: v.note });
        default: return api.post(`${base}/link-treatment`, { treatmentId: Number(v.treatmentId) });
      }
    },
    {
      success: 'הפעולה נשמרה ותועדה',
      silentCodes: ['VALIDATION', 'REASON_REQUIRED', 'NO_CHANGE', 'ALREADY_LINKED', 'CROSS_MEMBER'],
      onSuccess: () => onClose(),
      onError: (e: ApiError) => setErrors(e.code === 'VALIDATION' ? e.fields : { _: e.message }),
    },
  );

  const submit = () => {
    const e: Record<string, string> = {};
    if (action === 'assign' && !v.assignee) e.assignee = 'יש לבחור גורם אחראי';
    if (action === 'close' && v.closeStatus === 'CLOSED' && !v.reason.trim()) e.reason = 'בסגירת פנייה יש להזין סיבת סגירה או סיכום טיפול';
    if (action === 'status' && v.status === 'CLOSED' && !v.reason.trim()) e.reason = 'בסגירת פנייה יש להזין סיבת סגירה או סיכום טיפול';
    if ((action === 'note' || action === 'contact') && !v.text.trim()) e.text = 'יש להזין טקסט';
    if (action === 'link' && !v.treatmentId) e.treatmentId = 'יש לבחור תהליך שפ"ח';
    setErrors(e);
    if (!Object.keys(e).length) run.mutate(undefined);
  };

  const titles: Record<Exclude<Action, null>, string> = {
    priority: 'שינוי עדיפות', close: 'סגירת פנייה', assign: 'שיוך גורם אחראי', status: 'עדכון סטטוס', note: 'הוספת הערת טיפול', contact: 'תיעוד שיחה או פגישה', decision: 'קביעת החלטה', link: 'קישור לתהליך שפ״ח קיים',
  };
  return (
    <Dialog open={!!action} onOpenChange={(o) => !o && !run.isPending && onClose()} title={action ? titles[action] : ''} wide
      footer={<><Button variant="primary" loading={run.isPending} onClick={submit}>אישור</Button><Button onClick={onClose} disabled={run.isPending}>ביטול</Button></>}>
      {action && (
        <div className="space-y-4">
          {action === 'assign' && <Field label="גורם אחראי" required error={errors.assignee}><Select value={v.assignee} onChange={(e) => set('assignee', e.target.value)}><option value="">בחירה...</option>{(staff.data?.staff ?? []).map((s) => <option key={s} value={s}>{s}</option>)}</Select></Field>}
          {action === 'priority' && <Field label="עדיפות"><Select value={v.priority} onChange={(e) => set('priority', e.target.value)}>{Object.entries(priorityLabel).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>}
          {action === 'close' && (
            <>
              <Field label="סיום הטיפול"><Select value={v.closeStatus} onChange={(e) => set('closeStatus', e.target.value)}><option value="HANDLED">טופלה</option><option value="REJECTED">נדחתה</option><option value="CLOSED">נסגרה</option></Select></Field>
              <Field label={v.closeStatus === 'CLOSED' ? 'סיבת סגירה / סיכום טיפול' : 'הערה (אופציונלי)'} required={v.closeStatus === 'CLOSED'} error={errors.reason}><Textarea className="min-h-20" value={v.reason} onChange={(e) => set('reason', e.target.value)} /></Field>
            </>
          )}
          {action === 'status' && (
            <>
              <Field label="סטטוס חדש"><Select value={v.status} onChange={(e) => set('status', e.target.value)}>{Object.entries(requestStatusLabel).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
              <Field label={v.status === 'CLOSED' ? 'סיבת סגירה / סיכום טיפול' : 'הערה (אופציונלי)'} required={v.status === 'CLOSED'} error={errors.reason}><Textarea className="min-h-20" value={v.reason} onChange={(e) => set('reason', e.target.value)} /></Field>
            </>
          )}
          {(action === 'note' || action === 'contact') && (
            <>
              {action === 'contact' && (
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="אופן"><Select value={v.mode} onChange={(e) => set('mode', e.target.value)}>{Object.entries(modeLabel).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
                  <Field label="תאריך"><Input type="date" value={v.date} onChange={(e) => set('date', e.target.value)} /></Field>
                </div>
              )}
              <Field label={action === 'note' ? 'הערת טיפול' : 'תיאור השיחה או הפגישה'} required error={errors.text}><Textarea className="min-h-24" value={v.text} onChange={(e) => set('text', e.target.value)} /></Field>
            </>
          )}
          {action === 'decision' && (
            <>
              <Field label="החלטה"><Select value={v.decision} onChange={(e) => set('decision', e.target.value)}>{Object.entries(decisionLabel).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
              <Field label="הערה"><Textarea className="min-h-16" value={v.note} onChange={(e) => set('note', e.target.value)} /></Field>
              <InlineAlert tone="blue">קביעת החלטה אינה סוגרת את הפנייה. את הסטטוס מעדכנים בנפרד.</InlineAlert>
            </>
          )}
          {action === 'link' && (
            <Field label="תהליך שפ״ח של החבר" required error={errors.treatmentId} hint="קישור בלבד. פתיחת שפ״ח חדש מתבצעת במסך שפ״ח, בכפוף לאישור יהודה">
              <Select value={v.treatmentId} onChange={(e) => set('treatmentId', e.target.value)}>
                <option value="">בחירה...</option>
                {(treatments.data ?? []).map((t) => <option key={t.id} value={t.id}>#{t.id} · {trackLabel[t.track]} · {treatmentStatusLabel[t.status]}</option>)}
              </Select>
            </Field>
          )}
          {errors._ && <InlineAlert tone="red">{errors._}</InlineAlert>}
        </div>
      )}
    </Dialog>
  );
}

function HandlingTab({ r }: { r: ServiceRequest }) {
  const [followUp, setFollowUp] = useState(false);
  const canSocial = useCan('socialWork');
  const canTreat = useCan('treatments');
  const canFamily = useCan('family');
  const nav = useNavigate();
  const [action, setAction] = useState<Action>(null);
  return (
    <div className="space-y-4">
      <Card className="p-4">
        <h2 className="mb-3 font-semibold text-slate-900">פעולות טיפול</h2>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => setAction('assign')}>שיוך גורם אחראי</Button>
          <Button onClick={() => setAction('status')}>עדכון סטטוס</Button>
          <Button onClick={() => setAction('note')}>הוספת הערת טיפול</Button>
          <Button onClick={() => setAction('contact')}>תיעוד שיחה או פגישה</Button>
          <Button onClick={() => setAction('decision')}>קביעת החלטה</Button>
          <Button onClick={() => setAction('priority')}>שינוי עדיפות</Button>
          <Button onClick={() => setAction('close')}>סגירת פנייה</Button>
          {(canSocial || canTreat || (canFamily && r.type === 'FAMILY_MEDIATION')) && <Button variant="primary" aria-expanded={followUp} onClick={() => setFollowUp(!followUp)}>פתיחת תהליך המשך</Button>}
        </div>
        {r.decision && <p className="mt-3 text-sm text-slate-700">החלטה אחרונה: <strong>{decisionLabel[r.decision]}</strong></p>}
      </Card>
      {followUp && (canSocial || canTreat || (canFamily && r.type === 'FAMILY_MEDIATION')) && <Card className="p-4">
        <h2 className="mb-3 font-semibold text-slate-900">פתיחת תהליך המשך</h2>
        <div className="flex flex-wrap gap-2">
          {canSocial && <Button variant="primary" onClick={() => nav(`/consultations?new=consultation&member=${r.memberId}&request=${r.id}`)}>פתח ייעוץ קצר</Button>}
          {canSocial && <Button onClick={() => nav(`/plans?new=plan&member=${r.memberId}&request=${r.id}`)}>פתח תכנית אישית</Button>}
          {canTreat && <Button onClick={() => nav(`/treatments/new?memberId=${r.memberId}&requestId=${r.id}`)}>פתח תהליך שפ״ח</Button>}
          {canFamily && r.type === 'FAMILY_MEDIATION' && <Button variant="primary" onClick={() => nav(`/mediations?new=${r.memberId}`)}>פתח כרטיס גישור</Button>}
          {canTreat && <Button onClick={() => setAction('link')}>קשר שפ״ח קיים</Button>}
        </div>
        {canTreat && <p className="mt-2 text-xs text-slate-500">שפ״ח נפתח במסך שפ״ח הקיים, עם כל כללי הפתיחה והאישור (כולל אישור יהודה). לאחר היצירה הוא מקושר לפנייה אוטומטית.</p>}
      </Card>}
      {action && <HandlingDialogs key={action} r={r} action={action} onClose={() => setAction(null)} />}
      <h2 className="font-semibold text-slate-900">היסטוריית פעולות</h2>
      <HistoryTab id={r.id} />
    </div>
  );
}

// ----- טאב 3: היסטוריה -----
function HistoryTab({ id }: { id: number }) {
  const q = useQuery({ queryKey: ['request-events', id], queryFn: () => api.get<RequestEvent[]>(`/service-requests/${id}/events`) });
  if (q.isLoading) return <Spinner />;
  if (q.error) return <ErrorBlock error={q.error} onRetry={() => q.refetch()} />;
  const columns: Column<RequestEvent>[] = [
    { key: 'd', header: 'תאריך ושעה', cell: (e) => fmtDateTime(e.createdAt) },
    { key: 't', header: 'סוג פעולה', cell: (e) => <Badge>{requestEventLabel[e.type] ?? e.type}</Badge> },
    { key: 'x', header: 'תיאור', cell: (e) => e.description },
    { key: 'a', header: 'מבצע הפעולה', cell: (e) => e.performedBy ?? e.actor ?? '—' },
    { key: 's', header: 'סטטוס קודם ← חדש', cell: (e) => (e.toStatus ? `${e.fromStatus ? requestStatusLabel[e.fromStatus] : '—'} ← ${requestStatusLabel[e.toStatus]}` : '—') },
  ];
  return <Card><DataTable caption="היסטוריית פעולות" columns={columns} rows={q.data!} rowKey={(e) => e.id} empty={<EmptyState title="אין פעולות" />} /></Card>;
}

// ----- טאב 4: תהליכים קשורים -----
function RelatedTab({ id, memberId }: { id: number; memberId: number }) {
  const nav = useNavigate();
  const canS = useCan('socialWork', 1);
  const q = useQuery({ queryKey: ['request-related', id], queryFn: () => api.get<RequestRelated>(`/service-requests/${id}/related`) });
  const care = useQuery({ queryKey: ['member-care', memberId], queryFn: () => api.get<MemberCare>(`/members/${memberId}/care`), enabled: canS });
  if (q.isLoading) return <Spinner />;
  if (q.error) return <ErrorBlock error={q.error} onRetry={() => q.refetch()} />;
  const { socialProcesses, treatments } = q.data!;
  type Row = { key: string; kind: string; to: string; id: number; title: string; status: ReactNode; start: string };
  const rows: Row[] = [
    ...(care.data?.plans ?? []).filter((p) => p.requestId === id).map((p) => ({ key: `p${p.id}`, kind: 'תכנית אישית', to: `/plans/${p.id}`, id: p.id, title: p.socialWorker, status: <Badge>{p.status === 'ACTIVE' ? 'פעילה' : p.status === 'DRAFT' ? 'טיוטה' : 'הסתיימה'}</Badge>, start: p.startedAt ?? p.createdAt })),
    ...(care.data?.consultations ?? []).filter((c) => c.requestId === id).map((c) => ({ key: `c${c.id}`, kind: 'ייעוץ קצר', to: `/consultations/${c.id}`, id: c.id, title: c.socialWorker, status: <Badge>{c.status === 'ACTIVE' ? 'פעיל' : 'הסתיים'}</Badge>, start: c.startDate })),
    ...treatments.map((t) => ({ key: `t${t.id}`, kind: 'שפ״ח', to: `/treatments/${t.id}`, id: t.id, title: `${trackLabel[t.track]}${t.therapist ? `, ${t.therapist.fullName}` : ''}`, status: <Badge tone={treatmentStatusTone(t.status)}>{treatmentStatusLabel[t.status]}</Badge>, start: t.startDate })),
    ...socialProcesses.map((p) => ({ key: `s${p.id}`, kind: 'ליווי (ארכיון)', to: `/social-work/${p.id}`, id: p.id, title: p.kinds.map((k) => kindLabel2[k]).join(', '), status: <Badge tone={socialStatusTone(p.status)}>{socialStatusLabel[p.status]}</Badge>, start: p.startDate })),
  ];
  const columns: Column<Row>[] = [
    { key: 'k', header: 'סוג תהליך', cell: (r) => r.kind },
    { key: 'i', header: 'מזהה', cell: (r) => `#${r.id}` },
    { key: 't', header: 'פירוט', cell: (r) => r.title },
    { key: 's', header: 'סטטוס', cell: (r) => r.status },
    { key: 'd', header: 'תאריך', cell: (r) => fmtDate(r.start) },
    { key: 'o', header: 'פעולה', cell: (r) => <Button size="sm" onClick={(e) => { e.stopPropagation(); nav(r.to); }}>פתח כרטיס</Button> },
  ];
  return (
    <Card>
      <DataTable caption="תהליכים קשורים" columns={columns} rows={rows} rowKey={(r) => r.key} onRowClick={(r) => nav(r.to)} empty={<EmptyState title="עדיין לא נוצרו תהליכים מהפנייה" text="בטאב 'טיפול בפנייה' אפשר לפתוח ייעוץ קצר, תכנית אישית או לקשר לשפ״ח." />} />
    </Card>
  );
}

export default function RequestCard() {
  const id = Number(useParams().id);
  const nav = useNavigate();
  const [tab, setTab] = useState('details');
  const [editing, setEditing] = useState(false);
  const { data: r, isLoading, error, refetch } = useQuery({ queryKey: ['service-request', id], queryFn: () => api.get<ServiceRequest>(`/service-requests/${id}`) });
  const readOnly = useEditState().readOnly;
  if (isLoading) return <Spinner />;
  if (error || !r) return <ErrorBlock error={error ?? new Error('הפנייה לא נמצאה')} onRetry={() => refetch()} />;
  const tabs = [
    { value: 'details', label: 'פרטי פנייה' }, { value: 'handling', label: 'טיפול והיסטוריה' }, { value: 'related', label: 'תהליכים קשורים' },
  ];
  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: 'פניות ובקשות סיוע', to: '/requests' }, { label: `פנייה #${r.id}` }]}
        title={<>פנייה #{r.id}: {r.subject}</>}
        subtitle={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <Link className="font-medium text-teal-700 hover:underline" to={`/members/${r.memberId}`}>{r.memberName}</Link>
            <Badge tone={requestStatusTone(r.status)}>{requestStatusLabel[r.status]}</Badge>
            <Badge tone={priorityTone(r.priority)}>{priorityLabel[r.priority]}</Badge>
            <span>{requestTypeLabel[r.type]}</span>
            <span>אחראי: {r.assignee ?? 'לא שויך'}</span>
          </span>
        }
        actions={<><Button disabled={readOnly} onClick={() => { setTab('details'); setEditing(true); }}><Pencil className="size-4" aria-hidden /> עריכה</Button><Button onClick={() => nav('/requests')}><ArrowRight className="size-4" aria-hidden /> חזרה לרשימה</Button></>}
      />
      <>
        <ReadOnlyBanner />
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList tabs={tabs} />
        <TabsContent value="details"><DetailsTab key={editing ? 'e' : 'v'} r={r} editing={editing} setEditing={setEditing} /></TabsContent>
        <TabsContent value="handling"><HandlingTab r={r} /></TabsContent>
        <TabsContent value="related"><RelatedTab id={r.id} memberId={r.memberId} /></TabsContent>
      </Tabs>
      </>
    </>
  );
}
