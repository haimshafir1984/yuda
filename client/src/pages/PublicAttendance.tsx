import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams } from 'react-router-dom';
import { Button, ErrorBlock, InlineAlert, Spinner } from '../components/ui';
import { api, ApiError } from '../lib/api';
import { fmtDate, fmtTimeRange } from '../lib/format';

type Status = 'PRESENT' | 'ABSENT' | 'UNMARKED';
interface Info {
  workshopName: string; sessionNumber: number; date: string; startTime: string | null; endTime: string | null; started: boolean;
  summary: { registered: number; present: number; absent: number; unmarked: number };
  rows: { registrationId: number; name: string; status: Status }[];
}

/**
 * סימון נוכחות מהנייד בקישור אישי שנשלח במייל. בלי מעטפת המערכת: שם הסדנה, המפגש, התאריך והשעות, ורשימת השמות.
 * הקישור הוא ההרשאה, ולכן לא מוצגים טלפונים.
 */
export default function PublicAttendance() {
  const { token } = useParams();
  const qc = useQueryClient();
  const key = ['public-attendance', token];
  const info = useQuery({ queryKey: key, queryFn: () => api.get<Info>(`/public/attendance/${token}`), retry: false });
  const set = (d: Info) => qc.setQueryData(key, d);
  const mark = useMutation({ mutationFn: (v: { registrationId: number; status: Status }) => api.put<Info>(`/public/attendance/${token}`, { registrationId: v.registrationId, status: v.status === 'UNMARKED' ? null : v.status }), onSuccess: set });
  const rest = useMutation({ mutationFn: () => api.post<Info>(`/public/attendance/${token}/mark-absent`), onSuccess: set });
  const error = mark.error ?? rest.error;

  if (info.isLoading) return <Spinner />;
  if (info.error || !info.data) {
    return <main className="mx-auto max-w-xl px-4 py-8"><h1 className="mb-3 text-xl font-bold text-slate-900">הקישור לא זמין</h1><ErrorBlock error={info.error} /></main>;
  }
  const d = info.data;
  const pick = (id: number, current: Status, next: 'PRESENT' | 'ABSENT') => mark.mutate({ registrationId: id, status: current === next ? 'UNMARKED' : next });

  return (
    <main className="mx-auto max-w-xl px-3 py-4">
      <header className="mb-3 rounded-lg border border-slate-200 bg-white p-4">
        <h1 className="text-xl font-bold text-slate-900">{d.workshopName}</h1>
        <p className="text-slate-700">מפגש {d.sessionNumber} · {fmtDate(d.date)}{d.startTime ? ` · ${fmtTimeRange(d.startTime, d.endTime)}` : ''}</p>
        <p className="mt-1 text-sm text-slate-600" aria-live="polite">נוכחים {d.summary.present} · לא הגיעו {d.summary.absent} · טרם סומנו {d.summary.unmarked}</p>
      </header>
      {!d.started && <InlineAlert tone="amber">המפגש עוד לא התקיים. אפשר לסמן נוכחות מיום המפגש.</InlineAlert>}
      {error && <div className="mb-2"><InlineAlert tone="red">{error instanceof ApiError ? error.message : 'אירעה שגיאה. נסו שוב'}</InlineAlert></div>}
      {!d.rows.length ? <p className="rounded-lg border border-slate-200 bg-white p-4 text-slate-600">אין נרשמים פעילים למפגש.</p> : (
        <ul aria-label="נוכחות" className="space-y-2">
          {d.rows.map((r) => (
            <li key={r.registrationId} className="rounded-lg border border-slate-200 bg-white p-3">
              <span className="mb-2 block font-medium text-slate-900">{r.name}</span>
              <span className="grid grid-cols-2 gap-2">
                <Button aria-pressed={r.status === 'PRESENT'} disabled={!d.started || mark.isPending} variant={r.status === 'PRESENT' ? 'primary' : undefined} className="h-12 w-full text-base" onClick={() => pick(r.registrationId, r.status, 'PRESENT')}>הגיע/ה</Button>
                <Button aria-pressed={r.status === 'ABSENT'} disabled={!d.started || mark.isPending} variant={r.status === 'ABSENT' ? 'danger' : undefined} className="h-12 w-full text-base" onClick={() => pick(r.registrationId, r.status, 'ABSENT')}>לא הגיע/ה</Button>
              </span>
            </li>
          ))}
        </ul>
      )}
      {d.started && d.summary.unmarked > 0 && (
        <Button className="mt-3 h-12 w-full text-base" loading={rest.isPending} onClick={() => rest.mutate()}>כל מי שלא סומן: לא הגיע ({d.summary.unmarked})</Button>
      )}
    </main>
  );
}
