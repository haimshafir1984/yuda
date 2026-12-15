import { Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { UploadButton } from '../../components/FileUpload';
import { useAction } from '../../components/toast';
import { Button, Card, Checkbox, Field, InlineAlert, Input, Textarea } from '../../components/ui';
import { api, ApiError } from '../../lib/api';
import type { Workshop } from '../../lib/types';
import RichTextField from './RichTextField';
import SessionTexts from './SessionTexts';
import { useQueryClient } from '@tanstack/react-query';

/** תמונה אחת: תצוגה, העלאה והסרה. השמירה מיידית */
function ImageField({ w, kind, label, hint }: { w: Workshop; kind: 'card' | 'main' | 'facilitator'; label: string; hint: string }) {
  const qc = useQueryClient();
  const fileId = { card: w.cardImageFileId, main: w.imageFileId, facilitator: w.facilitatorImageFileId }[kind];
  const path = `/workshops/${w.id}/images/${kind}`;
  const remove = useAction(() => api.del(path), { success: 'התמונה הוסרה' });
  return (
    <div>
      <p className="mb-1 text-sm font-medium text-slate-700">{label}</p>
      {fileId ? (
        <img src={`/api${path}?v=${fileId}`} alt={label} className="mb-2 max-h-44 rounded-md border border-slate-200" />
      ) : (
        <p className="mb-2 rounded-md border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">אין תמונה</p>
      )}
      <div className="flex flex-wrap items-start gap-2">
        <UploadButton path={path} accept="image/png,image/jpeg" label={fileId ? 'החלפת תמונה' : 'העלאת תמונה'} onDone={() => qc.invalidateQueries()} />
        {fileId && (
          <Button size="sm" variant="ghost" loading={remove.isPending} onClick={() => remove.mutate(undefined)}>
            <Trash2 className="size-4" aria-hidden /> הסרה
          </Button>
        )}
      </div>
      <p className="mt-1 text-xs text-slate-500">{hint}</p>
    </div>
  );
}

export default function WorkshopContentTab({ w }: { w: Workshop }) {
  const event = w.kind === 'EVENT';
  const host = event ? 'האמן' : 'המנחה';
  const init = () => ({
    subtitle: w.subtitle ?? '', description: w.description ?? '',
    facilitatorBio: w.facilitatorBio ?? '', facilitatorLink: w.facilitatorLink ?? '', facilitatorIsMember: w.facilitatorIsMember,
    location: w.location ?? '', audienceNote: w.audienceNote ?? '', uniqueTrait1: w.uniqueTrait1 ?? '', uniqueTrait2: w.uniqueTrait2 ?? '',
    shortDescription: w.shortDescription ?? '', richDescription: w.richDescription ?? '', priceNote: w.priceNote ?? '',
    bringNote: w.bringNote ?? '', facilitatorRole: w.facilitatorRole ?? '',
  });
  const [v, setV] = useState(init);
  const [errors, setErrors] = useState<Record<string, string>>({});
  useEffect(() => setV(init()), [w.subtitle, w.description, w.facilitatorBio, w.facilitatorLink, w.facilitatorIsMember, w.location, w.audienceNote, w.uniqueTrait1, w.uniqueTrait2, w.shortDescription, w.richDescription, w.priceNote, w.bringNote, w.facilitatorRole]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = <K extends keyof typeof v>(k: K, val: (typeof v)[K]) => {
    setV((p) => ({ ...p, [k]: val }));
    setErrors((p) => ({ ...p, [k]: '' }));
  };
  const mut = useAction(() => api.put<Workshop>(`/workshops/${w.id}`, v), {
    success: 'התוכן נשמר',
    silentCodes: ['VALIDATION'],
    onError: (e: ApiError) => e.code === 'VALIDATION' && setErrors(e.fields),
  });

  return (
    <Card className="space-y-5 p-5">
      <InlineAlert tone="blue">התוכן כאן מוצג בדף הפעילות באתר. שם הפעילות ושם {host} נערכים בלשונית "פרטים כלליים".</InlineAlert>
      <div className="grid gap-5 sm:grid-cols-3">
        <ImageField w={w} kind="card" label="תמונת כרטיס" hint="לאורך, ביחס 3:4" />
        <ImageField w={w} kind="main" label="תמונה ראשית" hint="JPG או PNG, עד 10MB. לרוחב, ביחס 3:2, הנושא במרכז" />
        <ImageField w={w} kind="facilitator" label={`תמונת ${host}`} hint="JPG או PNG. מומלץ תמונה ריבועית" />
      </div>
      <form noValidate className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (!mut.isPending) mut.mutate(undefined); }}>
        <Field label="כותרת משנה" error={errors.subtitle}><Input value={v.subtitle} onChange={(e) => set('subtitle', e.target.value)} /></Field>
        <Field label="תיאור" error={errors.description}><Textarea value={v.description} onChange={(e) => set('description', e.target.value)} /></Field>
        <Field label="תיאור קצר" hint={`פסקה אחת, לפתיחת העמוד ולכרטיס. ${v.shortDescription.length}/400`} error={errors.shortDescription}>
          <Textarea className="min-h-16" maxLength={400} value={v.shortDescription} onChange={(e) => set('shortDescription', e.target.value)} />
        </Field>
        <RichTextField label="תיאור מעוצב לגוף העמוד" value={v.richDescription} onChange={(t) => set('richDescription', t)} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="מחיר כטקסט" hint='למשל "450 ש״ח לכל הסדנה"' error={errors.priceNote}>
            <Input maxLength={120} value={v.priceNote} onChange={(e) => set('priceNote', e.target.value)} />
          </Field>
          <Field label="מה להביא" error={errors.bringNote}>
            <Input maxLength={200} value={v.bringNote} onChange={(e) => set('bringNote', e.target.value)} />
          </Field>
          <Field label={`תפקיד ${host}`} hint='למשל "אמנית עץ"' error={errors.facilitatorRole}>
            <Input maxLength={80} value={v.facilitatorRole} onChange={(e) => set('facilitatorRole', e.target.value)} />
          </Field>
        </div>
        <Field label={`על ${host}`} hint={`תיאור קצר. ${v.facilitatorBio.length}/600`} error={errors.facilitatorBio}>
          <Textarea className="min-h-20" maxLength={600} value={v.facilitatorBio} onChange={(e) => set('facilitatorBio', e.target.value)} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={`קישור לאתר ${host}`} hint="מתחיל ב-https://" error={errors.facilitatorLink}>
            <Input ltr type="url" value={v.facilitatorLink} onChange={(e) => set('facilitatorLink', e.target.value)} />
          </Field>
          <Field label="מקום" hint="רק כשהפעילות לא בחצר" error={errors.location}>
            <Input maxLength={120} value={v.location} onChange={(e) => set('location', e.target.value)} />
          </Field>
          <Field label="למי זה מתאים" hint='למשל "לאנשים עם ניסיון בציור"' error={errors.audienceNote} className="sm:col-span-2">
            <Input maxLength={150} value={v.audienceNote} onChange={(e) => set('audienceNote', e.target.value)} />
          </Field>
          <Field label="מאפיין ייחודי 1" hint="לא חובה. מוצג בדף הפעילות באתר" error={errors.uniqueTrait1}>
            <Input maxLength={150} value={v.uniqueTrait1} onChange={(e) => set('uniqueTrait1', e.target.value)} />
          </Field>
          <Field label="מאפיין ייחודי 2" hint="לא חובה. מוצג בדף הפעילות באתר" error={errors.uniqueTrait2}>
            <Input maxLength={150} value={v.uniqueTrait2} onChange={(e) => set('uniqueTrait2', e.target.value)} />
          </Field>
        </div>
        <Checkbox label={`${host} משלנו (תגית "המנחה משלנו!" באתר)`} checked={v.facilitatorIsMember} onChange={(c) => set('facilitatorIsMember', c)} />
        <div><Button type="submit" variant="primary" loading={mut.isPending}>שמירה</Button></div>
      </form>
      <SessionTexts workshopId={w.id} />
    </Card>
  );
}
