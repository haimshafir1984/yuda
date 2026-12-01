/** קובץ יומן (ICS) לפעילות, להוספה ידנית ליומן של הנרשם. בלי חיבור לספק יומן ובלי רשימת משתתפים */
export interface CalendarSession { date: string; startTime: string | null; endTime: string | null }

const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/([,;])/g, '\\$1');
const compact = (date: string) => date.replace(/-/g, '');
const nextDay = (date: string) => {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};

export function buildIcs(id: number, name: string, description: string, sessions: CalendarSession[]) {
  const stamp = `${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`;
  const events = sessions.flatMap((s, i) => {
    const time = (t: string) => `${compact(s.date)}T${t.replace(':', '')}00`;
    // בלי שעת התחלה: אירוע של יום שלם
    const when = s.startTime
      ? [`DTSTART:${time(s.startTime)}`, ...(s.endTime ? [`DTEND:${time(s.endTime)}`] : [])]
      : [`DTSTART;VALUE=DATE:${compact(s.date)}`, `DTEND;VALUE=DATE:${compact(nextDay(s.date))}`];
    return ['BEGIN:VEVENT', `UID:activity-${id}-${i}@crm`, `DTSTAMP:${stamp}`, ...when, `SUMMARY:${esc(name)}`, `DESCRIPTION:${esc(description)}`, 'END:VEVENT'];
  });
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//CRM//HE', ...events, 'END:VCALENDAR'].join('\r\n');
}

export function downloadIcs(fileName: string, content: string) {
  const url = URL.createObjectURL(new Blob([content], { type: 'text/calendar;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
}
