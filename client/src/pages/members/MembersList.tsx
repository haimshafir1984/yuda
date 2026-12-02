import { useAuth, useCan } from '../../lib/auth';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { FileUp, Plus, Search } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Badge, Button, Card, Column, DataTable, EmptyState, ErrorBlock, Input, Ltr, PageHeader, Pagination, Select, Spinner } from '../../components/ui';
import { api } from '../../lib/api';
import { fmtDate, genderLabel, memberStatusLabel, memberStatusTone } from '../../lib/format';
import { useDebounced } from '../../lib/hooks';
import type { Member, MemberRow, Paged } from '../../lib/types';

const PAGE_SIZE = 15;

export default function MembersList() {
  const nav = useNavigate();
  const canEdit = useCan('members');
  const canImport = useCan('members', 3);
  const nameAndPhoneOnly = useAuth().me?.user?.role === 'PROGRAM_COORDINATOR';
  const [q, setQ] = useState('');
  const [gender, setGender] = useState('');
  const [ni, setNi] = useState('');
  const [status, setStatus] = useState('');
  const [report, setReport] = useState(false);
  const inactive = useQuery({ queryKey: ['members-inactive-report'], queryFn: () => api.get<Member[]>('/members/reports/inactive'), enabled: report });
  const [sort, setSort] = useState('name');
  const [order, setOrder] = useState<'asc' | 'desc'>('asc');
  const [page, setPage] = useState(1);
  const dq = useDebounced(q);

  const params = { q: dq, gender, nationalInsurance: ni, status, sort, order, page, pageSize: PAGE_SIZE };
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['members', params],
    queryFn: () => api.get<Paged<MemberRow>>('/members', params),
    placeholderData: keepPreviousData,
  });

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
    { key: 'ni', header: 'ביטוח לאומי', sortKey: 'nationalInsurance', cell: (m) => (m.nationalInsurance ? <Badge tone="teal">כן</Badge> : <Badge>לא</Badge>) },
    { key: 'count', header: 'סדנאות שנרשם אליהן', sortKey: 'workshopCount', cell: (m) => m.workshopCount },
    {
      key: 'open',
      header: 'פעולה',
      cell: (m) => (
        <Button size="sm" onClick={(e) => { e.stopPropagation(); open(m); }} aria-label={`פתיחת כרטיס החבר ${m.fullName}`}>
          פתח כרטיס
        </Button>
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
        breadcrumbs={[{ label: 'חברים' }]}
        actions={
          <>
            {canImport && <Button onClick={() => nav('/members/import')}><FileUp className="size-4" aria-hidden /> ייבוא מקובץ</Button>}
            <Button variant="primary" disabled={!canEdit} title={canEdit ? undefined : 'אין לך הרשאת עריכה'} onClick={() => nav('/members/new')}>
              <Plus className="size-4" aria-hidden /> הוסף חבר חדש
            </Button>
          </>
        }
      />
      {report && (
        <Card className="mb-4">
          <div className="border-b border-slate-200 p-3">
            <h2 className="font-semibold text-slate-900">חברים פעילים שלא השתתפו בפעילות מתועדת במשך שנה</h2>
            <p className="mt-1 text-xs text-slate-500">הדוח מתריע בלבד. מומלץ לבדוק אם החבר משתתף בפעילויות שאינן מתועדות, ואם לא, להעביר אותו ל&quot;לא פעיל&quot; מכרטיס החבר (טאב סטטוס והרחקות).</p>
          </div>
          {inactive.isLoading ? <Spinner /> : inactive.error ? <ErrorBlock error={inactive.error} onRetry={() => inactive.refetch()} /> : (
            <DataTable caption="חברים לא פעילים שנה" columns={[
              { key: 'n', header: 'שם', cell: (m: Member) => <span className="font-medium">{m.fullName}</span> },
              { key: 'p', header: 'טלפון', cell: (m: Member) => <Ltr>{m.phone}</Ltr> },
              { key: 'j', header: 'הצטרף', cell: (m: Member) => fmtDate(m.joinDate) },
              { key: 'o', header: 'פעולה', cell: (m: Member) => <Button size="sm" onClick={() => nav(`/members/${m.id}`)}>פתח כרטיס</Button> },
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
            <option value="INACTIVE">לא פעילים</option>
            <option value="REMOVED">מורחקים</option>
          </Select>
          <Button onClick={() => setReport((r) => !r)}>{report ? 'הסתר דוח חברים לא פעילים' : 'דוח: חברים לא פעילים שנה'}</Button>
          <Select aria-label="סינון לפי ביטוח לאומי" className="w-48" value={ni} onChange={(e) => { setNi(e.target.value); setPage(1); }}>
            <option value="">ביטוח לאומי: הכל</option>
            <option value="true">שייכים לתכנית</option>
            <option value="false">לא שייכים</option>
          </Select>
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
