import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, Pencil, Plus, Trash2, X } from 'lucide-react';
import { useState } from 'react';
import { useAction } from '../../components/toast';
import { Badge, Button, Card, Checkbox, ConfirmDialog, Dialog, EmptyState, ErrorBlock, Field, InlineAlert, Input, Select, Spinner } from '../../components/ui';
import { api, ApiError } from '../../lib/api';

interface Q { id: number; text: string; type: 'TEXT' | 'SINGLE_CHOICE' | 'MULTI_CHOICE'; required: boolean; options: { id: number; label: string }[] }
interface Form { id?: number; text: string; type: Q['type']; required: boolean; options: { label: string }[] }
const typeLabel: Record<Q['type'], string> = { TEXT: 'טקסט חופשי', SINGLE_CHOICE: 'בחירה יחידה', MULTI_CHOICE: 'בחירה מרובה' };
const empty = (): Form => ({ text: '', type: 'TEXT', required: false, options: [{ label: '' }, { label: '' }] });

/** שאלות טופס הגשת המועמדות של המחזור. האתר שואב אותן מכאן, והתשובות מגיעות לכרטיס המועמד */
export default function QuestionsTab({ cycleId, canEdit, base = '/scholarships/cycles', itemBase = '/scholarships/questions', title = 'שאלות בטופס הגשת המועמדות' }: { cycleId: number; canEdit: boolean; base?: string; itemBase?: string; title?: string }) {
  const qc = useQueryClient();
  const key = ['questions', base, cycleId];
  const q = useQuery({ queryKey: key, queryFn: () => api.get<Q[]>(`${base}/${cycleId}/questions`) });
  const [form, setForm] = useState<Form | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [deleting, setDeleting] = useState<Q | null>(null);
  const done = (data: unknown) => qc.setQueryData(key, data);
  const save = useAction(
    (f: Form) => {
      const body = { text: f.text, type: f.type, required: f.required, options: f.type === 'TEXT' ? [] : f.options.filter((o) => o.label.trim()) };
      return f.id ? api.put<Q[]>(`${itemBase}/${f.id}`, body) : api.post<Q[]>(`${base}/${cycleId}/questions`, body);
    },
    { success: 'השאלה נשמרה', silentCodes: ['VALIDATION'], onSuccess: (d) => { done(d); setForm(null); }, onError: (e: ApiError) => e.code === 'VALIDATION' && setErrors(e.fields) },
  );
  const del = useAction((x: Q) => api.del<Q[]>(`${itemBase}/${x.id}`), { success: 'השאלה נמחקה', onSuccess: (d) => { done(d); setDeleting(null); }, onError: () => setDeleting(null) });
  const move = useAction((ids: number[]) => api.put<Q[]>(`${base}/${cycleId}/questions-order`, { ids }), { onSuccess: done });

  if (q.isLoading) return <Spinner />;
  if (q.error) return <ErrorBlock error={q.error} onRetry={() => q.refetch()} />;
  const list = q.data ?? [];
  const submit = () => {
    if (!form) return;
    const e: Record<string, string> = {};
    if (!form.text.trim()) e.text = 'נוסח השאלה הוא שדה חובה';
    if (form.type !== 'TEXT' && form.options.filter((o) => o.label.trim()).length < 2) e.options = 'שאלת בחירה דורשת לפחות שתי אפשרויות';
    setErrors(e);
    if (!Object.keys(e).length) save.mutate(form);
  };
  const swap = (i: number, d: number) => { const ids = list.map((x) => x.id); [ids[i], ids[i + d]] = [ids[i + d], ids[i]]; move.mutate(ids); };

  return (
    <Card>
      <div className="flex items-center justify-between border-b border-slate-200 p-3">
        <h2 className="font-semibold text-slate-900">{title}</h2>
        {canEdit && <Button variant="primary" size="sm" onClick={() => { setErrors({}); setForm(empty()); }}><Plus className="size-4" aria-hidden /> הוסף שאלה</Button>}
      </div>
      <div className="space-y-3 p-3">
        <InlineAlert tone="blue">האתר מציג את השאלות האלה בטופס ההגשה. שינוי כאן לא משנה תשובות של מי שכבר הגיש מועמדות. בלי שאלות, הטופס באתר נשאר שדה טקסט חופשי.</InlineAlert>
        {list.length === 0 ? <EmptyState title="עוד לא הוגדרו שאלות" /> : (
          <ol className="space-y-2">
            {list.map((x, i) => (
              <li key={x.id} className="flex flex-wrap items-center gap-2 rounded-md border border-slate-200 p-3">
                <span className="w-6 text-slate-500">{i + 1}.</span>
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{x.text}</p>
                  <p className="text-sm text-slate-600">{typeLabel[x.type]}{x.options.length > 0 && `: ${x.options.map((o) => o.label).join(' | ')}`}</p>
                </div>
                {x.required && <Badge tone="amber">חובה</Badge>}
                {canEdit && (
                  <div className="flex gap-1.5">
                    <Button size="sm" disabled={i === 0 || move.isPending} onClick={() => swap(i, -1)} aria-label="העלאה"><ArrowUp className="size-3.5" aria-hidden /></Button>
                    <Button size="sm" disabled={i === list.length - 1 || move.isPending} onClick={() => swap(i, 1)} aria-label="הורדה"><ArrowDown className="size-3.5" aria-hidden /></Button>
                    <Button size="sm" onClick={() => { setErrors({}); setForm({ id: x.id, text: x.text, type: x.type, required: x.required, options: x.options.length ? x.options.map((o) => ({ label: o.label })) : [{ label: '' }, { label: '' }] }); }}><Pencil className="size-3.5" aria-hidden /> עריכה</Button>
                    <Button size="sm" variant="danger" onClick={() => setDeleting(x)} aria-label={`מחיקת השאלה ${x.text}`}><Trash2 className="size-3.5" aria-hidden /></Button>
                  </div>
                )}
              </li>
            ))}
          </ol>
        )}
      </div>
      <Dialog open={!!form} onOpenChange={(o) => !o && setForm(null)} title={form?.id ? 'עריכת שאלה' : 'שאלה חדשה'} wide
        footer={<><Button variant="primary" loading={save.isPending} onClick={submit}>שמירה</Button><Button onClick={() => setForm(null)} disabled={save.isPending}>ביטול</Button></>}>
        {form && (
          <div className="space-y-4">
            <Field label="נוסח השאלה" required error={errors.text}><Input value={form.text} onChange={(e) => setForm({ ...form, text: e.target.value })} /></Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="סוג השדה"><Select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value as Q['type'] })}>{Object.entries(typeLabel).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
              <div className="flex items-end pb-2"><Checkbox label="שאלת חובה" checked={form.required} onChange={(c) => setForm({ ...form, required: c })} /></div>
            </div>
            {form.type !== 'TEXT' && (
              <fieldset>
                <legend className="mb-1 text-sm font-medium text-slate-700">אפשרויות תשובה</legend>
                <div className="space-y-2">
                  {form.options.map((o, i) => (
                    <div key={i} className="flex gap-2">
                      <Input aria-label={`אפשרות ${i + 1}`} value={o.label} onChange={(e) => setForm({ ...form, options: form.options.map((x, j) => (j === i ? { label: e.target.value } : x)) })} />
                      <Button size="sm" variant="ghost" aria-label={`הסרת אפשרות ${i + 1}`} onClick={() => setForm({ ...form, options: form.options.filter((_, j) => j !== i) })}><X className="size-4" aria-hidden /></Button>
                    </div>
                  ))}
                </div>
                {errors.options && <p role="alert" className="mt-1 text-xs text-red-700">{errors.options}</p>}
                <Button size="sm" className="mt-2" onClick={() => setForm({ ...form, options: [...form.options, { label: '' }] })}><Plus className="size-3.5" aria-hidden /> הוסף אפשרות</Button>
              </fieldset>
            )}
          </div>
        )}
      </Dialog>
      <ConfirmDialog open={!!deleting} onOpenChange={(o) => !o && setDeleting(null)} title="מחיקת שאלה" description={`למחוק את השאלה "${deleting?.text ?? ''}"? תשובות שכבר נשמרו אצל מועמדים לא ימחקו.`} confirmLabel="מחיקה" loading={del.isPending} onConfirm={() => deleting && del.mutate(deleting)} />
    </Card>
  );
}
