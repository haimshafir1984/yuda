import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useAction } from '../../components/toast';
import { Badge, Button, Card, ConfirmDialog, Dialog, EmptyState, ErrorBlock, Field, InlineAlert, Input, Ltr, PageHeader, Select, Spinner, Tabs, TabsContent, TabsList } from '../../components/ui';
import { api, ApiError } from '../../lib/api';
import { useAuth, useCan, useEditState } from '../../lib/auth';
import { fmtDate, fmtDateTime } from '../../lib/format';
import FormBuilder from './FormBuilder';
import { AnswerValue, FormDto, FormItem, FormsMeta, QuestionField, isLayout, statusTone, useFormsMeta } from './formShared';

interface Results {
  byQuestion: { itemId: number; text: string; type: string; answered: number; average: number | null; counts: Record<string, number>; texts: string[] }[];
  byMember: { memberId: number; memberName: string; submittedAt: string; answers: Record<string, AnswerValue> }[];
}

export default function FormCard() {
  const { id } = useParams();
  const meta = useFormsMeta();
  const form = useQuery({ queryKey: ['form', id], queryFn: () => api.get<FormDto>(`/forms/${id}`) });
  if (form.isLoading || meta.isLoading) return <Spinner />;
  if (form.error || !form.data || !meta.data) return <ErrorBlock error={form.error ?? meta.error} onRetry={() => form.refetch()} />;
  return <Loaded key={`${form.data.id}-${form.data.status}`} form={form.data} meta={meta.data} />;
}

function Loaded({ form, meta }: { form: FormDto; meta: FormsMeta }) {
  const nav = useNavigate();
  const { me } = useAuth();
  const { readOnly } = useEditState();
  const manage = useCan('forms', 3);
  const [confirm, setConfirm] = useState<'distribute' | 'close' | null>(null);
  const [copying, setCopying] = useState(false);
  const [copyName, setCopyName] = useState(`${form.name} (העתק)`);
  const [copyWorkshop, setCopyWorkshop] = useState('');
  const [copyError, setCopyError] = useState('');
  const act = useAction((what: 'distribute' | 'close') => api.post(`/forms/${form.id}/${what}`), { onSuccess: () => setConfirm(null), onError: () => setConfirm(null) });
  const link = useAction((workshopId: number | null) => api.put(`/forms/${form.id}/link`, { workshopId }), { success: 'הקישור עודכן' });
  const copy = useAction(() => api.post<{ id: number }>(`/forms/${form.id}/copy`, { name: copyName, workshopId: Number(copyWorkshop) || null }), {
    silentCodes: ['VALIDATION'], onSuccess: (r) => { setCopying(false); nav(`/forms/${r.id}`); }, onError: (e: ApiError) => setCopyError(e.message === 'יש לתקן את השדות המסומנים' ? Object.values(e.fields).join(', ') : e.message),
  });
  const url = form.token ? `${window.location.origin}/form/${form.token}` : null;
  const kind = meta.kinds[form.kind];
  const [tab, setTab] = useState(form.status === 'DRAFT' ? 'edit' : form.canSeeResults ? 'results' : 'preview');
  const tabs = [
    ...(form.status === 'DRAFT' && !readOnly ? [{ value: 'edit', label: 'עריכה' }] : []),
    ...(form.status !== 'DRAFT' && form.canSeeResults ? [{ value: 'results', label: 'תוצאות' }] : []),
    { value: 'preview', label: 'תצוגה מקדימה' },
  ];

  return (
    <>
      <PageHeader
        title={form.name}
        breadcrumbs={[{ label: 'שאלונים ומשובים', to: '/forms' }, { label: form.name }]}
        subtitle={<span className="flex flex-wrap items-center gap-2"><Badge tone={statusTone(form.status)}>{meta.statuses[form.status]}</Badge> {kind} · נוצר {fmtDateTime(form.createdAt)}{form.createdByName || me ? ` · ${form.createdByName || ''}` : ''}</span>}
        actions={<>
          {!readOnly && <Button onClick={() => setCopying(true)}>העתקת {kind}</Button>}
          {manage && form.status === 'DRAFT' && <Button variant="primary" onClick={() => setConfirm('distribute')}>הפצת ה{kind}</Button>}
          {manage && form.status === 'OPEN' && <Button variant="danger" onClick={() => setConfirm('close')}>נעילה לתגובות</Button>}
        </>}
      />

      <Card className="mb-3 grid gap-3 p-4 text-sm md:grid-cols-3">
        <div><p className="text-slate-500">משיבים</p><p className="font-medium">{form.eligible === null ? form.responses : `${form.responses} מתוך ${form.eligible} שנכחו (${form.responsePercent ?? 0}%)`}</p></div>
        <div><p className="text-slate-500">הופץ / נסגר</p><p className="font-medium">{form.distributedAt ? fmtDateTime(form.distributedAt) : 'עדיין לא'} · {form.closeDate ? `סגירה ב-${fmtDate(form.closeDate)}` : 'בלי תאריך סגירה'}</p></div>
        <div>
          <p className="text-slate-500">אירוע מקושר</p>
          {form.kind === 'SURVEY' && form.status !== 'DRAFT' && !readOnly ? (
            <Select aria-label="קישור לאירוע" value={form.workshopId ?? ''} onChange={(e) => link.mutate(Number(e.target.value) || null)}>
              <option value="">ללא</option>
              {meta.workshops.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
            </Select>
          ) : <p className="font-medium">{form.workshopName ?? '—'}</p>}
        </div>
        {url && (
          <div className="md:col-span-3">
            <p className="text-slate-500">קישור להפצה (את השליחה עושים מחוץ למערכת)</p>
            <div className="flex flex-wrap items-center gap-2">
              <a href={url} target="_blank" rel="noreferrer" className="break-all text-teal-700 underline"><Ltr>{url}</Ltr></a>
              <Button size="sm" onClick={() => void navigator.clipboard.writeText(url)}>העתקה</Button>
            </div>
          </div>
        )}
      </Card>
      {form.status === 'DRAFT' && !manage && <InlineAlert tone="blue">את ההפצה עושה מנהל. אפשר להמשיך לערוך את הטיוטה.</InlineAlert>}

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList tabs={tabs} />
        <TabsContent value="edit"><FormBuilder form={form} meta={meta} /></TabsContent>
        <TabsContent value="results"><ResultsView form={form} /></TabsContent>
        <TabsContent value="preview"><Preview form={form} /></TabsContent>
      </Tabs>

      <ConfirmDialog
        open={confirm !== null}
        onOpenChange={(o) => !o && setConfirm(null)}
        title={confirm === 'close' ? 'נעילה לתגובות' : `הפצת ה${kind}`}
        description={confirm === 'close' ? 'אחרי הנעילה אי אפשר יהיה לענות.' : 'אחרי ההפצה אי אפשר לערוך את הטופס. תקבלו קישור להפצה.'}
        confirmLabel={confirm === 'close' ? 'נעילה' : 'הפצה'}
        loading={act.isPending}
        onConfirm={() => confirm && act.mutate(confirm)}
      />
      {copying && (
        <Dialog open onOpenChange={setCopying} title={`העתקת ${kind}`} description="נוצרת טיוטה חדשה עם אותן שאלות." footer={<><Button variant="primary" loading={copy.isPending} onClick={() => copy.mutate(undefined)}>יצירה</Button><Button onClick={() => setCopying(false)}>חזרה</Button></>}>
          <div className="space-y-3">
            <Field label="שם" required><Input value={copyName} onChange={(e) => setCopyName(e.target.value)} /></Field>
            <Field label="אירוע מקושר" required={form.kind === 'FEEDBACK'}>
              <Select value={copyWorkshop} onChange={(e) => setCopyWorkshop(e.target.value)}>
                <option value="">ללא</option>
                {meta.workshops.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
              </Select>
            </Field>
            {copyError && <InlineAlert tone="red">{copyError}</InlineAlert>}
          </div>
        </Dialog>
      )}
    </>
  );
}

function Preview({ form }: { form: FormDto }) {
  const [values, setValues] = useState<Record<number, AnswerValue>>({});
  if (!form.items.length) return <Card><EmptyState title="עדיין אין שאלות" /></Card>;
  const shown = (i: FormItem) => {
    if (!i.showIf) return true;
    const v = values[form.items[i.showIf.index]?.id];
    return Array.isArray(v) ? v.includes(i.showIf.value) : v === i.showIf.value;
  };
  return (
    <Card className="space-y-5 p-5">
      {form.intro && <p className="whitespace-pre-line text-slate-700">{form.intro}</p>}
      {form.items.filter(shown).map((i) =>
        i.type === 'PAGE_BREAK' ? <p key={i.id} className="border-t border-dashed border-slate-300 pt-2 text-center text-xs text-slate-500">מעבר עמוד</p>
          : i.type === 'HEADING' ? <h3 key={i.id} className="text-lg font-semibold text-slate-900">{i.text}</h3>
            : <QuestionField key={i.id} item={i} value={values[i.id]} onChange={(v) => setValues({ ...values, [i.id]: v })} />,
      )}
    </Card>
  );
}

const show = (v: AnswerValue) => (v === undefined ? '—' : Array.isArray(v) ? v.join(', ') : String(v));

function ResultsView({ form }: { form: FormDto }) {
  const [view, setView] = useState<'question' | 'member'>('question');
  const res = useQuery({ queryKey: ['form-results', form.id], queryFn: () => api.get<Results>(`/forms/${form.id}/results`) });
  if (res.isLoading) return <Spinner />;
  if (res.error || !res.data) return <ErrorBlock error={res.error} onRetry={() => res.refetch()} />;
  if (!res.data.byMember.length) return <Card><EmptyState title="עדיין אין תשובות" /></Card>;
  const questions = form.items.filter((i) => !isLayout(i.type));
  return (
    <div className="space-y-3">
      <div className="flex gap-1" role="group" aria-label="תצורת תוצאות">
        <Button size="sm" variant={view === 'question' ? 'primary' : 'secondary'} aria-pressed={view === 'question'} onClick={() => setView('question')}>לפי שאלה</Button>
        <Button size="sm" variant={view === 'member' ? 'primary' : 'secondary'} aria-pressed={view === 'member'} onClick={() => setView('member')}>לפי משיב</Button>
      </div>
      {view === 'question' && res.data.byQuestion.map((q) => {
        const max = Math.max(1, ...Object.values(q.counts));
        return (
          <Card key={q.itemId} className="p-4 text-sm">
            <p className="font-medium text-slate-900">{q.text}</p>
            <p className="mb-2 text-slate-500">{q.answered} תשובות{q.average !== null ? ` · ממוצע ${q.average}` : ''}</p>
            {Object.entries(q.counts).map(([label, n]) => (
              <div key={label} className="mb-1 grid grid-cols-[10rem_1fr_3rem] items-center gap-2">
                <span className="truncate" title={label}>{label}</span>
                <span className="h-3 overflow-hidden rounded bg-slate-100"><span className="block h-full bg-teal-600" style={{ width: `${(n / max) * 100}%` }} /></span>
                <span className="text-slate-600">{n}</span>
              </div>
            ))}
            {q.texts.length > 0 && <ul className="list-disc space-y-1 ps-5 text-slate-800">{q.texts.map((t, i) => <li key={i} className="whitespace-pre-line">{t}</li>)}</ul>}
          </Card>
        );
      })}
      {view === 'member' && res.data.byMember.map((r) => (
        <Card key={r.memberId} className="p-4 text-sm">
          <p className="mb-2 font-medium text-slate-900">{r.memberName} <span className="font-normal text-slate-500">· {fmtDateTime(r.submittedAt)}</span></p>
          <dl className="space-y-2">
            {questions.map((q) => <div key={q.id}><dt className="text-slate-500">{q.text}</dt><dd className="whitespace-pre-line text-slate-900">{show(r.answers[q.id])}</dd></div>)}
          </dl>
        </Card>
      ))}
    </div>
  );
}
