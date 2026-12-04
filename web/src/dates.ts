/**
 * Arithmétique de dates en clés `AAAA-MM-JJ`, en heure locale.
 *
 * Le scanner découpe déjà les journées en heure locale ; on reste sur des
 * chaînes pour que rien ne reglisse vers UTC entre les deux.
 */

export type DayKey = string;

export function toKey(date: Date): DayKey {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

export function fromKey(key: DayKey): Date {
  const [year, month, day] = key.split('-').map(Number);
  return new Date(year ?? 1970, (month ?? 1) - 1, day ?? 1);
}

export function todayKey(): DayKey {
  return toKey(new Date());
}

export function addDays(key: DayKey, delta: number): DayKey {
  const date = fromKey(key);
  date.setDate(date.getDate() + delta);
  return toKey(date);
}

export function startOfMonth(key: DayKey): DayKey {
  return `${key.slice(0, 7)}-01`;
}

/** Nombre de jours entre deux clés, bornes incluses. */
export function daysBetween(from: DayKey, to: DayKey): number {
  return Math.round((fromKey(to).getTime() - fromKey(from).getTime()) / 86_400_000) + 1;
}

const LONG = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long' });
const LONG_YEAR = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
const WEEKDAY = new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric', month: 'long' });
const MONTH_YEAR = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric' });

export const formatDay = (key: DayKey): string => LONG.format(fromKey(key));
export const formatDayYear = (key: DayKey): string => LONG_YEAR.format(fromKey(key));
export const formatWeekday = (key: DayKey): string => WEEKDAY.format(fromKey(key));
export const formatMonth = (key: DayKey): string => MONTH_YEAR.format(fromKey(key));

/** Libellé d'une période, en évitant de répéter le mois ou l'année. */
export function formatRange(from: DayKey | null, to: DayKey | null): string {
  if (from === null && to === null) return 'Tout l’historique';
  if (from === null) return `Jusqu’au ${formatDayYear(to!)}`;
  if (to === null) return `Depuis le ${formatDayYear(from)}`;
  if (from === to) return formatDayYear(from);
  const sameYear = from.slice(0, 4) === to.slice(0, 4);
  const sameMonth = from.slice(0, 7) === to.slice(0, 7);
  if (sameMonth) return `${fromKey(from).getDate()} – ${formatDayYear(to)}`;
  return sameYear ? `${formatDay(from)} – ${formatDayYear(to)}` : `${formatDayYear(from)} – ${formatDayYear(to)}`;
}

/**
 * Grille du mois contenant `key`, semaines commençant le lundi.
 * Les cases hors du mois sont `null`, pour que l'alignement reste lisible.
 */
export function monthGrid(key: DayKey): (DayKey | null)[] {
  const first = fromKey(startOfMonth(key));
  // getDay() : 0 = dimanche. On ramène lundi à 0.
  const lead = (first.getDay() + 6) % 7;
  const daysInMonth = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  const cells: (DayKey | null)[] = Array.from({ length: lead }, () => null);
  for (let day = 1; day <= daysInMonth; day += 1) {
    cells.push(`${key.slice(0, 7)}-${String(day).padStart(2, '0')}`);
  }
  while (cells.length % 7 !== 0) cells.push(null);
  return cells;
}

export function addMonths(key: DayKey, delta: number): DayKey {
  const date = fromKey(startOfMonth(key));
  date.setMonth(date.getMonth() + delta);
  return toKey(date);
}
