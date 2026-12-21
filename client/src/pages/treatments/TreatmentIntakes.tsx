import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import MemberPicker, { PickedMember } from '../../components/MemberPicker';
import { FileInfo, FileLink, UploadButton } from '../../components/FileUpload';
import { useAction } from '../../components/toast';
import { Badge, Button, Card, Column, DataTable, Dialog, EmptyState, ErrorBlock, Field, InlineAlert, Input, Ltr, PageHeader, Select, Spinner, Textarea, MemberCardLink } from '../../components/ui';
import { api, ApiError } from '../../lib/api';
import { useEditState } from '../../lib/auth';
import { fmtDate, maritalLabel, todayStr } from '../../lib/format';

interface Meta { statuses: Record<string, string>; formats: Record<string, string>; textFields: Record<string, string>; hmoOptions: string[] }
interface Row { id: number; memberId: number; memberName: string; socialWorker: string; date: string; status: string; treatmentId: number | null; hasWaiver: boolean }
type Intake = Record<string, unknown> & {
  id: number; memberId: number; memberName: string; socialWorker: string; date: string; format: string; status: string; treatmentId: number | null;
  niDisability: boolean | null; rehabBasket: boolean | null; hmo: string | null; missingMemberFields: string[]; files: FileInfo[]; member: { phone: string; birthYear: number | null; maritalStatus: string | null; childrenCount: number | null };
};

const tone = (s: string) => (s === 'CONNECTED' ? 'green' : s === 'PENDING' ? 'amber' : s === 'DRAFT' ? 'blue' : 'gray') as 'green' | 'amber' | 'gray' | 'blue';
const useSocialWorkers = () => useQuery({ queryKey: ['treatment-meta'], queryFn: () => api.get<{ socialWorkers: string[] }>('/treatment-meta') });

export function IntakeList() {
  const nav = useNavigate();
  const { readOnly } = useEditState();
  const [params] = useSearchParams();
  const preset = Number(params.get('memberId')) || null;
  const [creating, setCreating] = useState(!!preset);
  const [status, setStatus] = useState('');
  const q = useQuery({ queryKey: ['treatment-intakes', status], queryFn: () => api.get<{ meta: Meta; items: Row[] }>('/treatment-intakes', { status }) });
  if (q.isLoading) return <Spinner />;
  if (q.error || !q.data) return <ErrorBlock error={q.error} onRetry={() => q.refetch()} />;
  const meta = q.data.meta;
  const cols: Column<Row>[] = [
    { key: 'm', header: 'החבר', cell: (r) => <span className="font-medium">{r.memberName}</span> },
    { key: 'd', header: 'תאריך', cell: (r) => fmtDate(r.date) },
    { key: 'w', header: 'עו"סית', cell: (r) => r.socialWorker },
    { key: 's', header: 'סטטוס', cell: (r) => <Badge tone={tone(r.status)}>{meta.statuses[r.status]}</Badge> },
    { key: 'f', header: 'כתב ויתור', cell: (r) => (r.hasWaiver ? <Badge tone="green">הועלה</Badge> : <Badge tone="red">חסר</Badge>) },
  ];
  return (
    <>
      <PageHeader title='אינטייק לשפ"ח' breadcrumbs={[{ label: 'שפ״ח', to: '/treatments' }, { label: 'אינטייק' }]} actions={!readOnly && <Button variant="primary" onClick={() => setCreating(true)}><Plus className="size-4" aria-hidden /> אינטייק חדש</Button>} />
      <Card>
        <div className="border-b border-slate-200 p-3">
          <Select aria-label="סינון לפי סטטוס" className="max-w-56" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">כל הסטטוסים</option>
            {Object.entries(meta.statuses).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </Select>
        </div>
        <DataTable caption="אינטייקים" columns={cols} rows={q.data.items} rowKey={(r) => r.id} onRowClick={(r) => nav(`/treatments/intakes/${r.id}`)} empty={<EmptyState title="אין אינטייקים" />} />
      </Card>
      {creating && <CreateDialog presetId={preset} onClose={() => setCreating(false)} />}
    </>
  );
}

function CreateDialog({ presetId, onClose }: { presetId: number | null; onClose: () => void }) {
  const nav = useNavigate();
  const workers = useSocialWorkers();
  const [member, setMember] = useState<PickedMember | null>(null);
  const [f, setF] = useState({ socialWorker: '', date: todayStr(), format: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const create = useAction(() => api.post<{ id: number }>('/treatment-intakes', { ...f, memberId: member?.id, draft: true }), { silentCodes: ['VALIDATION'], onSuccess: (r) => nav(`/treatments/intakes/${r.id}`), onError: (e: ApiError) => setErrors(e.fields) });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} wide title="אינטייק חדש" footer={<><Button variant="primary" loading={create.isPending} onClick={() => create.mutate(undefined)}>יצירה והמשך למילוי</Button><Button onClick={onClose}>חזרה</Button></>}>
      <div className="space-y-3">
        <MemberPicker value={member} onChange={setMember} presetId={presetId} error={errors.memberId} />
        <Field label='עו"סית' required error={errors.socialWorker}><Select value={f.socialWorker} onChange={(e) => setF({ ...f, socialWorker: e.target.value })}><option value="">בחירה...</option>{(workers.data?.socialWorkers ?? []).map((w) => <option key={w} value={w}>{w}</option>)}</Select></Field>
        <Field label="תאריך ביצוע האינטייק" required error={errors.date}><Input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
        <Field label="פורמט הפגישה" required error={errors.format}><Select value={f.format} onChange={(e) => setF({ ...f, format: e.target.value })}><option value="">בחירה...</option><option value="FACE">פרונטלי</option><option value="ZOOM">זום</option></Select></Field>
      </div>
    </Dialog>
  );
}

export function IntakeCard() {
  const { id } = useParams();
  const q = useQuery({ queryKey: ['treatment-intake', id], queryFn: () => api.get<{ meta: Meta; intake: Intake }>(`/treatment-intakes/${id}`) });
  if (q.isLoading) return <Spinner />;
  if (q.error || !q.data) return <ErrorBlock error={q.error} onRetry={() => q.refetch()} />;
  return <IntakeForm key={`${q.data.intake.id}-${String(q.data.intake.updatedAt)}`} meta={q.data.meta} intake={q.data.intake} />;
}

const yesNo = (v: boolean | null) => (v === null ? '' : v ? 'yes' : 'no');
const parseYesNo = (v: string) => (v === '' ? null : v === 'yes');

function IntakeForm({ meta, intake }: { meta: Meta; intake: Intake }) {
  const { readOnly } = useEditState();
  const nav = useNavigate();
  const qc = useQueryClient();
  const workers = useSocialWorkers();
  const [f, setF] = useState<Record<string, string>>(() => ({
    socialWorker: intake.socialWorker, date: intake.date, format: intake.format, hmo: intake.hmo ?? '', niDisability: yesNo(intake.niDisability), rehabBasket: yesNo(intake.rehabBasket),
    ...Object.fromEntries(Object.keys(meta.textFields).map((k) => [k, String(intake[k] ?? '')])),
  }));
  const set = (k: string, v: string) => setF((p) => ({ ...p, [k]: v }));
  const isDraft = intake.status === 'DRAFT';
  const locked = readOnly || !isDraft;
  const save = useAction((draft: boolean) => api.put(`/treatment-intakes/${intake.id}`, { ...f, memberId: intake.memberId, niDisability: parseYesNo(f.niDisability), rehabBasket: parseYesNo(f.rehabBasket), draft }), { success: 'נשמר' });
  const status = useAction((s: string) => api.post(`/treatment-intakes/${intake.id}/status`, { status: s }), { success: 'הסטטוס עודכן' });
  const waiver = intake.files.filter((x) => x.category === 'INTAKE_WAIVER');
  const area = (k: string) => <Field key={k} label={meta.textFields[k]}><Textarea className="!min-h-16" disabled={locked} value={f[k]} onChange={(e) => set(k, e.target.value)} /></Field>;
  const reportKeys = Object.keys(meta.textFields).filter((k) => k !== 'therapistRequests' && k !== 'notes');
  return (
    <>
      <PageHeader
        title={<>אינטייק: <>{intake.memberName} <MemberCardLink id={intake.memberId} /></></>}
        breadcrumbs={[{ label: 'שפ״ח', to: '/treatments' }, { label: 'אינטייק', to: '/treatments/intakes' }, { label: intake.memberName }]}
        subtitle={<span className="flex flex-wrap items-center gap-2"><Badge tone={tone(intake.status)}>{meta.statuses[intake.status]}</Badge><Ltr>{intake.member.phone}</Ltr></span>}
        actions={<>
          {intake.treatmentId && <Button onClick={() => nav(`/treatments/${intake.treatmentId}`)}>לכרטיס השפ״ח</Button>}
          {!readOnly && intake.status === 'PENDING' && <><Button variant="primary" onClick={() => nav(`/treatments/new?memberId=${intake.memberId}&intakeId=${intake.id}`)}>פתיחת כרטיס שפ״ח</Button><Button variant="danger" onClick={() => status.mutate('NOT_APPROVED')}>לא אושר שפ״ח</Button></>}
          {!readOnly && intake.status === 'NOT_APPROVED' && <Button onClick={() => status.mutate('PENDING')}>החזרה להמתנה לאישור</Button>}
        </>}
      />
      <Card className="mb-3 flex flex-wrap gap-x-8 gap-y-1 p-3 text-sm" aria-label="פרטים מכרטיס החבר">
        <span><span className="text-slate-500">גיל:</span> {intake.member.birthYear ? new Date().getFullYear() - intake.member.birthYear : 'לא מוזן'}</span>
        <span><span className="text-slate-500">מצב משפחתי:</span> {intake.member.maritalStatus ? maritalLabel[intake.member.maritalStatus] ?? intake.member.maritalStatus : 'לא מוזן'}</span>
        <span><span className="text-slate-500">ילדים:</span> {intake.member.childrenCount ?? 'לא מוזן'}</span>
      </Card>
      {intake.missingMemberFields.length > 0 && <div className="mb-3"><InlineAlert>בכרטיס החבר חסרים: {intake.missingMemberFields.join(', ')}. <Link className="underline" to={`/members/${intake.memberId}`}>להשלמה בכרטיס החבר</Link></InlineAlert></div>}
      <div className="space-y-3">
        <Card className="space-y-2 p-4 text-sm">
          <h2 className="text-base font-semibold">כתב ויתור סודיות חתום</h2>
          {waiver.map((x) => <p key={x.id}><FileLink id={x.id} name={x.name} /></p>)}
          {!waiver.length && <p className="text-slate-500">אין עדיין חתימה דיגיטלית במערכת: מחתימים מחוץ למערכת ומעלים כאן את המסמך החתום.</p>}
          <p><Link className="text-teal-700 underline" to={`/treatments/intakes/${intake.id}/waiver`}>טופס ויתור סודיות להדפסה, עם פרטי החבר</Link></p>
          <UploadButton path={`/treatment-intakes/${intake.id}/waiver`} label="העלאת כתב ויתור חתום" disabled={readOnly} onDone={() => void qc.invalidateQueries({ queryKey: ['treatment-intake'] })} />
        </Card>
        <Card className="grid gap-3 p-4 md:grid-cols-3">
          <Field label='עו"סית'><Select disabled={locked} value={f.socialWorker} onChange={(e) => set('socialWorker', e.target.value)}>{[...new Set([f.socialWorker, ...(workers.data?.socialWorkers ?? [])])].map((w) => <option key={w} value={w}>{w}</option>)}</Select></Field>
          <Field label="תאריך"><Input type="date" disabled={locked} value={f.date} onChange={(e) => set('date', e.target.value)} /></Field>
          <Field label="פורמט"><Select disabled={locked} value={f.format} onChange={(e) => set('format', e.target.value)}>{Object.entries(meta.formats).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
        </Card>
        <Card className="space-y-3 p-4"><h2 className="font-semibold">דוח האינטייק</h2>{reportKeys.map(area)}</Card>
        <Card className="space-y-3 p-4">
          <h2 className="font-semibold">שאלות מוסדיות</h2>
          <div className="grid gap-3 md:grid-cols-3">
            {([['niDisability', 'מוכר/ת בביטוח לאומי ומקבל/ת קצבת נכות?'], ['rehabBasket', 'מקבל/ת סל שיקום?']] as const).map(([k, label]) => (
              <Field key={k} label={label}><Select disabled={locked} value={f[k]} onChange={(e) => set(k, e.target.value)}><option value="">לא נשאל</option><option value="yes">כן</option><option value="no">לא</option></Select></Field>
            ))}
            <Field label="קופת חולים"><Select disabled={locked} value={f.hmo} onChange={(e) => set('hmo', e.target.value)}><option value="">לא נשאל</option>{[...new Set([...meta.hmoOptions, ...(f.hmo ? [f.hmo] : [])])].map((h) => <option key={h} value={h}>{h}</option>)}</Select></Field>
          </div>
          {area('therapistRequests')}
          {area('notes')}
        </Card>
        {isDraft ? (
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="primary" disabled={readOnly} loading={save.isPending} onClick={() => save.mutate(false)}>שמירה (סיום האינטייק)</Button>
            <Button disabled={readOnly} loading={save.isPending} onClick={() => save.mutate(true)}>שמירה כטיוטה</Button>
            <span className="text-xs text-slate-500">אפשר להמשיך למלא בכמה פגישות. מרגע השמירה הרגילה האינטייק ננעל לעריכה.</span>
          </div>
        ) : <InlineAlert>האינטייק נשמר ונעול לעריכה. אפשר להעלות כתב ויתור חתום ולעדכן את הסטטוס.</InlineAlert>}
      </div>
    </>
  );
}
