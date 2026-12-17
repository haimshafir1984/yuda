/**
 * שתי סדרות לדוגמה באזור צא ולמד, לפי כרטיסי הסדרה שבאתר. נתונים להדגמה בלבד.
 * שם המרצה לא נשמר בקוד: הוא נקבע במשתנה הסביבה STUDY_DEMO_LECTURER (ברירת מחדל "מרצה לדוגמה").
 * בטוח להרצה חוזרת: סדרה שכבר קיימת (לפי שם) לא נוגעים בה, וספק קיים לפי שם משמש שוב.
 * בשרת: seed.ts מריץ אותו כשמשתנה הסביבה SEED_STUDY_DEMO=1.
 */
import { PrismaClient } from '@prisma/client';
import { createSeries, updateSeries } from '../src/services/studyService';

const SERIES = [
  {
    name: 'המצוות: חוקים, פרקטיקות מוסריות, או אמנות תפלות?', year: 2027, season: 'WINTER' as const, weekday: 0, startDate: '2027-10-11',
    startTime: '18:00', endTime: '20:00', sessionsCount: 6, participationGrant: 600,
    description: [
      'בסדרה זו נעסוק באחת מאבני היסוד של הדת והתרבות היהודית: המצוות המעשיות.',
      'מה משמעותן ביהדות? האם הן תחליף לחוק? ביטוי למוסר? קוד קהילתי? האם יש בהן תועלת לאדם ולחברה? האם יש הבדל בין מצוות מעשיות לפרקטיקות פגאניות?',
      'מסע אישי, הגותי והיסטורי סביב המצוות ושאלת מעשיותן בעת המודרנית.',
    ].join('\n\n'),
  },
  {
    name: 'גמול ואחריות במשנת הרמב"ם', year: 2027, season: 'WINTER' as const, weekday: 4, startDate: '2027-01-07',
    startTime: '17:00', endTime: '19:00', sessionsCount: 4, participationGrant: 400,
    description: [
      'סדרה הנוגעת בלב מערכת היחסים שבין אלוהים ואדם: השגחה וגאולה. ננסה לרדת לסוף דעת הרמב"ם, דרך מושג הרצון החופשי: האם לאדם המאמין יש חופש? מה יותר חופשי, הגוף או הנפש? האם בחופש אמיתי יש בחירה? ומה זה אומר על הקיום האנושי ועל האמונה?',
      'נדון ברמב"ם, במקורותיו היווניים ובחלק ממבקריו, מהרמב"ן, דרך ר\' חסדאי קרשקש ועד לתנועת המוסר.',
      'המנחה הוא דוקטורנט להיסטוריה של ימי הביניים באוניברסיטה העברית, ומלמד בישיבת מקור חיים בגוש עציון.',
      'אנחנו מתעדפים חברים שעדיין לא היו בקורס הזה, או בקורסים של המנחה.',
      'אנחנו מתעדפים חברים שעוד לא למדו את התוכן הזה במסגרת "צא ולמד" או במסגרת אחרת בין תכניות החצר.',
      'בקורס יש מקום לעד 12 משתתפים.',
    ].join('\n\n'),
  },
];

export async function seedStudyDemo(prisma: PrismaClient) {
  const lecturerName = (process.env.STUDY_DEMO_LECTURER ?? '').trim() || 'מרצה לדוגמה';
  const lecturer = (await prisma.vendor.findFirst({ where: { name: lecturerName, kind: 'REGULAR' } })) ?? (await prisma.vendor.create({ data: { name: lecturerName, kind: 'REGULAR' } }));
  for (const s of SERIES) {
    if (await prisma.studySeries.findFirst({ where: { name: s.name } })) continue;
    const created = await createSeries({ ...s, vendorId: lecturer.id });
    await updateSeries(created.id, { status: 'OPEN' });
  }
  console.log('סדרות צא ולמד לדוגמה מוכנות');
}

if (/seedStudyDemo/.test(process.argv[1] ?? '')) {
  const own = new PrismaClient();
  seedStudyDemo(own).then(() => own.$disconnect()).catch(async (e) => { console.error(e); await own.$disconnect(); process.exit(1); });
}
