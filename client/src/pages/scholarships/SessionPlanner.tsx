import { useState } from 'react';
import { useAction } from '../../components/toast';
import { Button, Input, Select } from '../../components/ui';
import { api } from '../../lib/api';
import { parseDay } from './util';
import { CycleDetail, Lecturer, Session, sessionKindLabel, weekdayLabel } from './types';

interface Row { key: number; date: string; kind: Session['kind']; name: string; vendorId: string }

/**
 * בניית רשימת המפגשים: אפשר לקבל הצעה של מפגש שבועי לאורך שנה, למחוק את המיותרים,
 * לשנות מועדים, להגדיר מרצה לכל מפגש ולהוסיף ימי גיבוש. נשמר רק בלחיצה על "שמירה".
 */
export default function SessionPlanner({ cycleId, startDate, lecturers, onSaved }: { cycleId: number; startDate: string | null; lecturers: Lecturer[]; onSaved: () => void }) {
  const [rows, setRows] = useState<Row[]>([]);
  const [nextKey, setNextKey] = useState(1);
  const add = (list: Omit<Row, 'key'>[]) => {
    setRows((r) => [...r, ...list.map((x, i) => ({ ...x, key: nextKey + i }))]);
    setNextKey((k) => k + list.length);
  };
  const patch = (key: number, p: Partial<Row>) => setRows((r) => r.map((x) => (x.key === key ? { ...x, ...p } : x)));
  const suggest = useAction(() => api.get<string[]>(`/scholarships/cycles/${cycleId}/session-suggestions`), {
    onSuccess: (dates) => add(dates.map((date) => ({ date, kind: 'STUDY' as const, name: '', vendorId: lecturers.length === 1 ? String(lecturers[0].vendorId) : '' }))),
  });
  const save = useAction(
    () => api.post<CycleDetail>(`/scholarships/cycles/${cycleId}/sessions`, {
      sessions: [...rows].sort((a, b) => a.date.localeCompare(b.date)).map((r) => ({ date: r.date, kind: r.kind, name: r.name || null, vendorId: r.vendorId ? Number(r.vendorId) : null })),
    }),
    { success: 'המפגשים נשמרו', onSuccess: () => { setRows([]); onSaved(); } },
  );
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <Button disabled={!startDate} loading={suggest.isPending} onClick={() => suggest.mutate(undefined)}>הצעת מפגש שבועי לשנה</Button>
        <Button onClick={() => add([{ date: startDate ?? '', kind: 'STUDY', name: '', vendorId: '' }])}>הוספת מפגש</Button>
        <Button onClick={() => add([{ date: startDate ?? '', kind: 'BONDING', name: '', vendorId: '' }])}>הוספת יום גיבוש</Button>
      </div>
      {!startDate && <p className="text-xs text-slate-500">כדי לקבל הצעת מועדים צריך להגדיר תאריך התחלה למחזור.</p>}
      {rows.length > 0 && (
        <>
          <ol className="max-h-72 space-y-2 overflow-y-auto">
            {rows.map((r, i) => (
              <li key={r.key} className="flex flex-wrap items-center gap-2">
                <span className="w-7 text-sm text-slate-500">{i + 1}</span>
                <span className="w-12 text-sm text-slate-600">{r.date ? weekdayLabel[parseDay(r.date)] : ''}</span>
                <Input type="date" aria-label={`תאריך שורה ${i + 1}`} className="w-40" value={r.date} onChange={(e) => patch(r.key, { date: e.target.value })} />
                {r.kind === 'BONDING' ? (
                  <Input aria-label={`שם יום הגיבוש בשורה ${i + 1}`} placeholder="שם יום הגיבוש" className="w-52" value={r.name} onChange={(e) => patch(r.key, { name: e.target.value })} />
                ) : (
                  <Select aria-label={`מרצה בשורה ${i + 1}`} className="w-52" value={r.vendorId} onChange={(e) => patch(r.key, { vendorId: e.target.value })}>
                    <option value="">בלי מרצה</option>
                    {lecturers.map((l) => <option key={l.vendorId} value={l.vendorId}>{l.name}</option>)}
                  </Select>
                )}
                <span className="text-xs text-slate-500">{sessionKindLabel[r.kind]}</span>
                <Button size="sm" aria-label={`מחיקת שורה ${i + 1}`} onClick={() => setRows((x) => x.filter((y) => y.key !== r.key))}>✕</Button>
              </li>
            ))}
          </ol>
          <Button variant="primary" disabled={rows.some((r) => !r.date)} loading={save.isPending} onClick={() => save.mutate(undefined)}>שמירת {rows.length} מועדים</Button>
        </>
      )}
    </div>
  );
}
