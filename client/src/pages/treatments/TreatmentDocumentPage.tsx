import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Printer } from 'lucide-react';
import { ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Button, ErrorBlock, InlineAlert, Spinner } from '../../components/ui';
import { api } from '../../lib/api';
import { fmtDate } from '../../lib/format';

/**
 * מסמכי השפ"ח להדפסה או לשמירה כ-PDF: הסכם טיפול, הסכם הארכה חריגה וטופס ויתור סודיות.
 * הנוסח הקבוע הועתק מקבצי הלקוחה (נמסרו 30.11.2026) כפי שהוא. לא לתקן ניסוח בלי אישור שלהם.
 */

interface Common { memberName: string; nationalId: string | null; socialWorker: string | null }
interface Agreement extends Common { treatmentId: number; date: string; sessions: number; copayPerSession: number; centerPerSession: number | null }
type Waiver = Common & { intakeId: number };

const money = (v: number | null) => (v === null ? null : v.toLocaleString('he-IL'));

/** ערך מהמערכת על קו, או קו ריק למילוי ביד */
function Fill({ value, width = 'min-w-28' }: { value?: ReactNode; width?: string }) {
  return <span className={`inline-block ${width} border-b border-slate-800 px-2 text-center font-semibold`}>{value ?? ' '}</span>;
}

function Bullets({ items }: { items: string[] }) {
  return <ul className="list-disc space-y-0.5 ps-6">{items.map((t) => <li key={t}>{t}</li>)}</ul>;
}

/** שלוש עמודות חתימה, כמו במסמכים המקוריים */
function Signatures({ d }: { d: Common }) {
  return (
    <div className="space-y-2 pt-2">
      <p>על החתום:</p>
      <div className="grid grid-cols-3 gap-8 pt-6 text-center">
        {([['שם המטופל.ת', d.memberName], ['חתימת המטופל.ת', ''], ['עו"ס החצר של יודה', d.socialWorker ?? '']] as const).map(([label, value]) => (
          <div key={label}>
            <p className="min-h-7 border-b border-slate-800 font-semibold">{value}</p>
            <p>{label}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

function Heading({ title }: { title: string }) {
  return (
    <header className="text-center">
      <h1 className="text-2xl font-bold">{title}</h1>
      <p className="font-semibold">תכנית טיפולית - החצר של יודה</p>
    </header>
  );
}

function Rates({ d }: { d: Agreement }) {
  return (
    <>
      <p>השתתפות המטופל ע"ס <Fill value={money(d.copayPerSession)} /> ש"ח לפגישה חד שבועית</p>
      <p>השתתפות 'החצר של יודה' ע"ס <Fill value={money(d.centerPerSession)} /> ש"ח לפגישה חד שבועית</p>
    </>
  );
}

function TreatmentAgreement({ d }: { d: Agreement }) {
  return (
    <>
      <p>תאריך: <Fill value={fmtDate(d.date)} /></p>
      <Heading title="הסכם טיפול" />
      <p>ת.ז. המטופל.ת: <Fill value={d.nationalId} width="min-w-40" /></p>
      <p>אני, מבקש/ת הטיפול השתתפתי בפגישה עם עו"ס התוכנית בחצר של יהודה, בה הוסברו לי פרטי התוכנית הטיפולית והמשמעויות שלה.</p>
      <p>בהתאם לכך, אני מבקש/ת סבסוד לטיפול פסיכולוגי. אני מוכן/ה להתחייב לתהליך וכל מה שנדרש למען הצלחת הטיפול. אני מבין/ה כי עליי לשאת בהשתתפות עצמית עבור הטיפול.</p>
      <p>השתתפות המטופל ע"ס <Fill value={money(d.copayPerSession)} /> ש"ח לפגישה חד שבועית</p>
      <p>השתתפות 'החצר' ע"ס <Fill value={money(d.centerPerSession)} /> ש"ח לפגישה חד שבועית</p>
      <p>הסכם זה מוגבל לעד <Fill value={d.sessions} width="min-w-16" /> מפגשים טיפוליים.</p>
      <p>המפגשים יאושרו במתכונת של שוברים בהתאם למשובי המטפל והמטופל על ידי הוועדה בכפוף לעמידה בתנאי התוכנית.</p>
      <p>תאריך תחילת הטיפול: <Fill width="min-w-40" /></p>
      <div>
        <p>השתתפות 'החצר של יודה' בסבסוד הטיפול מותנית ב:</p>
        <Bullets items={['הגעה סדירה ועקבית לפגישות.', 'מילוי משובים לאורך התהליך ובסיומו.', 'תשלום השתתפות עצמית.', 'עמידה בכל תנאי ההסכם.']} />
      </div>
      <div>
        <p className="font-semibold">דגשים:</p>
        <Bullets items={[
          'מילוי משובים בזמן הכרחי לקיום המשך הטיפול ומימונו.',
          'נוכחות והגעה לטיפול בזמן היא באחריות המטופל.',
          'אי הגעה ללא הודעה מוקדמת: על המטופל לשלם את מלוא עלות המפגש.',
          'אי הגעה ללא הודעה מוקדמת יותר מפעם אחת: תסיים את הטיפול באופן מיידי.',
          'המפגשים יתקיימו באורח פרונטלי בלבד (לא יבוצע תשלום עבור מפגשים בזום)',
          'אי עמידה בתנאי החוזה תסיים את הטיפול באופן מידי.',
        ]} />
      </div>
      <Signatures d={d} />
    </>
  );
}

function ExtensionAgreement({ d }: { d: Agreement }) {
  return (
    <>
      <p>תאריך: <Fill value={fmtDate(d.date)} /></p>
      <Heading title="הסכם הארכה חריגה" />
      <p>ת.ז. המטופל.ת: <Fill value={d.nationalId} width="min-w-40" /></p>
      <p>בהתאם לפגישה שנערכה עם עו"ס החצר של יהודה והמטפל.ת, וכיוון שסוכם כי המשך הטיפול נחוץ לי, אני מבקש.ת הארכה חריגה של סבסוד הטיפול הפסיכולוגי.</p>
      <p>אני מוכן.ה להמשיך ולהתחייב להליך ולכל מה שנדרש למען הצלחת הטיפול.</p>
      <p>אני מבין.ה כי עליי לשאת בהשתתפות עצמית עבור הטיפול:</p>
      <Rates d={d} />
      <p>משך הארכה הינו לסך של <Fill value={d.sessions} width="min-w-16" /> מפגשים</p>
      <div>
        <p>הערות:</p>
        <div className="h-8 border-b border-slate-800" />
        <div className="h-8 border-b border-slate-800" />
      </div>
      <p>ברור לי כי לאחריהם תסתיים השתתפות החצר של יודה בסבסוד הטיפול.</p>
      <div>
        <p>כמו כן ידוע לי כי השתתפות החצר של יודה בסבסוד הטיפול מותנית ב:</p>
        <Bullets items={['הגעה סדורה ועקבית לפגישות.', 'תשלום השתתפות עצמית.', 'עמידה בכל תנאי ההסכם.']} />
      </div>
      <div>
        <p>אי הגעה ללא הודעה מוקדמת: על המטופל.ת לשלם את מלוא עלות המפגש.</p>
        <p>אי הגעה ללא הודעה מוקדמת יותר מפעם אחת: תסיים את הטיפול באופן מיידי.</p>
        <p>אי עמידה בתנאי החוזה תסיים את הטיפול באופן מיידי.</p>
      </div>
      <Signatures d={d} />
    </>
  );
}

function WaiverForm({ d }: { d: Waiver }) {
  return (
    <>
      <header className="text-center">
        <p className="font-semibold">תוכנית טיפולית / החצר של יודה</p>
        <h1 className="text-2xl font-bold">טופס ויתור סודיות והסכמה להעברת מידע</h1>
      </header>
      <p>אני החתום/ה מטה:</p>
      <p>נותן/ת בזאת את הסכמתי לקיום קשר מקצועי ולהעברת מידע הדדית בין הצוות הסוציאלי של "החצר של יודה", לבין הגורמים הטיפוליים שאליהם אופנה במסגרת התוכנית, לרבות מטפלים פרטיים, מכונים ומסגרות טיפוליות.</p>
      <p>הסכמה זו נועדה לאפשר תיאום בין הגורמים המקצועיים, שמירה על רצף טיפולי, התאמת המענה לצרכיי וכן מעקב ותיעוד של התהליך הטיפולי.</p>
      <p>במסגרת זו אני מאשר/ת העברת מידע מקצועי רלוונטי, לרבות מידע על תחילת הטיפול, רציפותו והתקדמותו, המלצות מקצועיות וכן סיכומי טיפול תקופתיים וסיכומי סיום טיפול.</p>
      <p>מובהר כי הקשר בין הגורמים אינו מיועד להעברה שוטפת של תכנים אישיים מתוך המפגשים הטיפוליים, וכי המידע שיועבר יוגבל לנדרש לצורך המטרות המפורטות לעיל.</p>
      <p>המידע שיתקבל יישמר בסודיות וישמש את הצוות המקצועי של "החצר של יודה" לצורכי ליווי, מעקב ותיעוד, בהתאם להוראות הדין.</p>
      <p>ידוע לי כי איני מחויב/ת לחתום על טופס זה, אולם מתן הסכמתי להעברת המידע כמפורט לעיל מהווה תנאי להשתתפות בתוכנית הטיפול של "החצר של יודה".</p>
      <p>ידוע לי כי באפשרותי לחזור בי מהסכמתי בכל עת באמצעות הודעה בכתב לצוות הסוציאלי של החצר, וכי ביטול ההסכמה עשוי להביא להפסקת השתתפותי בתוכנית.</p>
      <p>ההסכמה תחול על הגורמים הטיפוליים שאליהם אופנה, לאחר שזהותם תימסר לי, ותעמוד בתוקפה למשך תקופת הליווי והטיפול, כל עוד לא בוטלה.</p>
      <p>ולראיה באתי על החתום:</p>
      <p className="leading-10">
        שם המוטב: <Fill value={d.memberName} /> ת.ז: <Fill value={d.nationalId} /> חתימה: <Fill /> תאריך: <Fill />
      </p>
      <p className="pt-2 font-semibold">אישור נציג החצר של יודה</p>
      <p>הריני לאשר כי הנ"ל חתם/ה על המסמך לאחר שהסברתי לו/ה את תוכנו בשפתו/ה ולאחר שווידאתי עמו/ה שהבין/ה את משמעותו.</p>
      <p className="leading-10">
        שם איש הקשר: <Fill value={d.socialWorker} /> חתימה: <Fill /> תאריך: <Fill />
      </p>
    </>
  );
}

const KINDS = {
  treatment: { url: (p: Params) => `/treatments/${p.id}/contract`, back: (p: Params) => `/treatments/${p.id}`, title: 'הסכם טיפול' },
  extension: { url: (p: Params) => `/treatments/${p.id}/extensions/${p.extensionId}/contract`, back: (p: Params) => `/treatments/${p.id}`, title: 'הסכם הארכה חריגה' },
  waiver: { url: (p: Params) => `/treatment-intakes/${p.id}/waiver-document`, back: (p: Params) => `/treatments/intakes/${p.id}`, title: 'ויתור סודיות' },
} as const;
type Params = { id?: string; extensionId?: string };

export default function TreatmentDocumentPage({ kind }: { kind: keyof typeof KINDS }) {
  const params = useParams<Params>();
  const config = KINDS[kind];
  const q = useQuery({ queryKey: ['treatment-document', kind, params.id, params.extensionId], queryFn: () => api.get<Agreement & Waiver>(config.url(params)) });
  if (q.isLoading) return <Spinner />;
  if (q.error || !q.data) return <div className="p-6"><ErrorBlock error={q.error} onRetry={() => q.refetch()} /></div>;
  const d = q.data;
  const missing = [
    !d.nationalId && 'תעודת זהות (בכרטיס החבר)',
    !d.socialWorker && 'עו"סית אחראית',
    kind !== 'waiver' && d.centerPerSession === null && 'השתתפות החצר (חסרה עלות פגישה, או שהיא נמוכה מההשתתפות העצמית)',
  ].filter(Boolean);
  return (
    <div className="min-h-screen bg-slate-100 py-6 print:bg-white print:py-0">
      <style>{'@page { size: A4; margin: 10mm; }'}</style>
      <div className="mx-auto mb-4 max-w-[210mm] space-y-3 px-4 print:hidden">
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="primary" onClick={() => window.print()}><Printer className="size-4" aria-hidden /> הדפסה או שמירה כ-PDF</Button>
          <Link className="inline-flex items-center gap-1 text-teal-700 underline" to={config.back(params)}><ArrowRight className="size-4" aria-hidden /> חזרה</Link>
        </div>
        {missing.length > 0 && <InlineAlert tone="amber">חסר במערכת, ויישאר קו למילוי ביד: {missing.join(', ')}.</InlineAlert>}
        <InlineAlert>המערכת לא שולחת ולא מחתימה. מחתימים מחוץ למערכת, ומעלים את המסמך החתום לכרטיס.</InlineAlert>
      </div>
      <article aria-label={config.title} className="mx-auto flex min-h-[277mm] max-w-[210mm] flex-col bg-white px-[14mm] py-[8mm] text-[11.5pt] leading-relaxed text-slate-900 shadow print:min-h-0 print:max-w-none print:p-0 print:shadow-none">
        <img src="/brand/logo-psychosocial.jpg" alt="החצר של יודה, מחלקה פסיכוסוציאלית" className="mb-2 size-[24mm] self-end [print-color-adjust:exact]" />
        <div className="space-y-2">
          {kind === 'treatment' ? <TreatmentAgreement d={d} /> : kind === 'extension' ? <ExtensionAgreement d={d} /> : <WaiverForm d={d} />}
        </div>
        <img src="/brand/document-footer.png" alt="פרטי העמותה ודרכי יצירת קשר" className="mt-auto w-full pt-4" />
      </article>
    </div>
  );
}
