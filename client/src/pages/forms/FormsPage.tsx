import { useQuery } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAction } from '../../components/toast';
import { Badge, Button, Card, Checkbox, Column, DataTable, Dialog, EmptyState, ErrorBlock, Field, InlineAlert, Input, PageHeader, Select, Spinner, Tabs, TabsContent, TabsList, Textarea } from '../../components/ui';
import { api, ApiError } from '../../lib/api';
import { useEditState } from '../../lib/auth';
import { fmtDate } from '../../lib/format';
import { BankQuestion, FormDto, FormKind, FormsMeta, linkPayload, ProgramPicker, statusTone, useFormsMeta } from './formShared';

type Row = Omit<FormDto, 'items'> & { questions: number };

export default function FormsPage() {
  const nav = useNavigate();
  const { readOnly } = useEditState();
  const meta = useFormsMeta();
  const [tab, setTab] = useState('forms');
  const [kind, setKind] = useState('');
  const [creating, setCreating] = useState(false);
  const forms = useQuery({ queryKey: ['forms', kind], queryFn: () => api.get<Row[]>('/forms', { kind }) });

  if (meta.isLoading) return <Spinner />;
  if (meta.error || !meta.data) return <ErrorBlock error={meta.error} onRetry={() => meta.refetch()} />;
  const m = meta.data;

  const cols: Column<Row>[] = [
    { key: 'n', header: 'שם', cell: (f) => <span className="font-medium">{f.name}</span> },
    { key: 'k', header: 'סוג', cell: (f) => m.kinds[f.kind] },
    { key: 's', header: 'סטטוס', cell: (f) => <Badge tone={statusTone(f.status)}>{m.statuses[f.status]}</Badge> },
    { key: 'w', header: 'אירוע מקושר', cell: (f) => f.workshopName ?? '—' },
    { key: 'r', header: 'משיבים', cell: (f) => (f.eligible === null ? f.responses : `${f.responses} מתוך ${f.eligible}${f.responsePercent === null ? '' : ` (${f.responsePercent}%)`}`) },
    { key: 'c', header: 'נסגר בתאריך', cell: (f) => fmtDate(f.closeDate) },
    { key: 'u', header: 'יוצר', cell: (f) => f.createdByName || '—' },
  ];

  return (
    <>
      <PageHeader title="שאלונים ומשובים" breadcrumbs={[{ label: 'שאלונים ומשובים' }]} actions={!readOnly && <Button variant="primary" onClick={() => setCreating(true)}><Plus className="size-4" aria-hidden /> טופס חדש</Button>} />
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList tabs={[{ value: 'forms', label: 'טפסים' }, { value: 'bank', label: 'מאגר שאלות למשובים' }]} />
        <TabsContent value="forms">
          <Card>
            <div className="border-b border-slate-200 p-3">
              <Select aria-label="סינון לפי סוג" value={kind} onChange={(e) => setKind(e.target.value)} className="max-w-48">
                <option value="">שאלונים ומשובים</option>
                <option value="SURVEY">שאלונים</option>
                <option value="FEEDBACK">משובים</option>
              </Select>
            </div>
            {forms.isLoading ? <Spinner /> : forms.error ? <ErrorBlock error={forms.error} onRetry={() => forms.refetch()} /> : (
              <DataTable caption="טבלת שאלונים ומשובים" columns={cols} rows={forms.data!} rowKey={(f) => f.id} onRowClick={(f) => nav(`/forms/${f.id}`)} empty={<EmptyState title="עדיין אין טפסים" />} />
            )}
          </Card>
        </TabsContent>
        <TabsContent value="bank"><Bank meta={m} readOnly={readOnly} /></TabsContent>
      </Tabs>
      {creating && <CreateDialog meta={m} onClose={() => setCreating(false)} onCreated={(id) => nav(`/forms/${id}`)} />}
    </>
  );
}

function CreateDialog({ meta, onClose, onCreated }: { meta: FormsMeta; onClose: () => void; onCreated: (id: number) => void }) {
  const [kind, setKind] = useState<FormKind>('SURVEY');
  const [name, setName] = useState('');
  const [program, setProgram] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const create = useAction(() => api.post<{ id: number }>('/forms', { kind, name, ...linkPayload(program), items: [] }), {
    silentCodes: ['VALIDATION'],
    onSuccess: (r) => onCreated(r.id),
    onError: (e: ApiError) => setErrors(e.fields),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title="טופס חדש" footer={<><Button variant="primary" loading={create.isPending} onClick={() => create.mutate(undefined)}>יצירת טיוטה</Button><Button onClick={onClose}>חזרה</Button></>}>
      <div className="space-y-3">
        <Field label="שאלון או משוב?" required hint={kind === 'SURVEY' ? 'התייעצות עם החברים על רעיון. לא חייב להיות מקושר לאירוע.' : 'תמיד מקושר לאירוע, ורק מי שנכח יכול לענות.'}>
          <Select value={kind} onChange={(e) => setKind(e.target.value as FormKind)}>
            <option value="SURVEY">שאלון</option>
            <option value="FEEDBACK">משוב</option>
          </Select>
        </Field>
        <Field label="שם" required error={errors.name}><Input value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <ProgramPicker value={program} onChange={setProgram} programs={meta.programs} required={kind === 'FEEDBACK'} error={errors.workshopId} />
      </div>
    </Dialog>
  );
}

interface Comparison {
  forms: { formId: number; formName: string; workshopName: string | null; answered: number; average: number | null; counts: Record<string, number>; texts: string[] }[];
}

function Bank({ meta, readOnly }: { meta: FormsMeta; readOnly: boolean }) {
  const bank = useQuery({ queryKey: ['bank-questions'], queryFn: () => api.get<BankQuestion[]>('/bank-questions') });
  const [adding, setAdding] = useState(false);
  const [comparing, setComparing] = useState<BankQuestion | null>(null);
  const [draft, setDraft] = useState({ category: '', text: '', type: 'VERBAL', options: '', maxRating: '5' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const add = useAction(
    () => api.post('/bank-questions', { category: draft.category, text: draft.text, type: draft.type, options: draft.options.split('\n').map((o) => o.trim()).filter(Boolean), maxRating: draft.type === 'NUMBER' ? Number(draft.maxRating) : null }),
    { success: 'השאלה נוספה למאגר', silentCodes: ['VALIDATION'], onSuccess: () => { setAdding(false); setDraft({ category: '', text: '', type: 'VERBAL', options: '', maxRating: '5' }); setErrors({}); }, onError: (e: ApiError) => setErrors(e.fields) },
  );
  const remove = useAction((id: number) => api.del(`/bank-questions/${id}`), { success: 'השאלה נמחקה' });

  if (bank.isLoading) return <Spinner />;
  if (bank.error) return <ErrorBlock error={bank.error} onRetry={() => bank.refetch()} />;
  const categories = [...new Set(bank.data!.map((q) => q.category))];
  const choice = draft.type === 'RADIO' || draft.type === 'CHECKBOX' || draft.type === 'VERBAL';

  return (
    <div className="space-y-3">
      {!readOnly && <div className="flex justify-end"><Button onClick={() => setAdding(true)}><Plus className="size-4" aria-hidden /> שאלה חדשה למאגר</Button></div>}
      {!bank.data!.length && <Card><EmptyState title="המאגר ריק" text="שאלה מוכנה מאפשרת להשוות תשובות בין משובים של אירועים שונים." /></Card>}
      {categories.map((c) => (
        <Card key={c} className="p-4">
          <h2 className="mb-2 font-semibold text-slate-900">{c}</h2>
          <ul className="divide-y divide-slate-100">
            {bank.data!.filter((q) => q.category === c).map((q) => (
              <li key={q.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                <div>
                  <p className="text-slate-900">{q.text}</p>
                  <p className="text-xs text-slate-500">נכללת ב-{q.forms.length} משובים</p>
                </div>
                <div className="flex gap-1">
                  <Button size="sm" onClick={() => setComparing(q)} disabled={!q.forms.length}>השוואת תשובות</Button>
                  {!readOnly && <Button size="sm" variant="danger" disabled={q.answers > 0 || q.forms.length > 0} title={q.answers ? 'התקבלו תשובות, אי אפשר למחוק' : q.forms.length ? 'השאלה כלולה בטופס' : 'מחיקה'} aria-label="מחיקת שאלה" onClick={() => remove.mutate(q.id)}><Trash2 className="size-4" aria-hidden /></Button>}
                </div>
              </li>
            ))}
          </ul>
        </Card>
      ))}

      {adding && (
        <Dialog open onOpenChange={setAdding} title="שאלה חדשה למאגר" description="אחרי השמירה אי אפשר לשנות את הנוסח או את האפשרויות." footer={<><Button variant="primary" loading={add.isPending} onClick={() => add.mutate(undefined)}>שמירה</Button><Button onClick={() => setAdding(false)}>חזרה</Button></>}>
          <div className="space-y-3">
            <Field label="קטגוריה" required error={errors.category} hint="לפי סוג המשובים שהשאלה מתאימה להם"><Input list="bank-categories" value={draft.category} onChange={(e) => setDraft({ ...draft, category: e.target.value })} /></Field>
            <datalist id="bank-categories">{categories.map((c) => <option key={c} value={c} />)}</datalist>
            <Field label="נוסח" required error={errors.text} hint={`אפשר לכלול ${meta.placeholder}, והוא יוחלף בשם האירוע`}><Textarea value={draft.text} onChange={(e) => setDraft({ ...draft, text: e.target.value })} /></Field>
            <Field label="סוג שאלה">
              <Select value={draft.type} onChange={(e) => setDraft({ ...draft, type: e.target.value })}>
                {Object.entries(meta.types).filter(([k]) => k !== 'HEADING' && k !== 'PAGE_BREAK').map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </Select>
            </Field>
            {choice && <Field label={draft.type === 'VERBAL' ? 'אפשרויות הדירוג (אחת בכל שורה). בלי הגדרה: מרוצה מאוד עד לא מרוצה' : 'אפשרויות (אחת בכל שורה)'} required={draft.type !== 'VERBAL'} error={errors.options}><Textarea value={draft.options} onChange={(e) => setDraft({ ...draft, options: e.target.value })} /></Field>}
            {draft.type === 'NUMBER' && <Field label="דירוג עד" error={errors.maxRating}><Input type="number" min={2} max={10} value={draft.maxRating} onChange={(e) => setDraft({ ...draft, maxRating: e.target.value })} /></Field>}
            {errors._ && <InlineAlert tone="red">{errors._}</InlineAlert>}
          </div>
        </Dialog>
      )}
      {comparing && <CompareDialog q={comparing} meta={meta} onClose={() => setComparing(null)} />}
    </div>
  );
}

function CompareDialog({ q, meta, onClose }: { q: BankQuestion; meta: FormsMeta; onClose: () => void }) {
  const [selected, setSelected] = useState<number[]>(q.forms.map((f) => f.id));
  const data = useQuery({ queryKey: ['bank-compare', q.id, selected], queryFn: () => api.get<Comparison>(`/bank-questions/${q.id}/compare`, { formIds: selected.join(',') }), enabled: selected.length > 0 });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} wide title="השוואת תשובות" description={q.text}>
      <div className="mb-3 rounded-md bg-slate-50 p-3 text-sm">
        <p className="text-slate-500">סוג השאלה: <span className="text-slate-900">{meta.types[q.type]}</span></p>
        <p className="mt-1 font-medium text-slate-900">תצוגה מקדימה</p>
        <p>{q.text}</p>
        {q.options.length > 0 && <ul className="mt-1 list-disc ps-5 text-slate-700">{q.options.map((o) => <li key={o}>{o}</li>)}</ul>}
        {q.type === 'NUMBER' && <p className="text-slate-700">דירוג מ-1 עד {q.maxRating ?? 5}</p>}
        {q.type === 'STARS' && <p className="text-slate-700">דירוג של 1 עד 5 כוכבים</p>}
      </div>
      <div className="mb-3 flex flex-wrap gap-3">
        {q.forms.map((f) => <Checkbox key={f.id} label={f.name} checked={selected.includes(f.id)} onChange={(v) => setSelected(v ? [...selected, f.id] : selected.filter((x) => x !== f.id))} />)}
      </div>
      {!selected.length ? <p className="text-sm text-slate-500">בחרו לפחות משוב אחד.</p> : data.isLoading ? <Spinner /> : data.error ? <ErrorBlock error={data.error} /> : (
        <ul className="space-y-3">
          {data.data!.forms.map((f) => (
            <li key={f.formId} className="rounded-md border border-slate-200 p-3 text-sm">
              <p className="font-medium">{f.formName} <span className="text-slate-500">· {f.workshopName ?? 'ללא אירוע'} · {f.answered} תשובות</span></p>
              {f.average !== null && <p>ממוצע: <b>{f.average}</b></p>}
              {Object.keys(f.counts).length > 0 && <p className="text-slate-700">{Object.entries(f.counts).map(([k, v]) => `${k}: ${v}`).join(' · ')}</p>}
              {f.texts.length > 0 && <ul className="list-disc ps-5">{f.texts.map((t, i) => <li key={i}>{t}</li>)}</ul>}
            </li>
          ))}
          {!data.data!.forms.length && <li className="text-sm text-slate-500">אין תוצאות להצגה, או שאין לך הרשאה לצפות בהן.</li>}
        </ul>
      )}
    </Dialog>
  );
}
