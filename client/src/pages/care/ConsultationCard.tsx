import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Plus } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import ReadOnlyBanner from '../../components/ReadOnlyBanner';
import { useAction } from '../../components/toast';
import { Badge, Button, Card, Dialog, ErrorBlock, Field, InlineAlert, Input, PageHeader, Spinner, Textarea } from '../../components/ui';
import { api, ApiError } from '../../lib/api';
import { useEditState } from '../../lib/auth';
import { fmtDate, todayStr } from '../../lib/format';
import { ConsultationRow, EntriesTable, EntryDialog, ReferralsCard, useCareMeta } from './careShared';

export default function ConsultationCard() {
  const id = Number(useParams().id);
  const nav = useNavigate();
  const meta = useCareMeta();
  const readOnly = useEditState().readOnly;
  const q = useQuery({ queryKey: ['consultation', id], queryFn: () => api.get<ConsultationRow>(`/consultations/${id}`) });
  const [entryKind, setEntryKind] = useState<string | null>(null);
  const [finishing, setFinishing] = useState(false);
  const [fin, setFin] = useState({ endDate: todayStr(), notes: '' });
  const [referral, setReferral] = useState<string | null>(null);
  const [refError, setRefError] = useState('');
  const finish = useAction(() => api.post(`/consultations/${id}/finish`, fin), { success: 'הייעוץ הסתיים', onSuccess: () => setFinishing(false) });
  const addReferral = useAction(() => api.post(`/consultations/${id}/referrals`, { orgName: referral }), { success: 'ההפניה נוספה', silentCodes: ['VALIDATION'], onSuccess: () => setReferral(null), onError: (e: ApiError) => setRefError(e.fields.orgName ?? e.message) });

  if (q.isLoading || meta.isLoading) return <Spinner />;
  if (q.error || !q.data || !meta.data) return <ErrorBlock error={q.error ?? meta.error ?? new Error('הייעוץ לא נמצא')} onRetry={() => q.refetch()} />;
  const c = q.data;
  const m = meta.data;
  const active = c.status === 'ACTIVE';

  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: 'ייעוץ קצר', to: '/consultations' }, { label: `ייעוץ #${c.id}` }]}
        title={<>ייעוץ קצר: <Link className="text-teal-700 hover:underline" to={`/members/${c.memberId}`}>{c.memberName}</Link></>}
        actions={<>
          {active && <Button variant="danger" disabled={readOnly} onClick={() => setFinishing(true)}>סיום ייעוץ</Button>}
          <Button onClick={() => nav('/consultations')}><ArrowRight className="size-4" aria-hidden /> חזרה לרשימה</Button>
        </>}
      />
      <ReadOnlyBanner />
      <div className="space-y-4">
        <Card className="p-4">
          <dl className="grid gap-4 sm:grid-cols-3 lg:grid-cols-6">
            {[
              ['סטטוס', <Badge key="s" tone={active ? 'green' : 'gray'}>{active ? 'פעיל' : 'הסתיים'}</Badge>],
              ['עו״סית', c.socialWorker],
              ['מהות', c.natures.map((x) => m.natures[x]).join(', ')],
              ['תאריך התחלה', fmtDate(c.startDate)],
              ['תאריך סיום', c.endDate ? fmtDate(c.endDate) : '—'],
              ['פגישות', c.meetings],
            ].map(([label, value]) => (
              <div key={label as string}><dt className="text-xs font-medium text-slate-500">{label}</dt><dd className="mt-0.5 text-sm text-slate-900">{value}</dd></div>
            ))}
          </dl>
        </Card>
        {c.meetings > 4 && active && <InlineAlert tone="amber"><span className="block">ייעוץ קצר כולל בדרך כלל עד 4 פגישות. כדאי לשקול תכנית אישית.</span></InlineAlert>}
        {c.endNotes && <Card className="p-4 text-sm">הערות בסיום: {c.endNotes}</Card>}
        <div className="flex flex-wrap gap-2">
          {['MEETING', 'CALL', 'CORRESPONDENCE', 'EXTERNAL', 'CANCELLED'].map((k) => <Button key={k} size="sm" disabled={readOnly || !active} onClick={() => setEntryKind(k)}><Plus className="size-4" aria-hidden /> {m.entryKinds[k]}</Button>)}
        </div>
        <Card><h2 className="border-b border-slate-200 p-3 font-semibold text-slate-900">תיעוד</h2><EntriesTable compact meta={m} title="תיעוד הייעוץ" entries={c.entries.filter((e) => e.kind !== 'EXTERNAL')} /></Card>
        <Card>
          <h2 className="border-b border-slate-200 p-3 font-semibold text-slate-900">אינטראקציות עם גורמים חיצוניים</h2>
          <EntriesTable compact meta={m} title="אינטראקציות עם גורמים חיצוניים" entries={c.entries.filter((e) => e.kind === 'EXTERNAL')} />
        </Card>
        <ReferralsCard meta={m} referrals={c.referrals} action={<Button size="sm" disabled={readOnly || !active} onClick={() => { setRefError(''); setReferral(''); }}><Plus className="size-4" aria-hidden /> הפניה חדשה</Button>} />
      </div>
      <EntryDialog meta={m} kind={entryKind} url={`/consultations/${c.id}/entries`} isPlan={false} needs={[]} responses={[]} openReferrals={c.referrals.filter((r) => r.open)} onClose={() => setEntryKind(null)} />
      <Dialog open={referral !== null} onOpenChange={(o) => !o && setReferral(null)} title="הפניה לגורם חיצוני"
        footer={<><Button variant="primary" loading={addReferral.isPending} onClick={() => addReferral.mutate(undefined)}>שמירה</Button><Button onClick={() => setReferral(null)}>ביטול</Button></>}>
        <Field label="שם הגורם" required error={refError}><Input value={referral ?? ''} onChange={(e) => { setReferral(e.target.value); setRefError(''); }} /></Field>
      </Dialog>
      <Dialog open={finishing} onOpenChange={(o) => !o && !finish.isPending && setFinishing(false)} title="סיום ייעוץ"
        footer={<><Button variant="primary" loading={finish.isPending} onClick={() => finish.mutate(undefined)}>סיים ייעוץ</Button><Button onClick={() => setFinishing(false)}>ביטול</Button></>}>
        <div className="space-y-4">
          <Field label="תאריך סיום"><Input type="date" value={fin.endDate} onChange={(e) => setFin({ ...fin, endDate: e.target.value })} /></Field>
          <Field label="הערות (לא חובה)"><Textarea className="min-h-20" value={fin.notes} onChange={(e) => setFin({ ...fin, notes: e.target.value })} /></Field>
        </div>
      </Dialog>
    </>
  );
}
