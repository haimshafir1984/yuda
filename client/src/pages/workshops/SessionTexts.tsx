import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useAction } from '../../components/toast';
import { Button, Input } from '../../components/ui';
import { api } from '../../lib/api';
import { fmtDate } from '../../lib/format';
import type { SessionRow } from '../../lib/types';

type Text = { title: string; summary: string };

/** שם קצר ומשפט לכל מפגש, להצגה בדף הסדנה באתר */
export default function SessionTexts({ workshopId }: { workshopId: number }) {
  const { data } = useQuery({ queryKey: ['sessions', workshopId], queryFn: () => api.get<SessionRow[]>(`/workshops/${workshopId}/sessions`) });
  const [edits, setEdits] = useState<Record<number, Partial<Text>>>({});
  const row = (s: SessionRow): Text => ({ title: s.title ?? '', summary: s.summary ?? '', ...edits[s.id] });
  const mut = useAction(
    () => api.put(`/workshops/${workshopId}/session-texts`, { items: (data ?? []).map((s) => ({ id: s.id, ...row(s) })) }),
    { success: 'המפגשים נשמרו' },
  );
  if (!data || data.length < 2) return null;
  const set = (id: number, patch: Partial<Text>) => setEdits((p) => ({ ...p, [id]: { ...p[id], ...patch } }));
  return (
    <form noValidate className="space-y-2 border-t border-slate-200 pt-4" onSubmit={(e) => { e.preventDefault(); if (!mut.isPending) mut.mutate(undefined); }}>
      <p className="text-sm font-medium text-slate-700">מפגשי הסדרה באתר</p>
      {data.map((s) => (
        <div key={s.id} className="grid gap-2 sm:grid-cols-[7rem_1fr_2fr] sm:items-center">
          <span className="text-sm text-slate-500">{s.number}. {fmtDate(s.date)}</span>
          <Input aria-label={`שם מפגש ${s.number}`} placeholder="שם קצר" maxLength={80} value={row(s).title} onChange={(e) => set(s.id, { title: e.target.value })} />
          <Input aria-label={`הסבר למפגש ${s.number}`} placeholder="מה עושים בו" maxLength={250} value={row(s).summary} onChange={(e) => set(s.id, { summary: e.target.value })} />
        </div>
      ))}
      <Button type="submit" variant="primary" loading={mut.isPending}>שמירת המפגשים</Button>
    </form>
  );
}
