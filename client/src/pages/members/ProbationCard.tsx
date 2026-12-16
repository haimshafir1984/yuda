import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAction } from '../../components/toast';
import { Badge, Button, Card, Dialog, ErrorBlock, Field, InlineAlert, Input, Select, Spinner, Textarea } from '../../components/ui';
import { api, ApiError } from '../../lib/api';
import { fmtDate, fmtDateTime, kindLabel } from '../../lib/format';

interface Probation {
  id: number; startDate: string; activity: string; note: string | null; startedBy: string | null; active: boolean;
  endedAt: string | null; endedBy: string | null; endNote: string | null; notes: { id: number; text: string; author: string | null; createdAt: string }[];
}
interface ProbationData {
  items: Probation[];
  otherRegistrations: { id: number; name: string }[];
  options: { workshops: { id: number; name: string; kind: 'WORKSHOP' | 'EVENT' }[]; series: string[] };
}

export const useProbations = (memberId: number) => useQuery({ queryKey: ['member-probations', memberId], queryFn: () => api.get<ProbationData>(`/members/${memberId}/probations`) });

const blank = { activity: '', manual: '', note: '' };
const MANUAL = 'MANUAL';

/** "תקופת ניסיון": השתתפות בפעילות אחת בלבד. כניסה ויציאה ידניות, ובינתיים הצוות כותב הערות */
export default function ProbationCard({ memberId, canStart, readOnly }: { memberId: number; canStart: boolean; readOnly: boolean }) {
  const q = useProbations(memberId);
  const [f, setF] = useState<typeof blank | null>(null);
  const [note, setNote] = useState('');
  const [ending, setEnding] = useState<string | null>(null);
  const [error, setError] = useState('');
  const open = q.data?.items.find((p) => p.active);
  const fail = { silentCodes: ['VALIDATION'], onError: (e: ApiError) => e.code === 'VALIDATION' && setError(Object.values(e.fields)[0] ?? e.message) };

  const start = useAction(
    (v: typeof blank) => {
      const [type, value] = [v.activity.slice(0, 2), v.activity.slice(2)];
      return api.post(`/members/${memberId}/probations`, {
        workshopId: type === 'w:' ? Number(value) : null, seriesName: type === 's:' ? value : null, activityText: v.activity === MANUAL ? v.manual : null, note: v.note,
      });
    },
    { success: 'החבר נמצא בתקופת ניסיון', onSuccess: () => setF(null), ...fail },
  );
  const addNote = useAction(() => api.post(`/members/${memberId}/probations/${open!.id}/notes`, { text: note }), { success: 'ההערה נשמרה', onSuccess: () => setNote('') });
  const end = useAction(() => api.post(`/members/${memberId}/probations/${open!.id}/end`, { note: ending }), { success: 'החבר יצא מתקופת הניסיון', onSuccess: () => setEnding(null) });

  if (q.isLoading) return <Spinner />;
  if (q.error || !q.data) return <ErrorBlock error={q.error} onRetry={() => q.refetch()} />;
  const past = q.data.items.filter((p) => !p.active);
  const notes = (p: Probation) => p.notes.map((n) => (
    <li key={n.id}><span className="text-xs text-slate-500">{fmtDateTime(n.createdAt)} · {n.author ?? '—'}</span><span className="block whitespace-pre-line">{n.text}</span></li>
  ));

  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 p-3">
        <h2 className="font-semibold text-slate-900">תקופת ניסיון</h2>
        {!open && canStart && <Button disabled={readOnly} onClick={() => { setError(''); setF(blank); }}>הכנס לתקופת ניסיון</Button>}
        {open && <Button disabled={readOnly} onClick={() => setEnding('')}>הוצא מתקופת ניסיון</Button>}
      </div>
      {open ? (
        <div className="space-y-3 p-3 text-sm">
          <p><Badge tone="amber">בתקופת ניסיון</Badge> מ-{fmtDate(open.startDate)}{open.startedBy ? ` · ${open.startedBy}` : ''}</p>
          <p>הפעילות היחידה: <b>{open.activity}</b>, פעם בשבוע</p>
          {open.note && <p className="whitespace-pre-line text-slate-700">{open.note}</p>}
          {!!q.data.otherRegistrations.length && (
            <InlineAlert>
              החבר עדיין רשום לפעילויות אחרות, וההרשמות לא בוטלו אוטומטית:{' '}
              {q.data.otherRegistrations.map((w, i) => <span key={w.id}>{i > 0 && ', '}<Link className="underline" to={`/workshops/${w.id}`}>{w.name}</Link></span>)}
            </InlineAlert>
          )}
          <ul className="space-y-2">{notes(open)}</ul>
          <Field label="הערה בתקופת הניסיון"><Textarea className="min-h-16" value={note} disabled={readOnly} onChange={(e) => setNote(e.target.value)} /></Field>
          <Button size="sm" variant="primary" disabled={readOnly || !note.trim()} loading={addNote.isPending} onClick={() => addNote.mutate(undefined)}>הוסף הערה</Button>
        </div>
      ) : (
        <p className="p-3 text-sm text-slate-500">{canStart ? 'החבר לא בתקופת ניסיון.' : 'תקופת ניסיון מוגדרת לחבר פעיל בלבד.'}</p>
      )}
      {!!past.length && (
        <ul className="divide-y divide-slate-100 border-t border-slate-200 text-sm">
          {past.map((p) => (
            <li key={p.id} className="space-y-1 p-3">
              <p className="text-slate-700">{fmtDate(p.startDate)} – {fmtDate(p.endedAt)} · {p.activity}{p.endedBy ? ` · הוציא: ${p.endedBy}` : ''}</p>
              {p.note && <p className="whitespace-pre-line text-slate-600">{p.note}</p>}
              <ul className="space-y-1 text-slate-600">{notes(p)}</ul>
              {p.endNote && <p className="whitespace-pre-line text-slate-600">בסיום: {p.endNote}</p>}
            </li>
          ))}
        </ul>
      )}

      <Dialog open={!!f} onOpenChange={(o) => !o && !start.isPending && setF(null)} title="הכנסה לתקופת ניסיון"
        footer={<><Button variant="primary" loading={start.isPending} onClick={() => f && start.mutate(f)}>אישור</Button><Button onClick={() => setF(null)} disabled={start.isPending}>ביטול</Button></>}>
        {f && (
          <div className="space-y-3">
            <Field label="הפעילות היחידה שאפשר להשתתף בה" required>
              <Select value={f.activity} onChange={(e) => setF({ ...f, activity: e.target.value })}>
                <option value="">בחירה</option>
                {q.data.options.workshops.map((w) => <option key={w.id} value={`w:${w.id}`}>{kindLabel[w.kind]}: {w.name}</option>)}
                {q.data.options.series.map((s) => <option key={s} value={`s:${s}`}>תכנית סדרה: {s}</option>)}
                <option value={MANUAL}>אחר (הקלדה ידנית)</option>
              </Select>
            </Field>
            {f.activity === MANUAL && <Field label="מה הפעילות" required hint="למשל: עוזר לגנן בגינה"><Input value={f.manual} onChange={(e) => setF({ ...f, manual: e.target.value })} /></Field>}
            <Field label="הערה"><Textarea className="min-h-16" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
            <InlineAlert>החבר לא יוכל להירשם לפעילות אחרת, להגיש מועמדות או להיות מוזמן לסעודה, עד שיוצא מתקופת הניסיון.</InlineAlert>
            {error && <InlineAlert tone="red">{error}</InlineAlert>}
          </div>
        )}
      </Dialog>
      <Dialog open={ending !== null} onOpenChange={(o) => !o && !end.isPending && setEnding(null)} title="הוצאה מתקופת ניסיון"
        footer={<><Button variant="primary" loading={end.isPending} onClick={() => end.mutate(undefined)}>הוצא מתקופת ניסיון</Button><Button onClick={() => setEnding(null)} disabled={end.isPending}>ביטול</Button></>}>
        <Field label="הערה"><Textarea className="min-h-16" value={ending ?? ''} onChange={(e) => setEnding(e.target.value)} /></Field>
      </Dialog>
    </Card>
  );
}
