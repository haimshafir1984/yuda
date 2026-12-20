import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import { Badge, Button, Card, Column, DataTable, EmptyState, ErrorBlock, PageHeader, Spinner } from '../../components/ui';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { fmtDate, statusLabel } from '../../lib/format';

interface EventRow { id: number; name: string; familyType: string; status: string; date: string | null; participants: number; pending: number }
interface Data { types: Record<string, string>; events: EventRow[] }

/** אירועי קשר משפחתי. הרשימות של מי מתאים לערב הורים נמצאות ב"תכניות ואנשים", וב"רשימת עזר" בתוך כל ערב הורים */
export default function FamilyPage() {
  const { can } = useAuth();
  const nav = useNavigate();
  const q = useQuery({ queryKey: ['family', ''], queryFn: () => api.get<Data>('/family'), placeholderData: (prev) => prev });
  if (q.isLoading) return <Spinner />;
  if (q.error || !q.data) return <ErrorBlock error={q.error} onRetry={() => q.refetch()} />;
  const d = q.data;

  const eventCols: Column<EventRow>[] = [
    { key: 'n', header: 'שם', cell: (e) => (can('workshops') ? <Link to={`/workshops/${e.id}`} className="font-medium text-teal-700 hover:underline">{e.name}</Link> : <span className="font-medium">{e.name}</span>) },
    { key: 't', header: 'סוג', cell: (e) => d.types[e.familyType] },
    { key: 'd', header: 'תאריך', cell: (e) => fmtDate(e.date) },
    { key: 's', header: 'סטטוס', cell: (e) => <Badge>{statusLabel[e.status as keyof typeof statusLabel] ?? e.status}</Badge> },
    { key: 'p', header: 'משתתפים', cell: (e) => e.participants },
    { key: 'w', header: 'ממתינים לאישור', cell: (e) => (e.pending ? <Badge tone="amber">{e.pending}</Badge> : 0) },
  ];

  return (
    <>
      <PageHeader title="אירועי קשר משפחתי" subtitle="ערבי הורים, מפגשי סיכום ופעילות הורים" breadcrumbs={[{ label: 'קשר משפחתי' }, { label: 'אירועים' }]} />
      {can('workshops', 2) && (
        <div className="mb-3 flex flex-wrap gap-2">
          <Button variant="primary" onClick={() => nav('/workshops/new?kind=EVENT&family=PARENTS_EVENING')}>ערב הורים חדש</Button>
          <Button onClick={() => nav('/workshops/new?kind=EVENT&family=SUMMARY')}>מפגש סיכום ערב הורים חדש</Button>
          <Button onClick={() => nav('/workshops/new?kind=EVENT&family=PARENTS_ACTIVITY')}>פעילות הורים קבוצתית חדשה</Button>
        </div>
      )}
      <Card>
        <DataTable caption="אירועי קשר משפחתי" columns={eventCols} rows={d.events} rowKey={(e) => e.id} empty={<EmptyState title="אין עדיין אירועים" text="פותחים אירוע באזור סדנאות ואירועים ומגדירים אותו כערב הורים, מפגש סיכום או פעילות הורים." />} />
      </Card>
    </>
  );
}
