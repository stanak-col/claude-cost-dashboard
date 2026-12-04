/**
 * Primitives de visualisation partagées.
 *
 * Règles appliquées partout : marques fines, écart de 2 px entre segments
 * empilés, grille et axes en retrait, légende dès deux séries, infobulle
 * systématique, libellés directs sélectifs (jamais une valeur sur chaque point).
 */
import type { ReactNode } from 'react';
import { usd } from './format.js';

/**
 * Les quatre postes de tokens, dans un ordre de couleur fixe — jamais cyclé.
 * `tokenKeys` permet aux infobulles d'afficher la contrepartie en tokens.
 */
export const POSTS = [
  {
    key: 'costCacheRead', label: 'Lecture cache', color: 'var(--series-1)',
    tokenKeys: ['cacheRead'],
  },
  {
    key: 'costCacheWrite', label: 'Écriture cache', color: 'var(--series-2)',
    tokenKeys: ['cacheWrite5m', 'cacheWrite1h'],
  },
  { key: 'costOutput', label: 'Sortie', color: 'var(--series-3)', tokenKeys: ['output'] },
  { key: 'costInput', label: 'Entrée', color: 'var(--series-4)', tokenKeys: ['input'] },
] as const;

/** Tokens d'un poste, lus dans le seau d'origine que porte l'infobulle. */
export function postTokens(post: (typeof POSTS)[number], row: Record<string, unknown>): number {
  return post.tokenKeys.reduce((sum, key) => {
    const value = row[key];
    return sum + (typeof value === 'number' ? value : 0);
  }, 0);
}

export function Legend({ items }: { items: { label: string; color: string }[] }): ReactNode {
  return (
    <ul className="legend">
      {items.map((item) => (
        <li key={item.label}>
          <span className="swatch" style={{ background: item.color }} />
          {item.label}
        </li>
      ))}
    </ul>
  );
}

export function Tile({
  label, value, secondary, note,
}: {
  label: string;
  value: string;
  /** Seconde unité du même indicateur — les tokens en regard des dollars. */
  secondary?: string;
  note?: string;
}): ReactNode {
  return (
    <div className="tile">
      <div className="label">{label}</div>
      <div className="value">{value}</div>
      {secondary !== undefined && <div className="secondary">{secondary}</div>}
      {note !== undefined && <div className="note">{note}</div>}
    </div>
  );
}

export function Card({
  title, sub, children,
}: { title: string; sub?: string; children: ReactNode }): ReactNode {
  return (
    <section className="card">
      <h2>{title}</h2>
      {sub !== undefined && <p className="sub">{sub}</p>}
      {children}
    </section>
  );
}

/**
 * Barres horizontales : une magnitude par catégorie. Une seule teinte, parce que
 * la couleur suivrait ici le rang et non l'entité — elle n'apporterait rien.
 */
export function BarList({
  rows, max, format = usd,
}: {
  /** `secondary` affiche la seconde unité à droite de la valeur. */
  rows: { key: string; label: string; value: number; note?: string; secondary?: string }[];
  max?: number;
  format?: (v: number) => string;
}): ReactNode {
  const top = max ?? Math.max(...rows.map((r) => r.value), 0);
  return (
    <div>
      {rows.map((row) => (
        <div className="bar-row" key={row.key}>
          <span className="name" title={row.note ?? row.label}>{row.label}</span>
          <span className="track">
            <span
              className="fill"
              style={{ width: top > 0 ? `${Math.max(1, (100 * row.value) / top)}%` : '0%' }}
            />
          </span>
          <span className="val">
            {format(row.value)}
            {row.secondary !== undefined && <em className="val-second">{row.secondary}</em>}
          </span>
        </div>
      ))}
    </div>
  );
}

export const axisStyle = { fill: 'var(--text-muted)', fontSize: 11 } as const;
export const gridStyle = { stroke: 'var(--grid)', strokeDasharray: '0' } as const;
