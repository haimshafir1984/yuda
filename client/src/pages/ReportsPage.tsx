import { useQuery } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { useState } from 'react';
import { Card, DataTable, EmptyState, ErrorBlock, Field, FutureNotice, Input, PageHeader, Select, Spinner, Tabs, TabsContent, TabsList } from '../components/ui';
import { api } from '../lib/api';

interface Row { key: string; label: string; group: 'activity' | 'service'; units: number; registered: number | null; attended: number }
interface ActivityReport { period: string; rows: Row[] }
interface MembersReport {
  period: string; currentMembers: number; activeInPeriod: number; newInPeriod: number; candidatesInProcess: number | null;
  activeByType: { key: string; label: string; members: number }[];
}

const now = new Date();
const thisMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

function Stat({ label, value }: { label: string; value: number | null }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-4">
      <p className="text-sm text-slate-600">{label}</p>
      <p className="mt-1 text-2xl font-bold text-slate-900">{value ?? '—'}</p>
    </div>
  );
}

const exportLink = 'inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50';

/** דוחות מערכת: פעילות ושירות, וחברים. מספרים בלבד, עם ייצוא ל-Excel (CSV) */
export default function ReportsPage() {
  const [mode, setMode] = useState<'month' | 'year' | 'range' | 'all'>('month');
  const [month, setMonth] = useState(thisMonth);
  const [year, setYear] = useState(String(now.getFullYear()));
  const [from, setFrom] = useState(`${now.getFullYear()}-01-01`);
  const [to, setTo] = useState(`${thisMonth}-${String(now.getDate()).padStart(2, '0')}`);
  const [tab, setTab] = useState('activity');

  const params: Record<string, string> =
    mode === 'month' ? { mode, year: month.slice(0, 4), month: String(Number(month.slice(5, 7))) }
    : mode === 'year' ? { mode, year }
    : mode === 'range' ? { mode, from, to }
    : { mode };
  const ready = mode !== 'month' || /^\d{4}-\d{2}$/.test(month);
  const activity = useQuery({ queryKey: ['report-activity', params], queryFn: () => api.get<ActivityReport>('/reports/activity', params), enabled: ready && tab === 'activity' });
  const members = useQuery({ queryKey: ['report-members', params], queryFn: () => api.get<MembersReport>('/reports/members', params), enabled: ready && tab === 'members' });
  const csv = `/api/reports/${tab}?${new URLSearchParams({ ...params, format: 'csv' })}`;

  return (
    <>
      <PageHeader title="דוחות" subtitle="מספרים בלבד, בלי פרטים אישיים. כל דוח מיוצא לקובץ שנפתח באקסל." breadcrumbs={[{ label: 'דוחות' }]}
        actions={tab !== 'scholarships' && <a href={csv} className={exportLink}><Download className="size-4" aria-hidden /> ייצוא ל-Excel (CSV)</a>} />
      <Card className="mb-4 flex flex-wrap items-end gap-3 p-3">
        <Field label="תקופה" className="w-44">
          <Select value={mode} onChange={(e) => setMode(e.target.value as typeof mode)}>
            <option value="month">חודש</option><option value="year">שנה</option><option value="range">טווח תאריכים</option><option value="all">מההתחלה</option>
          </Select>
        </Field>
        {mode === 'month' && <Field label="חודש" className="w-44"><Input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} /></Field>}
        {mode === 'year' && <Field label="שנה" className="w-32"><Input type="number" min={2000} max={2100} value={year} onChange={(e) => setYear(e.target.value)} /></Field>}
        {mode === 'range' && (
          <>
            <Field label="מתאריך" className="w-44"><Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
            <Field label="עד תאריך" className="w-44"><Input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
          </>
        )}
      </Card>
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList tabs={[{ value: 'activity', label: 'פעילות ושירות' }, { value: 'members', label: 'חברים' }, { value: 'scholarships', label: 'מלגות', future: true }]} />
        <TabsContent value="activity">
          {activity.isLoading ? <Spinner /> : activity.error || !activity.data ? <ErrorBlock error={activity.error} onRetry={() => activity.refetch()} /> : (
            <Card>
              <DataTable
                caption={`דוח פעילות ושירות, ${activity.data.period}`}
                rows={activity.data.rows}
                rowKey={(r) => r.key}
                columns={[
                  { key: 'label', header: 'סוג פעילות או שירות', cell: (r) => <span className="font-medium">{r.label}</span> },
                  { key: 'group', header: 'סוג', cell: (r) => (r.group === 'activity' ? 'פעילות' : 'שירות') },
                  { key: 'units', header: 'התקיימו או מתקיימות', cell: (r) => r.units },
                  { key: 'registered', header: 'נרשמו', cell: (r) => r.registered ?? '—' },
                  { key: 'attended', header: 'חברים שהשתתפו', cell: (r) => r.attended },
                ]}
                empty={<EmptyState title="אין נתונים בתקופה זו" />}
              />
              <p className="border-t border-slate-200 p-3 text-xs text-slate-600">
                "השתתפו": מי שסומן נוכח במפגש בתקופה. בפעילות בלי בדיקת נוכחות נספרים כל הנרשמים. בשירותים (שפ"ח, גישור, ייעוץ, תכנית אישית) נספר מי שהשירות שלו חופף את התקופה. שורות של שירותים סוציאליים מוצגות רק למי שמורשה לאזור הסוציאלי.
              </p>
            </Card>
          )}
        </TabsContent>
        <TabsContent value="members">
          {members.isLoading ? <Spinner /> : members.error || !members.data ? <ErrorBlock error={members.error} onRetry={() => members.refetch()} /> : (
            <div className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <Stat label="חברים בחצר כרגע" value={members.data.currentMembers} />
                <Stat label="חברים שהיו פעילים בתקופה" value={members.data.activeInPeriod} />
                <Stat label="חברים חדשים שהתקבלו בתקופה" value={members.data.newInPeriod} />
                <Stat label="אנשים בתהליכי קבלה כרגע" value={members.data.candidatesInProcess} />
              </div>
              <Card>
                <DataTable
                  caption="חברים פעילים לפי סוג פעילות או שירות"
                  rows={members.data.activeByType}
                  rowKey={(r) => r.key}
                  columns={[{ key: 'label', header: 'סוג פעילות או שירות', cell: (r) => r.label }, { key: 'members', header: 'חברים פעילים', cell: (r) => r.members }]}
                  empty={<EmptyState title="אין פעילות בתקופה זו" />}
                />
              </Card>
            </div>
          )}
        </TabsContent>
        <TabsContent value="scholarships">
          <FutureNotice title="דוח מלגות" text="כמה מלגות חולקו בתקופה ובחלוקה לסוגי מלגות. יתווסף עם מודול המלגות, שעוד לא נבנה." />
        </TabsContent>
      </Tabs>
    </>
  );
}
