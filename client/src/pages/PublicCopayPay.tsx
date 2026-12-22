import { useQuery } from '@tanstack/react-query';
import { CheckCircle2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import BrandLogo from '../components/BrandLogo';
import { Button, Card, ErrorBlock, InlineAlert, Spinner } from '../components/ui';
import { api, ApiError } from '../lib/api';

interface Data { firstName: string; period: string; sessions: number; cancellations: number; perSession: number; amount: number; paid: boolean; available: boolean }
interface Started { transactionId: string; key: string; amount: number }

const FRAME = 'https://www.matara.pro/nedarimplus/iframe/v3/';
const shekel = (n: number) => `${n.toLocaleString('he-IL')} ש"ח`;

/** תשלום השתתפות עצמית בשפ"ח בקישור אישי. הסכום נקבע בשרת, והכרטיס מוקלד באייפרם של נדרים פלוס */
export default function PublicCopayPay() {
  const { token } = useParams();
  const q = useQuery({ queryKey: ['treatment-copay', token], queryFn: () => api.get<Data>(`/public/treatment-copay/${token}`), retry: false });
  const [started, setStarted] = useState<Started | null>(null);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState('');
  const [height, setHeight] = useState(420);
  const [confirming, setConfirming] = useState(false);
  const [paid, setPaid] = useState(false);
  const polling = useRef(false);

  // המאזין נרשם פעם אחת בלבד (דרישת נדרים), ופועל רק על הודעות מהאייפרם שלהם
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (!/^https:\/\/(www\.)?matara\.pro$/.test(event.origin)) return;
      const d = event.data as { Name?: string; Value?: unknown };
      if (d?.Name === 'Height') setHeight(parseInt(String(d.Value), 10) + 15);
      if (d?.Name === 'Back') setStarted(null);
      if (d?.Name === 'TransactionResponse' && (d.Value as { Status?: string })?.Status === 'OK') void confirm();
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  // האישור האמין מגיע לשרת מנדרים (Callback). הדף שואל את השרת עד שהתשלום נרשם
  async function confirm() {
    if (polling.current) return;
    polling.current = true;
    setConfirming(true);
    for (let i = 0; i < 20; i++) {
      try {
        const s = await api.get<{ paid: boolean }>(`/public/treatment-copay/${token}/status`);
        if (s.paid) { setPaid(true); break; }
      } catch { /* ננסה שוב */ }
      await new Promise((r) => setTimeout(r, 2000));
    }
    setConfirming(false);
    polling.current = false;
  }

  async function start() {
    setStarting(true);
    setError('');
    try { setStarted(await api.post<Started>(`/public/treatment-copay/${token}/start`, {})); }
    catch (e) { setError(e instanceof ApiError ? e.message : 'אירעה שגיאה. נסו שוב'); }
    setStarting(false);
  }

  const d = q.data;
  return (
    <div className="min-h-screen bg-slate-50">
      <main className="mx-auto max-w-xl px-4 py-8">
        <BrandLogo className="mx-auto mb-4 size-28" />
        {q.isLoading ? <Spinner /> : q.error || !d ? <ErrorBlock error={q.error} /> : (
          <Card className="space-y-4 p-5">
            <h1 className="text-xl font-bold">תשלום השתתפות עצמית</h1>
            {paid || d.paid ? (
              <div role="status" className="flex flex-col items-center gap-2 py-4 text-center"><CheckCircle2 className="size-10 text-emerald-600" aria-hidden /><p>התשלום התקבל, תודה!</p></div>
            ) : (
              <>
                <p>שלום {d.firstName},</p>
                <dl className="divide-y rounded-md border text-sm">
                  <div className="flex justify-between p-2"><dt>חודש</dt><dd>{d.period}</dd></div>
                  <div className="flex justify-between p-2"><dt>פגישות שהתקיימו</dt><dd>{d.sessions}</dd></div>
                  {d.cancellations > 0 && <div className="flex justify-between p-2"><dt>ביטולים בתשלום</dt><dd>{d.cancellations}</dd></div>}
                  <div className="flex justify-between p-2"><dt>לכל פגישה</dt><dd>{shekel(d.perSession)}</dd></div>
                  <div className="flex justify-between p-2 font-bold"><dt>סה"כ לתשלום</dt><dd>{shekel(d.amount)}</dd></div>
                </dl>
                {!d.available && <InlineAlert tone="amber">התשלום המקוון עדיין לא פעיל. נשמח שתפנו לצוות.</InlineAlert>}
                {error && <InlineAlert tone="red">{error}</InlineAlert>}
                {confirming && <InlineAlert tone="amber">התשלום בעיבוד, אנא המתינו…</InlineAlert>}
                {!started && d.available && <Button variant="primary" className="w-full" loading={starting} onClick={start}>המשך לתשלום</Button>}
                {started && (
                  <iframe
                    title="תשלום מאובטח"
                    allow="payment"
                    scrolling="no"
                    style={{ width: '100%', border: 'none', height }}
                    src={`${FRAME}?language=he&TransactionId=${encodeURIComponent(started.transactionId)}&Key=${encodeURIComponent(started.key)}`}
                  />
                )}
                <p className="text-xs text-slate-500">פרטי הכרטיס מוזנים אצל חברת הסליקה (נדרים פלוס) ואינם נשמרים במערכת.</p>
              </>
            )}
          </Card>
        )}
      </main>
    </div>
  );
}
