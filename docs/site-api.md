# ממשק ה-CRM לאתר, גרסה 1

מסמך לבונה האתר. כל הנתונים בסביבת הבדיקות בדויים.

## עקרונות

- **רק השרת של האתר פונה ל-CRM.** הדפדפן של הגולש לא פונה אליו ישירות. כך המפתח נשאר סודי.
- כתובת בסיס בסביבת הבדיקות: `https://crm.flowsbiz.com/api/site/v1`. כתובת הייצור תימסר בנפרד.
- JSON בקידוד UTF-8. תאריכים בצורה `YYYY-MM-DD`, שעות `HH:mm`, לפי שעון ישראל.
- שינוי שובר (שם שדה, משמעות, קוד שגיאה) ייצא כגרסה חדשה. ייתכן שיתווספו שדות לגרסה הקיימת, ולכן יש להתעלם משדות לא מוכרים.

## קישור ישיר לעריכה ב-CRM (`editUrl`)

כל פריט שהאתר שולף מכיל `editUrl`: קישור ישיר למסך העריכה ב-CRM, כדי שאפשר יהיה להציג כפתור "עריכה" לצוות. הקישור מלא (לפי `PUBLIC_BASE_URL` של השרת), ונפתח רק למי שמחובר ל-CRM כצוות.

| נתון | `editUrl` |
|---|---|
| סדנה או אירוע (`/activities`, `/activities/:id`) | `/workshops/<id>` |
| "בקרוב בחצר" (`/soon`) | `/workshops/soon` |
| "הצביעו והשפיעו" (`/proposals`) | `/workshops/vote` |
| מחזור מלגות (`/scholarships/cycles`) | `/scholarships/<id>` |
| סדרת צא ולמד (`/study/series`) | `/study?tab=series&series=<id>`, פותח את כרטיס הסדרה |
| אפשרות או נושא להצבעה (`/study/votes`) | `/study?tab=votes` |

ל"בקרוב" ול"הצביעו והשפיעו" יש מסך רשימה אחד, ולכן כל הפריטים מקבלים אותו קישור. תוספת בלבד, בלי שינוי בשדות קיימים.

## הזדהות

כל בקשה נושאת את המפתח באחת משתי הצורות:

```
Authorization: Bearer <המפתח>
x-api-key: <המפתח>
```

את המפתח מקבלים בערוץ מאובטח. לא לשמור אותו בקוד שנשלח לדפדפן ולא ביומנים. בלי מפתח תקין: `401 BAD_API_KEY`. כשהממשק לא הופעל בשרת: `503 SITE_API_DISABLED`.

## שגיאות

```json
{ "error": { "code": "NOT_ELIGIBLE", "message": "הודעה בעברית להצגה לגולש", "details": { "fields": { "phone": "..." } } } }
```

- מחליטים לפי `code`. את `message` אפשר להציג לגולש כמו שהוא (הצוות משנה נוסחים ב-CRM).
- בשגיאת טופס (`400 VALIDATION`) הפירוט לפי שדה נמצא ב-`error.details.fields`.
- `429 RATE_LIMITED`: עד 600 בקשות בדקה **מכל האתר יחד**. הכותרת `Retry-After` אומרת מתי לנסות שוב.

## חובות של האתר

1. **הגבלת קצב והגנה מבוטים לכל גולש**, בכל טופס ובמיוחד בשדה הטלפון. ה-CRM רואה רק את השרת של האתר, ולכן לא יכול להגביל גולש יחיד. בלי הגבלה אפשר לבדוק בסדרה אילו טלפונים שייכים לחברים.
2. **לא לשמור ולא לרשום ביומנים** טלפונים, תעודות זהות, תשובות להרשמה, בקשות סיוע וקבצים. הנתונים נשמרים ב-CRM. בקשות סיוע הן מידע רגיש.
3. HTTPS בלבד.
4. לא להסיק ולא להציג דבר מעבר ל-`message`. למשל, לא להציג למה בקשה נדחתה.

## סדנאות ואירועים

### `GET /activities`

בלי פרמטרים: מה שמוצג עכשיו באתר, כלומר פעילות שפורסמה, או שהתחילה וההרשמה אליה עדיין פתוחה. ממוין לפי המפגש הקרוב. טיוטות ואירועים פנימיים לא מוחזרים לעולם.

| פרמטר | משמעות |
|---|---|
| `kind` | `WORKSHOP` או `EVENT` |
| `holiday=1` | אירועים ששייכים לחג |
| `birthday=1` | אירוע יומולדת לחצר |
| `fixed` | אירוע קבוע לפי שם, למשל `fixed=חמישי בחצר` (לקודד בכתובת) |
| `from`, `to` | ללוח חודשי: כל פעילות עם מפגש בטווח, כולל כאלה שמתקיימות או הסתיימו. פעילות שבוטלה לא נכללת |

```json
{ "items": [ {
  "id": 12, "kind": "EVENT", "name": "…", "subtitle": null, "description": "…", "facilitator": "…",
  "status": "UPCOMING",
  "activityType": "REGULAR", "fixedType": null, "seriesName": null, "socialType": null, "isSocial": false,
  "isHoliday": false, "isBirthday": false,
  "isPaid": true, "price": 50, "priceType": "FIXED",
  "registrationMode": "REQUIRED", "registrationOpen": true,
  "startDate": "2026-12-17", "endDate": "2026-12-17",
  "nextSession": { "date": "2026-12-17", "startTime": "18:00", "endTime": "20:30" },
  "sessionCount": 1,
  "sessions": [ { "date": "2026-12-17", "startTime": "18:00", "endTime": "20:30" } ]
} ] }
```

| שדה | ערכים |
|---|---|
| `status` | `UPCOMING`, `ONGOING`, `FINISHED`, `CANCELLED` |
| `priceType` | `FIXED` מחיר קבוע, `MONTHLY` מחיר לחודש. `null` בפעילות בחינם |
| `registrationMode` | `REQUIRED` חובה להירשם, `NOT_NEEDED` אין צורך, `RECOMMENDED` לא חובה אבל מומלץ |
| `isParentsEvening` | `true` בערב הורים (דף "ערב הורים" באתר). ראו "ערב הורים" בהמשך |

שאר השדות:

| שדה | סוג | משמעות |
|---|---|---|
| `id` | מספר | מזהה קבוע של הפעילות |
| `kind` | `WORKSHOP`, `EVENT` | סדנה או אירוע |
| `name` | טקסט, עד 120 | שם |
| `subtitle` | טקסט או `null`, עד 200 | כותרת משנה |
| `description` | טקסט או `null`, עד 5000 | תיאור. טקסט רגיל, ייתכנו שורות חדשות. להציג כטקסט ולא כ-HTML |
| `facilitator` | טקסט או `null` | שם המנחה להצגה |
| `isPaid`, `price` | כן/לא, מספר או `null` | מחיר בשקלים |
| `registrationOpen` | כן/לא | להציג כפתור הרשמה |
| `activityType` | `REGULAR`, `FIXED`, `SERIES`, `SOCIAL` | סוג |
| `fixedType`, `seriesName`, `socialType` | טקסט או `null` | לפי `activityType` ו-`isSocial` |
| `isSocial` | כן/לא | פעילות סוציאלית. יכולה להיות גם אירוע קבוע או חלק מתכנית סדרה, ולכן עדיף להסתמך על השדה הזה ולא על `activityType` |
| `isHoliday`, `isBirthday` | כן/לא | אירוע חג, יומולדת לחצר |
| `startDate`, `endDate` | תאריך או `null` | המפגש הראשון והאחרון |
| `sessions`, `sessionCount`, `nextSession` | | המפגשים שנקבעו. `startTime` ו-`endTime` יכולים להיות `null` |

בסדנה בלי תאריך `startDate` ו-`nextSession` הם `null`.

### תוכן ותמונות לדף הפעילות

מוחזרים ברשימה ובפעילות בודדת. הצוות עורך אותם ב-CRM בלשונית "תוכן לאתר". כל שדה יכול להיות ריק, ואז לא מציגים את החלק הזה.

| שדה | סוג | משמעות |
|---|---|---|
| `cardImage` | נתיב או `null` | תמונת הכרטיס ברשימות (לאורך, 3:4) |
| `image` | נתיב או `null` | תמונה ראשית בדף (לרוחב, 3:2) |
| `shortDescription` | טקסט או `null`, עד 400 | תיאור קצר לכרטיס ולפתיחת הדף |
| `richDescription` | טקסט או `null`, עד 8000 | גוף הדף ב-Markdown מצומצם, ראו למטה. כשהוא ריק מציגים את `description` |
| `priceNote` | טקסט או `null`, עד 120 | מחיר כטקסט להצגה. כשהוא ריק מציגים לפי `price` ו-`priceType` |
| `bringNote` | טקסט או `null`, עד 200 | מה להביא |
| `facilitatorRole` | טקסט או `null`, עד 80 | תפקיד המנחה |
| `facilitatorImage` | נתיב או `null` | תמונת המנחה |
| `videoUrl`, `videoEmbedUrl`, `videoVertical` | טקסט או `null`, טקסט או `null`, כן/לא | סרטון יוטיוב לדף הפעילות (נוסף ב-25.12, תוספת בלבד). `videoEmbedUrl` הוא כתובת ל-`<iframe>`, `videoVertical` נכון בסרטון אורך (shorts), ואז מציגים ביחס 9:16. כשאין סרטון שניהם `null` |
| `facilitatorBio` | טקסט או `null`, עד 600 | על המנחה. להציג כטקסט ולא כ-HTML |
| `facilitatorLink` | כתובת `http(s)` או `null` | אתר המנחה |
| `facilitatorIsMember` | כן/לא | להציג את התגית "המנחה משלנו!" |
| `location` | טקסט או `null`, עד 120 | מקום, כשהפעילות לא בחצר |
| `audienceNote` | טקסט או `null`, עד 150 | למי זה מתאים (טקסט חופשי, לא נאכף ברישום) |
| `uniqueTrait1`, `uniqueTrait2` | טקסט או `null`, עד 150 | "מאפיין ייחודי" (שני שדות לא חובה). להציג בדף הפעילות כשהם לא ריקים. נוסף בגרסה v1 כשדה חדש, בלי לשבור קיים |

**`richDescription`:** שורה שמתחילה ב-`## ` היא כותרת, שורה שמתחילה ב-`- ` היא פריט ברשימה, וטקסט בין `**` מודגש. כל השאר טקסט רגיל. **לא להעביר HTML** מהתוכן: להבריח אותו לפני ההמרה.

**מפגשים:** כל פריט ב-`sessions` כולל גם `title` ו-`summary` (שם קצר ומשפט הסבר, או `null`).

**`registrationState`** (לכפתור ההרשמה):

| ערך | משמעות |
|---|---|
| `OPEN` | ההרשמה פתוחה |
| `NOT_REQUIRED` | לא חובה להירשם (אין צורך ברישום) |
| `CLOSED_WAITLIST` | סגורה, עם רשימת המתנה |
| `CLOSED` | סגורה בלי רשימת המתנה |
| `FINISHED` | הסתיימה |
| `CANCELLED` | בוטלה |

"בקרוב" הוא לא מצב של פעילות אלא רשימה נפרדת, `GET /soon`.

**איך מביאים תמונה:** הערך הוא נתיב יחסי לכתובת הבסיס, למשל `/activities/12/images/main?v=31`. התמונה נדרשת עם המפתח, ולכן **אי אפשר לשים את הכתובת ישירות בדף**. השרת של האתר מוריד אותה (`GET` לבסיס + הנתיב) ומגיש אותה מהאתר. JPG או PNG, עד 10MB, בלי הקטנה בצד ה-CRM. כשמחליפים תמונה הערך `v` משתנה, ולכן אפשר לשמור את הקובץ במטמון לפי הנתיב המלא. פעילות שלא מוצגת באתר: `404`.

דוגמה לקריאה (מהשרת של האתר):

```bash
curl -H "Authorization: Bearer $SITE_API_KEY" https://crm.flowsbiz.com/api/site/v1/activities
```

### `GET /activities/{id}`

כל השדות למעלה, ובנוסף:

| שדה | משמעות |
|---|---|
| `waitlistAvailable` | להציג כפתור רשימת המתנה |
| `closedReason` | הודעה להצגה כשההרשמה סגורה |
| `familyChoices` | `null`, או בערב הורים: מפה של קוד לנוסח, לבחירה אחת |
| `questions` | `[{ "id", "text", "type", "required", "options": [{ "id", "label" }] }]` |

`type`: `TEXT`, `SINGLE_CHOICE`, `MULTI_CHOICE`, `FILE`. טיוטה או פעילות פנימית: `404`. פעילות שבוטלה או הסתיימה מוחזרת עם `registrationOpen: false`.

## תהליך רישום

הזיהוי הוא לפי מספר טלפון של חבר. כך נקבע באפיון, בלי קוד אימות בשלב זה.

1. `POST /activities/{id}/check` עם `{ "phone": "050-0000000" }`. תשובה `200 {"ok":true}` או שגיאה.
2. הצגת השאלות (אם יש), והעלאת קבצים.
3. תשלום באתר, אם `isPaid`.
4. `POST /activities/{id}/register`.

```json
{
  "phone": "050-0000000",
  "answers": [
    { "questionId": 1, "textValue": "טקסט חופשי" },
    { "questionId": 2, "optionId": 7 },
    { "questionId": 3, "optionIds": [9, 10] },
    { "questionId": 4, "fileId": 31 }
  ],
  "familyChoice": "MOTHER",
  "payment": { "reference": "מספר העסקה בחברת הסליקה", "amount": 50 }
}
```

- `familyChoice` רק כש-`familyChoices` אינו `null`.
- `payment` רק בפעילות בתשלום, ואחרי שהסליקה הצליחה. ה-CRM **שומר את האסמכתה ולא מאמת אותה** מול חברת הסליקה, ולא בודק את הסכום מול המחיר. נכון לגרסה זו הוא גם לא מחייב תשלום.
- תשובה `201 {"ok":true,"message":"…"}`. את `message` מציגים בסוף התהליך. בפעילות עם תהליך קבלה ההודעה אומרת שההרשמה ממתינה לאישור.
- **קישור להוספה ליומן** בונה האתר מתוך `sessions`.
- בקשה חוזרת אחרי הצלחה מחזירה `409 ALREADY_REGISTERED`. אם התשובה אבדה ברשת, זה הסימן שההרשמה כבר נקלטה.
- **אם ההרשמה נכשלה אחרי חיוב** (למשל ההרשמה נסגרה בינתיים), האסמכתה לא נשמרת ב-CRM. צריך לקבוע מי מזכה את הכסף.

### העלאת קובץ

`POST /activities/{id}/answer-files?name=<שם הקובץ>`

- כותרות: `x-phone: 050-0000000`, `Content-Type: application/octet-stream`.
- גוף הבקשה: תוכן הקובץ. PDF, JPG או PNG, עד 10MB.
- תשובה `201 {"id":31,"name":"…"}`. את `id` שולחים כ-`fileId`.

### ערב הורים

פעילות עם `isParentsEvening: true` נרשמים אליה בצורה שונה:

- ב-`GET /activities/{id}` השדה `familyChoices` מכיל מפה של קוד לנוסח, למשל `{"FATHER":"אני מגיע/ה עם אבא", "MOTHER":"…", "BOTH":"…", "CONSULT":"אני רוצה להתייעץ איתכם לגבי האפשרות להשתתף"}`. הגולש בוחר אחת, והקוד נשלח כ-`familyChoice` ב-`/register`. בלי בחירה: `422 FAMILY_CHOICE_REQUIRED`.
- בטופס הרישום באתר יש להבהיר שאחרי הרישום צריך אישור שלנו.
- אחרי הרישום ההרשמה **ממתינה לאישור הצוות**, וההודעה שחוזרת אומרת זאת. אישור ההרשמה והתזכורות נשלחים רק אחרי האישור.
- אין הודעה לגולש כשהצוות דוחה את ההרשמה. זה לא מוגדר באפיון.
- מפגש סיכום אחרי ערב הורים ופעילות הורים קבוצתית **בלי הרשמה**: `registrationOpen` הוא `false` ו-`isParentsEvening` הוא `false`.

### רשימת המתנה

כש-`waitlistAvailable`: `POST /activities/{id}/waitlist` עם `phone` ו-`answers`.

### קודי שגיאה ברישום

| קוד | מתי |
|---|---|
| `NOT_A_MEMBER` 404 | הטלפון לא של חבר |
| `ALREADY_REGISTERED` 409 | כבר רשום |
| `NOT_ELIGIBLE` 422 | לא עומד בקריטריונים |
| `RESTRICTED` 403 | יש הגבלת רישום |
| `NO_SHOW_BLOCK` 403 | אי-הגעות חוזרות |
| `REGISTRATION_CLOSED` 409 | ההרשמה סגורה |
| `ANSWERS_INVALID` 422 | תשובה חסרה או לא תקינה. הפירוט לפי מזהה שאלה ב-`details.errors` |
| `FAMILY_CHOICE_REQUIRED` 422 | חסרה בחירה בערב הורים |
| `ALREADY_WAITING`, `WAITLIST_CLOSED` 409 | ברשימת ההמתנה |
| `TOO_MANY_FILES` 429, `FILE_TOO_LARGE` 413 | בהעלאת קבצים |
| `BLOCKED` 409 | סיבה אחרת. להציג את ההודעה. כולל חבר שהוסר מהמערכת וחבר בתקופת ניסיון: שניהם מקבלים אותה הודעה ("מצטערים, אתה לא יכול להירשם. אנא פנה לצוות החצר."), ואין לפרט לגולש את הסיבה |

## "בקרוב", "הצביעו והשפיעו" ורעיונות

| קריאה | גוף | תשובה |
|---|---|---|
| `GET /soon` | | `[{ "id", "name", "line2", "line3", "cardImage", "image" }]`. `cardImage` נוסף ב-21.12: נתיב יחסי `/soon/{id}/images/card?v=...` או `null`, ו-`GET` עליו מחזיר את הקובץ עם המפתח (404 לכרטיס שלא מוצג או בלי תמונה; `v` משתנה בכל החלפה). `image` הוא אותה תמונה בנתיב הישן, ונשאר לתאימות. `image` נוסף ב-21.12 (תוספת בלבד): נתיב יחסי כמו בתמונות הפעילות, למשל `/soon/4/image?v=31`, או `null` כשאין תמונה. מורידים אותו מהשרת של האתר עם המפתח (`GET` לבסיס + הנתיב), JPG או PNG. כרטיס שלא מפורסם, או שההודעה עליו נשלחה: `404` |
| `POST /soon/{id}/interest` | `{ "phone" }` | `{ "ok": true }`. `409 NOT_AVAILABLE` כשהכרטיס ירד |
| `GET /proposals` | | `[{ "id", "name" }]` |
| `POST /proposals/{id}/vote` | `{ "phone" }` | `{ "ok": true, "remaining": 3 }`. `409 ALREADY_VOTED` או `VOTE_LIMIT` (עד 4 ב-30 יום) |
| `POST /ideas` | `{ "phone", "text", "type"?, "wantsToLead"? }` | `{ "ok": true }`. `type`: `WORKSHOP`, `EVENT`, `PROJECT`, `OTHER` |

## תכנית מלגות לסטודנטים

שני דברים לדף התכנית באתר: כפתור "הגשת מועמדות", וטופס "תזכירו לי כשתיפתח ההרשמה". שניהם לחברים בלבד, בזיהוי לפי טלפון.

### `GET /scholarships/cycles`

כל המחזורים שפורסמו באתר (ב-CRM: "פרסם באתר"), בכל ארבעת המצבים. טיוטות לא מוחזרות. מנהלים אותם כולם ב-CRM, גם כשההרשמה פתוחה וגם כשהיא סגורה. כשאין מחזור במצב `OPEN` מציגים את טופס התזכורת במקום כפתור ההגשה.

`status` (נוסף ב-21.12): `SOON` בקרוב (ההרשמה עוד לא נפתחה), `OPEN` הרשמה פתוחה, `RUNNING` פעיל (ההרשמה נסגרה), `FINISHED` הסתיים. `OPEN` הוא בדיוק המצב שבו הגשת מועמדות מתקבלת. שדות נוספים, כולם `null` כשלא מולאו: `registrationOpensAt` ו-`applyUntil` (`YYYY-MM-DD`), `closedNote` (עד 300 תווים), `seats` (מספר), `applyNote` (Markdown מצומצם כמו `richDescription`).

```json
{ "items": [
  { "id": 4, "name": "מחזור חורף", "year": 2027, "startDate": "2027-10-12", "weekday": 2,
    "status": "SOON", "registrationOpensAt": "2027-09-01", "closedNote": "ההרשמה תיפתח בקרוב", "applyUntil": "2027-10-01", "seats": 25, "applyNote": "## חשוב לדעת\n- …",
    "subtitle": null, "shortDescription": "…", "richDescription": "## …", "audienceNote": null, "uniqueTrait1": null, "uniqueTrait2": null, "editUrl": "/scholarships/4" },
  { "id": 3, "name": "מחזור קיץ", "year": 2027, "startDate": "2027-03-09", "weekday": 2,
    "status": "OPEN", "registrationOpensAt": null, "closedNote": null, "applyUntil": "2027-03-01", "seats": null, "applyNote": null,
    "subtitle": null, "shortDescription": "…", "richDescription": "## …", "audienceNote": null, "uniqueTrait1": null, "uniqueTrait2": null, "editUrl": "/scholarships/3" }
] }
```

הגשה למחזור שאינו `OPEN` מחזירה `409 REGISTRATION_CLOSED`, כמו קודם.

שדות התוכן נוספו ב-15.12 (תוספת בלבד). `shortDescription` ו-`richDescription` תמיד מלאים, כי אי אפשר לפתוח הרשמה בלי תוכן. `richDescription` הוא Markdown מצומצם, בדיוק כמו בסדנאות (ראו למעלה). לא להעביר HTML.

**`questions` (נוסף ב-22.12, תוספת בלבד):** שאלות טופס ההגשה של המחזור, כפי שהוגדרו ב-CRM (לשונית "שאלות מועמדות"). מערך ריק = אין שאלות מובנות, והטופס נשאר שדה טקסט חופשי אחד (`answers`). כל שאלה: `{ "id": 7, "text": "…", "type": "TEXT | SINGLE_CHOICE | MULTI_CHOICE", "required": true, "options": [{ "id": 11, "label": "…" }] }`, בסדר התצוגה. `options` ריק בשאלת `TEXT`.

`weekday`: 0 ראשון עד 6 שבת. `startDate` ו-`weekday` יכולים להיות `null`. את `id` רואים גם ב-CRM בכרטיס המחזור ("מספר המחזור לבונה האתר").

### `POST /scholarships/cycles/{id}/apply`

```json
{ "phone": "050-0000000", "answers": "טקסט חופשי, לא חובה" }
```

- `answers`: טקסט חופשי עד 4000 תווים. במחזור בלי `questions` זה השדה היחיד. במחזור עם שאלות הוא נשמר כ"הערות נוספות" (לא חובה).
- `responses` (נוסף ב-22.12): במחזור עם `questions`, תשובה לכל שאלה: `[{ "questionId": 7, "textValue": "…" }, { "questionId": 8, "optionId": 11 }, { "questionId": 9, "optionIds": [12, 13] }]`. `TEXT` משתמש ב-`textValue`, `SINGLE_CHOICE` ב-`optionId`, `MULTI_CHOICE` ב-`optionIds`. שאלת חובה בלי תשובה, או אפשרות לא תקפה, מחזירה `422 ANSWERS_INVALID` עם `error.details.errors` (מפתח = `questionId`, ערך = הודעה להצגה ליד השאלה).
- תשובה `201 {"ok":true,"message":"…"}`. את `message` מציגים בסוף התהליך. ה-CRM שולח לחבר גם הודעה.

| קוד | מתי |
|---|---|
| `NOT_A_MEMBER` 404 | הטלפון לא של חבר |
| `ANSWERS_INVALID` 422 | תשובות חסרות או לא תקפות (ראו `responses`) |
| `ALREADY_APPLIED` 409 | כבר הוגשה מועמדות למחזור הזה |
| `REGISTRATION_CLOSED` 409 | ההרשמה למחזור סגורה |
| `NOT_FOUND` 404 | אין מחזור כזה |
| `BLOCKED` 409 | סיבה אחרת. להציג את ההודעה |

### `POST /scholarships/reminder`

`{ "phone": "050-0000000" }`. תשובה `201 {"ok":true,"message":"…"}`, גם אם החבר כבר ביקש. שגיאות: `NOT_A_MEMBER`, `BLOCKED`.

## תכנית אלו לאלו (נוסף ב-25.12, תוספת בלבד)

כמו תכנית המלגות: דף תכנית עם כפתור "הגשת מועמדות". שניהם לחברים בלבד, בזיהוי לפי טלפון.

### `GET /mutual/cycles`

כל המחזורים שפורסמו באתר (ב-CRM: "פרסם באתר"), בכל ארבעת המצבים. טיוטות לא מוחזרות.

```json
{ "items": [ {
  "id": 2, "name": "אלו לאלו", "year": 2027, "startDate": "2027-01-10",
  "status": "OPEN", "registrationOpensAt": null, "closedNote": null, "applyUntil": "2026-12-31",
  "seats": 40, "applyNote": null, "plannedSessions": 8, "scholarshipAmount": 1200,
  "questions": [ { "id": 7, "text": "…", "type": "TEXT", "required": true, "options": [] } ],
  "subtitle": null, "shortDescription": "…", "richDescription": "## …", "audienceNote": null, "uniqueTrait1": null, "uniqueTrait2": null,
  "editUrl": "/mutual/2"
} ] }
```

- `status`: `SOON` בקרוב, `OPEN` הרשמה פתוחה (הגשה מתקבלת רק בו), `RUNNING` פעיל, `FINISHED` הסתיים.
- `seats` הוא מספר המקומות במחזור. `shortDescription` ו-`richDescription` תמיד מלאים (Markdown מצומצם, כמו במלגות; לא להעביר HTML). שאר השדות `null` כשלא מולאו.
- אין `weekday`. אין טופס "תזכירו לי" (בניגוד למלגות).

### `POST /mutual/cycles/{id}/apply`

`{ "phone": "050-0000000", "responses": [...], "answers": "הערות, לא חובה" }`

- `responses`: אותו מבנה כמו במלגות (`textValue` / `optionId` / `optionIds`). שאלת חובה בלי תשובה: `422 ANSWERS_INVALID` עם `error.details.errors`.
- `answers`: טקסט חופשי עד 3000 תווים, נשמר כ"הערות נוספות".
- תשובה `201 {"ok":true,"message":"…"}`. ה-CRM שולח לחבר גם הודעה.
- שגיאות: `NOT_A_MEMBER` 404, `ANSWERS_INVALID` 422, `ALREADY_APPLIED` 409 (כבר הגיש או כבר משתתף), `REGISTRATION_CLOSED` 409, `NOT_FOUND` 404, `BLOCKED` 409.

## צא ולמד: מועדון, סדרות והצבעות

כולם מזהים חבר לפי טלפון (`NOT_A_MEMBER`, `BLOCKED` כמו בשאר הנתיבים). תוספת בלבד, בגרסה v1.

- `GET /study/series`: כל הסדרות שאינן טיוטה: **פתוחות להרשמה, מתקיימות כעת ונסגרו**. `status`: `OPEN` (פתוחה להרשמה), `RUNNING` (מתקיימת כעת), `FINISHED` (נסגרה); `registrationOpen` נכון רק ב-`OPEN`; `endDate` רק בסדרה שנסגרה. הרשמה אפשרית רק ל-`OPEN`, ואחרת `409 REGISTRATION_BLOCKED`. **שינוי מהנוסח הקודם:** עד 17.12 הוחזרו רק פתוחות, ולכן האתר צריך לסנן לפי `status`. `{items:[{id,status,registrationOpen,endDate,name,year,seasonLabel,weekday,startDate,startTime,endTime,sessionsCount,lecturerName,pageUrl,cardImage,image,description,participationGrant,minAge,maxAge}]}`. הכול מוזן ב-CRM בכרטיס הסדרה. `startTime`/`endTime` בפורמט `HH:mm`, `description` טקסט עם פסקאות מופרדות בשורה ריקה, `participationGrant` בש"ח (המלגה שמוצגת בכרטיס). שדות שלא הוזנו מוחזרים `null`. תוספת בלבד.
- **תמונות סדרה (31.12.2026, תוספת בלבד):** בכל סדרה `cardImage` (3:4) ו-`image` (3:2), נתיב או `null`: `/study/series/{id}/images/card|main?v=…`. מביאים אותן כמו תמונות פעילות (`GET` עם המפתח). טיוטה או סדרה שהוסרה: `404`.
- `POST /study/club/apply` `{phone, answers?}`: מועמדות למועדון. `201 {ok,message}`. `409 DUPLICATE` כשכבר ממתינה, `409 ALREADY_MEMBER` לחבר מועדון.
- **תוספות (24.12.2026, תוספת בלבד):** בכל סדרה `registrationOpen` נקבע גם לפי "רישום פתוח / סגור" שהצוות מגדיר בכרטיס, ו-`questions` (שאלות הרשמה, אותו מבנה כמו שאלות מחזור מלגות). ב-`register` אפשר לשלוח גם `responses` (אותו מבנה כמו ב-`/scholarships/cycles/:id/apply`); שאלת חובה בלי תשובה מחזירה `422 ANSWERS_INVALID`. סדרה מופיעה באתר רק אחרי שפורסמה (נדרשים פרטי בסיס ותיאור לאתר).
- `POST /study/series/:id/register` `{phone}`: הרשמה, שממתינה לאישור ידני. `409 NOT_CLUB_MEMBER` למי שאינו חבר מועדון (להציג את ההודעה, עם הפניה להגשת מועמדות), `409 REGISTRATION_BLOCKED` לסדרה סגורה, סדרה אחרת באותו זמן, או גיל שלא מתאים. להציג את `error.message`.
- `GET /study/votes`: מה פתוח להצבעה: `{options:[{id,name}],topics:[{id,name}],ideas:[{id,name,description}]}`. `ideas` (נוסף ב-25.12, תוספת בלבד) הם "רעיונות לסדרות חדשות": מצביעים עליהם כמו על שאר הפריטים, עם `itemIds` ב-`POST /study/votes`. `description` הוא הטקסט החופשי של הרעיון, או `null`.
- `POST /study/votes` `{phone, itemIds:[…], freeTitle?, freeText?}`: הצבעה של חבר מועדון בלבד (`409 NOT_CLUB_MEMBER`).

## בקשת הצטרפות

`GET /join/options` מחזיר את שדות החובה ואת אפשרויות הבחירה (`value` לשליחה, `label` להצגה). בשדה `community` שולחים את הטקסט עצמו.

**הרשימות לפי טופס האתר (17.12).** מומלץ לבנות את הבחירות ישירות מ-`/join/options`:

| שדה | ערכים (value ← תווית) |
|---|---|
| `maritalStatus` | `SINGLE` רווק/ה, `MARRIED` נשוי/נשואה, `DIVORCED_NO_CHILDREN` גרוש/ה ללא ילדים, `DIVORCED_WITH_CHILDREN` גרוש/ה + ילדים, `OTHER` אחר |
| `howHeard` | `FRIEND` חברים, `SOCIAL` רשתות חברתיות, `ORGANIZATION` המלצת איש מקצוע / ארגון אחר, `OTHER` אחר |
| `community` (טקסט) | ליטאית, חסידית, ספרדית, חב"ד, חוזרים בתשובה, אחר |

שולחים את ה-`value` ולא את התווית. ערך לא מוכר ב-`maritalStatus` או ב-`howHeard` מחזיר `400`. את `howHeard` לא כותבים גם בטקסט החופשי.

`POST /join`

| שדה | חובה | הערות |
|---|---|---|
| `firstName`, `lastName` | כן | עד 60 תווים |
| `birthDate` | כן | `YYYY-MM-DD` |
| `phone` | כן | 9 עד 12 ספרות. מקפים ורווחים מותרים |
| `nationalId` | לא | 5 עד 9 ספרות |
| `email` | לא | |
| `gender`, `maritalStatus`, `howHeard` | לא | ערכים מ-`/join/options` |
| `preferredChannel` | לא | `SMS` (ברירת מחדל) או `EMAIL` |
| `childrenCount` | לא | 0 עד 30 |
| `community`, `elementarySchool`, `highSchool` | לא | |
| `whyJoin`, `anythingElse` | לא | עד 3000 תווים |
| `website` | | **שדה פיתיון:** להוסיף לטופס שדה מוסתר בשם זה ולהעביר את ערכו. אדם לא ימלא אותו |

תשובה `201 {"ok":true,"message":"…"}`. **תוצאת הסינון לא מוחזרת**, ואין להציג לפונה שום רמז לה.

## בקשת סיוע

`POST /aid-requests` עם `{ "phone", "category", "description" }`. מיועד לחברים בלבד.

| `category` | הדף באתר |
|---|---|
| `SUPPORT` | תמיכה וליווי |
| `RIGHTS` | סיוע במיצוי זכויות |
| `PSYCH_EXTERNAL` | טיפולים פסיכולוגיים |
| `HEALTH` | ייעוץ בנושאי בריאות |
| `FAMILY_MEDIATION` | גישור מול בני משפחה |
| `BUREAUCRATIC` | הפנינג בירוקרטיה |

תשובה `201 {"ok":true,"message":"…"}`. `description` עד 3000 תווים. אותה רשימה זמינה ב-`GET /aid-requests/categories`.

**שאלות לפי קטגוריה (נוסף ב-16.12, תוספת בלבד).** ב-CRM אפשר להגדיר שאלות לכל קטגוריה. כל פריט ב-`categories` כולל `questions`, לפי סדר ההצגה:

```json
{ "value": "RIGHTS", "label": "סיוע במיצוי זכויות",
  "questions": [ { "id": 4, "text": "…", "type": "SINGLE_CHOICE", "required": true, "options": ["…", "…"] } ] }
```

`type`: `TEXT`, `SINGLE_CHOICE`, `MULTI_CHOICE`. את התשובות שולחים ב-`POST /aid-requests` בשדה `answers`:

```json
"answers": [ { "questionId": 4, "value": "…" }, { "questionId": 5, "value": ["…", "…"] } ]
```

`description` נשאר חובה. תשובת בחירה חייבת להיות זהה לאחת מ-`options`. כששולחים `answers` (גם ריק) נבדקות שאלות החובה; שגיאה חוזרת כ-`400 VALIDATION` עם `fields.answers`.

## יצירת קשר

`POST /contact`

| שדה | חובה |
|---|---|
| `name`, `message` | כן. ההודעה עד 3000 תווים |
| `phone` או `email` | לפחות אחד |
| `consent` | כן, `true` (צ'קבוקס האישור) |
| `website` | שדה פיתיון, כמו בהצטרפות |

## דפים שנשארים ב-CRM

האתר רק מקשר אליהם. את שאר הקישורים האישיים (אישור וביטול השתתפות, ראיון, שאלון) ה-CRM שולח בהודעות.

| דף | כתובת | מצב |
|---|---|---|
| "האירועים שאני רשום/ה אליהם" (קישור בפוטר) | `/my-events` | **סגור בשרת אמיתי** עד שיהיה שולח קודי אימות. כולל את אזור צא ולמד האישי (יתרת נקודות, קטלוג שוברים ומימוש): הכול בדף של ה-CRM, ואין לזה ממשק לאתר. האתר רק מקשר |

## עוד לא קיים בממשק

- שדות שיווקיים נוספים. **הוחלט שגם הם ינוהלו ב-CRM.** אחרי שתתקבל רשימת השדות הם יתווספו לתשובות של `/activities`, כתוספת בגרסה 1.
- עדכון יזום מה-CRM לאתר: **הוחלט שלא יהיה.** האתר מושך את הנתונים, והמידע שהאתר שולח (רישום, הצטרפות, סיוע, קשר, הצבעות, מועמדויות) נכנס ל-CRM באותו רגע, בלי פעולה אצלנו. מומלץ מטמון של דקות בודדות ברשימות, **ובלי מטמון** בבדיקה וברישום.

## בדיקה מקומית (למפתחי ה-CRM)

בהדגמה, בלי `SITE_API_KEY`, הממשק פתוח. כדי לבדוק עם מפתח מגדירים `SITE_API_KEY` (32 תווים לפחות). בשרת אמיתי בלי מפתח הממשק סגור.
