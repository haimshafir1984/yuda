export type CycleStatus = 'UPCOMING' | 'RUNNING' | 'FINISHED';
export interface CycleBasics {
  id: number; name: string; year: number; weekday: number | null; startDate: string | null; endDate: string | null;
  status: CycleStatus; nationalInsurance: boolean; marketingUrl: string | null; bonusMinPercent: number | null; bonusAmount: number | null;
  registrationOpen: boolean; sitePublished: boolean; content: { registrationOpensAt: string | null; closedNote: string | null; applyUntil: string | null; seats: number | null; applyNote: string | null; subtitle: string | null; shortDescription: string | null; richDescription: string | null; audienceNote: string | null; uniqueTrait1: string | null; uniqueTrait2: string | null };
  studySessionsHeld: number; participantCounts: { full: number; winter: number; summer: number }; pendingCandidates: number;
}
export interface ReminderRequest { id: number; memberId: number; fullName: string; requestedAt: string }
export interface ProgramMain { coordinatorName: string | null; contentManagerName: string | null; rejectionReasons: string[]; cycles: CycleBasics[]; reminderRequests: ReminderRequest[] }
export interface Lecturer { id: number; vendorId: number; name: string; pricePerSession: number }
export interface Session {
  id: number; kind: 'STUDY' | 'BONDING'; name: string | null; date: string; startTime: string | null; endTime: string | null; topic: string | null;
  vendorId: number | null; lecturerName: string | null; price: number | null; held: boolean | null; paid: boolean; presentIds: number[];
  expensesTotal: number | null;
}
export interface CycleExpense {
  id: number; amount: number | null; dueDate: string; paidDate: string | null; statusLabel: string; description: string | null; payeeName: string;
  cycleKind: 'COHESION' | 'REFRESHMENTS' | 'MISC' | null; cycleSessionId: number | null;
}
export interface Candidate {
  id: number; memberId: number; fullName: string; phone: string; answers: string | null; status: 'NEW' | 'INTERVIEW' | 'ACCEPTED' | 'REJECTED';
  submittedAt: string; interviewDate: string | null; interviewer: string | null; interviewNote: string | null; rejectionReason: string | null; decidedByName: string | null;
}
export type MonthState = 'FINAL' | 'OPEN' | 'UNMARKED' | 'NO_RULE';
export interface Eligibility {
  months: { month: string; held: number; attended: number; amount: number | null; state: MonthState }[];
  held: number; attended: number; percent: number; taskBonuses: { name: string; amount: number }[]; specialBonus: number; total: number;
}
export type Participation = 'FULL' | 'WINTER' | 'SUMMER';
export interface Participant { id: number; memberId: number; fullName: string; phone: string; acceptedAt: string; participation: Participation; status: 'ACTIVE' | 'LEFT'; leftAt: string | null; eligibility: Eligibility; missedInRow: number }
export interface Task { id: number; name: string; description: string | null; isGroup: boolean; bonusAmount: number | null; definedDate: string | null; submittedIds: number[] }
export interface CycleDetail extends CycleBasics {
  lecturers: Lecturer[]; sessions: Session[]; candidates: Candidate[]; participants: Participant[]; tasks: Task[]; costs: { sessions: number; scholarships: number; cohesion: number; refreshments: number; misc: number; total: number };
  expenses: CycleExpense[];
}

export const cycleStatusLabel: Record<CycleStatus, { text: string; tone: 'blue' | 'green' | 'gray' }> = {
  UPCOMING: { text: 'טרם התחיל / בשלבי רישום', tone: 'blue' }, RUNNING: { text: 'מתקיים כעת', tone: 'green' }, FINISHED: { text: 'הסתיים', tone: 'gray' },
};
export const participationLabel: Record<Participation, string> = { FULL: 'שנה מלאה (אוקטובר עד ספטמבר)', WINTER: 'חצי שנה חורף (אוקטובר עד מרץ)', SUMMER: 'חצי שנה קיץ (אפריל עד ספטמבר)' };
export const participationShort: Record<Participation, string> = { FULL: 'שנה מלאה', WINTER: 'חצי חורף', SUMMER: 'חצי קיץ' };
export const candidateStatusLabel: Record<Candidate['status'], { text: string; tone: 'amber' | 'blue' | 'green' | 'red' }> = {
  NEW: { text: 'טרם טופל', tone: 'amber' }, INTERVIEW: { text: 'הוזמן לראיון', tone: 'blue' }, ACCEPTED: { text: 'התקבל', tone: 'green' }, REJECTED: { text: 'נדחה', tone: 'red' },
};
export const monthStateLabel: Record<MonthState, string> = { FINAL: '', OPEN: 'החודש עוד לא הסתיים', UNMARKED: 'חסרה נוכחות במפגש', NO_RULE: 'אין שורה מתאימה בטבלת החישוב' };
export const sessionKindLabel = { STUDY: 'מפגש לימוד', BONDING: 'יום גיבוש' };
export const weekdayLabel = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
export const fmtMonth = (m: string) => `${m.slice(5, 7)}/${m.slice(0, 4)}`;
