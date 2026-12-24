import { LEVEL, useAuth, useCan } from '../../lib/auth';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ExternalLink, Plus, Search } from 'lucide-react';
import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Badge, Button, Card, Column, DataTable, EmptyState, ErrorBlock, Input, Ltr, NiYes, PageHeader, Pagination, Select, Spinner } from '../../components/ui';
import { useAction } from '../../components/toast';
import { api } from '../../lib/api';
import { fmtDate, genderLabel, memberStatusLabel, memberStatusTone } from '../../lib/format';
import { useDebounced } from '../../lib/hooks';
import type { Member, MemberRow, Paged } from '../../lib/types';

const PAGE_SIZE = 15;

export default function MembersList() {
  const nav = useNavigate();
  const canEdit = useCan('members');
  const canRemove = useCan('members', LEVEL.MANAGE);
  // הסרה: החבר לא נמחק, רק לא מוצג. אפשר להחזיר מ"הצג מוסרים"
  const [hidden, setHidden] = useState(false);
  const remove = useAction((id: number) => api.post(`/members/${id}/${hidden ? 'unhide' : 'hide'}`), { success: hidden ? 'החבר הוחזר' : 'החבר הוסר' });
  const nameAndPhoneOnly = useAuth().me?.user?.role === 'PROGRAM_COORDINATOR';
  const [q, setQ] = useState('');
  const [gender, setGender] = useState('');
  const [ni, setNi] = useState('');
  const [club, setClub] = useState(false);
  const [status, setStatus] = useState('');
  // ?report=inactive: כניסה ישירה לדוח מהמסך הראשי
  const [report, setReport] = useState(useSearchParams()[0].get('report') === 'inactive');
  const confirmActive = useAction((id: number) => api.post(`/members/${id}/activity-confirmed`), { success: 'ההתראה בוטלה לשנה' });
  const moveTo = useAction((v: { id: number; status: 'REMOTE' | 'INACTIVE' }) => api.patch(`/members/${v.id}/status`, { status: v.status }), { success: 'הסטטוס עודכן' });
  const inactive = useQuery({ queryKey: ['members-inactive-report'], queryFn: () => api.get<Member[]>('/members/reports/inactive'), enabled: report });
  const [sort, setSort] = useState('name');
  const [order, setOrder] = useState<'asc' | 'desc'>('asc');
  const [page, setPage] = useState(1);
  const dq = useDebounced(q);

  const params = { q: dq, gender, nationalInsurance: ni, studyClub: club ? 'true' : undefined, status, hidden: hidden || undefined, sort, order, page, pageSize: PAGE_SIZE };
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['members', params],
    queryFn: () => api.get<Paged<MemberRow>>('/members', params),
    placeholderData: keepPreviousData,
  });
  const totals = (data as (Paged<MemberRow> & { totals?: { active: number; all: number } }) | undefined)?.totals;

  const onSort = (key: string) => {
    if (key === sort) setOrder(order === 'asc' ? 'desc' : 'asc');
    else {
      setSort(key);
      setOrder('asc');
    }
    setPage(1);
  };
  const open = (m: MemberRow) => { if (!nameAndPhoneOnly) nav(`/members/${m.id}`); };

  const columns: Column<MemberRow>[] = [
    { key: 'name', header: 'שם מלא', sortKey: 'name', cell: (m) => <span className="font-medium text-slate-900">{m.fullName}</span> },
    { key: 'phone', header: 'מספר טלפון', sortKey: 'phone', cell: (m) => <Ltr>{m.phone}</Ltr> },
    { key: 'age', header: 'גיל', sortKey: 'age', cell: (m) => m.age ?? '—' },
    { key: 'gender', header: 'מגדר', sortKey: 'gender', cell: (m) => (m.gender ? genderLabel[m.gender] : '—') },
    { key: 'joinDate', header: 'תאריך הצטרפות', sortKey: 'joinDate', cell: (m) => fmtDate(m.joinDate) },
    { key: 'status', header: 'סטטוס', cell: (m) => <Badge tone={memberStatusTone(m.status)}>{memberStatusLabel[m.status] ?? m.status}</Badge> },
    { key: 'ni', header: 'ביטוח לאומי', sortKey: 'nationalInsurance', cell: (m) => (m.nationalInsurance ? <NiYes /> : <Badge>לא</Badge>) },
    {
      key: 'open',
      header: 'פעולה',
      cell: (m) => (
        <span className="flex gap-2">
          <Button size="sm" onClick={(e) => { e.stopPropagation(); open(m); }} aria-label={`פתיחת כרטיס החבר ${m.fullName}`}>
            פתח כרטיס
          </Button>
          {canRemove && (
            <Button size="sm" variant="ghost" aria-label={`${hidden ? 'החזרת' : 'הסרת'} ${m.fullName}`} onClick={(e) => { e.stopPropagation(); if (hidden || window.confirm(`להסיר את ${m.fullName}? לא יימחק, ואפשר להחזיר מ"הצג מוסרים".`)) remove.mutate(m.id); }}>
              {hidden ? 'החזרה' : 'הסרה'}
            </Button>
          )}
        </span>
      ),
    },
  ];

  // רכז של פעילות ספציפית רואה לפי האפיון רק שם וטלפון, בלי כרטיס חבר
  if (nameAndPhoneOnly)
    return (
      <>
        <PageHeader title="חברים" breadcrumbs={[{ label: 'חברים' }]} />
        <Card>
          <div className="border-b border-slate-200 p-3">
            <Input type="search" aria-label="חיפוש חבר לפי שם או טלפון" placeholder="חיפוש לפי שם או טלפון" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
          </div>
          {isLoading ? <Spinner /> : error ? <ErrorBlock error={error} onRetry={() => refetch()} /> : (
            <>
              <DataTable caption="טבלת חברים" columns={columns.filter((c) => c.key === 'name' || c.key === 'phone').map((c) => ({ ...c, sortKey: undefined }))} rows={data!.items} rowKey={(m) => m.id} empty={<EmptyState title="לא נמצאו חברים" />} />
              <Pagination page={data!.page} pageSize={data!.pageSize} total={data!.total} onPage={setPage} />
            </>
          )}
        </Card>
      </>
    );

  return (
    <>
      <PageHeader
        title="חברים"
        subtitle={totals ? `חברים פעילים: ${totals.active} · כלל החברים: ${totals.all}` : undefined}
        breadcrumbs={[{ label: 'חברים' }]}
        actions={
          <>
            <Button variant="primary" disabled={!canEdit} title={canEdit ? undefined : 'אין לך הרשאת עריכה'} onClick={() => nav('/members/new')}>
              <Plus className="size-4" aria-hidden /> הוסף חבר חדש
            </Button>
            {canRemove && <Button onClick={() => { setHidden((h) => !h); setPage(1); }}>{hidden ? 'חזרה לרשימה' : 'הצג מוסרים'}</Button>}
            <Button onClick={() => setReport((r) => !r)}>{report ? 'הסתר דוח חברים לא פעילים' : 'דוח: חברים לא פעילים שנה'}</Button>
            {/* הדף האישי של החבר, בכרטיסייה חדשה כדי לא לצאת מהמערכת */}
            <Button onClick={() => window.open('/my-events', '_blank')}>
              <ExternalLink className="size-4" aria-hidden /> לחצר שלי
            </Button>
          </>
        }
      />
      {report && (
        <Card className="mb-4">
          <div className="border-b border-slate-200 p-3">
            <h2 className="font-semibold text-slate-900">חברים פעילים שלא השתתפו בפעילות מתועדת במשך שנה</h2>
            <p className="mt-1 text-xs text-slate-500">הדוח מתריע בלבד. לכל חבר שלוש אפשרויות: לבטל את ההתראה (הוא מגיע לפעילויות שאינן מתועדות), להעביר ל&quot;חבר מרחוק&quot;, או ל&quot;לא פעיל&quot; (עם סיבה: מכרטיס החבר).</p>
          </div>
          {inactive.isLoading ? <Spinner /> : inactive.error ? <ErrorBlock error={inactive.error} onRetry={() => inactive.refetch()} /> : (
            <DataTable caption="חברים לא פעילים שנה" columns={[
              { key: 'n', header: 'שם', cell: (m: Member) => <span className="font-medium">{m.fullName}</span> },
              { key: 'p', header: 'טלפון', cell: (m: Member) => <Ltr>{m.phone}</Ltr> },
              { key: 'j', header: 'הצטרף', cell: (m: Member) => fmtDate(m.joinDate) },
              { key: 'o', header: 'פעולה', cell: (m: Member) => (
                <span className="flex flex-wrap gap-2">
                  <Button size="sm" disabled={!canEdit} onClick={() => confirmActive.mutate(m.id)} aria-label={`${m.fullName} פעיל, בטל את ההתראה`}>פעיל, בטל התראה</Button>
                  <Button size="sm" disabled={!canEdit} onClick={() => moveTo.mutate({ id: m.id, status: 'REMOTE' })} aria-label={`העבר את ${m.fullName} לחבר מרחוק`}>חבר מרחוק</Button>
                  <Button size="sm" disabled={!canEdit} onClick={() => moveTo.mutate({ id: m.id, status: 'INACTIVE' })} aria-label={`העבר את ${m.fullName} ללא פעיל`}>לא פעיל</Button>
                  <Button size="sm" onClick={() => nav(`/members/${m.id}`)}>פתח כרטיס</Button>
                </span>
              ) },
            ]} rows={inactive.data ?? []} rowKey={(m: Member) => m.id} empty={<EmptyState title="אין חברים כאלה" />} />
          )}
        </Card>
      )}
      <Card>
        <div className="flex flex-wrap items-end gap-3 border-b border-slate-200 p-3">
          <div className="relative min-w-64 flex-1">
            <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" aria-hidden />
            <Input
              type="search"
              aria-label="חיפוש חבר לפי שם, טלפון או תעודת זהות"
              placeholder="חיפוש לפי שם, טלפון או תעודת זהות"
              className="ps-9"
              value={q}
              onChange={(e) => { setQ(e.target.value); setPage(1); }}
            />
          </div>
          <Select aria-label="סינון לפי מגדר" className="w-36" value={gender} onChange={(e) => { setGender(e.target.value); setPage(1); }}>
            <option value="">כל המגדרים</option>
            <option value="MALE">גבר</option>
            <option value="FEMALE">אישה</option>
          </Select>
          <Select aria-label="סינון לפי סטטוס" className="w-44" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
            <option value="">סטטוס: הכל</option>
            <option value="ACTIVE">פעילים</option>
            <option value="REMOTE">חברים מרחוק</option>
            <option value="INACTIVE">לא פעילים</option>
            <option value="REMOVED">מורחקים</option>
          </Select>
          <div className="flex flex-col gap-1 text-sm text-slate-700">
            <label className="flex items-center gap-2"><input type="checkbox" checked={ni === 'true'} onChange={(e) => { setNi(e.target.checked ? 'true' : ''); setPage(1); }} /> הצג חברי ביטוח לאומי</label>
            <label className="flex items-center gap-2"><input type="checkbox" checked={club} onChange={(e) => { setClub(e.target.checked); setPage(1); }} /> הצג חברי מועדון צא ולמד</label>
          </div>
        </div>
        {isLoading ? (
          <Spinner />
        ) : error ? (
          <ErrorBlock error={error} onRetry={() => refetch()} />
        ) : (
          <>
            <DataTable
              caption="טבלת חברים"
              columns={columns}
              rows={data!.items}
              rowKey={(m) => m.id}
              onRowClick={open}
              sort={{ sort, order }}
              onSort={onSort}
              empty={
                <EmptyState
                  title={dq || gender || ni ? 'לא נמצאו חברים התואמים לחיפוש' : 'עדיין אין חברים במערכת'}
                  text={dq || gender || ni ? 'נסו לשנות את החיפוש או את הסינון.' : 'הוסיפו את החבר הראשון כדי להתחיל.'}
                />
              }
            />
            <Pagination page={data!.page} pageSize={data!.pageSize} total={data!.total} onPage={setPage} />
          </>
        )}
      </Card>
    </>
  );
}
