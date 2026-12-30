import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { LEVEL, useCan } from '../lib/auth';
import { api } from '../lib/api';
import { useAction } from './toast';
import { Button, Card } from './ui';

/** "הסרה" של תכניות: לא נמחקות, רק יוצאות מהרשימות ומהאתר, ואפשר להחזיר. למנהלים בלבד */
type Kind = 'series' | 'programs' | 'soon' | 'scholarships' | 'mutual' | 'shabbat';

export function RemoveButton({ kind, id, name, onDone, size }: { kind: Kind; id: number; name: string; onDone?: () => void; size?: 'sm' }) {
  const can = useCan('workshops', LEVEL.MANAGE);
  const qc = useQueryClient();
  const hide = useAction(() => api.post(`/removed/${kind}/${id}/hide`), { success: 'הוסר', onSuccess: () => { qc.invalidateQueries(); onDone?.(); } });
  if (!can) return null;
  return (
    <Button variant="ghost" size={size} loading={hide.isPending} onClick={() => { if (window.confirm(`להסיר את "${name}"? לא יימחק, ואפשר להחזיר מ"הצג מוסרים".`)) hide.mutate(undefined); }}>
      הסרה
    </Button>
  );
}

export function RemovedList({ kind }: { kind: Kind }) {
  const can = useCan('workshops', LEVEL.MANAGE);
  const [open, setOpen] = useState(false);
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['removed', kind], queryFn: () => api.get<{ id: number; name: string }[]>(`/removed/${kind}`), enabled: can && open });
  const restore = useAction((id: number) => api.post(`/removed/${kind}/${id}/unhide`), { success: 'הוחזר', onSuccess: () => qc.invalidateQueries() });
  if (!can) return null;
  return (
    <div className="mt-3 space-y-2">
      <Button size="sm" onClick={() => setOpen((v) => !v)}>{open ? 'סגירת המוסרים' : 'הצג מוסרים'}</Button>
      {open && q.data && (
        <Card className="divide-y divide-slate-100 text-sm">
          {!q.data.length && <p className="p-3 text-slate-500">אין פריטים שהוסרו</p>}
          {q.data.map((r) => (
            <div key={r.id} className="flex items-center justify-between gap-3 p-3">
              <span>{r.name}</span>
              <Button size="sm" variant="ghost" aria-label={`החזרת ${r.name}`} onClick={() => restore.mutate(r.id)}>החזרה</Button>
            </div>
          ))}
        </Card>
      )}
    </div>
  );
}
