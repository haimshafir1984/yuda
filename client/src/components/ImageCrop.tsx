import { Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { ApiError } from '../lib/api';
import { uploadFile } from './FileUpload';

/** חיתוך תמונות לאתר: חלון חיתוך שנפתח בכל העלאה, עם תצוגה מקדימה של המקומות באתר */

type Pos = { x: number; y: number }; // איפה המסגרת עומדת, 0 עד 100
type View = { label: string; ratio: number; round?: boolean };
export type Spec = { label: string; w: number; h: number; hint: string; views: View[] };

export const IMAGE_SPECS = {
  card: {
    label: 'תמונת כרטיס', w: 1200, h: 1600,
    hint: 'גודל מומלץ: רוחב 1200, גובה 1600 פיקסלים, יחס 3:4. הנושא באמצע התמונה',
    views: [{ label: 'בכרטיס', ratio: 3 / 4 }, { label: 'בכרטיס בטלפון', ratio: 4 / 5 }],
  },
  main: {
    label: 'תמונה ראשית', w: 1800, h: 1200,
    hint: 'גודל מומלץ: רוחב 1800, גובה 1200 פיקסלים, יחס 3:2. הנושא באמצע התמונה',
    views: [{ label: 'בעמוד', ratio: 3 / 2 }, { label: 'בהרשמה במחשב', ratio: 3 / 4 }],
  },
  host: {
    label: 'תמונת המנחה', w: 800, h: 800,
    hint: 'גודל מומלץ: רוחב 800, גובה 800 פיקסלים, ריבוע. הפנים באמצע',
    views: [{ label: 'ליד השם', ratio: 1, round: true }],
  },
} satisfies Record<string, Spec>;

const START: Pos = { x: 50, y: 30 };
const cap = (n: number) => Math.min(100, Math.max(0, n));
const READ_ERROR = 'לא הצלחנו לקרוא את הקובץ. כדאי לשמור אותו כ-JPG ולנסות שוב';

/** החלק שמוצג, כחלקים מהתמונה (0 עד 1). צד אחד תמיד שלם */
export function frame(picture: number, place: number, pos: Pos) {
  const w = Math.min(1, place / picture);
  const h = Math.min(1, picture / place);
  return { w, h, x: ((1 - w) * pos.x) / 100, y: ((1 - h) * pos.y) / 100 };
}

/** הקובץ החתוך: בדיוק הגודל של השדה, בלי הגדלה */
export async function cutImage(file: Blob, spec: Spec, pos: Pos, name = 'image.jpg'): Promise<File> {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const f = frame(bmp.width / bmp.height, spec.w / spec.h, pos);
  const sw = bmp.width * f.w;
  const sh = bmp.height * f.h;
  const k = Math.min(1, spec.w / sw);
  const c = document.createElement('canvas');
  c.width = Math.round(sw * k);
  c.height = Math.round((c.width * spec.h) / spec.w);
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff'; // PNG שקוף הופך ל-JPG
  g.fillRect(0, 0, c.width, c.height);
  g.imageSmoothingQuality = 'high';
  g.drawImage(bmp, bmp.width * f.x, bmp.height * f.y, sw, sh, 0, 0, c.width, c.height);
  bmp.close();
  const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.88));
  if (!blob) throw new Error('לא הצלחנו לחתוך את התמונה');
  return new File([blob], name.replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg' });
}

function CropDialog({ file, spec, onDone, onClose, onError }: { file: File; spec: Spec; onDone: (cut: File) => void; onClose: () => void; onError: (m: string) => void }) {
  const [src, setSrc] = useState('');
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [pos, setPos] = useState<Pos>(START);
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const held = useRef<{ x: number; y: number; pos: Pos } | null>(null);

  useEffect(() => {
    const u = URL.createObjectURL(file);
    setSrc(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);
  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal(); // שומר את המיקוד בפנים, ו-Esc סוגר
  }, []);

  const picture = size ? size.w / size.h : 0;
  const f = size ? frame(picture, spec.w / spec.h, pos) : null;
  const small = !!size && !!f && size.w * f.w < spec.w * 0.98;
  const slide = (from: Pos, dx: number, dy: number): Pos =>
    f ? { x: f.w < 0.985 ? cap(from.x + (dx / (1 - f.w)) * 100) : from.x, y: f.h < 0.985 ? cap(from.y + (dy / (1 - f.h)) * 100) : from.y } : from;

  /** מה כל מקום באתר מציג: אמצע התמונה החתוכה, בצורה של אותו מקום */
  const part = (ratio: number) => {
    const inner = frame(spec.w / spec.h, ratio, { x: 50, y: 50 });
    return { w: f!.w * inner.w, h: f!.h * inner.h, x: f!.x + f!.w * inner.x, y: f!.y + f!.h * inner.y };
  };

  const done = async () => {
    setBusy(true);
    try {
      onDone(await cutImage(file, spec, pos, file.name));
    } catch {
      onError(READ_ERROR);
    }
  };

  return (
    <dialog ref={dialog} dir="rtl" aria-label={`חיתוך ${spec.label}`} onCancel={(e) => { e.preventDefault(); onClose(); }} className="m-auto w-[min(720px,calc(100vw-24px))] rounded-lg bg-white p-5 text-slate-800 backdrop:bg-slate-900/50">
      <div className="grid gap-4">
        <h2 className="text-lg font-bold text-slate-900">איזה חלק מהתמונה רואים באתר</h2>
        <p className="text-sm text-slate-500">גוררים את המסגרת אל החלק שרוצים לראות. מה שמחוץ למסגרת לא מופיע באתר.</p>

        <div className="grid place-items-center rounded-lg bg-slate-100 p-3">
          <div
            ref={box}
            className="relative cursor-pointer touch-none select-none overflow-hidden rounded leading-none"
            onPointerDown={(e) => {
              if (e.button || !f) return;
              const b = box.current!.getBoundingClientRect();
              const x = (e.clientX - b.left) / b.width;
              const y = (e.clientY - b.top) / b.height;
              const inside = x >= f.x && x <= f.x + f.w && y >= f.y && y <= f.y + f.h;
              const from = inside ? pos : slide(pos, x - f.x - f.w / 2, y - f.y - f.h / 2);
              setPos(from);
              held.current = { x: e.clientX, y: e.clientY, pos: from };
              e.currentTarget.setPointerCapture(e.pointerId);
            }}
            onPointerMove={(e) => {
              const s = held.current;
              if (!s) return;
              const b = box.current!.getBoundingClientRect();
              setPos(slide(s.pos, (e.clientX - s.x) / b.width, (e.clientY - s.y) / b.height));
            }}
            onPointerUp={() => { held.current = null; }}
            onPointerCancel={() => { held.current = null; }}
          >
            {src && (
              <img
                src={src}
                alt=""
                draggable={false}
                className="pointer-events-none block max-h-[42svh] max-w-full"
                onLoad={(e) => setSize({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
                onError={() => onError(READ_ERROR)}
              />
            )}
            {f && (
              <button
                type="button"
                aria-label="המסגרת של מה שרואים באתר. מזיזים עם החצים"
                className="absolute cursor-grab border-[3px] border-teal-600 bg-transparent p-0 outline-none focus-visible:border-[5px] active:cursor-grabbing"
                style={{ left: `${f.x * 100}%`, top: `${f.y * 100}%`, width: `${f.w * 100}%`, height: `${f.h * 100}%`, borderRadius: spec.views[0].round ? '50%' : 0, boxShadow: '0 0 0 2000px rgba(15,23,42,.55)' }}
                onKeyDown={(e) => {
                  const d = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, number[]>)[e.key];
                  if (!d) return;
                  e.preventDefault();
                  const n = e.shiftKey ? 0.1 : 0.02;
                  setPos((p) => slide(p, d[0] * n, d[1] * n));
                }}
              />
            )}
          </div>
        </div>

        {small && <p className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-800">התמונה קטנה מהגודל המומלץ, ולכן היא עלולה להיראות מעט מטושטשת.</p>}

        <div className="flex flex-wrap items-end gap-3" aria-label="כך זה ייראה באתר">
          {f && spec.views.map((v) => {
            const q = part(v.ratio);
            return (
              <figure key={v.label} className="grid justify-items-center gap-2 rounded-lg border border-slate-200 p-2 text-xs text-slate-600">
                <div className="relative overflow-hidden" style={{ aspectRatio: v.ratio, ...(v.ratio >= 1.35 ? { width: 148 } : { height: 110 }), borderRadius: v.round ? '50%' : 6 }}>
                  <img src={src} alt="" className="absolute max-w-none" style={{ width: `${100 / q.w}%`, height: `${100 / q.h}%`, left: `${(-q.x / q.w) * 100}%`, top: `${(-q.y / q.h) * 100}%` }} />
                </div>
                <figcaption>{v.label}</figcaption>
              </figure>
            );
          })}
        </div>

        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={busy || !size} onClick={done} className="rounded-md bg-teal-600 px-4 py-2 text-sm text-white hover:bg-teal-700 disabled:opacity-60">{busy ? 'שומרים' : 'סיום'}</button>
          <button type="button" onClick={onClose} className="rounded-md border border-slate-300 bg-white px-4 py-2 text-sm hover:bg-slate-50">ביטול</button>
          <button type="button" onClick={() => setPos({ x: 50, y: 50 })} className="rounded-md px-3 py-2 text-sm text-slate-600 hover:bg-slate-100">למרכז התמונה</button>
        </div>
      </div>
    </dialog>
  );
}

/**
 * שדה תמונה עם חיתוך. בחירה או גרירה של קובץ פותחות את חלון החיתוך. "סיום" מעלה את הקובץ החתוך
 * ל-path ואת המקור ל-path/original (לחיתוך מחדש). "ביטול" לא משנה כלום. השמירה מיידית.
 */
export function ImageCropField({ spec, path, imageUrl, hasOriginal, onChanged, onRemove, removing, readOnly, label }: {
  spec: Spec; path: string; imageUrl: string | null; hasOriginal: boolean; onChanged: () => void; onRemove?: () => void; removing?: boolean; readOnly?: boolean; label?: string;
}) {
  const [file, setFile] = useState<{ blob: File; original: File } | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const take = (f?: File) => {
    setErr('');
    if (!f) return;
    if (!/^image\/(jpeg|png)$/.test(f.type)) return setErr('אפשר להעלות רק JPG או PNG');
    if (f.size > 10 * 1024 * 1024) return setErr('הקובץ גדול מ-10MB');
    setFile({ blob: f, original: f });
  };

  /** חיתוך מחדש: פותח את המקור השמור */
  const recut = async () => {
    setErr('');
    setBusy(true);
    try {
      const res = await fetch(`/api${path}/original`);
      if (!res.ok) throw new Error();
      const blob = await res.blob();
      const orig = new File([blob], 'original.jpg', { type: blob.type });
      setFile({ blob: orig, original: orig }); // החלפת החתוך מוחקת את המקור בשרת, לכן שומרים אותו שוב
    } catch { setErr('לא נמצא מקור שמור לתמונה'); }
    finally { setBusy(false); }
  };

  const save = async (cut: File) => {
    const src = file;
    setFile(null);
    setBusy(true);
    try {
      await uploadFile(path, cut);
      if (src) await uploadFile(`${path}/original`, src.original);
      onChanged();
    } catch (e) { setErr(e instanceof ApiError ? e.message : 'ההעלאה נכשלה'); }
    finally { setBusy(false); }
  };

  const name = label ?? spec.label;
  return (
    <div className="grid gap-2" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); if (!readOnly) take(e.dataTransfer.files[0]); }}>
      <p className="text-sm font-medium text-slate-700">{name}</p>
      {imageUrl ? <img src={imageUrl} alt={name} className="max-h-44 rounded-md border border-slate-200" /> : <p className="rounded-md border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">אין תמונה</p>}
      {!readOnly && (
        <div className="flex flex-wrap items-start gap-2">
          <button type="button" disabled={busy} onClick={() => input.current?.click()} className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm hover:bg-slate-50 disabled:opacity-60">
            {busy ? 'מעלה...' : imageUrl ? 'החלפת תמונה' : 'העלאת תמונה'}
          </button>
          <input ref={input} type="file" accept="image/jpeg,image/png" className="sr-only" tabIndex={-1} aria-label={`בחירת ${name}`} onChange={(e) => { take(e.target.files?.[0]); e.target.value = ''; }} />
          {imageUrl && hasOriginal && <button type="button" disabled={busy} onClick={recut} className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm hover:bg-slate-50 disabled:opacity-60">חיתוך מחדש</button>}
          {imageUrl && onRemove && (
            <button type="button" disabled={removing || busy} onClick={onRemove} className="inline-flex items-center gap-1 rounded-md px-3 py-1.5 text-sm text-slate-600 hover:bg-slate-100 disabled:opacity-60"><Trash2 className="size-4" aria-hidden /> הסרה</button>
          )}
        </div>
      )}
      {err ? <span role="alert" className="text-xs text-red-700">{err}</span> : <span className="text-xs text-slate-500">{spec.hint}</span>}
      {file && <CropDialog file={file.blob} spec={spec} onClose={() => setFile(null)} onDone={save} onError={(m) => { setErr(m); setFile(null); }} />}
    </div>
  );
}
