import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { loadKey, valueOn } from '../src/services/studyPointsService';
import { resetDb } from './helpers';

/** מפתח צבירת הנקודות של צא ולמד: עריכה שחלה מהיום והלאה בלבד */
const api = () => request(createApp());
beforeEach(async () => { await resetDb(); });

describe('מפתח צבירת נקודות', () => {
  it('ברירות מחדל, עריכה שנכנסת לתוקף מהיום, ושמירת הערך הקודם לתאריכים שעברו', async () => {
    const before = (await api().get('/api/study/points/key')).body;
    expect(before.perAction.find((r: { name: string }) => r.name === 'attendance').points).toBe(10);
    expect(before.misc.map((r: { name: string }) => r.name)).toEqual(['launch', 'feedback']);
    const after = (await api().put('/api/study/points/key').send({ name: 'attendance', value: 12 })).body;
    expect(after.perAction.find((r: { name: string }) => r.name === 'attendance').points).toBe(12);
    const h = await loadKey();
    expect(valueOn(h, 'attendance', '2000-01-01')).toBe(10); // לפני השינוי: הערך הקודם
    expect(valueOn(h, 'attendance', '2999-01-01')).toBe(12);
  });
  it('ערך שלילי נדחה', async () => {
    expect((await api().put('/api/study/points/key').send({ name: 'launch', value: -1 })).status).toBe(400);
  });
});
