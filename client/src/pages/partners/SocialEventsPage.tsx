import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { Badge, Card, Column, DataTable, EmptyState, ErrorBlock, PageHeader, Spinner } from '../../components/ui';
import { api } from '../../lib/api';
import { useCan } from '../../lib/auth';
import { socialTypeLabel, statusLabel } from '../../lib/format';

interface Row { id: number; name: string; status: string; socialType: string | null; firstDate: string | null; sessions: number; registered: number }

/** ריכוז הסדנאות והאירועים שסוגם "סדנה / אירוע סוציאלי" */
export default function SocialEventsPage() {
  const nav = useNavigate();
  const canOpen = useCan('workshops', 1);
  const data = useQuery({ queryKey: ['social-events'], queryFn: () => api.get<Row[]>('/social-events') });
  const cols: Column<Row>[] = [
    { key: 'n', header: 'שם', cell: (r) => <span className="font-medium">{r.name}</span> },
    { key: 't', header: 'תת-סוג', cell: (r) => (r.socialType ? socialTypeLabel[r.socialType] ?? r.socialType : '—') },
    { key: 's', header: 'סטטוס', cell: (r) => <Badge>{statusLabel[r.status as keyof typeof statusLabel] ?? r.status}</Badge> },
    { key: 'd', header: 'מפגש ראשון', cell: (r) => (r.firstDate ? new Date(r.firstDate).toLocaleDateString('he-IL') : 'טרם נקבע') },
    { key: 'c', header: 'מפגשים', cell: (r) => r.sessions },
    { key: 'r', header: 'רשומים', cell: (r) => r.registered },
  ];
  return (
    <>
      <PageHeader title="אירועים סוציאליים" subtitle="סדנאות ואירועים שבהגדרתם נבחר הסוג הסוציאלי. יוצרים ועורכים אותם באזור הסדנאות והאירועים." breadcrumbs={[{ label: 'אירועים סוציאליים' }]} />
      <Card>
        {data.isLoading ? <Spinner /> : data.error ? <ErrorBlock error={data.error} onRetry={() => data.refetch()} /> : (
          <DataTable caption="טבלת אירועים סוציאליים" columns={cols} rows={data.data!} rowKey={(r) => r.id} onRowClick={canOpen ? (r) => nav(`/workshops/${r.id}`) : undefined} empty={<EmptyState title="אין עדיין אירועים סוציאליים" />} />
        )}
      </Card>
    </>
  );
}
