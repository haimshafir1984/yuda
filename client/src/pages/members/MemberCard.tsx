import ReadOnlyBanner from '../../components/ReadOnlyBanner';
import { useAuth, useCan, useEditState } from '../../lib/auth';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Pencil } from 'lucide-react';
import { useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { useAction } from '../../components/toast';
import MemberFamilyTab from '../family/MemberFamilyTab';
import { Badge, Button, Card, ErrorBlock, Ltr, NiYes, PageHeader, Spinner, Tabs, TabsContent, TabsList } from '../../components/ui';
import { api } from '../../lib/api';
import { fmtDate, fmtTenure, genderLabel, isRemoved, maritalLabel, memberStatusLabel, memberStatusTone } from '../../lib/format';
import type { Member } from '../../lib/types';
import MemberForm, { fromMember } from './MemberForm';
import { useProbations } from './ProbationCard';
import { ComplaintsTab, StaffNotes, StatusTab } from './MemberStatusTabs';
import IntakeInfoTab from './IntakeInfoTab';
import { ActivityTab, ExceptionsTab, LedgerTab, PreferencesTab, RestrictionsTab, SocialServicesTab, StudyTab, useMemberStudy } from './MemberTabs';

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
        <Detail label="שייך לתכנית ביטוח לאומי">{member.nationalInsurance ? <NiYes /> : 'לא'}</Detail>
        <Detail label="תאריך הצטרפות">{fmtDate(member.joinDate)}</Detail>
        <Detail label="סטטוס"><Badge tone={memberStatusTone(member.status)}>{memberStatusLabel[member.status] ?? member.status}</Badge></Detail>
      </dl>
      <Button className="mt-5" onClick={() => setEditing(true)}>
        <Pencil className="size-4" aria-hidden /> עריכת פרטים
      </Button>
    </Card>
    <PreferencesTab member={member} />
    <StaffNotes memberId={member.id} />
    </div>
  );
}

function ProbationBadge({ memberId }: { memberId: number }) {
  return useProbations(memberId).data?.items.some((p) => p.active) ? <Badge tone="amber">בתקופת ניסיון</Badge> : null;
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
  const canStudy = useCan('workshops', 1);
  const studyData = useMemberStudy(id, canStudy);
  const nameAndPhoneOnly = useAuth().me?.user?.role === 'PROGRAM_COORDINATOR';

  if (isLoading) return <Spinner />;
  if (error || !m) return <ErrorBlock error={error ?? new Error('החבר לא נמצא')} onRetry={() => refetch()} />;
  if (nameAndPhoneOnly) return <Navigate to="/members" replace />;

  const tabs = [
    { value: 'personal', label: 'פרטים אישיים' },
    { value: 'intake', label: 'פרטי קבלה' },
    { value: 'activity', label: 'פעילות קבוצתית' },
    ...(m.nationalInsurance ? [{ value: 'ni', label: 'ביטוח לאומי' }] : []),
    { value: 'social', label: 'שירותים סוציאליים' },
    ...(studyData.data?.isMember ? [{ value: 'study', label: 'צא ולמד' }] : []),
    ...(canFamily ? [{ value: 'family', label: 'קשר משפחתי' }] : []),
    { value: 'ledger', label: 'כרטסת' },
    { value: 'conduct', label: 'תקינות והתנהלות' },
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
            {m.nationalInsurance && <NiYes>ביטוח לאומי</NiYes>}
            <Badge tone={memberStatusTone(m.status)}>{memberStatusLabel[m.status] ?? m.status}</Badge>
            <ProbationBadge memberId={m.id} />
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
        <TabsContent value="study"><Card><StudyTab memberId={m.id} /></Card></TabsContent>
        <TabsContent value="family">
          <MemberFamilyTab memberId={m.id} />
        </TabsContent>
        <TabsContent value="ledger">
          <LedgerTab memberId={m.id} />
        </TabsContent>
        <TabsContent value="conduct">
          <div className="space-y-6">
            <section aria-labelledby="conduct-status"><h2 id="conduct-status" className="mb-2 text-lg font-semibold text-slate-900">סטטוס והרחקות</h2><StatusTab member={m} /></section>
            <section aria-labelledby="conduct-restrictions"><h2 id="conduct-restrictions" className="mb-2 text-lg font-semibold text-slate-900">הגבלות</h2><RestrictionsTab memberId={m.id} /></section>
            <section aria-labelledby="conduct-exceptions"><h2 id="conduct-exceptions" className="mb-2 text-lg font-semibold text-slate-900">חריגות</h2><ExceptionsTab memberId={m.id} /></section>
            {canSocial && <section aria-labelledby="conduct-complaints"><h2 id="conduct-complaints" className="mb-2 text-lg font-semibold text-slate-900">דיווחים ותלונות</h2><ComplaintsTab member={m} /></section>}
          </div>
        </TabsContent>
      </Tabs>
      {isRemoved(m.status) && <span className="sr-only">חבר מורחק</span>}
    </>
  );
}
