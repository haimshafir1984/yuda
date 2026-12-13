export interface OutgoingMessage {
  channel: 'SMS' | 'EMAIL';
  to: string;
  subject: string | null;
  body: string;
}

/** ספק שליחה. בהדגמה אין שליחה אמיתית: ההודעה נשמרת בתיבת היוצאות בלבד */
export interface MessageProvider {
  name: string;
  /** מי שמעדיף SMS ויש לו מייל יקבל במייל (כשאין ספק SMS) */
  emailInsteadOfSms?: boolean;
  send(msg: OutgoingMessage): Promise<void>;
}

/** הספק החליט לא לשלוח (אין ערוץ, או נמען לא מותר). זה לא כשל, ולא מנסים שוב */
export class NotSent extends Error {}

export const demoProvider: MessageProvider = {
  name: 'demo-outbox',
  async send() {
    /* אין שליחה בפועל. כאן יתחבר ספק SMS / מייל אמיתי */
  },
};

let current: MessageProvider = demoProvider;
export const getProvider = () => current;

/** ערוץ השליחה לפי ההעדפה של הנמען */
export const channelFor = (preferred: string, email: string | null): 'SMS' | 'EMAIL' =>
  preferred === 'EMAIL' || (current.emailInsteadOfSms && !!email) ? 'EMAIL' : 'SMS';
/** להחלפת ספק (חיבור ספק אמיתי בעתיד, או בבדיקות) */
export const setProvider = (p: MessageProvider) => {
  current = p;
};
