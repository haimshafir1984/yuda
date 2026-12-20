/** רשימות הבחירה של תכנית אישית וייעוץ קצר, לפי האפיון. נשלחות ללקוח כדי שהתוויות יוגדרו במקום אחד */

export const NEED_GROUPS: { title: string; items: Record<string, string> }[] = [
  {
    title: 'אישי',
    items: {
      EMOTIONAL_WELLBEING: 'רווחה רגשית ונפשית', PERSONAL_IDENTITY: 'זהות אישית וחברתית',
      WORK_EDUCATION: 'תעסוקה והשכלה', FINANCIAL: 'התנהלות כלכלית',
    },
  },
  { title: 'בין אישי', items: { FAMILY_TIES: 'קשרים משפחתיים', INTIMACY: 'זוגיות ואינטימיות', SOCIAL_TIES: 'קשרים חברתיים', INTERPERSONAL_SKILLS: 'מיומנויות בין אישיות' } },
  { title: 'קהילתי', items: { BELONGING: 'תחושת שייכות', COMMUNITY_INTEGRATION: 'השתלבות בקהילה' } },
];

/** צורך שבוטל (אפיון 20.12). נשאר רק לתכניות ישנות שהוגדר בהן, ולא מוצע בבחירה */
export const LEGACY_NEEDS: Record<string, string> = { RIGHTS_MEDIATION: 'מיצוי זכויות ותיווך לשירותים' };

export const EXTERNAL_TYPES: Record<string, string> = {
  REHAB_BASKET: 'סל שיקום', NI_REHAB: 'שיקום ביטוח לאומי', THERAPY_PRIVATE: 'טיפול פרטי', THERAPY_PUBLIC: 'טיפול ציבורי', PSYCHIATRY: 'ליווי פסיכיאטרי',
  THERAPY_GROUP: 'קבוצה טיפולית', CARE_COORDINATION: 'תיאום טיפול', RIGHTS: 'מיצוי זכויות', MENTORING: 'תכניות ליווי (למשל יתד / מנטורינג)', OTHER: 'אחר',
};
export const EXTERNAL_PROVIDERS: Record<string, string> = {
  WELFARE: 'משרד הרווחה', HEALTH_MINISTRY: 'משרד הבריאות', MUNICIPALITY: 'עירייה', HMO: 'קופת חולים', HOSPITAL: 'בית חולים', NATIONAL_INSURANCE: 'ביטוח לאומי', NGO: 'עמותה', PRIVATE: 'פרטי', OTHER: 'אחר',
};

/** המענים שיקבל בחצר. בנוסף: הפניה למענה חיצוני, בקוד REF:<סוג> */
export const RESPONSE_GROUPS: { title: string; items: Record<string, string> }[] = [
  { title: '', items: { SW_ACCOMPANIMENT: 'תהליך ליווי על ידי עו"ס' } },
  { title: 'מענים קבוצתיים', items: { CLUB_COURSES: 'מועדון וקורסים של צא ולמד', WORKSHOPS: 'סדנאות', SCHOLARSHIPS: 'תכנית מלגות לסטודנטים', ELU_LAELU: 'תכנית אלו לאלו', SERIES: 'תכנית סדרה (למשל החצר של יודית)' } },
  { title: 'מענים קהילתיים', items: { SHABBAT_MEALS: 'סעודות שבת', COMMUNITY_EVENTS: 'השתתפות באירועי קהילה' } },
  { title: 'מענים סוציאליים קבוצתיים', items: { HAPPENING: 'הפנינג בירוקרטיה' } },
  { title: 'מענים פרטניים', items: { FAMILY_MEDIATION: 'גישור משפחתי', PSYCH_TREATMENT: 'שפ"ח' } },
];
/** תמיד מסומן בתכנית אישית */
export const ALWAYS_RESPONSE = 'SW_ACCOMPANIMENT';

/** בכל פגישה בתכנית חובה לבחור לפחות אחד מאלה */
export const SUPPORT_TOPICS: Record<string, string> = { BUILD_PLAN: 'בניית תוכנית אישית', ONGOING_FOLLOWUP: 'מעקב וליווי שוטף' };
export const RIGHTS_TOPICS: Record<string, string> = {
  NATIONAL_INSURANCE: 'ביטוח לאומי', REHAB_SERVICES: 'שירותי שיקום וטיפול', HOUSING: 'דיור', STUDIES: 'לימודים', EMPLOYMENT: 'תעסוקה', MILITARY_SERVICE: 'שירות צבאי', OTHER_TOPIC: 'אחר',
};
export const INTERVENTIONS: Record<string, string> = {
  STUDY_GUIDANCE: 'הכוונה ללימודים', SCHOLARSHIP_MATCH: 'איתור והתאמת מלגות לימודים', SCHOLARSHIP_APPLY: 'הגשת בקשה למלגה', EMPLOYMENT_GUIDANCE: 'הכוונה לתעסוקה',
  INFO_ACCESS: 'הנגשת מידע על זכויות ושירותים', ELIGIBILITY_CHECK: 'בירור זכאות לשירותים', CLAIM: 'הגשת תביעה',
  COMMITTEE_DOCS: 'איסוף מסמכים לוועדה', COMMITTEE_FORMS: 'מילוי טפסים לוועדה', PSYCHOSOCIAL_REPORT: 'כתיבת דו"ח פסיכוסוציאלי', COMMITTEE_PREP: 'הכנה לוועדה', COMMITTEE_ESCORT: 'ליווי לוועדה',
  DOCUMENTS: 'איסוף מסמכים', FORMS: 'מילוי טפסים', BUREAUCRACY_MEDIATION: 'בירור ותיווך מול גופים בירוקרטיים',
  THERAPEUTIC_TALK: 'שיח טיפולי', EXTERNAL_PARTNER: 'קישור לגורם שת"פ חיצוני',
  // ישנות: לא מוצעות יותר בבחירה, נשארות לתיעוד שכבר נשמר
  REFERRAL_LINK: 'הפניה וקישור לשירותים', OTHER_ACTION: 'אחר',
};

/** ההתערבויות לבחירה בפגישה, בקטגוריות עם כותרות משנה. שתי האחרונות עומדות בפני עצמן, בלי כותרת משנה */
export const INTERVENTION_GROUPS: { title: string; items: string[] }[] = [
  { title: 'לימודים ותעסוקה', items: ['STUDY_GUIDANCE', 'SCHOLARSHIP_MATCH', 'SCHOLARSHIP_APPLY', 'EMPLOYMENT_GUIDANCE'] },
  { title: 'מיצוי זכויות', items: ['INFO_ACCESS', 'ELIGIBILITY_CHECK', 'CLAIM'] },
  { title: 'שיקום', items: ['COMMITTEE_DOCS', 'COMMITTEE_FORMS', 'PSYCHOSOCIAL_REPORT', 'COMMITTEE_PREP', 'COMMITTEE_ESCORT'] },
  { title: 'עזרה בירוקרטית', items: ['DOCUMENTS', 'FORMS', 'BUREAUCRACY_MEDIATION'] },
  { title: '', items: ['THERAPEUTIC_TALK', 'EXTERNAL_PARTNER'] },
];
/** "הנגשת מידע על זכויות ושירותים": איזה זכויות ושירותים */
export const INFO_TOPICS: Record<string, string> = {
  NATIONAL_INSURANCE: 'ביטוח לאומי', REHAB_SERVICES: 'שירותי שיקום וטיפול', HOUSING: 'דיור', STUDIES: 'לימודים', EMPLOYMENT: 'תעסוקה', MILITARY_SERVICE: 'שירות צבאי', FINANCIAL: 'התנהלות כלכלית', OTHER_TOPIC: 'אחר',
};
/** "שיח טיפולי": על מה היה השיח */
export const TALK_TOPICS: Record<string, string> = {
  EMOTIONAL: 'שיח על רווחה רגשית ונפשית', IDENTITY: 'שיח על זהות אישית וחברתית', FINANCIAL: 'שיח על התנהלות כלכלית', FAMILY: 'שיח על קשרים משפחתיים', INTIMACY: 'שיח על זוגיות ואינטימיות',
  SOCIAL: 'שיח על קשרים חברתיים', SKILLS: 'שיח על מיומנויות בין אישיות', BELONGING: 'שיח על תחושת שייכות', COMMUNITY: 'שיח על השתלבות בקהילה',
};

/**
 * כל ההתערבויות נרשמות במימוש מול מענה אחד בלבד, "ליווי אישי ע"י עו"ס", מתחת לכותרת משנה לפי הקטגוריה.
 * הטבלה לפי המסמך של המאפיינת (20.12). הפניה לגורם שת"פ חיצוני לא כאן: מיקומה במימוש עוד לא הוחלט.
 */
export const SW_SECTIONS: Record<string, string> = { STUDIES_WORK: 'לימודים ותעסוקה', RIGHTS: 'מיצוי זכויות', REHAB: 'שיקום וטיפול', BUREAU: 'עזרה בירוקרטית', TALK: 'שיח טיפולי' };
export const INTERVENTION_SECTION: Record<string, string> = {
  STUDY_GUIDANCE: 'STUDIES_WORK', SCHOLARSHIP_MATCH: 'STUDIES_WORK', SCHOLARSHIP_APPLY: 'STUDIES_WORK', EMPLOYMENT_GUIDANCE: 'STUDIES_WORK',
  INFO_ACCESS: 'RIGHTS', ELIGIBILITY_CHECK: 'RIGHTS', CLAIM: 'RIGHTS', REFERRAL_LINK: 'RIGHTS', OTHER_ACTION: 'RIGHTS',
  COMMITTEE_DOCS: 'REHAB', COMMITTEE_FORMS: 'REHAB', PSYCHOSOCIAL_REPORT: 'REHAB', COMMITTEE_PREP: 'REHAB', COMMITTEE_ESCORT: 'REHAB',
  DOCUMENTS: 'BUREAU', FORMS: 'BUREAU', BUREAUCRACY_MEDIATION: 'BUREAU', THERAPEUTIC_TALK: 'TALK',
};
export const INFO_SECTION: Record<string, string> = {
  NATIONAL_INSURANCE: 'REHAB', REHAB_SERVICES: 'REHAB', HOUSING: 'RIGHTS', STUDIES: 'STUDIES_WORK', EMPLOYMENT: 'STUDIES_WORK', MILITARY_SERVICE: 'RIGHTS', FINANCIAL: 'RIGHTS', OTHER_TOPIC: 'RIGHTS',
};
export const CLAIM_SECTION: Record<string, string> = {
  GENERAL_DISABILITY: 'REHAB', INCOME_SUPPORT: 'RIGHTS', REHAB_BASKET: 'REHAB', RENT_ASSISTANCE: 'REHAB', ARNONA_DISCOUNT: 'RIGHTS', OTHER_CLAIM: 'RIGHTS',
};
export const CLAIM_TYPES: Record<string, string> = {
  GENERAL_DISABILITY: 'נכות כללית לביטוח לאומי', INCOME_SUPPORT: 'הבטחת הכנסה / דמי אבטלה', REHAB_BASKET: 'סל שיקום', RENT_ASSISTANCE: 'סיוע בשכר דירה', ARNONA_DISCOUNT: 'הנחה בארנונה', OTHER_CLAIM: 'אחר',
};
export const FORMATS: Record<string, string> = { FRONTAL: 'פרונטלי', ZOOM: 'זום' };
export const DURATIONS: Record<string, string> = { UP_TO_30: 'עד חצי שעה', HALF_TO_HOUR: 'חצי שעה עד שעה', HOUR: 'שעה', OVER_HOUR: 'מעל שעה' };
/** השתתפות בפעילות לא מתועדת: סוג הפעילות. בשלושה האחרונים מוזן גם פירוט קצר */
export const ACTIVITY_TYPES: Record<string, string> = {
  DINNER: 'ארוחת ערב בחצר', THURSDAY: 'חמישי בחצר', COMMUNITY_EVENT: 'אירוע קהילתי', YARD_ACTIVITY: 'פעילות בחצר', VOLUNTEERING: 'התנדבות בחצר',
};
export const ACTIVITY_NEEDS_DETAIL = ['COMMUNITY_EVENT', 'YARD_ACTIVITY', 'VOLUNTEERING'];
export const ENTRY_KINDS: Record<string, string> = {
  MEETING: 'פגישה', CALL: 'שיחת טלפון', CORRESPONDENCE: 'התכתבות', EXTERNAL: 'אינטראקציה עם גורם חיצוני', CANCELLED: 'פגישה שבוטלה', ACTIVITY: 'השתתפות בפעילות לא מתועדת',
};

export const REFERRAL_STATUS: Record<string, string> = {
  REFERRED: 'הופנה', CONTACTED: 'יצר קשר', WAITING_APPOINTMENT: 'ממתין לתיאום', REGISTERED: 'נרשם לשירות', IN_ADMISSION: 'בתהליך קבלה', ACCEPTED_WAITING: 'התקבל, ממתין להתחיל',
  WAITLIST: 'ברשימת המתנה', PAUSED: 'ההפניה הושהתה', REJECTED: 'נדחה / לא רלוונטי', STARTED: 'התחיל את השירות! הקישור הצליח',
};
export const CLOSED_REFERRALS = ['REJECTED', 'STARTED'];

export const PLAN_STATUS: Record<string, string> = { DRAFT: 'טיוטה (בבנייה)', ACTIVE: 'פעילה', FINISHED: 'הסתיימה', DISCARDED: 'בסל המחזור' };
/** סיבות סיום: כמו בסיום שפ"ח, ובנוסף הגעה למועד שהוגדר */
export const PLAN_END_REASONS: Record<string, string> = {
  TERM_ENDED: 'הגיע הזמן שהוגדר מראש', GOAL_ACHIEVED: 'המטרה הושגה ואין צורך להמשיך', DROPOUT: 'נשירה', ABROAD: 'טיול לחו"ל',
  PUBLIC_SUBSIDY: 'מעבר לסבסוד ציבורי', MOVED: 'מעבר דירה', CONSTRAINT: 'אילוץ (למשל מחלה)', OTHER: 'אחר',
};
export const NATURES: Record<string, string> = { SUPPORT: 'תמיכה וליווי אישי', RIGHTS: 'מיצוי זכויות' };

export const careMeta = {
  needGroups: NEED_GROUPS, externalTypes: EXTERNAL_TYPES, externalProviders: EXTERNAL_PROVIDERS, responseGroups: RESPONSE_GROUPS, alwaysResponse: ALWAYS_RESPONSE,
  supportTopics: SUPPORT_TOPICS, rightsTopics: RIGHTS_TOPICS, interventions: INTERVENTIONS, interventionGroups: INTERVENTION_GROUPS, infoTopics: INFO_TOPICS, talkTopics: TALK_TOPICS, swSections: SW_SECTIONS, legacyNeeds: LEGACY_NEEDS, claimTypes: CLAIM_TYPES, formats: FORMATS, durations: DURATIONS,
  entryKinds: ENTRY_KINDS, activityTypes: ACTIVITY_TYPES, activityDetailTypes: ACTIVITY_NEEDS_DETAIL, referralStatus: REFERRAL_STATUS, closedReferrals: CLOSED_REFERRALS, planStatus: PLAN_STATUS, planEndReasons: PLAN_END_REASONS, natures: NATURES,
};
