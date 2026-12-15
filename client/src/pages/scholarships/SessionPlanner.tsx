import { useState } from 'react';
import { useAction } from '../../components/toast';
import { Button, Field, Input, Select } from '../../components/ui';
import { api } from '../../lib/api';
import { CycleDetail, Lecturer, sessionKindLabel } from './types';

/** הוספת מפגש בודד (או יום גיבוש). הרשימה השבועית נוצרת לבד כשמגדירים יום ותאריך התחלה */
export default function SessionPlanner({ cycleId, lecturers, onSaved }: { cycleId: number; lecturers: Lecturer[]; onSaved: () => void }) {
  const empty = { date: '', kind: 'STUDY' as 'STUDY' | 'BONDING', name: '', vendorId: lecturers.length === 1 ? String(lecturers[0].vendorId) : '', startTime: '', endTime: '', topic: '' };
  const [v, setV] = useState(empty);
  const save = useAction(
    () => api.post<CycleDetail>(`/scholarships/cycles/${cycleId}/sessions`, {
      sessions: [{ date: v.date, kind: v.kind, name: v.kind === 'BONDING' ? v.name || null : null, vendorId: v.kind === 'STUDY' && v.vendorId ? Number(v.vendorId) : null, startTime: v.startTime || null, endTime: v.endTime || null, topic: v.topic || null }],
    }),
    { success: 'המפגש נשמר', onSuccess: () => { setV(empty); onSaved(); } },
  );
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="סוג"><Select value={v.kind} onChange={(e) => setV({ ...v, kind: e.target.value as 'STUDY' | 'BONDING' })}>{Object.entries(sessionKindLabel).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
        <Field label="תאריך" required><Input type="date" value={v.date} onChange={(e) => setV({ ...v, date: e.target.value })} /></Field>
        {v.kind === 'BONDING'
          ? <Field label="שם יום הגיבוש"><Input value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} /></Field>
          : <Field label="מרצה"><Select value={v.vendorId} onChange={(e) => setV({ ...v, vendorId: e.target.value })}><option value="">בלי מרצה</option>{lecturers.map((l) => <option key={l.vendorId} value={l.vendorId}>{l.name}</option>)}</Select></Field>}
        <Field label="שעת התחלה"><Input type="time" value={v.startTime} onChange={(e) => setV({ ...v, startTime: e.target.value })} /></Field>
        <Field label="שעת סיום"><Input type="time" value={v.endTime} onChange={(e) => setV({ ...v, endTime: e.target.value })} /></Field>
        <Field label="נושא"><Input value={v.topic} onChange={(e) => setV({ ...v, topic: e.target.value })} /></Field>
      </div>
      <Button variant="primary" disabled={!v.date} loading={save.isPending} onClick={() => save.mutate(undefined)}>שמור מפגש</Button>
    </div>
  );
}
