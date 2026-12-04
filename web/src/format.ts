/** Formats français, unités lisibles. */

/** Espace insécable avant le symbole : sinon la valeur se coupe en fin de colonne. */
const NBSP = '\u00A0';

export const usd = (v: number): string =>
  `${v.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}${NBSP}$`;

export const usd0 = (v: number): string =>
  `${v.toLocaleString('fr-FR', { maximumFractionDigits: 0 })}${NBSP}$`;

export const int = (v: number): string => v.toLocaleString('fr-FR');

/**
 * Compte de tokens en notation compacte : `847`, `45k`, `1,1M`, `6,57Md`.
 *
 * Une décimale seulement quand la mantisse est inférieure à dix — au-delà, elle
 * n'apporte rien et allonge la colonne. Virgule décimale, pas de point.
 */
export function tokens(v: number): string {
  const compact = (value: number, unit: string, digits: number): string =>
    `${value.toLocaleString('fr-FR', { minimumFractionDigits: digits, maximumFractionDigits: digits })}${unit}`;

  if (v >= 1e9) return compact(v / 1e9, 'Md', 2);
  if (v >= 1e6) return compact(v / 1e6, 'M', v / 1e6 < 10 ? 1 : 0);
  if (v >= 1e3) return compact(v / 1e3, 'k', v / 1e3 < 10 ? 1 : 0);
  return v.toLocaleString('fr-FR', { maximumFractionDigits: 0 });
}

/** Total des tokens facturés d'un seau, tous postes confondus. */
export function totalTokens(b: {
  input: number; output: number; cacheRead: number; cacheWrite5m: number; cacheWrite1h: number;
}): number {
  return b.input + b.output + b.cacheRead + b.cacheWrite5m + b.cacheWrite1h;
}

/** Nombre décimal au format français (virgule décimale). */
export const dec = (v: number, digits = 2): string =>
  v.toLocaleString('fr-FR', { minimumFractionDigits: digits, maximumFractionDigits: digits });

export const pct = (v: number, digits = 1): string =>
  `${v.toLocaleString('fr-FR', { minimumFractionDigits: digits, maximumFractionDigits: digits })}${NBSP}%`;

export function day(iso: string): string {
  const [y, m, d] = iso.split('-');
  return y && m && d ? `${d}/${m}` : iso;
}

export function dayLong(iso: string): string {
  const parsed = new Date(`${iso}T12:00:00`);
  return Number.isNaN(parsed.getTime())
    ? iso
    : parsed.toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'long' });
}

export function duration(ms: number): string {
  const minutes = Math.round(ms / 60_000);
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')}`;
}

/** Nom court et lisible d'un modèle. */
export function modelName(id: string): string {
  return id
    .replace(/^claude-/, '')
    .replace(/-\d{8}$/, '')
    .replace(/^(opus|sonnet|haiku|fable|mythos)-(\d)-(\d)$/, '$1 $2.$3')
    .replace(/^(opus|sonnet|haiku|fable|mythos)-(\d)$/, '$1 $2')
    .replace(/^./, (c) => c.toUpperCase());
}
