import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ReactNode, useEffect } from 'react';
import { Navigate, Outlet, Route, Routes } from 'react-router-dom';
import Layout from './components/Layout';
import { RolePickerPage } from './components/RolePicker';
import { Card, EmptyState, Spinner } from './components/ui';
import { api } from './lib/api';
import { Area, useAuth } from './lib/auth';
import { ComplaintCard, ComplaintsList } from './pages/complaints/ComplaintsPages';
import { MediationCard, MediationList } from './pages/mediation/MediationPages';
import ExternalMeetingsPage from './pages/family/ExternalMeetingsPage';
import CandidateCard from './pages/intake/CandidateCard';
import IntakePage from './pages/intake/IntakePage';
import { InvitationPage, JoinPage, QuestionnairePage } from './pages/intake/PublicIntake';
import SessionPage from './pages/intake/SessionPage';
import FamilyPage from './pages/family/FamilyPage';
import { FamilyFinancePage } from './pages/family/FamilyExtras';
import FamilyPeoplePage from './pages/family/FamilyPeople';
import FinancePage from './pages/finance/FinancePage';
import IncomePage from './pages/finance/IncomePage';
import OrdersPage from './pages/finance/OrdersPage';
import BureaucracyPage from './pages/partners/BureaucracyPage';
import ContactMessagesPage from './pages/ContactMessagesPage';
import HomePage from './pages/HomePage';
import ReportsPage from './pages/ReportsPage';
import { SeriesProgramPage, SeriesProgramsPage } from './pages/programs/SeriesPrograms';
import MutualPage, { MutualCyclePage } from './pages/mutual/MutualPages';
import CyclePage from './pages/scholarships/CyclePage';
import ScholarshipsPage, { ScholarshipReportPage } from './pages/scholarships/ScholarshipsPage';
import ShabbatMealPage from './pages/shabbat/ShabbatMealPage';
import ShabbatMealsPage from './pages/shabbat/ShabbatMealsPage';
import ImportMembersPage from './pages/members/ImportMembersPage';
import FormCard from './pages/forms/FormCard';
import FormsPage from './pages/forms/FormsPage';
import PublicForm from './pages/forms/PublicForm';
import PartnershipsPage from './pages/partners/PartnershipsPage';
import SocialEventsPage from './pages/partners/SocialEventsPage';
import LoginPage from './pages/LoginPage';
import { AccountPage, ActivatePage, RealLogin } from './pages/account/RealAuthPages';
import MemberCard from './pages/members/MemberCard';
import MemberCreate from './pages/members/MemberCreate';
import MembersList from './pages/members/MembersList';
import MyEvents from './pages/MyEvents';
import PublicRegister from './pages/PublicRegister';
import PublicAttendance from './pages/PublicAttendance';
import PublicStudyAttendance from './pages/PublicStudyAttendance';
import { ComingSoonPage, PublicVotePage, RsvpPage, ShabbatRsvpPage } from './pages/PublicExtras';
import SoonPage from './pages/workshops/SoonPage';
import StudyPage, { SeriesCardPage } from './pages/study/StudyPage';
import StaffPage from './pages/staff/StaffPage';
import VotePage from './pages/workshops/VotePage';
import WorkshopSettingsPage from './pages/workshops/WorkshopSettingsPage';
import RequestCard from './pages/requests/RequestCard';
import RequestCreate from './pages/requests/RequestCreate';
import RequestQuestionsPage from './pages/requests/RequestQuestionsPage';
import RequestsList from './pages/requests/RequestsList';
import SettingsPage from './pages/SettingsPage';
import { ArchiveCard, ArchiveList } from './pages/care/ArchivePages';
import CarePage from './pages/care/CarePage';
import ConsultationCard from './pages/care/ConsultationCard';
import PlanCard from './pages/care/PlanCard';
import TreatmentCard from './pages/treatments/TreatmentCard';
import TherapistReportsPage from './pages/treatments/TherapistReportsPage';
import { IntakeCard, IntakeList } from './pages/treatments/TreatmentIntakes';
import PublicTherapistReport from './pages/PublicTherapistReport';
import PublicCopayPay from './pages/PublicCopayPay';
import PublicTreatmentFeedback from './pages/PublicTreatmentFeedback';
import { FeedbackQuestionsPage, SnapshotPage } from './pages/treatments/TreatmentAutomationUi';
import TreatmentCreate from './pages/treatments/TreatmentCreate';
import TreatmentDocumentPage from './pages/treatments/TreatmentDocumentPage';
import TreatmentsList from './pages/treatments/TreatmentsList';
import VendorCard from './pages/vendors/VendorCard';
import VendorsList from './pages/vendors/VendorsList';
import WorkshopCard from './pages/workshops/WorkshopCard';
import WorkshopCreate from './pages/workshops/WorkshopCreate';
import WorkshopsList from './pages/workshops/WorkshopsList';

/** בלי משתמש מחובר מוצג מסך הכניסה להדגמה */
// ברירת המחדל בהדגמה: כניסה אוטומטית כמשתמש "הדגמה: רואה הכל" (לא תפקיד מהאפיון). אחרי "החלפת משתמש" מוצג מסך הבחירה
const PICK_FLAG = 'crm-pick-user';
const flagged = () => { try { return sessionStorage.getItem(PICK_FLAG) === '1'; } catch { return false; } };
function AuthGate() {
  const { me, loading } = useAuth();
  const qc = useQueryClient();
  const real = !!me && me.authMode !== 'demo';
  // כניסה אוטומטית רק כשהשרת אומר במפורש שזו הדגמה
  const needsAuto = !loading && me?.authMode === 'demo' && !me.user && !flagged();
  const auto = useMutation({
    mutationFn: async () => {
      const users = await api.get<{ id: number; role: string }[]>('/auth/demo-users');
      const gm = users.find((u) => u.role === 'DEMO_ADMIN') ?? users[0];
      if (gm) await api.post('/auth/login', { userId: gm.id });
    },
    onSettled: () => void qc.invalidateQueries({ queryKey: ['auth', 'me'] }),
  });
  useEffect(() => { if (needsAuto && auto.isIdle) auto.mutate(); }, [needsAuto, auto]);
  if (loading || (needsAuto && !auto.isError)) return <Spinner />;
  if (!me?.user) return real ? <RealLogin /> : <LoginPage />;
  if (me.roleRequired) return <RolePickerPage user={me.user} />;
  return <Outlet />;
}

function NoAccess() {
  return (
    <Card className="p-10">
      <EmptyState title="אין לך הרשאה לאזור זה" text="התפקיד שלך אינו כולל גישה לאזור הזה. ניתן להחליף משתמש מהתפריט העליון." />
    </Card>
  );
}

const Guard = ({ area, children }: { area: Area; children: ReactNode }) => {
  const { can } = useAuth();
  return can(area) ? <>{children}</> : <NoAccess />;
};

/** דף הבית: המסך הראשי עם מה שממתין למשתמש. תפקיד בלי אף אזור מקבל הודעת "אין גישה" */
function Home() {
  const { can } = useAuth();
  const hasArea = (['members', 'workshops', 'requests', 'treatments', 'socialWork', 'intake', 'family', 'vendors', 'finance', 'orders', 'forms', 'reports', 'settings'] as Area[]).some((a) => can(a));
  return hasArea ? <HomePage /> : <NoAccess />;
}

const g = (area: Area, el: ReactNode) => <Guard area={area}>{el}</Guard>;

export default function App() {
  return (
    <Routes>
      {/* דפים ציבוריים, בלי כניסת צוות: הרישום המדומה ודף האירועים של החבר */}
      <Route path="/activate/:token" element={<ActivatePage />} />
      <Route path="/register/:id" element={<PublicRegister />} />
      <Route path="/my-events" element={<MyEvents />} />
      <Route path="/join" element={<JoinPage />} />
      <Route path="/form/:token" element={<PublicForm />} />
      <Route path="/rsvp/:token" element={<RsvpPage />} />
      <Route path="/attendance/:token" element={<PublicAttendance />} />
      <Route path="/study-attendance/:token" element={<PublicStudyAttendance />} />
      <Route path="/shabbat/:token" element={<ShabbatRsvpPage />} />
      <Route path="/therapist-report/:token" element={<PublicTherapistReport />} />
      <Route path="/treatment-feedback/:token" element={<PublicTreatmentFeedback />} />
      <Route path="/pay/copay/:token" element={<PublicCopayPay />} />
      <Route path="/coming-soon" element={<ComingSoonPage />} />
      <Route path="/vote" element={<PublicVotePage />} />
      <Route path="/invite/:token" element={<InvitationPage />} />
      <Route path="/meeting/:token" element={<InvitationPage />} />
      <Route path="/questionnaire/:token" element={<QuestionnairePage />} />
      <Route element={<AuthGate />}>
        {/* מסמכים להדפסה: בלי תפריט וכותרת */}
        <Route path="/treatments/:id/contract" element={g('treatments', <TreatmentDocumentPage kind="treatment" />)} />
        <Route path="/treatments/:id/extensions/:extensionId/contract" element={g('treatments', <TreatmentDocumentPage kind="extension" />)} />
        <Route path="/treatments/intakes/:id/waiver" element={g('treatments', <TreatmentDocumentPage kind="waiver" />)} />
        <Route element={<Layout />}>
          <Route path="/" element={<Home />} />
          <Route path="/members" element={g('members', <MembersList />)} />
          <Route path="/members/import" element={g('members', <ImportMembersPage />)} />
          <Route path="/members/new" element={g('members', <MemberCreate />)} />
          <Route path="/members/:id" element={g('members', <MemberCard />)} />
          <Route path="/workshops" element={g('workshops', <WorkshopsList fixedKind="WORKSHOP" />)} />
          <Route path="/events" element={g('workshops', <WorkshopsList fixedKind="EVENT" />)} />
          <Route path="/workshops/new" element={g('workshops', <WorkshopCreate />)} />
          <Route path="/workshops/soon" element={g('workshops', <SoonPage />)} />
          <Route path="/workshops/vote" element={g('workshops', <VotePage />)} />
          <Route path="/workshops/settings" element={g('workshops', <WorkshopSettingsPage />)} />
          <Route path="/workshops/:id" element={g('workshops', <WorkshopCard />)} />
          <Route path="/treatments" element={g('treatments', <TreatmentsList />)} />
          <Route path="/treatments/new" element={g('treatments', <TreatmentCreate />)} />
          <Route path="/treatments/intakes" element={g('treatments', <IntakeList />)} />
          <Route path="/treatments/intakes/:id" element={g('treatments', <IntakeCard />)} />
          <Route path="/treatments/reports" element={g('treatments', <TherapistReportsPage />)} />
          <Route path="/treatments/feedback-questions" element={g('treatments', <FeedbackQuestionsPage />)} />
          <Route path="/treatments/snapshot" element={g('treatments', <SnapshotPage />)} />
          <Route path="/treatments/:id" element={g('treatments', <TreatmentCard />)} />
          <Route path="/requests" element={g('requests', <RequestsList />)} />
          <Route path="/requests/questions" element={g('requests', <RequestQuestionsPage />)} />
          <Route path="/requests/new" element={g('requests', <RequestCreate />)} />
          <Route path="/requests/:id" element={g('requests', <RequestCard />)} />
          <Route path="/plans" element={g('socialWork', <CarePage />)} />
          <Route path="/consultations" element={g('socialWork', <CarePage mode="consultations" />)} />
          <Route path="/plans/:id" element={g('socialWork', <PlanCard />)} />
          <Route path="/consultations/:id" element={g('socialWork', <ConsultationCard />)} />
          <Route path="/social-work" element={g('socialWork', <ArchiveList />)} />
          <Route path="/social-work/:id" element={g('socialWork', <ArchiveCard />)} />
          <Route path="/complaints" element={g('socialWork', <ComplaintsList />)} />
          <Route path="/complaints/:id" element={g('socialWork', <ComplaintCard />)} />
          <Route path="/mediations" element={g('family', <MediationList />)} />
          <Route path="/mediations/:id" element={g('family', <MediationCard />)} />
          <Route path="/family/external-meetings" element={g('family', <ExternalMeetingsPage />)} />
          <Route path="/intake" element={g('intake', <IntakePage />)} />
          <Route path="/intake/candidates/:id" element={g('intake', <CandidateCard />)} />
          <Route path="/intake/sessions/:id" element={g('intake', <SessionPage />)} />
          <Route path="/family" element={g('family', <FamilyPage />)} />
          <Route path="/family/people" element={g('family', <FamilyPeoplePage />)} />
          <Route path="/family/plans" element={<Navigate to="/family/people?tab=plans" replace />} />
          {/* פתוח למי שרואה את האזור או את הכספים: ההרשאה נבדקת בשרת */}
          <Route path="/family/finance" element={<FamilyFinancePage />} />
          <Route path="/bureaucracy" element={g('socialWork', <BureaucracyPage />)} />
          <Route path="/reports" element={g('reports', <ReportsPage />)} />
          <Route path="/staff" element={g('settings', <StaffPage />)} />
          <Route path="/study" element={g('workshops', <StudyPage />)} />
          <Route path="/study/series/:id" element={g('workshops', <SeriesCardPage />)} />
          <Route path="/mutual" element={g('workshops', <MutualPage />)} />
          <Route path="/mutual/:id" element={g('workshops', <MutualCyclePage />)} />
          <Route path="/scholarships" element={g('workshops', <ScholarshipsPage />)} />
          <Route path="/scholarships/report" element={g('workshops', <ScholarshipReportPage />)} />
          <Route path="/scholarships/:id" element={g('workshops', <CyclePage />)} />
          <Route path="/series-programs" element={g('workshops', <SeriesProgramsPage />)} />
          <Route path="/series-programs/:id" element={g('workshops', <SeriesProgramPage />)} />
          <Route path="/shabbat-meals" element={g('workshops', <ShabbatMealsPage />)} />
          <Route path="/shabbat-meals/:id" element={g('workshops', <ShabbatMealPage />)} />
          <Route path="/contact-messages" element={g('settings', <ContactMessagesPage />)} />
          <Route path="/forms" element={g('forms', <FormsPage />)} />
          <Route path="/forms/:id" element={g('forms', <FormCard />)} />
          <Route path="/finance" element={g('finance', <FinancePage />)} />
          <Route path="/income" element={g('finance', <IncomePage />)} />
          <Route path="/expense-orders" element={g('orders', <OrdersPage />)} />
          <Route path="/vendors" element={g('vendors', <VendorsList />)} />
          <Route path="/vendors/:id" element={g('vendors', <VendorCard />)} />
          <Route path="/partnerships" element={g('socialWork', <PartnershipsPage />)} />
          <Route path="/social-events" element={g('socialWork', <SocialEventsPage />)} />
          <Route path="/account" element={<AccountPage />} />
          <Route path="/settings" element={g('settings', <SettingsPage />)} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Route>
    </Routes>
  );
}
