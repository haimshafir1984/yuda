import BrandLogo from '../components/BrandLogo';
import { useMutation, useQuery } from '@tanstack/react-query';
import { CheckCircle2 } from 'lucide-react';
import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { UploadButton } from '../components/FileUpload';
import { Button, Card, ErrorBlock, Field, InlineAlert, Input, Spinner, Textarea } from '../components/ui';
import { api, ApiError } from '../lib/api';

interface Patient { treatmentId: number; name: string; therapistName: string | null; alreadyReported: boolean }
interface Form { month: string; kind: 'PRIVATE' | 'SMAT'; submitted: boolean; patients: Patient[] }
interface Row { sessionsHeld: string; paidCancellations: string; notes: string; therapistName: string; file: { id: number; name: string } | null }

/** הדוח החודשי שהמטפל (או איש הקשר של סמט) ממלא בקישור אישי */
export default function PublicTherapistReport() {
  const { token } = useParams();
  const q = useQuery({ queryKey: ['therapist-form', token], queryFn: () => api.get<Form>(`/public/therapist-report/${token}`), retry: false });
  const [rows, setRows] = useState<Record<number, Row>>({});
  const [error, setError] = useState('');
  const rowOf = (p: Patient): Row => rows[p.treatmentId] ?? { sessionsHeld: '', paidCancellations: '0', notes: '', therapistName: p.therapistName ?? '', file: null };
  const set = (p: Patient, patch: Partial<Row>) => { setRows((all) => ({ ...all, [p.treatmentId]: { ...(all[p.treatmentId] ?? rowOf(p)), ...patch } })); setError(''); };
  const pending = q.data?.patients.filter((p) => !p.alreadyReported) ?? [];
  const send = useMutation({
    mutationFn: () => api.post(`/public/therapist-report/${token}`, {
      rows: pending.map((p) => {
        const r = rowOf(p);
        return { treatmentId: p.treatmentId, sessionsHeld: Number(r.sessionsHeld), paidCancellations: Number(r.paidCancellations || 0), notes: r.notes || null, therapistName: r.therapistName || null, fileId: r.file?.id ?? null };
      }),
    }),
    onError: (e) => setError(e instanceof ApiError ? (e.code === 'VALIDATION' ? Object.values(e.fields)[0] ?? e.message : e.message) : 'אירעה שגיאה. נסו שוב'),
  });
  const submit = () => {
    if (pending.some((p) => rowOf(p).sessionsHeld === '')) return setError('יש למלא מספר פגישות לכל מטופל (0 אם לא התקיימו)');
    if (q.data?.kind === 'SMAT' && pending.some((p) => !rowOf(p).therapistName.trim())) return setError('יש למלא שם מטפל בכל שורה');
    send.mutate();
  };

  return (
    <div className="min-h-screen bg-slate-50">
      <div className="bg-amber-100 px-4 py-2 text-center text-sm text-amber-900">דף הדגמה (POC): אין להזין מידע אמיתי</div>
      <main className="mx-auto max-w-2xl px-4 py-8">
        <BrandLogo className="mx-auto mb-4 size-28" />
        {q.isLoading ? <Spinner /> : q.error || !q.data ? <ErrorBlock error={q.error} /> : (
          <Card className="space-y-4 p-5">
            <h1 className="text-xl font-bold">דוח חודשי: {q.data.month}</h1>
            {send.isSuccess ? (
              <div role="status" className="flex flex-col items-center gap-2 py-4 text-center"><CheckCircle2 className="size-10 text-emerald-600" aria-hidden /><p>הדוח נשלח, תודה!</p></div>
            ) : q.data.submitted ? <InlineAlert tone="green">הדוח לחודש זה כבר נשלח, תודה.</InlineAlert>
              : !pending.length ? <InlineAlert>אין מטופלים לדיווח בחודש זה.</InlineAlert> : (
                <>
                  {pending.map((p) => {
                    const r = rowOf(p);
                    return (
                      <fieldset key={p.treatmentId} className="space-y-3 rounded-md border border-slate-200 p-3">
                        <legend className="px-1 font-semibold">{p.name}</legend>
                        {q.data!.kind === 'SMAT' && <Field label="שם המטפל" required><Input value={r.therapistName} onChange={(e) => set(p, { therapistName: e.target.value })} /></Field>}
                        <div className="grid grid-cols-2 gap-3">
                          <Field label="פגישות שהתקיימו" required><Input type="number" inputMode="numeric" min={0} value={r.sessionsHeld} onChange={(e) => set(p, { sessionsHeld: e.target.value })} /></Field>
                          <Field label="ביטולים בתשלום" hint="פחות מ-24 שעות לפני"><Input type="number" inputMode="numeric" min={0} value={r.paidCancellations} onChange={(e) => set(p, { paidCancellations: e.target.value })} /></Field>
                        </div>
                        <Field label="הערות או בקשה לשיחה" hint='העו"סית תקרא'><Textarea className="!min-h-16" value={r.notes} onChange={(e) => set(p, { notes: e.target.value })} /></Field>
                        <div className="flex flex-wrap items-center gap-2">
                          <UploadButton<{ id: number; name: string }> path={`/public/therapist-report/${token}/files`} label={r.file ? 'החלפת דרישת התשלום' : 'צירוף דרישת תשלום'} onDone={(file) => set(p, { file })} />
                          {r.file && <span className="text-sm text-emerald-800">צורף: {r.file.name}</span>}
                        </div>
                      </fieldset>
                    );
                  })}
                  {error && <InlineAlert tone="red">{error}</InlineAlert>}
                  <Button variant="primary" className="w-full" loading={send.isPending} onClick={submit}>שליחת הדוח</Button>
                </>
              )}
          </Card>
        )}
      </main>
    </div>
  );
}
