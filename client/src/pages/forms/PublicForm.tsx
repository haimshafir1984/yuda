import BrandLogo from '../../components/BrandLogo';
import { useMutation, useQuery } from '@tanstack/react-query';
import { CheckCircle2 } from 'lucide-react';
import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { Button, Card, ErrorBlock, Field, InlineAlert, Input, Spinner } from '../../components/ui';
import { api, ApiError } from '../../lib/api';
import { AnswerValue, FormItem, QuestionField } from './formShared';
import { fmtDate } from '../../lib/format';

interface Opened { firstName: string; name: string; intro: string | null; items: FormItem[] }

const empty = (v: AnswerValue) => v === undefined || v === '' || (Array.isArray(v) && !v.length);

/** מענה על שאלון או משוב: הזדהות בטלפון, ואז הטופס, עמוד אחר עמוד */
export default function PublicForm() {
  const { token } = useParams();
  const info = useQuery({ queryKey: ['public-form', token], queryFn: () => api.get<{ name: string; kind: string; open: boolean; closedOn: string | null }>(`/public/forms/${token}`), retry: false });
  const [phone, setPhone] = useState('');
  const [data, setData] = useState<Opened | null>(null);
  const [values, setValues] = useState<Record<number, AnswerValue>>({});
  const [page, setPage] = useState(0);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState('');
  const [done, setDone] = useState(false);
  const fail = (e: unknown) => setMessage(e instanceof ApiError ? e.message : 'אירעה שגיאה. נסו שוב');
  const open = useMutation({ mutationFn: () => api.post<Opened>(`/public/forms/${token}/open`, { phone }), onSuccess: (r) => { setData(r); setMessage(''); }, onError: fail });

  const shown = (i: FormItem) => {
    if (!data || !i.showIf) return true;
    const parent = data.items[i.showIf.index];
    if (!parent || !shown(parent)) return false;
    const v = values[parent.id];
    return Array.isArray(v) ? v.includes(i.showIf.value) : v === i.showIf.value;
  };
  const pages = (data?.items ?? []).reduce<FormItem[][]>((acc, i) => {
    if (i.type === 'PAGE_BREAK') acc.push([]);
    else acc[acc.length - 1].push(i);
    return acc;
  }, [[]]).filter((p) => p.length);
  const current = pages[page] ?? [];

  const send = useMutation({
    mutationFn: () => api.post(`/public/forms/${token}/submit`, {
      phone,
      answers: data!.items.filter((i) => i.type !== 'HEADING' && i.type !== 'PAGE_BREAK' && shown(i) && !empty(values[i.id])).map((i) => ({ itemId: i.id, value: values[i.id] })),
    }),
    onSuccess: () => setDone(true),
    onError: (e) => { if (e instanceof ApiError) setErrors(Object.fromEntries(Object.entries(e.fields).map(([k, v]) => [k.replace('answers.', ''), v]))); fail(e); },
  });

  const next = () => {
    const missing = current.filter((i) => i.required && shown(i) && empty(values[i.id]));
    setErrors(Object.fromEntries(missing.map((i) => [String(i.id), 'שאלת חובה'])));
    setMessage(missing.length ? 'יש לענות על כל שאלות החובה' : '');
    if (missing.length) return;
    if (page < pages.length - 1) { setPage(page + 1); window.scrollTo(0, 0); } else send.mutate();
  };

  return (
    <div className="min-h-screen bg-slate-50">
      <div className="bg-amber-100 px-4 py-2 text-center text-sm text-amber-900">דף הדגמה (POC): הנתונים נשמרים במערכת ההדגמה בלבד</div>
      <main className="mx-auto max-w-2xl px-4 py-8">
        <BrandLogo className="mx-auto mb-4 size-28" />
        {info.isLoading ? <Spinner /> : info.error || !info.data ? <ErrorBlock error={info.error} /> : (
          <Card className="space-y-5 p-5">
            <h1 className="text-xl font-bold text-slate-900">{info.data.name}</h1>
            {done ? (
              <div role="status" className="flex flex-col items-center gap-2 py-6 text-center">
                <CheckCircle2 className="size-10 text-emerald-600" aria-hidden />
                <p className="text-lg font-semibold">התשובות נשלחו, תודה!</p>
              </div>
            ) : !info.data.open ? (
              <InlineAlert>{info.data.closedOn ? `הטופס נסגר לתגובות ב-${fmtDate(info.data.closedOn)}.` : 'הטופס סגור לתגובות.'}</InlineAlert>
            ) : !data ? (
              <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); open.mutate(); }}>
                <Field label="מספר הטלפון שלך" required><Input type="tel" ltr autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} /></Field>
                <Button type="submit" variant="primary" loading={open.isPending}>המשך</Button>
              </form>
            ) : (
              <>
                <p className="text-slate-700">שלום {data.firstName},</p>
                {page === 0 && data.intro && <p className="whitespace-pre-line text-slate-700">{data.intro}</p>}
                {pages.length > 1 && <p className="text-sm text-slate-500">עמוד {page + 1} מתוך {pages.length}</p>}
                {current.filter(shown).map((i) =>
                  i.type === 'HEADING'
                    ? <div key={i.id}><h2 className="text-lg font-semibold text-slate-900">{i.text}</h2>{i.description && <p className="whitespace-pre-line text-sm text-slate-600">{i.description}</p>}</div>
                    : <QuestionField key={i.id} item={i} value={values[i.id]} error={errors[String(i.id)]} onChange={(v) => { setValues((p) => ({ ...p, [i.id]: v })); setErrors((p) => ({ ...p, [String(i.id)]: '' })); }} />,
                )}
                <div className="flex gap-2">
                  {page > 0 && <Button onClick={() => { setPage(page - 1); setMessage(''); }}>הקודם</Button>}
                  <Button variant="primary" loading={send.isPending} onClick={next}>{page < pages.length - 1 ? 'הבא' : 'שליחה'}</Button>
                </div>
              </>
            )}
            {message && <InlineAlert tone="red">{message}</InlineAlert>}
          </Card>
        )}
      </main>
    </div>
  );
}
