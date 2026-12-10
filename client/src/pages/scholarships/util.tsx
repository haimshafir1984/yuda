import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useAction } from '../../components/toast';
import { Button, Input, Select } from '../../components/ui';
import { api } from '../../lib/api';
import { fmtMoney } from '../../lib/format';
import { CycleDetail, Lecturer } from './types';

/** יום בשבוע (0 = ראשון) של תאריך YYYY-MM-DD */
export const parseDay = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();

/** מרצים של מחזור: בחירה מרשימת הספקים ומחיר למפגש */
export function LecturersEditor({ cycleId, lecturers, disabled }: { cycleId: number; lecturers: Lecturer[]; disabled?: boolean }) {
  const options = useQuery({ queryKey: ['scholarship-lecturer-options'], queryFn: () => api.get<{ id: number; name: string }[]>('/scholarships/lecturer-options'), enabled: !disabled });
  const [vendorId, setVendorId] = useState('');
  const [price, setPrice] = useState('');
  const add = useAction(() => api.post<CycleDetail>(`/scholarships/cycles/${cycleId}/lecturers`, { vendorId: Number(vendorId), pricePerSession: Number(price) }), { success: 'המרצה נוסף', onSuccess: () => { setVendorId(''); setPrice(''); } });
  const update = useAction((v: { id: number; price: number }) => api.put(`/scholarships/lecturers/${v.id}`, { pricePerSession: v.price }), { success: 'התעריף עודכן למפגשים הבאים' });
  const available = (options.data ?? []).filter((o) => !lecturers.some((l) => l.vendorId === o.id));
  return (
    <div className="space-y-3">
      {lecturers.map((l) => (
        <div key={l.id} className="flex flex-wrap items-center gap-2 text-sm">
          <span className="w-52 font-medium">{l.name}</span>
          <span>{fmtMoney(l.pricePerSession)} למפגש</span>
          {!disabled && (
            <form className="flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); const v = Number(new FormData(e.currentTarget).get('price')); if (v >= 0) update.mutate({ id: l.id, price: v }); }}>
              <Input name="price" type="number" min={0} aria-label={`תעריף חדש ל${l.name}`} placeholder="תעריף חדש" className="w-32" required />
              <Button size="sm" type="submit">עדכון</Button>
            </form>
          )}
        </div>
      ))}
      {!disabled && (
        <div className="flex flex-wrap items-center gap-2">
          <Select aria-label="בחירת מרצה מרשימת הספקים" className="w-52" value={vendorId} onChange={(e) => setVendorId(e.target.value)}>
            <option value="">בחירת מרצה מהספקים</option>
            {available.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </Select>
          <Input type="number" min={0} aria-label="מחיר למפגש" placeholder="מחיר למפגש" className="w-32" value={price} onChange={(e) => setPrice(e.target.value)} />
          <Button disabled={!vendorId || price === ''} loading={add.isPending} onClick={() => add.mutate(undefined)}>הגדרת מרצה</Button>
        </div>
      )}
    </div>
  );
}
