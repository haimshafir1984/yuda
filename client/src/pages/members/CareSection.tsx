import { useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { Badge, Button, Card, Column, DataTable, EmptyState, ErrorBlock, Spinner } from '../../components/ui';
import { api } from '../../lib/api';
import { useCan } from '../../lib/auth';
import { fmtDate } from '../../lib/format';
import type { Member, SocialProcess } from '../../lib/types';
import { ConsultationRow, MemberCare, PlanRow, planTone, useCareMeta } from '../care/careShared';

/** תכניות אישיות וייעוץ קצר בכרטיס החבר */
export default function CareSection({ member, archived }: { member: Member; archived: SocialProcess[] }) {
  const nav = useNavigate();
  const canEdit = useCan('socialWork');
  const meta = useCareMeta();
  const q = useQuery({ queryKey: ['member-care', member.id], queryFn: () => api.get<MemberCare>(`/members/${member.id}/care`) });
  if (q.isLoading || meta.isLoading) return <Spinner />;
  if (q.error || !q.data || !meta.data) return <ErrorBlock error={q.error ?? meta.error} onRetry={() => q.refetch()} />;
  const care = q.data;
  const m = meta.data;
  const openPlan = care.plans.some((p) => p.status === 'DRAFT' || p.status === 'ACTIVE');
  const openCons = care.consultations.some((c) => c.status === 'ACTIVE');
  const planCols: Column<PlanRow>[] = [
    { key: 'id', header: 'מזהה', cell: (p) => `#${p.id}` },
    { key: 's', header: 'סטטוס', cell: (p) => <Badge tone={planTone(p.status)}>{m.planStatus[p.status]}</Badge> },
    { key: 'w', header: 'עו״סית', cell: (p) => p.socialWorker },
    { key: 'st', header: 'הותנעה', cell: (p) => fmtDate(p.startedAt) },
    { key: 'b', header: 'ביטוח לאומי', cell: (p) => (p.subsidized ? 'מסובסדת' : 'ללא שיוך') },
  ];
  const consCols: Column<ConsultationRow>[] = [
    { key: 'id', header: 'מזהה', cell: (c) => `#${c.id}` },
    { key: 'k', header: 'מהות', cell: (c) => c.natures.map((x) => m.natures[x]).join(', ') },
    { key: 's', header: 'סטטוס', cell: (c) => <Badge tone={c.status === 'ACTIVE' ? 'green' : 'gray'}>{c.status === 'ACTIVE' ? 'פעיל' : 'הסתיים'}</Badge> },
    { key: 'd', header: 'התחלה', cell: (c) => fmtDate(c.startDate) },
    { key: 'm', header: 'פגישות', cell: (c) => c.meetings },
  ];
  return (
    <>
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 p-3">
          <h2 className="font-semibold text-slate-900">תכניות אישיות</h2>
          <Button variant="primary" size="sm" disabled={!canEdit || openPlan} title={openPlan ? 'לחבר כבר יש תכנית פתוחה' : undefined} onClick={() => nav(`/plans?new=plan&member=${member.id}`)}><Plus className="size-4" aria-hidden /> תכנית אישית חדשה</Button>
        </div>
        {!care.eligibility.eligible && <p className="border-b border-slate-100 px-3 py-2 text-xs text-amber-800">לא עומד בתנאי השיוך לביטוח לאומי: {care.eligibility.reasons.join(' · ')}</p>}
        <DataTable caption="תכניות אישיות" columns={planCols} rows={care.plans} rowKey={(p) => p.id} onRowClick={(p) => nav(`/plans/${p.id}`)} empty={<EmptyState title="אין תכנית אישית" />} />
      </Card>
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 p-3">
          <h2 className="font-semibold text-slate-900">ייעוץ קצר</h2>
          <Button size="sm" disabled={!canEdit || openCons || !!care.consultationBlocked} title={care.consultationBlocked ?? (openCons ? 'לחבר כבר יש ייעוץ פעיל' : undefined)} onClick={() => nav(`/consultations?new=consultation&member=${member.id}`)}><Plus className="size-4" aria-hidden /> ייעוץ קצר חדש</Button>
        </div>
        {care.consultationBlocked && <p className="border-b border-slate-100 px-3 py-2 text-xs text-slate-600">{care.consultationBlocked}</p>}
        <DataTable caption="ייעוץ קצר" columns={consCols} rows={care.consultations} rowKey={(c) => c.id} onRowClick={(c) => nav(`/consultations/${c.id}`)} empty={<EmptyState title="אין ייעוץ" />} />
      </Card>
      {archived.length > 0 && (
        <Card className="p-3 text-sm text-slate-700">
          בארכיון (מבנה ליווי קודם): {archived.map((p) => <Link key={p.id} className="ms-2 text-teal-700 underline" to={`/social-work/${p.id}`}>תהליך #{p.id}</Link>)}
        </Card>
      )}
    </>
  );
}
