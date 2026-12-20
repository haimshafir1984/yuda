import { useQuery } from '@tanstack/react-query';
import { Archive, Plus } from 'lucide-react';
import { useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import MemberPicker, { PickedMember } from '../../components/MemberPicker';
import { useAction } from '../../components/toast';
import { Badge, Button, Card, Checkbox, Column, DataTable, Dialog, EmptyState, ErrorBlock, Field, InlineAlert, Input, PageHeader, Select, Spinner } from '../../components/ui';
import { api, ApiError } from '../../lib/api';
import { useAuth, useEditState } from '../../lib/auth';
import { fmtDate } from '../../lib/format';
import { useStaff } from '../requests/RequestsList';
import { CheckList, ConsultationRow, PlanRow, planTone, useCareMeta } from './careShared';

/** תכניות אישיות (/plans) וייעוץ קצר (/consultations), כל אחד במסך משלו. אפשר להגיע עם ?new=plan|consultation&member=&request= מכרטיס חבר או מפנייה */
export default function CarePage({ mode = 'plans' }: { mode?: 'plans' | 'consultations' }) {
  const [redirectParams] = useSearchParams();
  if (mode === 'plans' && redirectParams.get('new') === 'consultation') return <Navigate to={`/consultations?${redirectParams.toString()}`} replace />;
  return <CareScreen mode={mode} />;
}

function CareScreen({ mode }: { mode: 'plans' | 'consultations' }) {
  const consultMode = mode === 'consultations';
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const { me } = useAuth();
  const { readOnly } = useEditState();
  const meta = useCareMeta();
  const staff = useStaff();

  const preset = params.get('new');
  const presetMember = Number(params.get('member')) || null;
  const presetRequest = Number(params.get('request')) || null;
  const own = consultMode ? 'consultation' : 'plan';
  const [creating, setCreating] = useState<'plan' | 'consultation' | null>(preset === own ? own : null);
  const [status, setStatus] = useState('');
  const [mine, setMine] = useState(false);
  const [member, setMember] = useState<PickedMember | null>(null);
  const [worker, setWorker] = useState('');
  const [natures, setNatures] = useState<string[]>(['SUPPORT']);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [warning, setWarning] = useState<string[] | null>(null);
  const [yehuda, setYehuda] = useState(false);
  const [quotaDraft, setQuotaDraft] = useState<string | null>(null);

  const socialWorker = mine ? me?.user?.name : undefined;
  const plans = useQuery({ queryKey: ['plans', status, socialWorker], queryFn: () => api.get<PlanRow[]>('/plans', { status, socialWorker }), enabled: !consultMode });
  const consultations = useQuery({ queryKey: ['consultations', socialWorker], queryFn: () => api.get<ConsultationRow[]>('/consultations', { socialWorker }), enabled: consultMode });

  const close = () => { setCreating(null); setParams({}, { replace: true }); setMember(null); setErrors({}); setWarning(null); setYehuda(false); };
  const create = useAction(
    (acceptException: boolean) =>
      api.post<{ id: number }>(creating === 'plan' ? '/plans' : '/consultations', {
        memberId: member?.id, socialWorker: worker, requestId: presetRequest,
        ...(creating === 'plan' ? { acceptException, yehudaApproval: yehuda } : { natures }),
      }),
    {
      silentCodes: ['VALIDATION', 'NOT_ELIGIBLE_BTL', 'PLAN_EXISTS', 'CONSULTATION_BLOCKED', 'CONSULTATION_EXISTS'],
      onSuccess: (r) => { const kind = creating; close(); nav(kind === 'plan' ? `/plans/${r.id}` : `/consultations/${r.id}`); },
      onError: (e: ApiError) => {
        if (e.code === 'NOT_ELIGIBLE_BTL') setWarning(e.details?.reasons ?? []);
        else setErrors(e.code === 'VALIDATION' ? e.fields : { _: e.message });
      },
    },
  );
  const saveQuota = useAction(() => api.put('/care-meta/quota', { limit: Number(quotaDraft) }), { success: 'המכסה עודכנה', onSuccess: () => setQuotaDraft(null) });
  const submit = (acceptException = false) => {
    const e: Record<string, string> = {};
    if (!member) e.memberId = 'יש לבחור חבר';
    if (!worker) e.socialWorker = 'יש לבחור עו"סית';
    if (creating === 'consultation' && !natures.length) e.natures = 'יש לבחור לפחות מהות אחת';
    setErrors(e);
    if (!Object.keys(e).length) create.mutate(acceptException);
  };

  if (meta.isLoading) return <Spinner />;
  if (meta.error || !meta.data) return <ErrorBlock error={meta.error} onRetry={() => meta.refetch()} />;
  const m = meta.data;

  const planCols: Column<PlanRow>[] = [
    { key: 'id', header: 'מזהה', cell: (p) => `#${p.id}` },
    { key: 'n', header: 'החבר', cell: (p) => <span className="font-medium">{p.memberName}</span> },
    { key: 'w', header: 'עו״סית', cell: (p) => p.socialWorker },
    { key: 's', header: 'סטטוס', cell: (p) => <Badge tone={planTone(p.status)}>{m.planStatus[p.status]}</Badge> },
    { key: 'b', header: 'ביטוח לאומי', cell: (p) => (p.subsidized ? <Badge tone="teal">מסובסדת</Badge> : <Badge tone="red">לא משויכת לביטוח לאומי</Badge>) },
    { key: 'st', header: 'הותנעה', cell: (p) => fmtDate(p.startedAt) },
    { key: 'm', header: 'פגישות', cell: (p) => p.meetings ?? 0 },
    { key: 'r', header: 'הפניות פתוחות', cell: (p) => p.openReferrals ?? 0 },
    { key: 'ml', header: '', cell: (p) => <Link to={`/members/${p.memberId}`} onClick={(e) => e.stopPropagation()} className="text-xs text-slate-500 hover:text-teal-700 hover:underline">כרטיס חבר</Link> },
  ];
  const consCols: Column<ConsultationRow>[] = [
    { key: 'id', header: 'מזהה', cell: (c) => `#${c.id}` },
    { key: 'n', header: 'החבר', cell: (c) => <span className="font-medium">{c.memberName}</span> },
    { key: 'w', header: 'עו״סית', cell: (c) => c.socialWorker },
    { key: 'k', header: 'מהות', cell: (c) => c.natures.map((x) => m.natures[x]).join(', ') },
    { key: 's', header: 'סטטוס', cell: (c) => <Badge tone={c.status === 'ACTIVE' ? 'green' : 'gray'}>{c.status === 'ACTIVE' ? 'פעיל' : 'הסתיים'}</Badge> },
    { key: 'd', header: 'התחלה', cell: (c) => fmtDate(c.startDate) },
    { key: 'm', header: 'פגישות', cell: (c) => c.meetings },
    { key: 'ml', header: '', cell: (c) => <Link to={`/members/${c.memberId}`} onClick={(e) => e.stopPropagation()} className="text-xs text-slate-500 hover:text-teal-700 hover:underline">כרטיס חבר</Link> },
  ];

  return (
    <>
      <PageHeader
        title={consultMode ? 'ייעוץ קצר' : 'תכניות אישיות'}
        breadcrumbs={[{ label: consultMode ? 'ייעוץ קצר' : 'תכניות אישיות' }]}
        actions={consultMode ? (
          <Button variant="primary" disabled={readOnly} onClick={() => setCreating('consultation')}><Plus className="size-4" aria-hidden /> ייעוץ קצר חדש</Button>
        ) : (
          <>
            <Button variant="primary" disabled={readOnly} onClick={() => setCreating('plan')}><Plus className="size-4" aria-hidden /> תכנית אישית חדשה</Button>
            <Button onClick={() => nav('/social-work')}><Archive className="size-4" aria-hidden /> ארכיון ליווי (מבנה קודם)</Button>
          </>
        )}
      />
      {!consultMode && <Card className="mb-4 flex flex-wrap items-center gap-3 p-4 text-sm">
        <span>שיוכים לביטוח לאומי בשנת {m.quota.year}: <b>{m.quota.used}</b> מתוך <b>{m.quota.limit}</b></span>
        {m.quota.used >= m.quota.limit && <Badge tone="red">המכסה מלאה</Badge>}
        {quotaDraft === null ? <Button size="sm" disabled={readOnly} onClick={() => setQuotaDraft(String(m.quota.limit))}>עדכון מכסה</Button> : (
          <span className="flex items-center gap-2"><Input aria-label="מכסה שנתית" ltr type="number" min={0} className="w-24" value={quotaDraft} onChange={(e) => setQuotaDraft(e.target.value)} /><Button size="sm" variant="primary" loading={saveQuota.isPending} onClick={() => saveQuota.mutate(undefined)}>שמירה</Button><Button size="sm" onClick={() => setQuotaDraft(null)}>ביטול</Button></span>
        )}
      </Card>}
      {!consultMode && (
          <Card>
            <div className="flex flex-wrap items-center gap-4 border-b border-slate-200 p-3">
              <Select aria-label="סינון לפי סטטוס" className="w-56" value={status} onChange={(e) => setStatus(e.target.value)}>
                <option value="">כל התכניות (ללא סל המחזור)</option>
                {Object.entries(m.planStatus).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </Select>
              <Checkbox label="המטופלים שלי" checked={mine} onChange={setMine} />
            </div>
            {plans.isLoading ? <Spinner /> : plans.error ? <ErrorBlock error={plans.error} onRetry={() => plans.refetch()} /> : <DataTable caption="תכניות אישיות" columns={planCols} rows={plans.data ?? []} rowKey={(p) => p.id} onRowClick={(p) => nav(`/plans/${p.id}`)} empty={<EmptyState title="אין תכניות" />} />}
          </Card>
      )}
      {consultMode && (
          <Card>
            <div className="border-b border-slate-200 p-3"><Checkbox label="המטופלים שלי" checked={mine} onChange={setMine} /></div>
            {consultations.isLoading ? <Spinner /> : consultations.error ? <ErrorBlock error={consultations.error} onRetry={() => consultations.refetch()} /> : <DataTable caption="ייעוץ קצר" columns={consCols} rows={consultations.data ?? []} rowKey={(c) => c.id} onRowClick={(c) => nav(`/consultations/${c.id}`)} empty={<EmptyState title="אין ייעוצים" />} />}
          </Card>
      )}

      <Dialog open={!!creating} onOpenChange={(o) => !o && !create.isPending && close()} title={creating === 'plan' ? 'תכנית אישית חדשה' : 'ייעוץ קצר חדש'} wide
        footer={
          <>
            {warning ? <Button variant="danger" loading={create.isPending} disabled={!yehuda} onClick={() => submit(true)}>פתח תכנית ללא סבסוד</Button> : <Button variant="primary" loading={create.isPending} onClick={() => submit(false)}>פתיחה</Button>}
            <Button onClick={close} disabled={create.isPending}>ביטול</Button>
          </>
        }>
        <div className="space-y-4">
          <MemberPicker value={member} onChange={(v) => { setMember(v); setWarning(null); setErrors({}); }} presetId={presetMember} error={errors.memberId} />
          <Field label="עו״סית אחראית" required error={errors.socialWorker}><Select value={worker} onChange={(e) => setWorker(e.target.value)}><option value="">בחירה</option>{(staff.data?.staff ?? []).map((s) => <option key={s} value={s}>{s}</option>)}</Select></Field>
          {creating === 'consultation' && <CheckList legend="מהות התהליך" options={m.natures} value={natures} onChange={setNatures} error={errors.natures} />}
          {creating === 'consultation' && <p className="text-xs text-slate-500">ייעוץ קצר (פגישה אחת עד ארבע) מיועד למי שאינו משויך לביטוח לאומי ואין לו תכנית אישית פעילה.</p>}
          {creating === 'plan' && !warning && <p className="text-xs text-slate-500">פתיחת תכנית אינה משייכת לביטוח לאומי. השיוך נעשה רק בלחיצה על "התנעת התכנית".</p>}
          {warning && (
            <InlineAlert tone="amber">
              <span className="block font-semibold">שימי לב: החבר לא עומד בתנאי השיוך לביטוח לאומי</span>
              <ul className="my-1 list-disc ps-5">{warning.map((r) => <li key={r}>{r}</li>)}</ul>
              <span className="block">אפשר להמשיך, אבל התכנית והחבר לא ישויכו לביטוח לאומי ולא יסובסדו. נדרש אישור של יהודה.</span>
              <span className="mt-2 block"><Checkbox label="יש אישור של יהודה" checked={yehuda} onChange={setYehuda} /></span>
            </InlineAlert>
          )}
          {errors._ && <InlineAlert tone="red">{errors._}</InlineAlert>}
        </div>
      </Dialog>
    </>
  );
}
