import { useQuery } from '@tanstack/react-query';
import { Download, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAction } from '../../components/toast';
import { Badge, Button, Card, Checkbox, Column, DataTable, EmptyState, ErrorBlock, Field, InlineAlert, Input, PageHeader, Select, Spinner } from '../../components/ui';
import { api, ApiError } from '../../lib/api';
import { useCan, useEditState } from '../../lib/auth';
import { fmtDateTime } from '../../lib/format';

interface Feedbacks {
  kinds: Record<string, string>;
  withoutQuestions: string[];
  items: { id: number; kind: string; sentAt: string; submittedAt: string | null; overdue: boolean; answers: { question: string; answer: string | number | null }[] | null }[];
}

/** לשונית "משובים" בכרטיס שפ"ח */
export function FeedbacksTab({ treatmentId }: { treatmentId: number }) {
  const q = useQuery({ queryKey: ['treatment-feedbacks', treatmentId], queryFn: () => api.get<Feedbacks>(`/treatments/${treatmentId}/feedbacks`) });
  if (q.isLoading) return <Spinner />;
  if (q.error || !q.data) return <ErrorBlock error={q.error} onRetry={() => q.refetch()} />;
  const d = q.data;
  return (
    <div className="space-y-3">
      {d.withoutQuestions.length > 0 && <InlineAlert>לא נשלחים: {d.withoutQuestions.join(', ')}, כי עדיין לא הוגדרו שאלות. <Link className="underline" to="/treatments/feedback-questions">להגדרת השאלות</Link></InlineAlert>}
      <p className="text-sm text-slate-600">משוב התחלה נשלח אחרי 5 פגישות, משוב אמצע אחרי 25, ומשוב סיום עם סיום הטיפול.</p>
      {!d.items.length && <Card><EmptyState title="עדיין לא נשלחו משובים" /></Card>}
      {d.items.map((f) => (
        <Card key={f.id} className="p-4 text-sm">
          <p className="flex flex-wrap items-center gap-2 font-semibold">
            {d.kinds[f.kind]}
            {f.submittedAt ? <Badge tone="green">מולא {fmtDateTime(f.submittedAt)}</Badge> : <Badge tone={f.overdue ? 'red' : 'amber'}>{f.overdue ? 'באיחור' : 'ממתין למילוי'}</Badge>}
            <span className="font-normal text-slate-500">נשלח {fmtDateTime(f.sentAt)}</span>
          </p>
          {f.answers && <dl className="mt-2 space-y-2">{f.answers.map((a, i) => <div key={i}><dt className="text-slate-500">{a.question}</dt><dd className="whitespace-pre-line">{a.answer ?? '—'}</dd></div>)}</dl>}
        </Card>
      ))}
    </div>
  );
}

/** הצעה לשיחת חתך עם המטפל, אחת לחודשיים */
export function CheckInBanner({ treatmentId }: { treatmentId: number }) {
  const { readOnly } = useEditState();
  const [days, setDays] = useState('14');
  const q = useQuery({ queryKey: ['check-in', treatmentId], queryFn: () => api.get<{ date: string | null; due: boolean }>(`/treatments/${treatmentId}/check-in`) });
  const answer = useAction((a: { answer: string; days?: number }) => api.post(`/treatments/${treatmentId}/check-in`, a), { success: 'נרשם' });
  if (!q.data?.due) return null;
  return (
    <div className="mb-4 space-y-2 rounded-md border border-sky-200 bg-sky-50 p-3 text-sm">
      <p className="font-medium">כדאי לקיים שיחת חתך עם המטפל?</p>
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="primary" disabled={readOnly} onClick={() => answer.mutate({ answer: 'WILL_CALL' })}>אוקיי, אתקשר</Button>
        <Button size="sm" disabled={readOnly} onClick={() => answer.mutate({ answer: 'NOT_NEEDED' })}>לא צריך</Button>
        <span className="inline-flex items-center gap-1">
          <Button size="sm" disabled={readOnly || !(Number(days) >= 1)} onClick={() => answer.mutate({ answer: 'SNOOZE', days: Number(days) })}>הזכר לי בעוד</Button>
          <Input type="number" min={1} aria-label="בעוד כמה ימים" className="!w-20 !py-1" value={days} onChange={(e) => setDays(e.target.value)} /> ימים
        </span>
      </div>
    </div>
  );
}

interface Question { text: string; type: string; required: boolean }
interface Templates { kinds: Record<string, string>; types: Record<string, string>; templates: Record<string, Question[]> }

export function FeedbackQuestionsPage() {
  const q = useQuery({ queryKey: ['feedback-templates'], queryFn: () => api.get<Templates>('/treatment-feedback-templates') });
  const manage = useCan('treatments', 3);
  if (q.isLoading) return <Spinner />;
  if (q.error || !q.data) return <ErrorBlock error={q.error} onRetry={() => q.refetch()} />;
  const d = q.data;
  return (
    <>
      <PageHeader title="שאלות משוב המטופל" subtitle="את השאלות מגדירה העו״סית הראשית. משוב בלי שאלות לא נשלח. שינוי לא משפיע על משובים שכבר נשלחו." breadcrumbs={[{ label: 'שפ״ח', to: '/treatments' }, { label: 'שאלות משוב' }]} />
      {!manage && <InlineAlert tone="blue">שינוי השאלות דורש הרשאת ניהול בשפ״ח.</InlineAlert>}
      <div className="space-y-4">
        {Object.entries(d.kinds).map(([kind, label]) => <KindEditor key={`${kind}-${JSON.stringify(d.templates[kind])}`} kind={kind} label={label} types={d.types} initial={d.templates[kind]} manage={manage} />)}
      </div>
    </>
  );
}

function KindEditor({ kind, label, types, initial, manage }: { kind: string; label: string; types: Record<string, string>; initial: Question[]; manage: boolean }) {
  const [list, setList] = useState(initial);
  const [error, setError] = useState('');
  const save = useAction(() => api.put(`/treatment-feedback-templates/${kind}`, { questions: list }), { success: `${label} נשמר`, silentCodes: ['VALIDATION'], onSuccess: () => setError(''), onError: (e: ApiError) => setError(Object.values(e.fields)[0] ?? e.message) });
  const set = (i: number, patch: Partial<Question>) => setList(list.map((x, j) => (i === j ? { ...x, ...patch } : x)));
  return (
    <Card className="space-y-3 p-4">
      <h2 className="font-semibold">{label}</h2>
      {!list.length && <p className="text-sm text-slate-500">אין שאלות, ולכן המשוב לא נשלח.</p>}
      {list.map((x, i) => (
        <div key={i} className="grid items-end gap-2 md:grid-cols-[1fr_12rem_auto_auto]">
          <Field label={`שאלה ${i + 1}`}><Input disabled={!manage} value={x.text} onChange={(e) => set(i, { text: e.target.value })} /></Field>
          <Select aria-label={`סוג שאלה ${i + 1}`} disabled={!manage} value={x.type} onChange={(e) => set(i, { type: e.target.value })}>{Object.entries(types).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>
          <Checkbox label="חובה" disabled={!manage} checked={x.required} onChange={(v) => set(i, { required: v })} />
          <Button variant="ghost" aria-label={`הסרת שאלה ${i + 1}`} disabled={!manage} onClick={() => setList(list.filter((_, j) => j !== i))}><Trash2 className="size-4" aria-hidden /></Button>
        </div>
      ))}
      {error && <InlineAlert tone="red">{error}</InlineAlert>}
      <div className="flex gap-2">
        <Button size="sm" disabled={!manage} onClick={() => setList([...list, { text: '', type: 'RATING', required: true }])}><Plus className="size-4" aria-hidden /> שאלה</Button>
        <Button size="sm" variant="primary" disabled={!manage} loading={save.isPending} onClick={() => save.mutate(undefined)}>שמירה</Button>
      </div>
    </Card>
  );
}

interface Snapshot { title: string; columns: { key: string; label: string }[]; items: Record<string, string | number>[] }

export function SnapshotPage() {
  const prev = new Date(new Date().getFullYear(), new Date().getMonth() - 1, 1);
  const [period, setPeriod] = useState(`${prev.getFullYear()}-${String(prev.getMonth() + 1).padStart(2, '0')}`);
  const [year, month] = period.split('-').map(Number);
  const q = useQuery({ queryKey: ['snapshot', period], queryFn: () => api.get<Snapshot>('/treatment-snapshot', { year, month }), enabled: !!year && !!month });
  const cols: Column<Snapshot['items'][number]>[] = (q.data?.columns ?? []).map((c) => ({
    key: c.key,
    header: c.label,
    cell: (r) => (c.key === 'member' ? <Link className="font-medium text-teal-700 hover:underline" to={`/treatments/${r.id}`}>{r[c.key]}</Link> : <div className="max-w-xs whitespace-normal">{r[c.key] === '' ? '—' : r[c.key]}</div>),
  }));
  return (
    <>
      <PageHeader title="דוח תמונת מצב חודשי" subtitle="פעילים, מי שהסתיימו בחודש הדוח, מושהים ובהקפאה. הסטטוס הוא הסטטוס הנוכחי." breadcrumbs={[{ label: 'שפ״ח', to: '/treatments' }, { label: 'תמונת מצב' }]}
        actions={<a href={`/api/treatment-snapshot/export?year=${year}&month=${month}`} className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"><Download className="size-4" aria-hidden /> ייצוא ל-Excel (CSV)</a>} />
      <Card>
        <div className="border-b border-slate-200 p-3"><Field label="חודש הדוח" className="max-w-48"><Input type="month" value={period} onChange={(e) => e.target.value && setPeriod(e.target.value)} /></Field></div>
        {q.isLoading ? <Spinner /> : q.error ? <ErrorBlock error={q.error} onRetry={() => q.refetch()} /> : <DataTable caption="דוח תמונת מצב" columns={cols} rows={q.data!.items} rowKey={(r) => r.id} empty={<EmptyState title="אין טיפולים להצגה" />} />}
      </Card>
    </>
  );
}
