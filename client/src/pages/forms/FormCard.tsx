import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useAction } from '../../components/toast';
import { Badge, Button, Card, ConfirmDialog, Dialog, EmptyState, ErrorBlock, Field, InlineAlert, Input, Ltr, PageHeader, Spinner, Tabs, TabsContent, TabsList } from '../../components/ui';
import { api, ApiError } from '../../lib/api';
import { useAuth, useCan, useEditState } from '../../lib/auth';
import { fmtDate, fmtDateTime } from '../../lib/format';
import FormBuilder from './FormBuilder';
import { AnswerValue, FormDto, FormItem, FormsMeta, ProgramPicker, QuestionField, isLayout, linkPayload, statusTone, useFormsMeta } from './formShared';
import { Checkbox, Textarea } from '../../components/ui';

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
  const [confirm, setConfirm] = useState<'close' | null>(null);
  const [sending, setSending] = useState<'distribute' | 'send' | null>(null);
  const [copying, setCopying] = useState(false);
  const [copyName, setCopyName] = useState(`${form.name} (העתק)`);
  const [copyWorkshop, setCopyWorkshop] = useState('');
  const [copyError, setCopyError] = useState('');
  const act = useAction((what: 'close') => api.post(`/forms/${form.id}/${what}`), { onSuccess: () => setConfirm(null), onError: () => setConfirm(null) });
  const link = useAction((key: string) => api.put(`/forms/${form.id}/link`, linkPayload(key)), { success: 'הקישור עודכן' });
  const copy = useAction(() => api.post<{ id: number }>(`/forms/${form.id}/copy`, { name: copyName, ...linkPayload(copyWorkshop) }), {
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
          {manage && form.status === 'DRAFT' && <Button variant="primary" onClick={() => setSending('distribute')}>הפצת ה{kind}</Button>}
          {manage && form.status === 'OPEN' && <Button onClick={() => setSending('send')}>שליחה לנמענים</Button>}
          {manage && form.status === 'OPEN' && <Button variant="danger" onClick={() => setConfirm('close')}>נעילה לתגובות</Button>}
        </>}
      />

      <Card className="mb-3 grid gap-3 p-4 text-sm md:grid-cols-3">
        <div><p className="text-slate-500">משיבים</p><p className="font-medium">{form.eligible === null ? form.responses : `${form.responses} מתוך ${form.eligible} שנכחו (${form.responsePercent ?? 0}%)`}</p></div>
        <div><p className="text-slate-500">הופץ / נסגר</p><p className="font-medium">{form.distributedAt ? fmtDateTime(form.distributedAt) : 'עדיין לא'} · {form.status === 'CLOSED' ? `נסגר ב-${form.closedAt ? fmtDateTime(form.closedAt) : fmtDate(form.closeDate)}` : form.closeDate ? `תאריך סגירה: ${fmtDate(form.closeDate)}` : 'בלי תאריך סגירה'}</p></div>
        <div>
          <p className="text-slate-500">קשור לסדנה / אירוע / תכנית</p>
          {form.kind === 'SURVEY' && form.status !== 'DRAFT' && !readOnly ? (
            <ProgramPicker label="" value={form.programKey} onChange={(k) => link.mutate(k)} programs={meta.programs} />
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
        title="נעילה לתגובות"
        description="אחרי הנעילה אי אפשר יהיה לענות."
        confirmLabel="נעילה"
        loading={act.isPending}
        onConfirm={() => confirm && act.mutate(confirm)}
      />
      {sending && <SendDialog form={form} kind={kind} mode={sending} onClose={() => setSending(null)} />}
      {copying && (
        <Dialog open onOpenChange={setCopying} title={`העתקת ${kind}`} description="נוצרת טיוטה חדשה עם אותן שאלות." footer={<><Button variant="primary" loading={copy.isPending} onClick={() => copy.mutate(undefined)}>יצירה</Button><Button onClick={() => setCopying(false)}>חזרה</Button></>}>
          <div className="space-y-3">
            <Field label="שם" required><Input value={copyName} onChange={(e) => setCopyName(e.target.value)} /></Field>
            <ProgramPicker value={copyWorkshop} onChange={setCopyWorkshop} programs={meta.programs} required={form.kind === 'FEEDBACK'} />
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

/** קובץ CSV עם BOM, כדי שאקסל יפתח עברית נכון. שורה לכל משיב, עמודה לכל שאלה */
function exportCsv(form: FormDto, rows: Results['byMember']) {
  const questions = form.items.filter((i) => !isLayout(i.type));
  const cell = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [['שם', 'תאריך מילוי', ...questions.map((q) => q.text)], ...rows.map((r) => [r.memberName, fmtDateTime(r.submittedAt), ...questions.map((q) => (r.answers[q.id] === undefined ? '' : Array.isArray(r.answers[q.id]) ? (r.answers[q.id] as string[]).join(', ') : String(r.answers[q.id])))])];
  const blob = new Blob(['\uFEFF' + lines.map((l) => l.map(cell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${form.name}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}

const show = (v: AnswerValue) => (v === undefined ? '—' : Array.isArray(v) ? v.join(', ') : String(v));

/** הפצה דרך המערכת: בחירת נמענים וניסוח ההודעה. בלי נמענים, רק פותחים את הקישור להפצה ידנית */
function SendDialog({ form, kind, mode, onClose }: { form: FormDto; kind: string; mode: 'distribute' | 'send'; onClose: () => void }) {
  const [audiences, setAudiences] = useState<string[]>([]);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [result, setResult] = useState<{ recipients: number; sent: number; skipped: number; alreadyAnswered: number } | null>(null);
  const toggle = (a: string, on: boolean) => setAudiences(on ? [...audiences, a] : audiences.filter((x) => x !== a));
  const run = useAction(async () => {
    if (audiences.length && !message.trim()) throw new ApiError(400, 'VALIDATION', 'יש לנסח את הודעת ההפצה', {});
    if (mode === 'send' && !audiences.length) throw new ApiError(400, 'VALIDATION', 'יש לבחור למי לשלוח', {});
    if (mode === 'distribute') await api.post(`/forms/${form.id}/distribute`);
    return audiences.length ? api.post<{ recipients: number; sent: number; skipped: number; alreadyAnswered: number }>(`/forms/${form.id}/send`, { audiences, message }) : null;
  }, { silentCodes: ['VALIDATION'], onSuccess: (r) => { if (r) setResult(r); else onClose(); }, onError: (e: ApiError) => setError(e.message) });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={mode === 'distribute' ? `הפצת ה${kind}` : `שליחת ה${kind} לנמענים`}
      description={mode === 'distribute' ? 'אחרי ההפצה אי אפשר לערוך את הטופס. אפשר לשלוח אותו כבר עכשיו מהמערכת, או להפיץ ידנית בקישור.' : 'מי שכבר ענה לא יקבל שוב.'}
      footer={result ? <Button onClick={onClose}>סגירה</Button> : <><Button variant="primary" loading={run.isPending} onClick={() => { setError(''); run.mutate(undefined); }}>{audiences.length || mode === 'send' ? 'שליחה' : 'הפצה'}</Button><Button onClick={onClose}>חזרה</Button></>}>
      {result ? (
        <InlineAlert tone="green">ההודעות נשמרו בתיבת היוצאות ל-{result.recipients} נמענים{result.skipped ? ` (${result.skipped} בלי מייל או טלפון, לא נשלחו)` : ''}{result.alreadyAnswered ? `. ${result.alreadyAnswered} כבר ענו ולא קיבלו` : ''}.</InlineAlert>
      ) : (
        <div className="space-y-3">
          <p className="text-sm font-medium text-slate-700">למי להפיץ</p>
          {form.program && <Checkbox label={`למשתתפי ${form.workshopName ?? 'התכנית המקושרת'}`} checked={audiences.includes('PROGRAM')} onChange={(v) => toggle('PROGRAM', v)} />}
          <Checkbox label="לכל החברים הפעילים" checked={audiences.includes('ACTIVE')} onChange={(v) => toggle('ACTIVE', v)} />
          <Checkbox label="לכל חברי מועדון צא ולמד" checked={audiences.includes('STUDY_CLUB')} onChange={(v) => toggle('STUDY_CLUB', v)} />
          {audiences.length > 0 && (
            <Field label="הודעת ההפצה" required hint="הקישור האישי למילוי נוסף בסוף ההודעה. אפשר לכתוב {{שם}} לשם הפרטי, ו-{{קישור}} כדי למקם את הקישור בעצמכם.">
              <Textarea value={message} onChange={(e) => setMessage(e.target.value)} />
            </Field>
          )}
          {error && <InlineAlert tone="red">{error}</InlineAlert>}
        </div>
      )}
    </Dialog>
  );
}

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
        <Button size="sm" className="ms-auto" onClick={() => exportCsv(form, res.data!.byMember)}>יצוא לאקסל</Button>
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
