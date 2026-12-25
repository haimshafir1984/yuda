/** מוציא מזהה סרטון יוטיוב מקישור (watch, youtu.be, shorts, embed) או מקוד הטמעה (iframe). מחזיר null אם אין */
export function parseYoutube(input: string): { id: string; vertical: boolean } | null {
  const m = /(?:youtu\.be\/|youtube(?:-nocookie)?\.com\/(?:watch\?(?:[^"'\s]*&)?v=|embed\/|shorts\/|v\/))([A-Za-z0-9_-]{11})/i.exec(input);
  if (!m) return null;
  return { id: m[1], vertical: /\/shorts\//i.test(input) };
}
export const youtubeWatchUrl = (id: string) => `https://www.youtube.com/watch?v=${id}`;
export const youtubeEmbedUrl = (id: string) => `https://www.youtube.com/embed/${id}`;
