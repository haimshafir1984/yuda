import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useAction } from '../../components/toast';
import { Button, Card, Field, InlineAlert, Input, Textarea } from '../../components/ui';
import { api } from '../../lib/api';
import RichTextField from '../workshops/RichTextField';
import { CycleDetail } from './types';

/** תוכן לאתר: מוצג בדף המחזור באתר. תיאור קצר ותיאור מעוצב הם תנאי לפרסום */
export default function ContentTab({ c, canEdit }: { c: CycleDetail; canEdit: boolean }) {
  const qc = useQueryClient();
  const [v, setV] = useState({
    subtitle: c.content.subtitle ?? '', shortDescription: c.content.shortDescription ?? '', richDescription: c.content.richDescription ?? '',
    audienceNote: c.content.audienceNote ?? '', uniqueTrait1: c.content.uniqueTrait1 ?? '', uniqueTrait2: c.content.uniqueTrait2 ?? '',
    registrationOpensAt: c.content.registrationOpensAt ?? '', applyUntil: c.content.applyUntil ?? '', closedNote: c.content.closedNote ?? '', seats: c.content.seats === null ? '' : String(c.content.seats), applyNote: c.content.applyNote ?? '',
  });
  const set = (k: keyof typeof v, val: string) => setV((p) => ({ ...p, [k]: val }));
  const save = useAction(() => api.put(`/scholarships/cycles/${c.id}`, { ...v, seats: v.seats === '' ? null : Number(v.seats), registrationOpensAt: v.registrationOpensAt || null, applyUntil: v.applyUntil || null }), { success: 'התוכן נשמר', onSuccess: () => qc.invalidateQueries() });
  const complete = !!c.content.shortDescription && !!c.content.richDescription;
  return (
    <Card className="space-y-4 p-5">
      {complete
        ? <InlineAlert tone="green">התוכן הנדרש לפרסום מולא.</InlineAlert>
        : <InlineAlert>אי אפשר לפרסם את המחזור באתר לפני שממלאים תיאור קצר ותיאור מעוצב. תמונות עוד לא נתמכות כאן.</InlineAlert>}
      <form noValidate className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (canEdit && !save.isPending) save.mutate(undefined); }}>
        <Field label="כותרת משנה"><Input disabled={!canEdit} maxLength={150} value={v.subtitle} onChange={(e) => set('subtitle', e.target.value)} /></Field>
        <Field label="תיאור קצר" required hint={`פסקה אחת, לפתיחת העמוד. ${v.shortDescription.length}/400`}>
          <Textarea disabled={!canEdit} className="min-h-16" maxLength={400} value={v.shortDescription} onChange={(e) => set('shortDescription', e.target.value)} />
        </Field>
        <RichTextField label="תיאור מעוצב לגוף העמוד (חובה)" value={v.richDescription} onChange={(t) => set('richDescription', t)} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="למי זה מתאים" className="sm:col-span-2"><Input disabled={!canEdit} maxLength={150} value={v.audienceNote} onChange={(e) => set('audienceNote', e.target.value)} /></Field>
          <Field label="מאפיין ייחודי 1" hint="לא חובה"><Input disabled={!canEdit} maxLength={150} value={v.uniqueTrait1} onChange={(e) => set('uniqueTrait1', e.target.value)} /></Field>
          <Field label="מאפיין ייחודי 2" hint="לא חובה"><Input disabled={!canEdit} maxLength={150} value={v.uniqueTrait2} onChange={(e) => set('uniqueTrait2', e.target.value)} /></Field>
        </div>
        <h3 className="pt-2 text-sm font-semibold text-slate-900">אזור ההרשמה באתר</h3>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="ההרשמה נפתחת ב" hint="לא חובה"><Input type="date" disabled={!canEdit} value={v.registrationOpensAt} onChange={(e) => set('registrationOpensAt', e.target.value)} /></Field>
          <Field label="הגשת מועמדות עד" hint="לא חובה"><Input type="date" disabled={!canEdit} value={v.applyUntil} onChange={(e) => set('applyUntil', e.target.value)} /></Field>
          <Field label="מספר מקומות" hint="לא חובה"><Input type="number" min={0} disabled={!canEdit} value={v.seats} onChange={(e) => set('seats', e.target.value)} /></Field>
        </div>
        <Field label="טקסט כשההרשמה סגורה" hint={`לא חובה. ${v.closedNote.length}/300`}><Textarea disabled={!canEdit} className="min-h-16" maxLength={300} value={v.closedNote} onChange={(e) => set('closedNote', e.target.value)} /></Field>
        <RichTextField label="מה חשוב לדעת לפני שנרשמים" value={v.applyNote} onChange={(t) => set('applyNote', t)} />
        {canEdit && <div><Button type="submit" variant="primary" loading={save.isPending}>שמירה</Button></div>}
      </form>
    </Card>
  );
}
