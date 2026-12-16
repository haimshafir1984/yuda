import { useQuery } from '@tanstack/react-query';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Badge, Button, Card, Checkbox, ConfirmDialog, Dialog, ErrorBlock, Field, InlineAlert, Input, PageHeader, Select, Spinner, Textarea } from '../../components/ui';
import { api, ApiError } from '../../lib/api';
import { useCan } from '../../lib/auth';
import { questionTypeLabel, requestTypeLabel, SITE_REQUEST_TYPES } from '../../lib/format';
import { useAction } from '../../components/toast';

interface RequestQuestion { id: number; requestType: string; text: string; type: 'TEXT' | 'SINGLE_CHOICE' | 'MULTI_CHOICE'; required: boolean; options: string[] }
/** האפשרויות נערכות כטקסט, שורה לכל אפשרות */
interface Form { id?: number; requestType: string; text: string; type: RequestQuestion['type']; required: boolean; options: string }

export default function RequestQuestionsPage() {
  const canEdit = useCan('requests');
  const q = useQuery({ queryKey: ['request-questions'], queryFn: () => api.get<RequestQuestion[]>('/request-questions') });
  const [form, setForm] = useState<Form | null>(null);
  const [error, setError] = useState('');
  const [deleting, setDeleting] = useState<RequestQuestion | null>(null);
  const save = useAction(
    ({ id, options, ...rest }: Form) => {
      const body = { ...rest, options: rest.type === 'TEXT' ? [] : options.split('\n').map((o) => o.trim()).filter(Boolean) };
      return id ? api.put(`/request-questions/${id}`, body) : api.post('/request-questions', body);
    },
    { success: 'השאלה נשמרה', silentCodes: ['VALIDATION'], onSuccess: () => setForm(null), onError: (e: ApiError) => e.code === 'VALIDATION' && setError(Object.values(e.fields)[0] ?? e.message) },
  );
  const del = useAction((x: RequestQuestion) => api.del(`/request-questions/${x.id}`), { success: 'השאלה הוסרה', onSuccess: () => setDeleting(null), onError: () => setDeleting(null) });

  if (q.isLoading) return <Spinner />;
  if (q.error) return <ErrorBlock error={q.error} onRetry={() => q.refetch()} />;

  const open = (f: Form) => { setError(''); setForm(f); };
  return (
    <>
      <PageHeader title="הגדרת שאלות" breadcrumbs={[{ label: 'פניות ובקשות סיוע', to: '/requests' }, { label: 'הגדרת שאלות' }]} />
      <p className="mb-3 text-sm text-slate-600">השאלות שמוגדרות כאן יופיעו בטופס הבקשה באתר, לפי סוג הפנייה. התשובות נשמרות בתיאור הפנייה.</p>
      <div className="space-y-3">
        {Object.entries(requestTypeLabel).map(([type, label]) => {
          const rows = (q.data ?? []).filter((x) => x.requestType === type);
          return (
            <Card key={type}>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 p-3">
                <h2 className="font-semibold text-slate-900">{label}{!SITE_REQUEST_TYPES.includes(type) && <span className="ms-2 text-xs font-normal text-slate-500">אין לסוג הזה טופס באתר כרגע</span>}</h2>
                {canEdit && <Button size="sm" onClick={() => open({ requestType: type, text: '', type: 'TEXT', required: false, options: '' })}><Plus className="size-4" aria-hidden /> הוסף שאלה</Button>}
              </div>
              {!rows.length ? <p className="p-3 text-sm text-slate-500">אין שאלות</p> : (
                <ul className="divide-y divide-slate-100">
                  {rows.map((x) => (
                    <li key={x.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
                      <span className="flex flex-wrap items-center gap-2">
                        <b className="font-medium">{x.text}</b>
                        <Badge>{questionTypeLabel[x.type]}</Badge>
                        {x.required && <Badge tone="amber">חובה</Badge>}
                        {!!x.options.length && <span className="text-slate-500">{x.options.join(' | ')}</span>}
                      </span>
                      {canEdit && (
                        <span className="flex gap-1.5">
                          <Button size="sm" onClick={() => open({ ...x, options: x.options.join('\n') })}><Pencil className="size-3.5" aria-hidden /> עריכה</Button>
                          <Button size="sm" variant="danger" onClick={() => setDeleting(x)} aria-label={`הסרת השאלה ${x.text}`}><Trash2 className="size-3.5" aria-hidden /></Button>
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          );
        })}
      </div>

      <Dialog
        open={!!form}
        onOpenChange={(o) => !o && setForm(null)}
        title={form ? `${form.id ? 'עריכת שאלה' : 'שאלה חדשה'}: ${requestTypeLabel[form.requestType]}` : ''}
        footer={
          <>
            <Button variant="primary" loading={save.isPending} onClick={() => form && save.mutate(form)}>שמירה</Button>
            <Button onClick={() => setForm(null)} disabled={save.isPending}>ביטול</Button>
          </>
        }
      >
        {form && (
          <div className="space-y-3">
            <Field label="נוסח השאלה" required><Input value={form.text} onChange={(e) => setForm({ ...form, text: e.target.value })} /></Field>
            <Field label="סוג השדה">
              <Select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value as Form['type'] })}>
                <option value="TEXT">טקסט חופשי</option>
                <option value="SINGLE_CHOICE">{questionTypeLabel.SINGLE_CHOICE}</option>
                <option value="MULTI_CHOICE">{questionTypeLabel.MULTI_CHOICE}</option>
              </Select>
            </Field>
            {form.type !== 'TEXT' && <Field label="אפשרויות תשובה" hint="כל אפשרות בשורה נפרדת"><Textarea value={form.options} onChange={(e) => setForm({ ...form, options: e.target.value })} /></Field>}
            <Checkbox label="שאלת חובה" checked={form.required} onChange={(c) => setForm({ ...form, required: c })} />
            {error && <InlineAlert tone="red">{error}</InlineAlert>}
          </div>
        )}
      </Dialog>
      <ConfirmDialog
        open={!!deleting}
        onOpenChange={(o) => !o && setDeleting(null)}
        title="הסרת שאלה"
        description={deleting ? `להסיר את השאלה "${deleting.text}" מהטופס? תשובות שכבר התקבלו נשארות בפניות.` : ''}
        confirmLabel="הסר שאלה"
        loading={del.isPending}
        onConfirm={() => deleting && del.mutate(deleting)}
      />
    </>
  );
}
