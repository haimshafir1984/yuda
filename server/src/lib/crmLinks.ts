/** קישורים ישירים למסכי העריכה ב-CRM, כדי שהאתר יוכל לקשר אליהם. נפתחים רק לצוות מחובר */
export const crmUrl = (path: string) => `${(process.env.PUBLIC_BASE_URL ?? '').replace(/\/$/, '')}${path}`;
