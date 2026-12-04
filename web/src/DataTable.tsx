/**
 * Tableau de données : tri, recherche, filtres par facette, pagination.
 *
 * Un seul composant pour tous les écrans — les tableaux se comportent donc
 * partout de la même façon, et une colonne se déclare une fois avec sa valeur
 * (pour trier et filtrer) et son rendu (pour afficher).
 */
import { Fragment, useMemo, useState, type ReactNode } from 'react';

export interface Column<T> {
  key: string;
  label: string;
  /** Valeur brute : sert au tri, à la recherche et aux facettes. */
  value: (row: T) => string | number | null;
  /** Rendu affiché. À défaut, la valeur brute. */
  render?: (row: T) => ReactNode;
  align?: 'left' | 'right';
  sortable?: boolean;
  /** Ajoute un menu déroulant de filtrage sur les valeurs distinctes. */
  facet?: boolean;
  /** Exclut la colonne de la recherche plein texte. */
  searchable?: boolean;
  title?: (row: T) => string | undefined;
}

interface Props<T> {
  rows: T[];
  columns: Column<T>[];
  rowKey: (row: T) => string;
  initialSort?: { key: string; direction: 'asc' | 'desc' };
  /** Contenu déplié sous une ligne, au clic. */
  expand?: (row: T) => ReactNode;
  searchPlaceholder?: string;
  pageSize?: number;
  /** Masque la barre d'outils quand le tableau est trop court pour la mériter. */
  minRowsForControls?: number;
}

/** Normalise pour une recherche insensible à la casse et aux accents. */
function fold(value: string): string {
  return value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
}

export function DataTable<T>({
  rows, columns, rowKey, initialSort, expand,
  searchPlaceholder = 'Rechercher…', pageSize = 50, minRowsForControls = 6,
}: Props<T>): JSX.Element {
  const [sort, setSort] = useState<{ key: string; direction: 'asc' | 'desc' } | null>(
    initialSort ?? null,
  );
  const [query, setQuery] = useState('');
  const [facets, setFacets] = useState<Record<string, string>>({});
  const [limit, setLimit] = useState(pageSize);
  const [open, setOpen] = useState<string | null>(null);

  const facetColumns = columns.filter((c) => c.facet === true);

  const facetOptions = useMemo(() => {
    const options = new Map<string, string[]>();
    for (const column of facetColumns) {
      const distinct = new Set<string>();
      for (const row of rows) {
        const value = column.value(row);
        if (value !== null && value !== '') distinct.add(String(value));
      }
      options.set(column.key, [...distinct].sort((a, b) => a.localeCompare(b, 'fr')));
    }
    return options;
  }, [rows, facetColumns]);

  const filtered = useMemo(() => {
    const needle = fold(query.trim());
    return rows.filter((row) => {
      for (const column of facetColumns) {
        const wanted = facets[column.key];
        if (wanted !== undefined && wanted !== '' && String(column.value(row)) !== wanted) {
          return false;
        }
      }
      if (needle === '') return true;
      return columns.some((column) => {
        if (column.searchable === false) return false;
        const value = column.value(row);
        return value !== null && fold(String(value)).includes(needle);
      });
    });
  }, [rows, columns, facetColumns, facets, query]);

  const sorted = useMemo(() => {
    if (sort === null) return filtered;
    const column = columns.find((c) => c.key === sort.key);
    if (!column) return filtered;
    const factor = sort.direction === 'asc' ? 1 : -1;
    return [...filtered].sort((a, b) => {
      const left = column.value(a);
      const right = column.value(b);
      // Les valeurs absentes finissent toujours en bas, quel que soit le sens.
      if (left === null && right === null) return 0;
      if (left === null) return 1;
      if (right === null) return -1;
      if (typeof left === 'number' && typeof right === 'number') return (left - right) * factor;
      return String(left).localeCompare(String(right), 'fr') * factor;
    });
  }, [filtered, columns, sort]);

  const visible = sorted.slice(0, limit);
  const showControls = rows.length >= minRowsForControls;

  const toggleSort = (column: Column<T>): void => {
    if (column.sortable === false) return;
    // Une colonne numérique s'ouvre sur le décroissant : c'est ce qu'on veut voir.
    const numeric = rows.length > 0 && typeof column.value(rows[0]!) === 'number';
    if (sort?.key !== column.key) {
      setSort({ key: column.key, direction: numeric ? 'desc' : 'asc' });
    } else {
      setSort({ key: column.key, direction: sort.direction === 'asc' ? 'desc' : 'asc' });
    }
  };

  return (
    <div className="dt">
      {showControls && (
        <div className="dt-controls">
          <input
            type="search"
            className="dt-search"
            value={query}
            placeholder={searchPlaceholder}
            onChange={(event) => { setQuery(event.target.value); setLimit(pageSize); }}
          />
          {facetColumns.map((column) => (
            <select
              key={column.key}
              value={facets[column.key] ?? ''}
              onChange={(event) => {
                setFacets({ ...facets, [column.key]: event.target.value });
                setLimit(pageSize);
              }}
            >
              <option value="">{column.label} : tous</option>
              {(facetOptions.get(column.key) ?? []).map((option) => (
                <option key={option} value={option}>{option}</option>
              ))}
            </select>
          ))}
          <span className="dt-count">
            {sorted.length === rows.length
              ? `${rows.length.toLocaleString('fr-FR')} lignes`
              : `${sorted.length.toLocaleString('fr-FR')} sur ${rows.length.toLocaleString('fr-FR')}`}
          </span>
          {(query !== '' || Object.values(facets).some((v) => v !== '')) && (
            <button
              type="button"
              className="dt-reset"
              onClick={() => { setQuery(''); setFacets({}); setLimit(pageSize); }}
            >
              Réinitialiser
            </button>
          )}
        </div>
      )}

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              {columns.map((column) => {
                const active = sort?.key === column.key;
                const sortable = column.sortable !== false;
                return (
                  <th
                    key={column.key}
                    className={[
                      column.align === 'right' ? 'num' : '',
                      sortable ? 'sortable' : '',
                      active ? 'sorted' : '',
                    ].join(' ').trim()}
                    aria-sort={active ? (sort!.direction === 'asc' ? 'ascending' : 'descending') : undefined}
                    onClick={() => toggleSort(column)}
                  >
                    {column.label}
                    {sortable && (
                      <span className="dt-arrow" aria-hidden="true">
                        {active ? (sort!.direction === 'asc' ? '▲' : '▼') : '↕'}
                      </span>
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {visible.map((row) => {
              const key = rowKey(row);
              const isOpen = open === key;
              return (
                <Fragment key={key}>
                  <tr
                    onClick={expand ? () => setOpen(isOpen ? null : key) : undefined}
                    style={expand ? { cursor: 'pointer' } : undefined}
                  >
                    {columns.map((column) => (
                      <td
                        key={column.key}
                        className={column.align === 'right' ? 'num' : ''}
                        title={column.title?.(row)}
                      >
                        {column.render ? column.render(row) : (column.value(row) ?? '—')}
                      </td>
                    ))}
                  </tr>
                  {isOpen && expand && (
                    <tr className="dt-detail">
                      <td colSpan={columns.length}>{expand(row)}</td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
            {visible.length === 0 && (
              <tr>
                <td colSpan={columns.length} className="dt-empty">Aucune ligne ne correspond.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {sorted.length > visible.length && (
        <button type="button" className="dt-more" onClick={() => setLimit(limit + pageSize)}>
          Afficher {Math.min(pageSize, sorted.length - visible.length)} lignes de plus
          {' '}({(sorted.length - visible.length).toLocaleString('fr-FR')} restantes)
        </button>
      )}
    </div>
  );
}
