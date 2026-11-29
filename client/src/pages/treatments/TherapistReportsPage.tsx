import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { FileLink } from '../../components/FileUpload';
import { useAction } from '../../components/toast';
import { Badge, Button, Card, Column, DataTable, EmptyState, ErrorBlock, Field, Input, Ltr, PageHeader, Spinner } from '../../components/ui';
import { api, ApiError } from '../../lib/api';
import { useCan, useEditState } from '../../lib/auth';
import { fmtDateTime } from '../../lib/format';

interface Waiting { reportId: number; treatmentId: number; memberName: string; therapist: string; month: string; sessionsHeld: number; paidCancellations: number; notes: string | null; paymentRequestFileId: number | null; lowSessions: boolean }
interface RequestRow { id: number; recipient: string; month: string; sentTo: string | null; submittedAt: string | null; link: string }
interface Data { previousMonth: { year: number; month: number }; smatContact: { name: string; email: string; phone: string }; requests: RequestRow[]; waitingApproval: Waiting[] }

/** דוחות מטפלים: בקשות שנשלחו, ודוחות שממתינים לאישור העו"סית */
export default function TherapistReportsPage() {
  const q = useQuery({ queryKey: ['therapist-reports'], queryFn: () => api.get<Data>('/therapist-reports') });
  const { readOnly } = useEditState();
  const approve = useAction((id: number) => api.post(`/treatment-reports/${id}/approve`), { success: 'הדוח אושר והפגישות נספרו' });
  const send = useAction((m: { year: number; month: number }) => api.post<{ created: number; notSent: number; total: number }>('/therapist-reports/send', m), {
    success: (r) => (r.total === 0 ? 'אין טיפולים פעילים לדיווח' : `נוצרו ${r.created} בקשות חדשות${r.notSent ? `, ${r.notSent} לא נשלחו (חסר מייל או טלפון)` : ''}`),
  });
  if (q.isLoading) return <Spinner />;
  if (q.error || !q.data) return <ErrorBlock error={q.error} onRetry={() => q.refetch()} />;
  const d = q.data;
  const prev = d.previousMonth;

  const waitingCols: Column<Waiting>[] = [
    { key: 'm', header: 'מטופל', cell: (r) => <Link className="font-medium text-teal-700 hover:underline" to={`/treatments/${r.treatmentId}`}>{r.memberName}</Link> },
    { key: 't', header: 'מטפל', cell: (r) => r.therapist },
    { key: 'p', header: 'חודש', cell: (r) => r.month },
    { key: 's', header: 'פגישות', cell: (r) => <span>{r.sessionsHeld} {r.lowSessions && <Badge tone="amber">פחות מ-3: לבדיקה</Badge>}</span> },
    { key: 'c', header: 'ביטולים בתשלום', cell: (r) => r.paidCancellations },
    { key: 'n', header: 'הערת המטפל', cell: (r) => <div className="max-w-xs whitespace-pre-line">{r.notes ?? '—'}</div> },
    { key: 'f', header: 'דרישת תשלום', cell: (r) => (r.paymentRequestFileId ? <FileLink id={r.paymentRequestFileId} name="הורדה" /> : <span className="text-slate-400">לא צורפה</span>) },
    { key: 'a', header: '', cell: (r) => <Button size="sm" variant="primary" disabled={readOnly} aria-label={`אישור הדוח של ${r.memberName}`} onClick={() => approve.mutate(r.reportId)}>אישור</Button> },
  ];
  const requestCols: Column<RequestRow>[] = [
    { key: 'r', header: 'נמען', cell: (r) => r.recipient },
    { key: 'm', header: 'חודש', cell: (r) => r.month },
    { key: 's', header: 'נשלח אל', cell: (r) => (r.sentTo ? <Ltr>{r.sentTo}</Ltr> : <Badge tone="red">לא נשלח: חסרים פרטי קשר</Badge>) },
    { key: 'd', header: 'מולא', cell: (r) => (r.submittedAt ? <Badge tone="green">{fmtDateTime(r.submittedAt)}</Badge> : <Badge tone="amber">עדיין לא</Badge>) },
    { key: 'l', header: 'קישור', cell: (r) => (r.submittedAt ? '—' : <Button size="sm" onClick={() => void navigator.clipboard.writeText(new URL(r.link, window.location.origin).toString())} aria-label={`העתקת הקישור של ${r.recipient}`}>העתקה</Button>) },
  ];

  return (
    <>
      <PageHeader title="דוחות מטפלים" subtitle="ב-1 לכל חודש נשלחת אוטומטית בקשה על החודש הקודם." breadcrumbs={[{ label: 'שפ״ח', to: '/treatments' }, { label: 'דוחות מטפלים' }]}
        actions={<Button variant="primary" disabled={readOnly} loading={send.isPending} onClick={() => send.mutate(prev)}>שליחת בקשות על {prev.month}/{prev.year}</Button>} />
      <div className="space-y-4">
        <Card>
          <h2 className="border-b border-slate-200 p-3 font-semibold">ממתינים לאישור ({d.waitingApproval.length})</h2>
          <DataTable caption="דוחות שממתינים לאישור" columns={waitingCols} rows={d.waitingApproval} rowKey={(r) => r.reportId} empty={<EmptyState title="אין דוחות שממתינים לאישור" />} />
        </Card>
        <Card>
          <h2 className="border-b border-slate-200 p-3 font-semibold">בקשות שנשלחו</h2>
          <DataTable caption="בקשות לדוח" columns={requestCols} rows={d.requests} rowKey={(r) => r.id} empty={<EmptyState title="עדיין לא נשלחו בקשות" />} />
        </Card>
        <SmatContact key={JSON.stringify(d.smatContact)} initial={d.smatContact} />
      </div>
    </>
  );
}

function SmatContact({ initial }: { initial: Data['smatContact'] }) {
  const manage = useCan('treatments', 3);
  const [f, setF] = useState(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = useAction(() => api.put('/therapist-reports/smat-contact', f), { success: 'איש הקשר נשמר', silentCodes: ['VALIDATION'], onSuccess: () => setErrors({}), onError: (e: ApiError) => setErrors(e.fields) });
  return (
    <Card className="p-4">
      <h2 className="mb-2 font-semibold">איש הקשר הראשי של סמט</h2>
      <div className="grid gap-3 md:grid-cols-3">
        <Field label="שם"><Input disabled={!manage} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="מייל" error={errors.email}><Input ltr disabled={!manage} value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
        <Field label="טלפון"><Input ltr disabled={!manage} value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
      </div>
      <Button className="mt-3" disabled={!manage} loading={save.isPending} onClick={() => save.mutate(undefined)}>שמירה</Button>
    </Card>
  );
}
