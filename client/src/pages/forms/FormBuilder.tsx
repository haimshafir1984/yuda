import { useQuery } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useAction } from '../../components/toast';
import { Badge, Button, Card, Checkbox, Field, InlineAlert, Input, Select, Textarea } from '../../components/ui';
import { api, ApiError } from '../../lib/api';
import { BankQuestion, FormDto, FormsMeta, isLayout } from './formShared';

interface Draft {
  key: number;
  type: string;
  text: string;
  description: string;
  required: boolean;
  options: string; // אפשרות בכל שורה
  maxRating: number;
  parentKey: number | null;
  parentValue: string;
  bankQuestionId: number | null;
}

let seq = 0;
const blank = (type: string): Draft => ({ key: ++seq, type, text: '', description: '', required: false, options: '', maxRating: 5, parentKey: null, parentValue: '', bankQuestionId: null });

const toDrafts = (form: FormDto): Draft[] => {
  const drafts = form.items.map((i) => ({
    ...blank(i.type), text: i.template ?? i.text, description: i.description ?? '', required: i.required, options: i.options.join('\n'), maxRating: i.maxRating ?? 5, bankQuestionId: i.bankQuestionId ?? null,
  }));
  form.items.forEach((i, idx) => {
    if (i.showIf) { drafts[idx].parentKey = drafts[i.showIf.index]?.key ?? null; drafts[idx].parentValue = i.showIf.value; }
  });
  return drafts;
};
const lines = (s: string) => s.split('\n').map((o) => o.trim()).filter(Boolean);

/** עריכת טיוטה: שאלות, כותרות משנה, מעברי עמוד ושאלות מותנות */
export default function FormBuilder({ form, meta }: { form: FormDto; meta: FormsMeta }) {
  const [name, setName] = useState(form.name);
  const [intro, setIntro] = useState(form.intro ?? '');
  const [closeDate, setCloseDate] = useState(form.closeDate ?? '');
  const [workshopId, setWorkshopId] = useState(String(form.workshopId ?? ''));
  const [items, setItems] = useState<Draft[]>(() => toDrafts(form));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [dirty, setDirty] = useState(false);
  const bank = useQuery({ queryKey: ['bank-questions'], queryFn: () => api.get<BankQuestion[]>('/bank-questions'), enabled: form.kind === 'FEEDBACK' });

  const change = (next: Draft[]) => { setItems(next); setDirty(true); };
  const update = (key: number, patch: Partial<Draft>) => change(items.map((i) => (i.key === key ? { ...i, ...patch } : i)));
  const move = (idx: number, by: number) => {
    const next = [...items];
    [next[idx], next[idx + by]] = [next[idx + by], next[idx]];
    change(next);
  };
  const optionsOf = (d: Draft) => (d.type === 'VERBAL' ? meta.verbalOptions : lines(d.options));

  const payload = () => ({
    kind: form.kind, name, intro: intro || null, closeDate: closeDate || null, workshopId: Number(workshopId) || null,
    items: items.map((d, idx) => {
      const parentIdx = items.findIndex((p) => p.key === d.parentKey);
      return {
        type: d.type, text: d.text, description: d.description || null, required: d.required, options: lines(d.options),
        maxRating: d.type === 'NUMBER' ? d.maxRating : null, bankQuestionId: d.bankQuestionId,
        // תלות בשאלה שהוזזה אל אחרי השאלה הזאת נשלחת כמו שהיא, והשרת מחזיר שגיאה מסבירה
        showIf: d.parentKey !== null && parentIdx !== -1 && parentIdx !== idx && d.parentValue ? { index: parentIdx, value: d.parentValue } : null,
      };
    }),
  });

  const save = useAction(() => api.put(`/forms/${form.id}`, payload()), {
    success: 'הטיוטה נשמרה', silentCodes: ['VALIDATION'],
    onSuccess: () => { setDirty(false); setErrors({}); },
    onError: (e: ApiError) => setErrors({ ...e.fields, _: e.message }),
  });

  return (
    <div className="space-y-3">
      <Card className="grid gap-3 p-4 md:grid-cols-2">
        <Field label="שם" required error={errors.name}><Input value={name} onChange={(e) => { setName(e.target.value); setDirty(true); }} /></Field>
        <Field label="תאריך סגירה לתגובות" error={errors.closeDate} hint="פתוח עד סוף היום הזה"><Input type="date" value={closeDate} onChange={(e) => { setCloseDate(e.target.value); setDirty(true); }} /></Field>
        <Field label="אירוע / סדנה מקושרים" required={form.kind === 'FEEDBACK'} error={errors.workshopId}>
          <Select value={workshopId} onChange={(e) => { setWorkshopId(e.target.value); setDirty(true); }}>
            <option value="">ללא</option>
            {meta.workshops.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
          </Select>
        </Field>
        <Field label="פסקת פתיחה" className="md:col-span-2"><Textarea value={intro} onChange={(e) => { setIntro(e.target.value); setDirty(true); }} /></Field>
      </Card>

      {items.map((d, idx) => {
        const locked = d.bankQuestionId !== null;
        const parents = items.slice(0, idx).filter((p) => ['RADIO', 'CHECKBOX', 'VERBAL'].includes(p.type));
        const parent = items.find((p) => p.key === d.parentKey);
        const err = errors[`items.${idx}`] ?? errors[`items.${idx}.text`];
        return (
          <Card key={d.key} className="p-4">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-medium text-slate-700">
                <span>{idx + 1}.</span><span>{meta.types[d.type]}</span>
                {locked && <Badge tone="blue">שאלה מהמאגר</Badge>}
              </div>
              <div className="flex gap-1">
                <Button size="sm" variant="ghost" aria-label="העברה למעלה" disabled={idx === 0} onClick={() => move(idx, -1)}><ArrowUp className="size-4" aria-hidden /></Button>
                <Button size="sm" variant="ghost" aria-label="העברה למטה" disabled={idx === items.length - 1} onClick={() => move(idx, 1)}><ArrowDown className="size-4" aria-hidden /></Button>
                <Button size="sm" variant="ghost" aria-label="הסרה" onClick={() => change(items.filter((x) => x.key !== d.key).map((x) => (x.parentKey === d.key ? { ...x, parentKey: null, parentValue: '' } : x)))}><Trash2 className="size-4" aria-hidden /></Button>
              </div>
            </div>
            {d.type !== 'PAGE_BREAK' && (
              <div className="space-y-3">
                <Field label={d.type === 'HEADING' ? 'כותרת' : 'נוסח השאלה'} required error={err}><Input value={d.text} disabled={locked} onChange={(e) => update(d.key, { text: e.target.value })} /></Field>
                <Field label="הסבר מתחת לשאלה (לא חובה)"><Textarea className="!min-h-16" value={d.description} onChange={(e) => update(d.key, { description: e.target.value })} /></Field>
                {(d.type === 'RADIO' || d.type === 'CHECKBOX') && <Field label="אפשרויות (אחת בכל שורה)" required><Textarea disabled={locked} value={d.options} onChange={(e) => update(d.key, { options: e.target.value })} /></Field>}
                {d.type === 'NUMBER' && <Field label="דירוג עד"><Input type="number" min={2} max={10} disabled={locked} value={d.maxRating} onChange={(e) => update(d.key, { maxRating: Number(e.target.value) })} className="max-w-28" /></Field>}
                {!isLayout(d.type) && <Checkbox label="שאלת חובה" checked={d.required} onChange={(v) => update(d.key, { required: v })} />}
              </div>
            )}
            {d.type !== 'PAGE_BREAK' && parents.length > 0 && (
              <div className="mt-3 grid gap-3 border-t border-slate-100 pt-3 md:grid-cols-2">
                <Field label="להציג רק אם בשאלה">
                  <Select value={d.parentKey ?? ''} onChange={(e) => update(d.key, { parentKey: Number(e.target.value) || null, parentValue: '' })}>
                    <option value="">להציג תמיד</option>
                    {parents.map((p) => <option key={p.key} value={p.key}>{p.text || meta.types[p.type]}</option>)}
                  </Select>
                </Field>
                {parent && (
                  <Field label="נבחרה התשובה" required>
                    <Select value={d.parentValue} onChange={(e) => update(d.key, { parentValue: e.target.value })}>
                      <option value="">בחרו תשובה</option>
                      {optionsOf(parent).map((o) => <option key={o} value={o}>{o}</option>)}
                    </Select>
                  </Field>
                )}
              </div>
            )}
          </Card>
        );
      })}

      <Card className="flex flex-wrap items-end gap-3 p-4">
        <Field label="הוספה לטופס" className="min-w-56">
          <Select value="" onChange={(e) => e.target.value && change([...items, blank(e.target.value)])}>
            <option value="">בחרו סוג...</option>
            {Object.entries(meta.types).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </Select>
        </Field>
        {form.kind === 'FEEDBACK' && (
          <Field label="הוספה ממאגר השאלות" className="min-w-72">
            <Select value="" onChange={(e) => {
              const q = bank.data?.find((x) => x.id === Number(e.target.value));
              if (q) change([...items, { ...blank(q.type), text: q.text, options: q.options.join('\n'), maxRating: q.maxRating ?? 5, bankQuestionId: q.id }]);
            }}>
              <option value="">{bank.data?.length ? 'בחרו שאלה...' : 'המאגר ריק'}</option>
              {bank.data?.filter((q) => !items.some((i) => i.bankQuestionId === q.id)).map((q) => <option key={q.id} value={q.id}>{q.category}: {q.text}</option>)}
            </Select>
          </Field>
        )}
        <Button variant="primary" className="ms-auto" loading={save.isPending} disabled={!dirty} onClick={() => save.mutate(undefined)}>שמירת הטיוטה</Button>
      </Card>
      {errors._ && <InlineAlert tone="red">{errors._}</InlineAlert>}
      {dirty && <InlineAlert>יש שינויים שלא נשמרו. ההפצה משתמשת בגרסה שנשמרה.</InlineAlert>}
    </div>
  );
}
