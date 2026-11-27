import { useQuery } from '@tanstack/react-query';
import { ArrowRight } from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Badge, Button, Card, Column, DataTable, EmptyState, ErrorBlock, InlineAlert, PageHeader, Spinner } from '../../components/ui';
import { api } from '../../lib/api';
import { fmtDate, kindLabel2, modeLabel, processTypeLabel, socialStatusLabel, socialStatusTone } from '../../lib/format';
import type { SocialMeeting, SocialProcess } from '../../lib/types';

/** ארכיון "ליווי עו"ס" במבנה הקודם. המבנה הוסר מהאפיון הסופי: הנתונים נשמרים לקריאה בלבד */
const Notice = () => (
  <div className="mb-4">
    <InlineAlert tone="blue"><span className="block">ארכיון לקריאה בלבד. לפי האפיון הסופי, ליווי חדש נפתח כ<Link className="underline" to="/plans">תכנית אישית או ייעוץ קצר</Link>.</span></InlineAlert>
  </div>
);

export function ArchiveList() {
  const nav = useNavigate();
  const q = useQuery({ queryKey: ['social-processes', 'archive'], queryFn: () => api.get<SocialProcess[]>('/social-work/processes') });
  const cols: Column<SocialProcess>[] = [
    { key: 'id', header: 'מזהה', cell: (p) => `#${p.id}` },
    { key: 'n', header: 'החבר', cell: (p) => <span className="font-medium">{p.memberName}</span> },
    { key: 'w', header: 'עו״סית', cell: (p) => p.socialWorker ?? '—' },
    { key: 'k', header: 'מהות', cell: (p) => p.kinds.map((k) => kindLabel2[k]).join(', ') },
    { key: 'd', header: 'התחלה', cell: (p) => fmtDate(p.startDate) },
    { key: 's', header: 'סטטוס', cell: (p) => <Badge tone={socialStatusTone(p.status)}>{socialStatusLabel[p.status]}</Badge> },
    { key: 'm', header: 'פגישות', cell: (p) => p.meetingCount },
  ];
  return (
    <>
      <PageHeader title="ארכיון ליווי עו״ס" breadcrumbs={[{ label: 'תכניות וייעוץ', to: '/plans' }, { label: 'ארכיון' }]} actions={<Button onClick={() => nav('/plans')}><ArrowRight className="size-4" aria-hidden /> חזרה</Button>} />
      <Notice />
      <Card>{q.isLoading ? <Spinner /> : q.error ? <ErrorBlock error={q.error} onRetry={() => q.refetch()} /> : <DataTable caption="ארכיון ליווי" columns={cols} rows={q.data ?? []} rowKey={(p) => p.id} onRowClick={(p) => nav(`/social-work/${p.id}`)} empty={<EmptyState title="הארכיון ריק" />} />}</Card>
    </>
  );
}

export function ArchiveCard() {
  const id = Number(useParams().id);
  const nav = useNavigate();
  const p = useQuery({ queryKey: ['social-process', id], queryFn: () => api.get<SocialProcess>(`/social-work/processes/${id}`) });
  const meetings = useQuery({ queryKey: ['social-meetings', id], queryFn: () => api.get<SocialMeeting[]>(`/social-work/processes/${id}/meetings`) });
  const reports = useQuery({ queryKey: ['social-reports', id], queryFn: () => api.get<{ id: number; date: string; title: string; content: string }[]>(`/social-work/processes/${id}/reports`) });
  const interventions = useQuery({ queryKey: ['social-interventions', id], queryFn: () => api.get<{ id: number; date: string; description: string }[]>(`/social-work/processes/${id}/interventions`) });
  if (p.isLoading) return <Spinner />;
  if (p.error || !p.data) return <ErrorBlock error={p.error ?? new Error('התהליך לא נמצא')} onRetry={() => p.refetch()} />;
  const x = p.data;
  const textRows = (title: string, rows: { id: number; date: string; text: string }[]) => (
    <Card>
      <h2 className="border-b border-slate-200 p-3 font-semibold text-slate-900">{title}</h2>
      <DataTable caption={title} columns={[{ key: 'd', header: 'תאריך', cell: (r) => fmtDate(r.date) }, { key: 't', header: 'פירוט', cell: (r) => <span className="whitespace-pre-line">{r.text}</span> }]} rows={rows} rowKey={(r) => r.id} empty={<EmptyState title="אין רשומות" />} />
    </Card>
  );
  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: 'תכניות וייעוץ', to: '/plans' }, { label: 'ארכיון', to: '/social-work' }, { label: `תהליך #${x.id}` }]}
        title={<>ליווי #{x.id}: <Link className="text-teal-700 hover:underline" to={`/members/${x.memberId}`}>{x.memberName}</Link></>}
        subtitle={<span className="flex flex-wrap gap-x-3"><Badge tone={socialStatusTone(x.status)}>{socialStatusLabel[x.status]}</Badge><span>{processTypeLabel[x.type]}</span><span>{x.kinds.map((k) => kindLabel2[k]).join(', ')}</span><span>עו״סית: {x.socialWorker ?? '—'}</span><span>מ-{fmtDate(x.startDate)}</span></span>}
        actions={<Button onClick={() => nav('/social-work')}><ArrowRight className="size-4" aria-hidden /> לארכיון</Button>}
      />
      <Notice />
      <div className="space-y-4">
        {x.goal && <Card className="p-4 text-sm">מטרת הליווי: {x.goal}</Card>}
        {textRows('פגישות', (meetings.data ?? []).map((m) => ({ id: m.id, date: m.date, text: `${m.subject} (${modeLabel[m.mode] ?? m.mode})${m.status === 'CANCELLED' ? `, בוטלה: ${m.cancelReason}` : ''}${m.summary ? `\n${m.summary}` : ''}` })))}
        {textRows('התערבויות ופעולות', (interventions.data ?? []).map((i) => ({ id: i.id, date: i.date, text: i.description })))}
        {textRows('דוחות וסיכומים', (reports.data ?? []).map((r) => ({ id: r.id, date: r.date, text: `${r.title}\n${r.content}` })))}
        {x.endSummary && <Card className="p-4 text-sm">סיכום סיום: {x.endSummary}</Card>}
      </div>
    </>
  );
}
