import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Badge, Card, Column, DataTable, ErrorBlock, Spinner } from '../../components/ui';
import { api } from '../../lib/api';
import { useCan } from '../../lib/auth';
import { fmtDate } from '../../lib/format';
import { MemberMealRow, MemberShabbat, invitationLabel } from './shabbat';

/** סעודות שבת בכרטיס חבר: הזמן מההזמנה האחרונה, מדד הזמנות (הזמנות חלקי ותק), הזמנות פתוחות והיסטוריה */
export function ShabbatSection({ memberId }: { memberId: number }) {
  const canSee = useCan('workshops', 1);
  const q = useQuery({ queryKey: ['member-shabbat', memberId], queryFn: () => api.get<MemberShabbat>(`/members/${memberId}/shabbat`), enabled: canSee });
  if (!canSee) return null;
  if (q.isLoading) return <Spinner />;
  if (q.error || !q.data) return <ErrorBlock error={q.error} onRetry={() => q.refetch()} />;
  const s = q.data;
  const rows = [...s.upcoming, ...s.history];
  const columns: Column<MemberMealRow>[] = [
    { key: 'date', header: 'תאריך', cell: (r) => <Link className="font-medium text-teal-700 hover:underline" to={`/shabbat-meals/${r.mealId}`}>{fmtDate(r.date)}</Link> },
    { key: 'status', header: 'מצב ההזמנה', cell: (r) => <Badge tone={invitationLabel[r.status].tone}>{invitationLabel[r.status].text}</Badge> },
    { key: 'attended', header: 'השתתף', cell: (r) => (r.mealStatus !== 'HELD' ? '—' : r.attended ? <Badge tone="green">השתתף</Badge> : <Badge>לא הגיע</Badge>) },
  ];
  return (
    <Card>
      <h2 className="border-b border-slate-200 p-3 font-semibold text-slate-900">סעודות שבת</h2>
      <div className="flex flex-wrap gap-2 p-3" aria-label="סיכום סעודות שבת">
        <Badge tone="blue">הוזמן לאחרונה: {s.daysSinceLastInvite === null ? 'מעולם לא' : s.daysSinceLastInvite === 0 ? 'היום' : `לפני ${s.daysSinceLastInvite} ימים`}</Badge>
        <Badge tone="gray">הוזמן {s.invitedCount === 1 ? 'פעם אחת' : `${s.invitedCount} פעמים`}, השתתף {s.attendedCount}</Badge>
        <Badge tone="teal">מדד הזמנות: {s.index.toFixed(2)}</Badge>
        <Badge tone="amber">הזמנות פתוחות: {s.upcoming.length}</Badge>
      </div>
      <p className="px-3 pb-2 text-xs text-slate-500">מדד ההזמנות הוא מספר הסעודות שהחבר הוזמן אליהן חלקי חודשי החברות. מדד נמוך אומר שהוזמן פחות, וכך אפשר לבחור למי להזמין.</p>
      <DataTable caption="סעודות שבת של החבר" columns={columns} rows={rows} rowKey={(r) => r.mealId} empty={<p className="p-3 text-sm text-slate-600">החבר טרם הוזמן לסעודת שבת.</p>} />
    </Card>
  );
}
