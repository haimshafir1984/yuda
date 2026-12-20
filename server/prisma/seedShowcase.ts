/**
 * נתוני הדגמה לאזורים: קבלת חברים, שאלונים ומשובים, קשר משפחתי, תכניות אישיות וייעוץ,
 * תלונות, גישור, שיתופי פעולה ואירועים סוציאליים. כל הנתונים בדויים.
 * בטוח להרצה חוזרת: כל פריט נוצר רק אם אינו קיים (לפי שם, טלפון או חבר), ואין מחיקה או דריסה.
 * ההודעות שנוצרות בדרך נשמרות בתיבת היוצאות בלבד.
 */
import { PrismaClient } from '@prisma/client';
import * as care from '../src/care/careService';
import * as forms from '../src/forms/formsService';
import * as intake from '../src/intake/intakeService';
import { questionnaireSchema } from '../src/intake/questionnaire';
import * as complaints from '../src/services/complaintService';
import * as expenseOrders from '../src/services/expenseOrderService';
import * as expenses from '../src/services/expenseService';
import { ensureFinanceDefaults } from '../src/services/financeDefaults';
import * as financeSettings from '../src/services/financeSettingsService';
import * as mediation from '../src/services/mediationService';
import * as partners from '../src/services/partnershipService';
import { ensureTherapistVendors } from '../src/services/therapistVendors';

type Members = Map<string, number>;

const pad = (n: number) => String(n).padStart(2, '0');
const iso = (days: number) => {
  const n = new Date();
  n.setDate(n.getDate() + days);
  return `${n.getFullYear()}-${pad(n.getMonth() + 1)}-${pad(n.getDate())}`;
};
const day = (days: number) => new Date(`${iso(days)}T00:00:00.000Z`);

// ---------- קשר משפחתי ואירועים סוציאליים (פעילויות) ----------

async function activity(
  prisma: PrismaClient,
  a: { name: string; subtitle: string; kind: 'EVENT' | 'WORKSHOP'; status: string; offset: number; familyType?: string; socialType?: string; open?: boolean },
) {
  if (await prisma.workshop.findFirst({ where: { name: a.name } })) return null;
  return prisma.workshop.create({
    data: {
      kind: a.kind, name: a.name, subtitle: a.subtitle, description: `${a.subtitle}. נתונים בדויים להדגמה.`, facilitator: 'צוות החצר',
      format: 'SINGLE', status: a.status, registrationOpen: a.open ?? false, startTime: '18:00', endTime: '20:30',
      familyType: a.familyType ?? null, activityType: a.socialType ? 'SOCIAL' : 'REGULAR', socialType: a.socialType ?? null, isSocial: !!a.socialType,
      sessions: { create: [{ date: day(a.offset), startTime: '18:00', endTime: '20:30' }] },
    },
    include: { sessions: true },
  });
}

async function seedFamily(prisma: PrismaClient, members: Members) {
  const M = (n: string) => members.get(n)!;
  const register = (workshopId: number, name: string, relations: string[], approval = 'APPROVED', familyChoice: string | null = null) =>
    prisma.registration.create({
      data: { workshopId, memberId: M(name), approval, familyChoice, guests: { create: relations.map((relation) => ({ relation })) } },
      include: { guests: true },
    });

  const past = await activity(prisma, { name: 'ערב הורים: שיחה פתוחה', subtitle: 'ערב משותף לחברים ולהורים', kind: 'EVENT', status: 'FINISHED', offset: -24, familyType: 'PARENTS_EVENING' });
  if (past) {
    const sessionId = past.sessions[0].id;
    for (const [name, relations] of [['תמר וקנין', ['MOTHER']], ['חנה אזולאי', ['FATHER', 'MOTHER']], ['פנינה רוזן', ['MOTHER']]] as const) {
      const r = await register(past.id, name, [...relations]);
      await prisma.attendance.create({ data: { registrationId: r.id, sessionId, status: 'PRESENT' } });
      for (const g of r.guests) await prisma.guestAttendance.create({ data: { guestId: g.id, sessionId, status: 'PRESENT' } });
    }
  }

  const next = await activity(prisma, { name: 'ערב הורים: מדברים בגובה העיניים', subtitle: 'המפגש הבא של ההורים והחברים', kind: 'EVENT', status: 'PUBLISHED', offset: 18, familyType: 'PARENTS_EVENING', open: true });
  if (next) {
    await register(next.id, 'תמר וקנין', ['MOTHER']);
    await register(next.id, 'נעמי סבג', ['FATHER', 'MOTHER']);
    await register(next.id, 'אריה שטרן', [], 'PENDING', 'CONSULT');
    for (const name of ['דוד אברהם', 'אסתר יוסף']) await prisma.outreachMark.create({ data: { workshopId: next.id, memberId: M(name) } });
    await prisma.member.updateMany({ where: { id: { in: ['תמר וקנין', 'דוד אברהם', 'אסתר יוסף', 'אריה שטרן'].map(M) } }, data: { familySuitable: true } });
  }

  const group = await activity(prisma, { name: 'מפגש הורים: איך נשארים בקשר', subtitle: 'קבוצה להורים בלבד', kind: 'EVENT', status: 'FINISHED', offset: -45, familyType: 'PARENTS_ACTIVITY' });
  if (group) {
    for (const [name, relation] of [['תמר וקנין', 'MOTHER'], ['חנה אזולאי', 'FATHER'], ['אליהו עמר', 'MOTHER']] as const)
      await prisma.parentParticipant.create({ data: { workshopId: group.id, memberId: M(name), relation } });
  }
}

async function seedSocialEvents(prisma: PrismaClient) {
  await activity(prisma, { name: 'הפנינג בירוקרטיה', subtitle: 'ערב סיוע בטפסים ובזכויות', kind: 'EVENT', status: 'PUBLISHED', offset: 25, socialType: 'BUREAUCRACY_HAPPENING', open: true });
  await activity(prisma, { name: 'יום סטודנט', subtitle: 'מידע על לימודים ומלגות', kind: 'EVENT', status: 'FINISHED', offset: -50, socialType: 'STUDENT_DAY' });
}

// ---------- קבלת חברים ----------

const CANDIDATES = [
  { key: 'new', firstName: 'נדב', lastName: 'אלמוג', phone: '055-9990001', age: 24, whyJoin: 'חבר סיפר לי על המקום ואשמח להכיר אנשים.' },
  { key: 'clarify', firstName: 'שירלי', lastName: 'ברעם', phone: '055-9990002', age: 27, whyJoin: 'מחפשת קהילה ופעילויות בערבים.' },
  { key: 'invited', firstName: 'איתמר', lastName: 'גל', phone: '055-9990003', age: 22, whyJoin: 'רוצה ללמוד ולהשתלב.' },
  { key: 'signed', firstName: 'מעיין', lastName: 'דורון', phone: '055-9990004', age: 29, whyJoin: 'מעוניינת בסדנאות ובליווי.' },
  { key: 'interviewed', firstName: 'עדי', lastName: 'הראל', phone: '055-9990005', age: 25, whyJoin: 'מחפש מקום להרגיש בו שייך.' },
  { key: 'rejected', firstName: 'רון', lastName: 'ורד', phone: '055-9990006', age: 31, whyJoin: 'שמעתי על הפעילות וזה מעניין אותי.' },
] as const;

async function seedIntake(prisma: PrismaClient) {
  const normalized = (p: string) => p.replace(/\D/g, '');
  if (await prisma.candidate.findFirst({ where: { phoneNormalized: { in: CANDIDATES.map((c) => normalized(c.phone)) } } })) return;

  // שני מועדים עתידיים: נדרשים כדי להזמין לראיון קבוצתי
  for (const offset of [12, 40]) await intake.createSession(intake.sessionSchema.parse({ date: iso(offset), startTime: '19:00', coordinator: 'שיפי לוי' }));
  const year = new Date().getFullYear();

  for (const [i, c] of CANDIDATES.entries()) {
    const { id } = await intake.submitJoin(
      intake.joinSchema.parse({
        firstName: c.firstName, lastName: c.lastName, phone: c.phone, email: `candidate${i + 1}@example.com`,
        birthDate: `${year - c.age}-03-15`, gender: i % 2 ? 'FEMALE' : 'MALE', maritalStatus: 'SINGLE', childrenCount: 0, whyJoin: c.whyJoin,
      }),
    );
    if (c.key === 'clarify') await intake.requestClarification(id);
    if (c.key === 'rejected') await intake.rejectCandidate(id, { reason: 'NOT_HAREDI', note: null, sendMessage: false });
    if (c.key === 'invited' || c.key === 'signed') {
      const card = await intake.inviteGroup(id);
      if (c.key === 'signed') {
        const token = card.invitations[0].link.split('/').pop()!;
        const choice = (await intake.getInvitation(token)).options[0].value;
        await intake.respondInvitation(token, { choice });
      }
    }
    if (c.key === 'interviewed') {
      // ראיון שכבר התקיים. המערכת לא מאפשרת לקבוע ראיון בעבר, ולכן הוא נוצר ישירות
      const session = await prisma.interviewSession.create({ data: { date: day(-6), startTime: '19:00', coordinator: 'שיפי לוי' } });
      await prisma.candidate.update({ where: { id }, data: { status: 'INVITED_GROUP', statusChangedAt: new Date() } });
      await prisma.interviewSignup.create({ data: { candidateId: id, sessionId: session.id, attended: true } });
      await intake.sendQuestionnaires(session.id);
      const q = await prisma.questionnaire.findFirstOrThrow({ where: { candidateId: id } });
      await intake.submitQuestionnaire(
        q.token,
        questionnaireSchema.parse({ nowDoing: 'STUDYING_OTHER', studyingWhat: 'קורס מחשבים', hobbies: 'מוזיקה וטיולים', challenges: ['LONELINESS', 'EMPLOYMENT'], wants: ['SOCIAL', 'BELONGING'] }),
      );
    }
  }
}

// ---------- שאלונים ומשובים ----------

/** תשובות לפי סדר השאלות בטופס */
async function answer(formId: number, token: string, phone: string, values: (string | number | string[])[]) {
  const form = await forms.getForm(formId);
  await forms.publicSubmit(token, forms.submitSchema.parse({ phone, answers: values.map((value, i) => ({ itemId: form.items[i].id, value })) }));
}

async function newForm(prisma: PrismaClient, input: unknown) {
  const parsed = forms.formSchema.parse(input);
  if (await prisma.form.findFirst({ where: { name: parsed.name } })) return null;
  const f = await forms.createForm(parsed);
  await prisma.form.update({ where: { id: f.id }, data: { createdByName: 'צוות הדגמה' } });
  return f;
}

async function seedForms(prisma: PrismaClient) {
  const survey = await newForm(prisma, {
    kind: 'SURVEY', name: 'מה תרצו בפעילות של החורף?', intro: 'כמה שאלות קצרות שיעזרו לנו לתכנן.',
    items: [
      { type: 'RADIO', text: 'מתי נוח לכם להגיע?', required: true, options: ['בבוקר', 'אחר הצהריים', 'בערב'] },
      { type: 'CHECKBOX', text: 'אילו נושאים מעניינים אתכם?', required: true, options: ['בישול', 'אומנות', 'ספורט', 'הרצאות'] },
      { type: 'LONG', text: 'יש לכם רעיון נוסף?' },
    ],
  });
  if (survey) {
    const open = await forms.distribute(survey.id);
    const people = await prisma.member.findMany({ where: { status: 'ACTIVE' }, orderBy: { id: 'asc' }, take: 5 });
    const answers: (string | string[])[][] = [
      ['בערב', ['בישול', 'הרצאות'], 'אשמח לערב משחקים'],
      ['בבוקר', ['ספורט'], 'טיול קצר באזור'],
      ['בערב', ['אומנות', 'בישול'], 'עוד סדנאות קדרות'],
      ['אחר הצהריים', ['הרצאות'], 'הרצאה על זכויות'],
      ['בערב', ['בישול'], 'ארוחה משותפת'],
    ];
    for (const [i, p] of people.entries()) await answer(survey.id, open.token!, p.phone, answers[i]);
  }

  await newForm(prisma, {
    kind: 'SURVEY', name: 'טיוטה: שאלון על שעות הפעילות', intro: 'עוד לא הופץ.',
    items: [{ type: 'SHORT', text: 'איזה יום בשבוע הכי מתאים לכם?', required: true }],
  });

  const questions = [
    { category: 'כללי', text: 'כמה נהניתם מ{שם_האירוע}?', type: 'STARS' as const },
    { category: 'כללי', text: 'עד כמה אתם מרוצים מהארגון של {שם_האירוע}?', type: 'VERBAL' as const },
  ];
  const bankIds: number[] = [];
  for (const q of questions) {
    const found = await prisma.bankQuestion.findFirst({ where: { text: q.text } });
    bankIds.push(found?.id ?? (await forms.createBankQuestion(forms.bankQuestionSchema.parse(q))).id);
  }

  const lecture = await prisma.workshop.findFirst({ where: { name: 'הרצאה: זכויות לגיל השלישי' } });
  if (!lecture) return;
  const attended = await prisma.registration.findMany({ where: { workshopId: lecture.id, attendance: { some: { status: 'PRESENT' } } }, include: { member: true }, orderBy: { id: 'asc' } });
  if (!attended.length) return;
  const feedback = await newForm(prisma, {
    kind: 'FEEDBACK', name: 'משוב: הרצאה על זכויות', workshopId: lecture.id,
    items: [
      { type: 'STARS', bankQuestionId: bankIds[0], required: true },
      { type: 'VERBAL', bankQuestionId: bankIds[1], required: true },
      { type: 'LONG', text: 'מה אפשר לשפר?' },
    ],
  });
  if (feedback) {
    const open = await forms.distribute(feedback.id);
    const answers: (string | number)[][] = [[5, 'מרוצה מאוד', 'היה מצוין'], [4, 'מרוצה', 'יותר זמן לשאלות'], [4, 'מרוצה מאוד', 'לחלק דף סיכום']];
    for (const [i, r] of attended.slice(0, answers.length).entries()) await answer(feedback.id, open.token!, r.member.phone, answers[i]);
  }
}

// ---------- תכניות אישיות וייעוץ קצר ----------

async function seedCare(prisma: PrismaClient, members: Members) {
  const M = (n: string) => members.get(n)!;
  const entry = (input: object) => care.entrySchema.parse(input);

  // תכנית פעילה. החברה אינה בגיל השיוך לביטוח לאומי, ולכן התכנית לא מסובסדת והמכסה לא משתנה
  if (!(await prisma.personalPlan.findFirst({ where: { memberId: M('לאה דהן') } }))) {
    const plan = await care.createPlan(care.planCreateSchema.parse({ memberId: M('לאה דהן'), socialWorker: 'שירה אדלר', acceptException: true, yehudaApproval: true }));
    await care.updatePlan(plan.id, care.planUpdateSchema.parse({
      background: 'מעוניינת לחזק קשרים חברתיים ולקבל מידע על זכויות. נתונים בדויים להדגמה.',
      needs: [{ code: 'SOCIAL_TIES', detail: 'להכיר אנשים חדשים' }, { code: 'WORK_EDUCATION', detail: 'בירור אפשרויות לימוד' }],
      responses: [{ code: 'SW_ACCOMPANIMENT', detail: 'פגישה שבועית' }, { code: 'WORKSHOPS', detail: 'סדנה אחת בסמסטר' }, { code: 'COMMUNITY_EVENTS', detail: 'ארוחות שישי' }],
    }));
    await care.startPlan(plan.id);
    await care.addPlanEntry(plan.id, entry({ kind: 'MEETING', date: iso(0), interventions: ['STUDY_GUIDANCE', 'INFO_ACCESS', 'THERAPEUTIC_TALK'], details: { info: ['HOUSING', 'NATIONAL_INSURANCE'], talk: ['SOCIAL'] }, format: 'FRONTAL', duration: 'HOUR', summary: 'פגישת פתיחה: הוגדרו מטרות ראשונות.' }));
  }

  if (!(await prisma.personalPlan.findFirst({ where: { memberId: M('נעמי סבג') } }))) {
    const draft = await care.createPlan(care.planCreateSchema.parse({ memberId: M('נעמי סבג'), socialWorker: 'רונית כץ', acceptException: true, yehudaApproval: true }));
    await care.updatePlan(draft.id, care.planUpdateSchema.parse({ background: 'תכנית בבנייה. נתונים בדויים להדגמה.', needs: [{ code: 'BELONGING' }] }));
  }

  if (!(await prisma.consultation.findFirst({ where: { memberId: M('תמר וקנין') } }))) {
    const c = await care.createConsultation(care.consultationCreateSchema.parse({ memberId: M('תמר וקנין'), socialWorker: 'אורית לביא', natures: [Object.keys((await import('../src/care/careMeta')).NATURES)[0]] }));
    await care.addConsultationEntry(c.id, entry({ kind: 'CALL', date: iso(0), summary: 'שיחה ראשונה ובירור הצורך. נתונים בדויים.' }));
    await care.addConsultationReferral(c.id, care.referralSchema.parse({ orgName: 'מרכז ייעוץ לדוגמה' }));
  }
}

// ---------- תלונות, גישור ושיתופי פעולה ----------

async function seedSocialCases(prisma: PrismaClient, members: Members) {
  const M = (n: string) => members.get(n)!;

  const texts = ['הפרעות חוזרות במהלך סדנה. נתונים בדויים להדגמה.', 'אי-נעימות בין משתתפים בערב קהילתי. נתונים בדויים להדגמה.'];
  const subjects = ['יוסף חדד', 'ישראל מלכה'];
  for (const [i, text] of texts.entries()) {
    if (await prisma.complaint.findFirst({ where: { text } })) continue;
    const c = await complaints.createComplaint(complaints.complaintCreateSchema.parse({ receivedAt: iso(-8 + i * 5), complainantType: 'STAFF', complainantName: 'מיכל אורן', subjectMemberId: M(subjects[i]), text }));
    if (i === 0) await complaints.addEntry(c.id, complaints.entrySchema.parse({ kind: 'CALL', date: iso(-6), text: 'שיחת בירור עם החבר. סוכם על המשך מעקב.' }));
  }

  if (!(await prisma.mediationCase.findFirst({ where: { memberId: M('אליהו עמר') } }))) {
    const m = await mediation.createMediation(mediation.mediationCreateSchema.parse({
      memberId: M('אליהו עמר'), mediator: 'אילן שדה', parents: ['MOTHER'], initiatedBy: 'MEMBER', startDate: iso(-20),
      need: 'קושי בתקשורת בבית. נתונים בדויים.', goal: 'שיחה פתוחה וקביעת הסכמות',
    }));
    await mediation.addContact(m.id, mediation.contactSchema.parse({ kind: 'CALL', date: iso(-18), withWhom: 'MEMBER', summary: 'שיחת היכרות' }));
    await mediation.addContact(m.id, mediation.contactSchema.parse({ kind: 'MEETING', date: iso(-7), withWhom: 'MOTHER', summary: 'פגישה ראשונה עם האם' }));
  }

  const list = [
    { name: 'מרכז תעסוקה לדוגמה', method: 'MEETING', meetingOurs: 'אורית לביא', meetingTheirs: 'רכזת המרכז', meetingPlace: 'משרדי החצר', essence: 'ליווי בחיפוש עבודה', howToRefer: 'שיחה עם רכזת המרכז', suitableFor: 'מי שמחפש עבודה', contacts: [{ name: 'איש קשר לדוגמה', role: 'רכזת', phone: '050-0000001', email: 'work@example.com' }] },
    { name: 'עמותת זכויות לדוגמה', method: 'PHONE', essence: 'ייעוץ בנושא מיצוי זכויות', howToRefer: 'פנייה טלפונית', suitableFor: 'מי שצריך עזרה מול גופים רשמיים', contacts: [{ name: 'איש קשר נוסף לדוגמה', role: 'יועץ', phone: '050-0000002' }] },
  ];
  for (const p of list) {
    if (await prisma.partnership.findFirst({ where: { name: p.name } })) continue;
    await partners.createPartnership(partners.partnershipSchema.parse({ ...p, createdByName: 'אורית לביא', createdDate: iso(-60) }));
  }
}

// ---------- ספקים ----------

async function seedVendors(prisma: PrismaClient) {
  await ensureTherapistVendors(); // כרטיסי ספק למטפלים שבנתוני ההדגמה
  const list = [
    { domain: 'כיבוד', name: 'מאפייה לדוגמה', description: 'כיבוד לאירועים', contact: { name: 'איש קשר לדוגמה', role: 'הזמנות', phone: '050-0000011', email: 'bakery@example.com' } },
    { domain: 'הסעות', name: 'הסעות לדוגמה', description: 'הסעות לטיולים', contact: { name: 'סדרן לדוגמה', role: 'סדרן', phone: '050-0000012', email: null }, redFlag: true },
    { domain: 'הנחיית סדנאות', name: 'מנחה לדוגמה', description: 'הנחיית סדנאות יצירה', contact: { name: 'מנחה לדוגמה', role: null, phone: '050-0000013', email: 'guide@example.com' } },
  ];
  for (const v of list) {
    const domain = await prisma.vendorDomain.upsert({ where: { name: v.domain }, create: { name: v.domain }, update: {} });
    if (await prisma.vendor.findFirst({ where: { name: v.name } })) continue;
    await prisma.vendor.create({ data: { name: v.name, kind: 'REGULAR', domainId: domain.id, description: v.description, redFlag: v.redFlag ?? false, createdByName: 'צוות הדגמה', contacts: { create: [v.contact] } } });
  }
}

// ---------- הוצאות ----------

async function seedExpenses(prisma: PrismaClient) {
  await ensureFinanceDefaults();
  const sub = async (category: string, name: string) => (await prisma.expenseSubcategory.findFirstOrThrow({ where: { category, name } })).id;
  const vendor = async (name: string) => (await prisma.vendor.findFirstOrThrow({ where: { name } })).id;
  const body = (await prisma.financialBody.findFirstOrThrow({ orderBy: { id: 'asc' } })).id;
  const bakery = await vendor('מאפייה לדוגמה');
  const transport = await vendor('הסעות לדוגמה');

  const line = async (description: string, input: object, paidDaysAgo?: number) => {
    if (await prisma.expense.findFirst({ where: { description } })) return;
    const e = await expenses.createExpense(expenses.expenseSchema.parse({ ...input, description, bodyId: body }));
    if (paidDaysAgo !== undefined) await expenses.markPaid(e.id, expenses.paySchema.parse({ paidDate: iso(-paidDaysAgo), method: 'CHECK', bodyId: body }));
  };
  const general = { payeeType: 'VENDOR', vendorId: bakery, subcategoryId: await sub('GENERAL', 'כיבוד (שאינו משויך לאירוע)') };
  const due = (days: number) => ({ dueDate: iso(days), month: iso(days).slice(0, 7) });
  await line('כיבוד חודשי, שולם (הדגמה)', { ...general, amount: 420, ...due(-35) }, 33);
  await line('כיבוד לצוות, בלי חשבונית (הדגמה)', { ...general, amount: 260, ...due(-25) });
  await line('הסעה לטיול (הדגמה)', { payeeType: 'VENDOR', vendorId: transport, subcategoryId: await sub('GENERAL', 'נסיעות'), amount: 1800, ...due(40) });

  for (const r of [
    { subcategoryId: await sub('GENERAL', 'שכירות'), payeeName: 'משכיר לדוגמה', amount: 6500, everyMonths: 1 },
    { subcategoryId: await sub('GENERAL', 'מים'), payeeName: 'תאגיד מים לדוגמה', amount: null, everyMonths: 2 },
  ]) {
    if (await prisma.recurringExpense.findFirst({ where: { payeeName: r.payeeName } })) continue;
    await financeSettings.createRecurring(financeSettings.recurringSchema.parse({ ...r, startMonth: iso(0).slice(0, 7), bodyId: body }));
    await financeSettings.generateYear(Number(iso(0).slice(0, 4)));
  }

  // הזמנות: אחת ממתינה לאישור, ואחת שנדחתה
  const activity = await prisma.workshop.findFirst({ where: { name: 'יוגה עדינה לנשים' }, include: { sessions: { orderBy: { date: 'asc' } } } });
  const pending = 'כיבוד למפגש (הדגמה)';
  if (activity?.sessions.length && !(await prisma.expenseOrder.findFirst({ where: { details: pending } }))) {
    // אם הפעילות כבר לא פתוחה לדיווח (הנתונים ישנים), מדלגים
    const sessions = activity.sessions.map((s) => s.date.toISOString().slice(0, 10));
    if (expenseOrders.openForReport(sessions)) {
      const o = await expenseOrders.createOrder(expenseOrders.orderSchema.parse({
        kind: 'VENDOR_ACTIVITY', subcategoryId: await sub('ACTIVITY', 'כיבוד, אוכל ושתיה לסדנה / אירוע'), workshopId: activity.id,
        lines: [{ sessionId: activity.sessions[0].id, amount: 240 }], vendorId: bakery, details: pending, arrangement: 'VENDOR_WILL_SEND', arrangementEmail: 'bakery@example.com',
      }));
      await prisma.expenseOrder.update({ where: { id: o.id }, data: { ordererName: 'צוות הדגמה' } });
    }
  }

  // שכר מטפלים: שורות מדוחות שכבר אושרו בנתוני ההדגמה
  const reports = await prisma.treatmentMonthlyReport.findMany({ where: { status: 'APPROVED', sessionsHeld: { gt: 0 } }, orderBy: { id: 'desc' }, take: 3 });
  for (const r of reports) await prisma.$transaction((tx) => expenses.createTherapistExpense(r.id, tx));
}

export async function seedShowcase(prisma: PrismaClient, members: Members) {
  await seedVendors(prisma);
  await seedExpenses(prisma);
  await seedFamily(prisma, members);
  await seedSocialEvents(prisma);
  await seedIntake(prisma);
  await seedForms(prisma);
  await seedCare(prisma, members);
  await seedSocialCases(prisma, members);
}
