import { useAction } from '../../components/toast';
import { LEVEL, useAuth, useCan } from '../../lib/auth';
import { useQuery } from '@tanstack/react-query';
import { Plus, Search } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Badge, Button, Card, Column, DataTable, EmptyState, ErrorBlock, Input, PageHeader, Select, Spinner } from '../../components/ui';
import { api } from '../../lib/api';
import { fmtDate, fmtMoney, fmtTimeRange, kindLabel, statusLabel } from '../../lib/format';
import { useDebounced } from '../../lib/hooks';
import type { Workshop } from '../../lib/types';

export const statusTone = (s: string) => (s === 'ONGOING' ? 'green' : s === 'PUBLISHED' ? 'blue' : s === 'CANCELLED' ? 'red' : s === 'FINISHED' ? 'gray' : 'amber') as 'green' | 'blue' | 'red' | 'gray' | 'amber';

/** סדנאות ואירועים הם שני חלקים נפרדים בתפריט. fixedKind קובע איזה חלק מוצג */
export default function WorkshopsList({ fixedKind }: { fixedKind?: 'WORKSHOP' | 'EVENT' }) {
  const nav = useNavigate();
  const canEdit = useCan('workshops');
  const canRemove = useCan('workshops', LEVEL.MANAGE);
  // הסרה נעשית מתוך כרטיס הפעילות. כאן רק מחזירים מתצוגת "הצג מוסרות"
  const [hidden, setHidden] = useState(false);
  const restore = useAction((id: number) => api.post(`/workshops/${id}/unhide`), { success: 'הפעילות הוחזרה' });
  const ownOnly = useAuth().me?.user?.role === 'PROGRAM_COORDINATOR'; // רק הפעילויות ששויכו אליו, בלי יצירת חדשות
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [kind, setKind] = useState(fixedKind ?? '');
  const isEvents = fixedKind === 'EVENT';
  const noun = fixedKind === 'WORKSHOP' ? 'סדנאות' : isEvents ? 'אירועים' : 'סדנאות ואירועים';
  const [sort, setSort] = useState('startDate');
  const [order, setOrder] = useState<'asc' | 'desc'>('desc');
  const dq = useDebounced(q);

  const params = { q: dq, status, kind, hidden: hidden || undefined, sort, order };
  const { data, isLoading, error, refetch } = useQuery({ queryKey: ['workshops', params], queryFn: () => api.get<Workshop[]>('/workshops', params) });

  const onSort = (key: string) => {
    if (key === sort) setOrder(order === 'asc' ? 'desc' : 'asc');
    else {
      setSort(key);
      setOrder('asc');
    }
  };
  const open = (w: Workshop) => nav(`/workshops/${w.id}`);
  const extraLinks = !ownOnly && (
    <div className="mb-3 flex flex-wrap gap-2">
      {!isEvents && <Button size="sm" onClick={() => nav('/workshops/soon')}>סדנאות "בקרוב"</Button>}
      {!isEvents && <Button size="sm" onClick={() => nav('/workshops/vote')}>הצביעו והשפיעו</Button>}
      <Button size="sm" onClick={() => nav('/workshops/settings')}>הגדרות סדנאות ואירועים</Button>
    </div>
  );

  const columns: Column<Workshop>[] = [
    {
      key: 'name',
      header: 'שם הסדנה/אירוע',
      sortKey: 'name',
      cell: (w) => {
        // בסדנה מרובת מפגשים, לפני שנקבעו תאריכים מוצג המספר המתוכנן
        const sessions = w.sessionCount || w.plannedSessionCount || 0;
        return (
          <div>
            <div className="font-medium text-slate-900">{w.name}</div>
            {sessions > 1 && <div className="text-xs text-slate-500">{sessions} מפגשים</div>}
          </div>
        );
      },
    },
    { key: 'kind', header: 'סוג', cell: (w) => kindLabel[w.kind] },
    { key: 'start', header: 'תאריך התחלה', sortKey: 'startDate', cell: (w) => (w.startDate ? <div>{fmtDate(w.startDate)}<div className="text-xs text-slate-500">{fmtTimeRange(w.startTime, w.endTime)}</div></div> : 'מועד טרם נקבע') },
    { key: 'status', header: 'סטטוס', sortKey: 'status', cell: (w) => (
      <span className="flex flex-wrap items-center gap-1.5">
        <Badge tone={statusTone(w.status)}>{statusLabel[w.status]}</Badge>
        {w.registrationApplies && (w.registrationOpen ? <Badge tone="green">רישום פתוח</Badge> : <Badge>רישום סגור</Badge>)}
      </span>
    ) },
    { key: 'count', header: 'נרשמים', sortKey: 'registrantCount', cell: (w) => w.registrantCount },
    { key: 'price', header: 'מחיר', sortKey: 'price', cell: (w) => (w.isPaid ? fmtMoney(w.price) : 'ללא תשלום') },
    {
      key: 'open',
      header: 'פעולה',
      cell: (w) => (
        <span className="flex gap-2">
          <Button size="sm" onClick={(e) => { e.stopPropagation(); open(w); }} aria-label={`פתיחת ${w.name}`}>
            פתח
          </Button>
          {canRemove && hidden && (
            <Button size="sm" variant="ghost" aria-label={`החזרת ${w.name}`} onClick={(e) => { e.stopPropagation(); restore.mutate(w.id); }}>
              החזרה
            </Button>
          )}
        </span>
      ),
    },
  ];

  const filtered = !!(dq || status || (kind && !fixedKind));
  return (
    <>
      <PageHeader
        title={noun}
        breadcrumbs={[{ label: noun }]}
        actions={ownOnly ? undefined : (
          <>
            {!isEvents && (
              <Button variant="primary" disabled={!canEdit} title={canEdit ? undefined : 'אין לך הרשאת עריכה'} onClick={() => nav('/workshops/new?kind=WORKSHOP')}>
                <Plus className="size-4" aria-hidden /> סדנה חדשה
              </Button>
            )}
            {fixedKind !== 'WORKSHOP' && (
              <Button variant="primary" disabled={!canEdit} title={canEdit ? undefined : 'אין לך הרשאת עריכה'} onClick={() => nav('/workshops/new?kind=EVENT')}>
                <Plus className="size-4" aria-hidden /> אירוע חדש
              </Button>
            )}
          </>
        )}
      />
      {extraLinks}
      {canRemove && <div className="mb-3"><Button size="sm" onClick={() => setHidden((h) => !h)}>{hidden ? 'חזרה לרשימה' : 'הצג מוסרות'}</Button></div>}
      <Card>
        <div className="flex flex-wrap items-end gap-3 border-b border-slate-200 p-3">
          <div className="relative min-w-64 flex-1">
            <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" aria-hidden />
            <Input type="search" aria-label="חיפוש סדנה או אירוע" placeholder="חיפוש לפי שם או מנחה" className="ps-9" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <Select aria-label="סינון לפי סטטוס" className="w-44" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">כל הסטטוסים</option>
            {Object.entries(statusLabel).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </Select>
          {!fixedKind && (
            <Select aria-label="סינון לפי סוג" className="w-36" value={kind} onChange={(e) => setKind(e.target.value)}>
              <option value="">כל הסוגים</option>
              <option value="WORKSHOP">סדנה</option>
              <option value="EVENT">אירוע</option>
            </Select>
          )}
        </div>
        {isLoading ? (
          <Spinner />
        ) : error ? (
          <ErrorBlock error={error} onRetry={() => refetch()} />
        ) : (
          <DataTable
            caption="טבלת סדנאות ואירועים"
            columns={columns}
            rows={data!}
            rowKey={(w) => w.id}
            onRowClick={open}
            sort={{ sort, order }}
            onSort={onSort}
            empty={<EmptyState title={filtered ? 'לא נמצאו סדנאות התואמות לחיפוש' : 'עדיין אין סדנאות או אירועים'} text={filtered ? 'נסו לשנות את החיפוש או את הסינון.' : 'צרו את הסדנה הראשונה כדי להתחיל.'} />}
          />
        )}
      </Card>
    </>
  );
}
