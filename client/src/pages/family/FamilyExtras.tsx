import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Card, Column, DataTable, EmptyState, ErrorBlock, PageHeader, Spinner } from '../../components/ui';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { fmtDate, fmtMoney } from '../../lib/format';
import FamilySectionNav from './FamilySectionNav';

interface Money { expenses: number; expensesPaid: number; donations: number; donationsReceived: number }
interface FinanceRow extends Money { id: number; name: string; familyType: string; date: string | null }
interface PlanRow { planId: number; memberId: number; memberName: string; socialWorker: string; mediationId: number }

const link = 'font-medium text-teal-700 hover:underline';

/** כספי קשר משפחתי: סכומים לפי אירוע, בלי שמות */
export function FamilyFinancePage() {
  const { can } = useAuth();
  const q = useQuery({ queryKey: ['family-finance'], queryFn: () => api.get<{ types: Record<string, string>; rows: FinanceRow[]; totals: Money }>('/family-finance') });
  if (q.isLoading) return <Spinner />;
  if (q.error || !q.data) return <ErrorBlock error={q.error} onRetry={() => q.refetch()} />;
  const d = q.data;
  const cols: Column<FinanceRow>[] = [
    { key: 'n', header: 'אירוע', cell: (r) => (can('workshops') ? <Link to={`/workshops/${r.id}?tab=finance`} className={link}>{r.name}</Link> : <span className="font-medium">{r.name}</span>) },
    { key: 't', header: 'סוג', cell: (r) => d.types[r.familyType] },
    { key: 'd', header: 'תאריך', cell: (r) => fmtDate(r.date) },
    { key: 'e', header: 'הוצאות', cell: (r) => fmtMoney(r.expenses) },
    { key: 'ep', header: 'מתוכן שולמו', cell: (r) => fmtMoney(r.expensesPaid) },
    { key: 'i', header: 'תרומות צבועות', cell: (r) => fmtMoney(r.donations) },
    { key: 'ir', header: 'מתוכן התקבלו', cell: (r) => fmtMoney(r.donationsReceived) },
  ];
  const totals: [string, number][] = [['הוצאות', d.totals.expenses], ['שולמו', d.totals.expensesPaid], ['תרומות צבועות', d.totals.donations], ['התקבלו', d.totals.donationsReceived]];
  return (
    <>
      <PageHeader title="כספי קשר משפחתי" subtitle="הוצאות ותרומות צבועות של אירועי האזור. הוצאות של תהליכי גישור לא נכללות." breadcrumbs={[{ label: 'קשר משפחתי' }, { label: 'כספים' }]} />
      <FamilySectionNav />
      <dl className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {totals.map(([label, value]) => (
          <Card key={label} className="p-3"><dt className="text-xs text-slate-500">{label}</dt><dd className="text-lg font-semibold">{fmtMoney(value)}</dd></Card>
        ))}
      </dl>
      <Card><DataTable caption="כספים לפי אירוע" columns={cols} rows={d.rows} rowKey={(r) => r.id} empty={<EmptyState title="אין עדיין אירועי קשר משפחתי" />} /></Card>
    </>
  );
}

/** תכניות אישיות באזור קשר משפחתי: צורך "קשרים משפחתיים" עם גישור פעיל */
export function FamilyPlansPage() {
  const q = useQuery({ queryKey: ['family-plans'], queryFn: () => api.get<PlanRow[]>('/family/plans') });
  if (q.isLoading) return <Spinner />;
  if (q.error || !q.data) return <ErrorBlock error={q.error} onRetry={() => q.refetch()} />;
  const cols: Column<PlanRow>[] = [
    { key: 'n', header: 'החבר', cell: (r) => <Link to={`/members/${r.memberId}`} className={link}>{r.memberName}</Link> },
    { key: 's', header: 'עו״סית', cell: (r) => r.socialWorker },
    { key: 'p', header: 'תכנית אישית', cell: (r) => <Link to={`/plans/${r.planId}`} className={link}>תכנית #{r.planId}</Link> },
    { key: 'm', header: 'גישור', cell: (r) => <Link to={`/mediations/${r.mediationId}`} className={link}>גישור #{r.mediationId}</Link> },
  ];
  return (
    <>
      <PageHeader title="תכניות אישיות בקשר משפחתי" subtitle='תכניות פעילות עם צורך "קשרים משפחתיים", לחברים שיש להם גישור פעיל' breadcrumbs={[{ label: 'קשר משפחתי' }, { label: 'תכניות אישיות' }]} />
      <FamilySectionNav />
      <Card><DataTable caption="תכניות אישיות באזור" columns={cols} rows={q.data} rowKey={(r) => r.planId} empty={<EmptyState title="אין תכניות שעומדות בתנאי" />} /></Card>
    </>
  );
}
