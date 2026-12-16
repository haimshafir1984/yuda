import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { resetDb } from './helpers';

/** לשונית הנוכחות: כמה צריך לסמן בכל מפגש וכמה סומנו */
const app = createApp();
const api = () => request(app);
beforeEach(async () => { await resetDb(); });

describe('מצב סימון הנוכחות של מפגש', () => {
  it('סימון חלקי ומלא', async () => {
    const w = (await api().post('/api/workshops').send({ kind: 'WORKSHOP', name: 'סדנה בדויה', startDate: '2026-01-05' }).expect(201)).body;
    const ids: number[] = [];
    for (const n of [1, 2]) {
      const m = (await api().post('/api/members').send({ firstName: 'בדוי', lastName: `${n}`, phone: `050-111000${n}` }).expect(201)).body;
      ids.push((await api().post(`/api/workshops/${w.id}/registrations`).send({ memberId: m.id }).expect(201)).body.id);
    }
    const first = async () => (await api().get(`/api/workshops/${w.id}/sessions`).expect(200)).body[0];
    const s = await first();
    expect(s).toMatchObject({ expectedCount: 2, markedCount: 0 });
    await api().put(`/api/sessions/${s.id}/attendance`).send({ registrationId: ids[0], status: 'PRESENT' }).expect(200);
    expect(await first()).toMatchObject({ expectedCount: 2, markedCount: 1 });
  });
});
