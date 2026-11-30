import BrandLogo from '../components/BrandLogo';
import { useMutation, useQuery } from '@tanstack/react-query';
import { CheckCircle2 } from 'lucide-react';
import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { Button, Card, ErrorBlock, InlineAlert, Input, Spinner, Textarea } from '../components/ui';
import { api, ApiError } from '../lib/api';

interface Data { title: string; firstName: string; submitted: boolean; questions: { text: string; type: 'SHORT' | 'LONG' | 'RATING'; required: boolean }[] }

/** משוב מטופל בשפ"ח, בקישור אישי */
export default function PublicTreatmentFeedback() {
  const { token } = useParams();
  const q = useQuery({ queryKey: ['treatment-feedback', token], queryFn: () => api.get<Data>(`/public/treatment-feedback/${token}`), retry: false });
  const [answers, setAnswers] = useState<Record<number, string | number>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const send = useMutation({
    mutationFn: () => api.post(`/public/treatment-feedback/${token}`, { answers: q.data!.questions.map((_, i) => answers[i] ?? null) }),
    onError: (e) => setErrors(e instanceof ApiError ? { ...e.fields, _: e.message } : { _: 'אירעה שגיאה. נסו שוב' }),
  });
  const set = (i: number, v: string | number) => { setAnswers((p) => ({ ...p, [i]: v })); setErrors({}); };
  return (
    <div className="min-h-screen bg-slate-50">
      <div className="bg-amber-100 px-4 py-2 text-center text-sm text-amber-900">דף הדגמה (POC): אין להזין מידע אמיתי</div>
      <main className="mx-auto max-w-xl px-4 py-8">
        <BrandLogo className="mx-auto mb-4 size-28" />
        {q.isLoading ? <Spinner /> : q.error || !q.data ? <ErrorBlock error={q.error} /> : (
          <Card className="space-y-5 p-5">
            <h1 className="text-xl font-bold">{q.data.title}</h1>
            {send.isSuccess ? (
              <div role="status" className="flex flex-col items-center gap-2 py-4 text-center"><CheckCircle2 className="size-10 text-emerald-600" aria-hidden /><p>המשוב נשלח, תודה!</p></div>
            ) : q.data.submitted ? <InlineAlert tone="green">המשוב כבר נשלח, תודה.</InlineAlert> : (
              <>
                <p>שלום {q.data.firstName},</p>
                {q.data.questions.map((x, i) => (
                  <fieldset key={i} className="space-y-2">
                    <legend className="text-sm font-medium">{x.text}{x.required && <span className="text-red-600" aria-hidden> *</span>}</legend>
                    {x.type === 'SHORT' && <Input aria-label={x.text} value={answers[i] ?? ''} onChange={(e) => set(i, e.target.value)} />}
                    {x.type === 'LONG' && <Textarea aria-label={x.text} value={answers[i] ?? ''} onChange={(e) => set(i, e.target.value)} />}
                    {x.type === 'RATING' && (
                      <div className="flex gap-1.5">
                        {[1, 2, 3, 4, 5].map((n) => (
                          <label key={n} className={`grid size-10 cursor-pointer place-items-center rounded-md border text-sm focus-within:ring-2 focus-within:ring-teal-600 ${answers[i] === n ? 'border-teal-600 bg-teal-600 text-white' : 'border-slate-300 bg-white'}`}>
                            <input type="radio" name={`r-${i}`} className="sr-only" checked={answers[i] === n} onChange={() => set(i, n)} />{n}
                          </label>
                        ))}
                      </div>
                    )}
                    {errors[`answers.${i}`] && <p role="alert" className="text-xs text-red-700">{errors[`answers.${i}`]}</p>}
                  </fieldset>
                ))}
                {errors._ && <InlineAlert tone="red">{errors._}</InlineAlert>}
                <Button variant="primary" className="w-full" loading={send.isPending} onClick={() => send.mutate()}>שליחת המשוב</Button>
              </>
            )}
          </Card>
        )}
      </main>
    </div>
  );
}
