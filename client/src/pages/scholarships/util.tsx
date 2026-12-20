import { useQuery } from '@tanstack/react-query';
import { ReactNode, useState } from 'react';
import { useAction } from '../../components/toast';
import { Button, Input, Select } from '../../components/ui';
import { api } from '../../lib/api';
import { fmtMoney } from '../../lib/format';
import { CycleDetail, Lecturer } from './types';

/** יום בשבוע (0 = ראשון) של תאריך YYYY-MM-DD */
export const parseDay = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();

/** מרצים של מחזור: בחירה מרשימת הספקים ומחיר למפגש. התעריף והעדכון שלו מתחת לשם כל מרצה */
export function LecturersEditor({ cycleId, lecturers, disabled, sessionsFor }: { cycleId: number; lecturers: Lecturer[]; disabled?: boolean; sessionsFor?: (l: Lecturer) => { title: ReactNode; list: ReactNode } }) {
  const options = useQuery({ queryKey: ['scholarship-lecturer-options'], queryFn: () => api.get<{ id: number; name: string }[]>('/scholarships/lecturer-options'), enabled: !disabled });
  const [adding, setAdding] = useState(false);
  const [vendorId, setVendorId] = useState('');
  const [price, setPrice] = useState('');
  const [updatingId, setUpdatingId] = useState<number | null>(null);
  const add = useAction(() => api.post<CycleDetail>(`/scholarships/cycles/${cycleId}/lecturers`, { vendorId: Number(vendorId), pricePerSession: Number(price) }), { success: 'המרצה נוסף', onSuccess: () => { setVendorId(''); setPrice(''); setAdding(false); } });
  const update = useAction((v: { id: number; price: number }) => api.put(`/scholarships/lecturers/${v.id}`, { pricePerSession: v.price }), { success: 'התעריף עודכן למפגשים הבאים', onSuccess: () => setUpdatingId(null) });
  const available = (options.data ?? []).filter((o) => !lecturers.some((l) => l.vendorId === o.id));
  return (
    <div className="space-y-5">
      {lecturers.map((l) => { const extra = sessionsFor?.(l); return (
        <div key={l.id} className="space-y-2 border-b border-slate-100 pb-4 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-semibold text-slate-900">{extra ? extra.title : l.name}</div>
            <div className="flex flex-wrap items-center gap-2">תעריף נוכחי: {fmtMoney(l.pricePerSession)} למפגש
              {!disabled && updatingId !== l.id && <Button size="sm" onClick={() => setUpdatingId(l.id)}>עדכון תעריף</Button>}</div>
          </div>
          {!disabled && updatingId === l.id && (
            <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); const v = Number(new FormData(e.currentTarget).get('price')); if (v >= 0) update.mutate({ id: l.id, price: v }); }}>
              <Input name="price" type="number" min={0} aria-label={`תעריף חדש ל${l.name}`} placeholder="תעריף חדש" className="w-32" required />
              <Button size="sm" variant="primary" type="submit">שמירה</Button>
              <Button size="sm" type="button" onClick={() => setUpdatingId(null)}>ביטול</Button>
            </form>
          )}
          {extra?.list}
        </div>
      ); })}
      {!disabled && (adding ? (
        <div className="flex flex-wrap items-center gap-2">
          <Select aria-label="בחירת מרצה מרשימת הספקים" className="w-52" value={vendorId} onChange={(e) => setVendorId(e.target.value)}>
            <option value="">בחירת מרצה מהספקים</option>
            {available.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </Select>
          <Input type="number" min={0} aria-label="מחיר למפגש" placeholder="מחיר למפגש" className="w-32" value={price} onChange={(e) => setPrice(e.target.value)} />
          <Button variant="primary" disabled={!vendorId || price === ''} loading={add.isPending} onClick={() => add.mutate(undefined)}>הגדרת מרצה</Button>
          <Button onClick={() => setAdding(false)}>ביטול</Button>
        </div>
      ) : <Button onClick={() => setAdding(true)}>הוספת מרצה</Button>)}
    </div>
  );
}
