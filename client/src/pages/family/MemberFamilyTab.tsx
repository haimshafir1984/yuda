import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { useAction } from '../../components/toast';
import { Badge, Card, Checkbox, ErrorBlock, Spinner } from '../../components/ui';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { fmtDate } from '../../lib/format';

interface Data {
  suitable: boolean;
  types: Record<string, string>;
  events: { workshopId: number; name: string; familyType: string; date: string | null; note: string | null }[];
  mediations: { id: number; mediator: string; status: string; startDate: string }[];
}

/** "קשר משפחתי" בכרטיס חבר */
export default function MemberFamilyTab({ memberId }: { memberId: number }) {
  const { can } = useAuth();
  const q = useQuery({ queryKey: ['member-family', memberId], queryFn: () => api.get<Data>(`/members/${memberId}/family`) });
  const save = useAction((suitable: boolean) => api.put(`/family/members/${memberId}`, { suitable }), { success: 'נשמר' });
  if (q.isLoading) return <Spinner />;
  if (q.error || !q.data) return <ErrorBlock error={q.error} onRetry={() => q.refetch()} />;
  const d = q.data;
  return (
    <div className="space-y-4">
      <Card className="p-4">
        <Checkbox label="מתאים לערב הורים / לעזרה משפחתית" checked={d.suitable} disabled={!can('family', 2)} onChange={(v) => save.mutate(v)} />
      </Card>
      <Card className="p-4 text-sm">
        <h2 className="mb-2 text-base font-semibold">אירועי קשר משפחתי שהשתתף בהם</h2>
        {!d.events.length && <p className="text-slate-500">אין.</p>}
        <ul className="divide-y divide-slate-100">
          {d.events.map((e, i) => (
            <li key={i} className="flex flex-wrap items-center gap-2 py-2">
              {can('workshops') ? <Link to={`/workshops/${e.workshopId}`} className="font-medium text-teal-700 hover:underline">{e.name}</Link> : <span className="font-medium">{e.name}</span>}
              <Badge>{d.types[e.familyType]}</Badge>
              <span className="text-slate-500">{fmtDate(e.date)}{e.note ? ` · ${e.note}` : ''}</span>
            </li>
          ))}
        </ul>
      </Card>
      <Card className="p-4 text-sm">
        <h2 className="mb-2 text-base font-semibold">שירותי קשר משפחתי פרטני</h2>
        {!d.mediations.length && <p className="text-slate-500">לא נפתח תהליך גישור.</p>}
        <ul className="divide-y divide-slate-100">
          {d.mediations.map((m) => (
            <li key={m.id} className="flex flex-wrap items-center gap-2 py-2">
              <Link to={`/mediations/${m.id}`} className="font-medium text-teal-700 hover:underline">גישור משפחתי #{m.id}</Link>
              <span>מגשר: {m.mediator}</span>
              <Badge tone={m.status === 'ACTIVE' ? 'green' : 'gray'}>{m.status === 'ACTIVE' ? 'פעיל' : 'הסתיים'}</Badge>
              <span className="text-slate-500">מ-{fmtDate(m.startDate)}</span>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
