import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams } from 'react-router-dom';
import { Button, ErrorBlock, InlineAlert, Spinner } from '../components/ui';
import { api, ApiError } from '../lib/api';
import { fmtDate, fmtTimeRange } from '../lib/format';

interface Row { registrationId: number; name: string; present: boolean; onTime: boolean; backOnTime: boolean }
interface Info { seriesName: string; sessionNumber: number; date: string; startTime: string | null; endTime: string | null; started: boolean; summary: { registered: number; present: number }; rows: Row[] }

/**
 * סימון נוכחות בסדרת צא ולמד מהנייד, בקישור אישי שנשלח במייל. כמו בסדנאות: שמות בלבד, והקישור הוא ההרשאה.
 * לכל משתתף: "הגיע", ואחרי כן "הגיע בזמן" ו"חזר מההפסקה בזמן".
 */
export default function PublicStudyAttendance() {
  const { token } = useParams();
  const qc = useQueryClient();
  const key = ['public-study-attendance', token];
  const info = useQuery({ queryKey: key, queryFn: () => api.get<Info>(`/public/study-attendance/${token}`), retry: false });
  const mark = useMutation({
    mutationFn: (v: { registrationId: number; present: boolean; onTime?: boolean; backOnTime?: boolean }) => api.put<Info>(`/public/study-attendance/${token}`, v),
    onSuccess: (d) => qc.setQueryData(key, d),
  });
  if (info.isLoading) return <Spinner />;
  if (info.error || !info.data) return <main className="mx-auto max-w-xl px-4 py-8"><h1 className="mb-3 text-xl font-bold text-slate-900">הקישור לא זמין</h1><ErrorBlock error={info.error} /></main>;
  const d = info.data;
  return (
    <main className="mx-auto max-w-xl px-3 py-4">
      <header className="mb-3 rounded-lg border border-slate-200 bg-white p-4">
        <h1 className="text-xl font-bold text-slate-900">{d.seriesName}</h1>
        <p className="text-slate-700">מפגש {d.sessionNumber} · {fmtDate(d.date)}{d.startTime ? ` · ${fmtTimeRange(d.startTime, d.endTime)}` : ''}</p>
        <p className="mt-1 text-sm text-slate-600" aria-live="polite">נוכחים {d.summary.present} מתוך {d.summary.registered}</p>
      </header>
      {!d.started && <InlineAlert tone="amber">המפגש עוד לא התקיים. אפשר לסמן נוכחות מיום המפגש.</InlineAlert>}
      {mark.error && <div className="mb-2"><InlineAlert tone="red">{mark.error instanceof ApiError ? mark.error.message : 'אירעה שגיאה. נסו שוב'}</InlineAlert></div>}
      {!d.rows.length ? <p className="rounded-lg border border-slate-200 bg-white p-4 text-slate-600">אין משתתפים מאושרים בסדרה.</p> : (
        <ul aria-label="נוכחות" className="space-y-2">
          {d.rows.map((r) => (
            <li key={r.registrationId} className="rounded-lg border border-slate-200 bg-white p-3">
              <span className="mb-2 block font-medium text-slate-900">{r.name}</span>
              <Button aria-pressed={r.present} disabled={!d.started || mark.isPending} variant={r.present ? 'primary' : undefined} className="h-12 w-full text-base"
                onClick={() => mark.mutate({ registrationId: r.registrationId, present: !r.present })}>{r.present ? 'הגיע ✓' : 'הגיע'}</Button>
              {r.present && (
                <span className="mt-2 grid grid-cols-2 gap-2">
                  <Button aria-pressed={r.onTime} disabled={mark.isPending} variant={r.onTime ? 'primary' : undefined} className="h-11 w-full"
                    onClick={() => mark.mutate({ registrationId: r.registrationId, present: true, onTime: !r.onTime })}>הגיע בזמן</Button>
                  <Button aria-pressed={r.backOnTime} disabled={mark.isPending} variant={r.backOnTime ? 'primary' : undefined} className="h-11 w-full"
                    onClick={() => mark.mutate({ registrationId: r.registrationId, present: true, backOnTime: !r.backOnTime })}>חזר מההפסקה בזמן</Button>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
