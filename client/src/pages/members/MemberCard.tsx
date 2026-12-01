import ReadOnlyBanner from '../../components/ReadOnlyBanner';
import { useAuth, useCan, useEditState } from '../../lib/auth';
import SendMessageDialog from '../../components/SendMessageDialog';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, MessageSquare, Pencil } from 'lucide-react';
import { useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { useAction } from '../../components/toast';
import MemberFamilyTab from '../family/MemberFamilyTab';
import { Badge, Button, Card, ErrorBlock, Ltr, PageHeader, Spinner, Tabs, TabsContent, TabsList } from '../../components/ui';
import { api } from '../../lib/api';
import { channelLabel, fmtDate, fmtTenure, genderLabel, isRemoved, maritalLabel, memberStatusLabel, memberStatusTone } from '../../lib/format';
import type { Member } from '../../lib/types';
import MemberForm, { fromMember } from './MemberForm';
import { ComplaintsTab, StaffNotes, StatusTab } from './MemberStatusTabs';
import IntakeInfoTab from './IntakeInfoTab';
import { ActivityTab, ExceptionsTab, LedgerTab, PreferencesTab, RestrictionsTab, SocialServicesTab } from './MemberTabs';

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs font-medium text-slate-500">{label}</dt>
      <dd className="mt-0.5 text-sm text-slate-900">{children || '—'}</dd>
    </div>
  );
}

function PersonalTab({ member, editing, setEditing }: { member: Member; editing: boolean; setEditing: (e: boolean) => void }) {
  const save = useAction((payload: unknown) => api.put<Member>(`/members/${member.id}`, payload), {
    success: 'פרטי החבר נשמרו',
    silentCodes: ['DUPLICATE_PHONE', 'DUPLICATE_NATIONAL_ID', 'VALIDATION'],
    onSuccess: () => setEditing(false),
  });

  if (editing)
    return (
      <Card className="p-5">
        <MemberForm initial={fromMember(member)} submitLabel="שמירת שינויים" saving={save.isPending} onSubmit={(p) => save.mutateAsync(p)} onCancel={() => setEditing(false)} />
      </Card>
    );
  return (
    <div className="space-y-4">
    <Card className="p-5">
      <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
        <Detail label="שם פרטי">{member.firstName}</Detail>
        <Detail label="שם משפחה">{member.lastName}</Detail>
        <Detail label="מגדר">{member.gender ? genderLabel[member.gender] : ''}</Detail>
        <Detail label="טלפון">{<Ltr>{member.phone}</Ltr>}</Detail>
        <Detail label="מייל">{member.email ? <Ltr>{member.email}</Ltr> : ''}</Detail>
        <Detail label="תעודת זהות">{member.nationalId ? <Ltr>{member.nationalId}</Ltr> : ''}</Detail>
        <Detail label="שנת לידה">{member.birthYear ? String(member.birthYear) : ''}</Detail>
        <Detail label="מצב משפחתי">{member.maritalStatus ? maritalLabel[member.maritalStatus] : ''}</Detail>
        <Detail label="מספר ילדים">{member.childrenCount == null ? '' : String(member.childrenCount)}</Detail>
        <Detail label="שייך לתכנית ביטוח לאומי">{member.nationalInsurance ? 'כן' : 'לא'}</Detail>
        <Detail label="ערוץ תקשורת מועדף">{channelLabel[member.preferredChannel]}</Detail>
        <Detail label="תאריך הצטרפות">{fmtDate(member.joinDate)}</Detail>
        <Detail label="סטטוס"><Badge tone={memberStatusTone(member.status)}>{memberStatusLabel[member.status] ?? member.status}</Badge></Detail>
      </dl>
      <Button className="mt-5" onClick={() => setEditing(true)}>
        <Pencil className="size-4" aria-hidden /> עריכת פרטים
      </Button>
    </Card>
    <StaffNotes memberId={member.id} />
    </div>
  );
}

export default function MemberCard() {
  const id = Number(useParams().id);
  const nav = useNavigate();
  const [editing, setEditing] = useState(false);
  const [tab, setTab] = useState('personal');
  const { data: m, isLoading, error, refetch } = useQuery({ queryKey: ['member', id], queryFn: () => api.get<Member>(`/members/${id}`) });
  const { readOnly } = useEditState();
  const canSocial = useCan('socialWork', 1);
  const canFamily = useCan('family', 1);
  const nameAndPhoneOnly = useAuth().me?.user?.role === 'PROGRAM_COORDINATOR';
  const [sending, setSending] = useState(false);

  if (isLoading) return <Spinner />;
  if (error || !m) return <ErrorBlock error={error ?? new Error('החבר לא נמצא')} onRetry={() => refetch()} />;
  if (nameAndPhoneOnly) return <Navigate to="/members" replace />;

  const tabs = [
    { value: 'personal', label: 'פרטים אישיים' },
    { value: 'intake', label: 'פרטי קבלה' },
    { value: 'activity', label: 'פעילות קבוצתית' },
    ...(m.nationalInsurance ? [{ value: 'ni', label: 'ביטוח לאומי' }] : []),
    { value: 'social', label: 'שירותים סוציאליים' },
    ...(canFamily ? [{ value: 'family', label: 'קשר משפחתי' }] : []),
    { value: 'ledger', label: 'כרטסת' },
    { value: 'prefs', label: 'העדפות' },
    { value: 'status', label: 'סטטוס והרחקות' },
    ...(canSocial ? [{ value: 'complaints', label: 'דיווחים ותלונות' }] : []),
    { value: 'restrictions', label: 'הגבלות' },
    { value: 'exceptions', label: 'חריגות' },
  ];
  const activeTab = tabs.some((t) => t.value === tab) ? tab : 'personal';

  return (
    <>
      <PageHeader
        breadcrumbs={[{ label: 'חברים', to: '/members' }, { label: m.fullName }]}
        title={m.fullName}
        subtitle={
          <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span>מספר חבר: {m.id}</span>
            <span>טלפון: <Ltr>{m.phone}</Ltr></span>
            <span>גיל: {m.age ?? 'לא ידוע'}</span>
            <span>ותק: {fmtTenure(m.tenure)}</span>
            {m.nationalInsurance && <Badge tone="teal">ביטוח לאומי</Badge>}
            <Badge tone={memberStatusTone(m.status)}>{memberStatusLabel[m.status] ?? m.status}</Badge>
          </span>
        }
        actions={
          <>
            <Button
              disabled={readOnly}
              onClick={() => {
                setTab('personal');
                setEditing(true);
              }}
            >
              <Pencil className="size-4" aria-hidden /> עריכה
            </Button>
            <Button disabled={readOnly} onClick={() => setSending(true)}>
              <MessageSquare className="size-4" aria-hidden /> שליחת הודעה
            </Button>
            <Button onClick={() => nav('/members')}>
              <ArrowRight className="size-4" aria-hidden /> חזרה לרשימת החברים
            </Button>
          </>
        }
      />
      <ReadOnlyBanner />
      <Tabs value={activeTab} onValueChange={setTab}>
        <TabsList tabs={tabs} />
        <TabsContent value="personal">
          <PersonalTab member={m} editing={editing} setEditing={setEditing} />
        </TabsContent>
        <TabsContent value="intake">
          <IntakeInfoTab memberId={m.id} joinDate={m.joinDate} />
        </TabsContent>
        <TabsContent value="activity">
          <ActivityTab memberId={m.id} />
        </TabsContent>
        <TabsContent value="ni">
          <Card className="space-y-2 p-5">
            <dl><Detail label="תאריך הצטרפות לתכנית">{m.nationalInsuranceSince ? fmtDate(m.nationalInsuranceSince) : 'לא נמצאה תכנית פעילה שממנה אפשר לגזור תאריך'}</Detail></dl>
            <p className="text-xs text-slate-500">נגזר ממועד התנעת התכנית האישית. פרטים נוספים של הלשונית עוד לא הוגדרו באפיון.</p>
          </Card>
        </TabsContent>
        <TabsContent value="social">
          <SocialServicesTab member={m} />
        </TabsContent>
        <TabsContent value="family">
          <MemberFamilyTab memberId={m.id} />
        </TabsContent>
        <TabsContent value="ledger">
          <LedgerTab memberId={m.id} />
        </TabsContent>
        <TabsContent value="prefs">
          <PreferencesTab member={m} />
        </TabsContent>
        <TabsContent value="status">
          <StatusTab member={m} />
        </TabsContent>
        <TabsContent value="complaints">
          <ComplaintsTab member={m} />
        </TabsContent>
        <TabsContent value="restrictions">
          <RestrictionsTab memberId={m.id} />
        </TabsContent>
        <TabsContent value="exceptions">
          <ExceptionsTab memberId={m.id} />
        </TabsContent>
      </Tabs>
      <SendMessageDialog open={sending} onClose={() => setSending(false)} memberIds={[m.id]} recipientLabel={m.fullName} related={{ type: 'MEMBER', id: m.id }} />
      {isRemoved(m.status) && <span className="sr-only">חבר מורחק</span>}
    </>
  );
}
