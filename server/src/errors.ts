export class AppError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }
}

/** מילים בלשון נקבה שמופיעות בראש שם של רשומה, לצורך "לא נמצאה" */
const FEMININE = new Set(['הסדנה', 'ההזמנה', 'הסעודה', 'ההרשמה', 'הפעילות', 'התכנית', 'הפנייה', 'ההפניה', 'השאלה', 'ההשתבצות', 'ההודעה', 'התבנית', 'התלונה', 'שורת', 'הרשומה', 'ההוצאה', 'ההגבלה', 'ההרחקה', 'הפגישה', 'הפעולה', 'ההארכה', 'ההצעה', 'המשימה', 'המועמדות']);

export const notFound = (what: string) => new AppError(404, 'NOT_FOUND', `${what} לא ${FEMININE.has(what.split(' ')[0]) ? 'נמצאה' : 'נמצא'}`);
