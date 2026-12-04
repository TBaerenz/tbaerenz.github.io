export const MINUTES_IN_DAY = 24 * 60;
export const SNAP_MINUTES = 15;
export const HOUR_HEIGHT_WEEK = 56; // px per hour
export const HOUR_HEIGHT_DAY = 68; // px per hour

export function toLocalDateStr(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseLocalDate(dateStr: string): Date {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 0, 0, 0, 0);
}

export function addDays(dateStr: string, days: number): string {
  const d = parseLocalDate(dateStr);
  d.setDate(d.getDate() + days);
  return toLocalDateStr(d);
}

export function getMondayOfWeek(dateStr: string): string {
  const d = parseLocalDate(dateStr);
  const day = d.getDay(); // 0 = Sun, 1 = Mon...
  const diff = day === 0 ? -6 : 1 - day;
  d.setDate(d.getDate() + diff);
  return toLocalDateStr(d);
}

export function getWeekDates(anchorDateStr: string): string[] {
  const monday = getMondayOfWeek(anchorDateStr);
  return Array.from({length: 7}, (_, i) => addDays(monday, i));
}

export function snapMinutes(minutes: number, step = SNAP_MINUTES): number {
  return Math.round(minutes / step) * step;
}

export function clampMinutes(minutes: number, min = 0, max = MINUTES_IN_DAY): number {
  return Math.min(max, Math.max(min, minutes));
}

export function minutesToTimeStr(totalMinutes: number): string {
  const clamped = clampMinutes(totalMinutes, 0, MINUTES_IN_DAY);
  if (clamped === MINUTES_IN_DAY) return '24:00';
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function timeStrToMinutes(timeStr: string): number {
  const [h, m] = timeStr.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

export function dateAndTimeToIso(dateStr: string, timeStr: string): string {
  const d = parseLocalDate(dateStr);
  const mins = timeStrToMinutes(timeStr);
  d.setHours(Math.floor(mins / 60), mins % 60, 0, 0);
  return d.toISOString();
}

export function getMinutesFromDate(d: Date): number {
  return d.getHours() * 60 + d.getMinutes();
}

export function formatWeekdayShort(dateStr: string): string {
  const d = parseLocalDate(dateStr);
  return new Intl.DateTimeFormat('de-DE', {weekday: 'short'}).format(d).replace('.', '');
}

export function formatDayNumber(dateStr: string): string {
  const d = parseLocalDate(dateStr);
  return String(d.getDate());
}

export function formatGermanDateFull(dateStr: string): string {
  const d = parseLocalDate(dateStr);
  return new Intl.DateTimeFormat('de-DE', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(d);
}

export function formatGermanMonthYear(dateStr: string): string {
  const d = parseLocalDate(dateStr);
  return new Intl.DateTimeFormat('de-DE', {
    month: 'long',
    year: 'numeric',
  }).format(d);
}

export function formatWeekRangeLabel(weekDates: string[]): string {
  if (weekDates.length === 0) return '';
  const first = parseLocalDate(weekDates[0]);
  const last = parseLocalDate(weekDates[weekDates.length - 1]);
  const f = new Intl.DateTimeFormat('de-DE', {day: 'numeric', month: 'short'}).format(first);
  const l = new Intl.DateTimeFormat('de-DE', {day: 'numeric', month: 'short', year: 'numeric'}).format(last);
  return `${f} – ${l}`;
}
