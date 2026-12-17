import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { useState } from 'react';
import { Button, Card, Input } from '../components/ui';
import { api } from '../lib/api';
import { useCan } from '../lib/auth';

interface Overview { visible: boolean; items: { type: string; label: string; count: number; alert: boolean }[]; threshold: number | null; total: number }

/** פניות פתוחות לפי סוג, במספרים. הפנינג בירוקרטיה באדום מעל מספר שנקבע, כדי להזכיר ליזום הפנינג חדש */
export default function RequestsOverview() {
  const qc = useQueryClient();
  const canSet = useCan('settings', 3);
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState('');
  const { data } = useQuery({ queryKey: ['home-requests-overview'], queryFn: () => api.get<Overview>('/home/requests-overview'), refetchInterval: 60_000 });
  const save = useMutation({
    mutationFn: () => api.put('/home/bureaucracy-threshold', { threshold: Number(value) }),
    onSuccess: () => { setEditing(false); void qc.invalidateQueries({ queryKey: ['home-requests-overview'] }); },
  });
  if (!data?.visible) return null;

  return (
    <section className="mt-6" aria-label="פניות פתוחות לפי סוג">
      <h2 className="mb-2 text-base font-semibold text-slate-900">פניות פתוחות לפי סוג <span className="text-sm font-normal text-slate-500">({data.total} בסך הכל)</span></h2>
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {data.items.map((i) => (
          <li key={i.type}>
            <Link to="/requests" className="block rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-700">
              <Card className={`p-3 ${i.alert ? 'border-red-300 bg-red-50' : ''}`}>
                <span className={`text-2xl font-bold tabular-nums ${i.alert ? 'text-red-700' : 'text-slate-900'}`}>{i.count}</span>
                <span className="block text-sm text-slate-700">{i.label}</span>
                {i.alert && <span className="block text-xs font-medium text-red-700">כדאי לשקול ליזום הפנינג בירוקרטיה חדש</span>}
              </Card>
            </Link>
          </li>
        ))}
      </ul>
      {canSet && (
        <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-slate-600">
          {!editing ? (
            <>
              <span>הפנינג בירוקרטיה מסומן באדום מ-{data.threshold} פניות.</span>
              <button type="button" className="text-teal-700 underline" onClick={() => { setValue(String(data.threshold)); setEditing(true); }}>שינוי</button>
            </>
          ) : (
            <>
              <label className="flex items-center gap-2">מספר הפניות לסימון באדום
                <Input ltr type="number" min={1} max={500} className="w-24" value={value} onChange={(e) => setValue(e.target.value)} />
              </label>
              <Button variant="primary" loading={save.isPending} onClick={() => save.mutate()}>שמירה</Button>
              <Button onClick={() => setEditing(false)}>ביטול</Button>
            </>
          )}
        </div>
      )}
    </section>
  );
}
