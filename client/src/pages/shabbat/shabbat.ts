/** טיפוסים ותוויות משותפות לסעודות שבת */
export type InvitationState = 'INVITED' | 'CONFIRMED' | 'DECLINED' | 'EXPIRED';

export interface MealSummary {
  id: number; date: string; status: 'PLANNED' | 'HELD' | 'CANCELLED';
  invited: number; confirmed: number; declined: number; ignored: number; pending: number; attended: number;
}
export interface InvitationRow {
  id: number; memberId: number; memberName: string; status: InvitationState;
  invitedAt: string; expiresAt: string; respondedAt: string | null; attended: boolean | null;
}
export interface MealDetail {
  id: number; date: string; status: 'PLANNED' | 'HELD' | 'CANCELLED'; invitationText: string | null; responseDays: number;
  expensesAmount: number | null; expensesNote: string | null; notes: string | null;
  counts: { invited: number; confirmed: number; declined: number; ignored: number; pending: number; attended: number };
  invitations: InvitationRow[]; finalList: InvitationRow[];
}
export interface Candidate {
  memberId: number; name: string; phone: string; invitedCount: number; attendedCount: number;
  lastInvitedAt: string | null; daysSinceLastInvite: number | null; index: number;
}
export interface MemberShabbat {
  invitedCount: number; attendedCount: number; lastInvitedAt: string | null; daysSinceLastInvite: number | null; index: number;
  upcoming: MemberMealRow[]; history: MemberMealRow[];
}
export interface MemberMealRow { mealId: number; date: string; mealStatus: string; status: InvitationState; attended: boolean | null }

export const mealStatusLabel: Record<string, { text: string; tone: 'blue' | 'green' | 'gray' | 'red' }> = {
  PLANNED: { text: 'מתוכננת', tone: 'blue' },
  HELD: { text: 'התקיימה', tone: 'green' },
  CANCELLED: { text: 'בוטלה', tone: 'red' },
};
export const invitationLabel: Record<InvitationState, { text: string; tone: 'amber' | 'green' | 'gray' | 'red' }> = {
  INVITED: { text: 'ממתין לתשובה', tone: 'amber' },
  CONFIRMED: { text: 'אישר הגעה', tone: 'green' },
  DECLINED: { text: 'לא יגיע', tone: 'gray' },
  EXPIRED: { text: 'לא ענה (פג התוקף)', tone: 'red' },
};
