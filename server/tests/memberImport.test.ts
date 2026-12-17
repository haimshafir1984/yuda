import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { normalizePhone } from '../src/lib/phone';
import { prisma } from '../src/db';
import { importMembers, parseCsv } from '../src/services/memberImport';
import { resetDb } from './helpers';

/** ייבוא רשימת חברים קיימת (נתונים בדויים בלבד) ונרמול טלפון */
const app = createApp();
const api = () => request(app);
const year = new Date().getFullYear();

beforeEach(async () => { delete process.env.SITE_API_KEY; await resetDb(); });

describe('נרמול טלפון', () => {
  it.each([
    ['0525700920', '0525700920'],
    ['525700920', '0525700920'], // גיליון שמוריד את ה-0 מההתחלה
    ['052-570-0920', '0525700920'],
    ['+972 52-570-0920', '0525700920'],
    ['972525700920', '0525700920'],
    ['031234567', '031234567'],
    ['31234567', '031234567'], // קווי בלי 0
    ['12345', '12345'], // לא מנחשים
    ['', ''],
  ])('%s -> %s', (raw, expected) => expect(normalizePhone(raw)).toBe(expected));

  it('חבר שנשמר עם 0 נמצא גם כשהגולש מקליד בלי 0, ולהפך', async () => {
    await api().post('/api/members').send({ firstName: 'בדוי', lastName: 'טלפון', phone: '0525700920' }).expect(201);
    const w = (await api().post('/api/workshops').send({ kind: 'EVENT', name: 'בדוי', startDate: '2030-01-01', startTime: '18:00' }).expect(201)).body;
    await api().post(`/api/workshops/${w.id}/publish`).expect(200);
    for (const phone of ['525700920', '052-570-0920', '+972525700920'])
      await api().post(`/api/site/v1/activities/${w.id}/check`).send({ phone }).expect(200);
    await prisma.member.updateMany({ data: { phoneNormalized: '525700920' } }); // רשומה ישנה שנשמרה בלי 0
    await api().post(`/api/site/v1/activities/${w.id}/check`).send({ phone: '0525700920' }).expect(404);
  });
});

describe('קריאת CSV', () => {
  it('מסיר BOM, מזהה מפריד, ושומר שדות עם פסיק ושורה חדשה בתוך מירכאות', () => {
    const rows = parseCsv('﻿א;ב;ג\r\n1;"x;y";"שורה\nשנייה"\r\n');
    expect(rows).toEqual([['א', 'ב', 'ג'], ['1', 'x;y', 'שורה\nשנייה']]);
    expect(parseCsv('a,b\n"1,5","he said ""hi"""\n')[1]).toEqual(['1,5', 'he said "hi"']);
  });
});

const HEADER = 'סטטוס,שם פרטי,שם משפחה,תעודת זהות,טלפון,מייל,תאריך לידה,מין,סטטוס משפחתי,ילדים,תאריך הצטרפות,הערות';
const csv = (...lines: string[]) => [HEADER, ...lines].join('\n');

describe('ייבוא חברים', () => {
  it('חבר תקין: טלפון מושלם, שנת לידה, מגדר, ילדים, וה"לא" הופך ל-0. תעודת זהות לא נשמרת', async () => {
    const r = await importMembers(csv('חבר פעיל,דנה,בדויה,111111118,525700901,dana@example.com,12/02/1998,נקבה,רווק/ה,לא,05/12/2025,'), { apply: true });
    expect(r.created).toBe(1);
    const m = await prisma.member.findFirstOrThrow();
    expect(m).toMatchObject({ firstName: 'דנה', lastName: 'בדויה', phone: '0525700901', phoneNormalized: '0525700901', email: 'dana@example.com', birthYear: 1998, gender: 'FEMALE', maritalStatus: 'SINGLE', childrenCount: 0, status: 'ACTIVE', preferredChannel: 'SMS' });
    expect(m.nationalId).toBeNull();
    expect(m.joinDate.toISOString().slice(0, 10)).toBe('2025-12-05');
    expect(r.fixed.phoneZeroAdded).toBe(1);
  });

  it('בדיקה מקדימה לא כותבת כלום, והריצה הבאה על אותו קובץ לא יוצרת כפילויות', async () => {
    const file = csv('חבר פעיל,דנה,בדויה,,0525700901,,,נקבה,,,,', 'חבר לא פעיל,רן,בדוי,,0525700902,,,זכר,,,,');
    const dry = await importMembers(file, { apply: false });
    expect(dry).toMatchObject({ created: 2, applied: false });
    expect(await prisma.member.count()).toBe(0);
    expect((await importMembers(file, { apply: true })).created).toBe(2);
    const again = await importMembers(file, { apply: true });
    expect(again).toMatchObject({ created: 0, alreadyExist: 2 });
    expect(await prisma.member.count()).toBe(2);
    expect((await prisma.member.findFirstOrThrow({ where: { firstName: 'רן' } })).status).toBe('INACTIVE');
  });

  it('חבר שהוסר: ייבוא חוזר לא יוצר אותו מחדש, מדווח עליו, ומחזיר רק בבקשה', async () => {
    const file = csv('חבר פעיל,דנה,בדויה,,0525700901,,,נקבה,,,,', 'חבר פעיל,רן,בדוי,,0525700902,,,זכר,,,,');
    await importMembers(file, { apply: true });
    const dana = await prisma.member.findFirstOrThrow({ where: { firstName: 'דנה' } });
    await prisma.member.update({ where: { id: dana.id }, data: { hiddenAt: new Date() } });

    const again = await importMembers(file, { apply: true });
    expect(again).toMatchObject({ created: 0, alreadyExist: 1, removedInFile: 1, restored: 0 });
    expect(await prisma.member.count({ where: { hiddenAt: { not: null } } })).toBe(1);
    expect(await prisma.member.count()).toBe(1);

    const dry = await importMembers(file, { apply: false, restoreRemoved: true });
    expect(dry).toMatchObject({ created: 0, removedInFile: 1, restored: 1 });
    expect(await prisma.member.count()).toBe(1);

    const back = await importMembers(file, { apply: true, restoreRemoved: true });
    expect(back).toMatchObject({ created: 0, restored: 1 });
    expect(await prisma.member.count()).toBe(2);
    expect(await prisma.member.count({ where: { hiddenAt: { not: null } } })).toBe(0);
  });

  it('דילוגים: צוות, סטטוס לא מוכר, קטין, בלי שם, בלי טלפון או טלפון שגוי', async () => {
    const r = await importMembers(csv(
      'חבר פעיל,עובד,צוות,,0525700911,,,זכר,,,,עובד',
      'חבר מרחוק,רחוק,בדוי,,0525700912,,,זכר,,,,',
      `חבר פעיל,צעיר,בדוי,,0525700913,,01/01/${year - 10},זכר,,,,`,
      'חבר פעיל,,בלי-שם,,0525700914,,,זכר,,,,',
      'חבר פעיל,בלי,טלפון,,,,,זכר,,,,',
      'חבר פעיל,טלפון,שגוי,,123,,,זכר,,,,',
      'חבר פעיל,תקין,בדוי,,0525700915,,,זכר,,,,',
    ), { apply: true });
    expect(r).toMatchObject({ rows: 7, created: 1 });
    expect(r.skipped).toMatchObject({ staff: 1, minors: 1, noName: 1, noPhone: 1, badPhone: 1 });
    expect(r.skipped.unmappedStatus).toEqual({ 'חבר מרחוק': 1 });
    expect((await prisma.member.findFirstOrThrow()).lastName).toBe('בדוי');
  });

  it('מיפוי סטטוס מפורש מכניס סטטוס שלא מוכר', async () => {
    const r = await importMembers(csv('חבר מרחוק,רחוק,בדוי,,0525700912,,,זכר,,,,'), { apply: true, statusMap: { 'חבר מרחוק': 'INACTIVE' } });
    expect(r.created).toBe(1);
    expect((await prisma.member.findFirstOrThrow()).status).toBe('INACTIVE');
  });

  it('אותו אדם פעמיים בקובץ מתאחד. טלפון משותף לשמות שונים נכנס, ומסומן באזהרה', async () => {
    const r = await importMembers(csv(
      'חבר פעיל,דנה,בדויה,,0525700901,,,נקבה,,,,',
      'חבר פעיל,דנה,בדויה,,525700901,dana@example.com,,נקבה,,,,',
      'חבר פעיל,אחות,בדויה,,0525700901,,,נקבה,,,,',
    ), { apply: true });
    expect(r).toMatchObject({ created: 2, duplicatesInFile: 1 });
    expect(r.warnings.sharedPhone).toBe(2);
    expect((await prisma.member.findFirstOrThrow({ where: { firstName: 'דנה' } })).email).toBe('dana@example.com'); // השורה המאוחדת השלימה מייל
  });

  it('מיילים עם טעות כתיב נפסלים ונספרים, בלי להכשיל את החבר', async () => {
    const r = await importMembers(csv('חבר פעיל,דנה,בדויה,,0525700901,dana@gmail.con,,נקבה,,,,', 'חבר פעיל,רן,בדוי,,0525700902,ran@gmaik.com,,זכר,,,,', 'חבר פעיל,גל,בדוי,,0525700903,gal@example.com,,זכר,,,,'), { apply: true });
    expect(r.created).toBe(3);
    expect(r.fixed.emailDropped).toBe(2);
    expect((await prisma.member.findMany({ where: { email: { not: null } } })).map((m) => m.firstName)).toEqual(['גל']);
  });

  it('תאריך הצטרפות חסר מקבל את היום, ושנת לידה לא תקינה נשארת ריקה, ונספרים', async () => {
    const r = await importMembers(csv('חבר פעיל,דנה,בדויה,,0525700901,,31/02/1999,נקבה,,,,'), { apply: true });
    expect(r.fixed).toMatchObject({ joinDateMissing: 1, birthYearInvalid: 1 });
    expect((await prisma.member.findFirstOrThrow()).birthYear).toBeNull();
  });

  it('גיליון בפריסה אחרת: "סטטוס כרטיס", והסטטוס בעמודת "הערות", ומפריד נקודה-פסיק', async () => {
    const file = ['הערות;שם פרטי;שם משפחה;טלפון;תאריך לידה;מין', 'חבר פעיל;דנה;בדויה;525700901;12/02/1998;נקבה', 'עובדת;נועה;צוות;525700902;;נקבה'].join('\n');
    const r = await importMembers(file, { apply: true });
    expect(r).toMatchObject({ created: 1 });
    expect(r.skipped.staff).toBe(1);
  });

  it('כותרות חסרות מחזירות שגיאה ברורה, ובלי כותרת "שם משפחה" לא מייבאים', async () => {
    await expect(importMembers('שם פרטי,טלפון\nדנה,0525700901', { apply: true })).rejects.toThrow(/שם משפחה/);
    expect(await prisma.member.count()).toBe(0);
  });

  it('הדוח לא מכיל שמות, טלפונים או מיילים', async () => {
    const r = await importMembers(csv('חבר פעיל,דנה,בדויה,111111118,525700901,dana@gmail.con,12/02/1998,נקבה,,,,', 'חבר מרחוק,שמעון,בדוי,,0525700912,,,זכר,,,,'), { apply: false });
    const text = JSON.stringify(r);
    for (const secret of ['דנה', 'בדויה', '525700901', '111111118', 'dana@', 'שמעון']) expect(text).not.toContain(secret);
    expect(r.problemRows.length).toBeGreaterThan(0); // מספרי שורות בלבד
  });
});
