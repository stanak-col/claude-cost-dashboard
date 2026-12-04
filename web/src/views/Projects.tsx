import type { Bucket } from '../../../src/types.js';
import type { RangeView } from '../../../src/derive.js';
import { BarList, Card, Tile } from '../charts.js';
import { DataTable, type Column } from '../DataTable.js';
import { int, pct, tokens, totalTokens, usd, usd0 } from '../format.js';

export function Projects({ data }: { data: RangeView }): JSX.Element {
  const { byProject, totals } = data;
  const top = byProject.slice(0, 15);
  const rest = byProject.slice(15);
  const restCost = rest.reduce((sum, p) => sum + p.cost, 0);
  const heaviest = byProject[0];

  const columns: Column<Bucket>[] = [
    {
      key: 'label',
      label: 'Projet',
      value: (p) => p.label,
      title: (p) => p.key,
      render: (p) => <span className="trunc" style={{ maxWidth: 300 }}>{p.label}</span>,
    },
    { key: 'cost', label: 'Coût', align: 'right', value: (p) => p.cost, render: (p) => usd(p.cost) },
    { key: 'tokens', label: 'Tokens', align: 'right', value: totalTokens, render: (p) => tokens(totalTokens(p)) },
    {
      key: 'share',
      label: 'Part',
      align: 'right',
      value: (p) => (totals.cost > 0 ? (100 * p.cost) / totals.cost : 0),
      render: (p) => pct(totals.cost > 0 ? (100 * p.cost) / totals.cost : 0, 1),
    },
    { key: 'sessions', label: 'Sessions', align: 'right', value: (p) => p.sessions, render: (p) => int(p.sessions) },
    {
      key: 'perSession',
      label: 'Coût / session',
      align: 'right',
      value: (p) => (p.sessions > 0 ? p.cost / p.sessions : 0),
      render: (p) => usd(p.sessions > 0 ? p.cost / p.sessions : 0),
    },
    { key: 'cacheRead', label: 'Lecture cache', align: 'right', value: (p) => p.cacheRead, render: (p) => tokens(p.cacheRead) },
    { key: 'output', label: 'Sortie', align: 'right', value: (p) => p.output, render: (p) => tokens(p.output) },
    { key: 'lastDay', label: 'Dernier jour', align: 'right', value: (p) => p.lastDay },
  ];

  return (
    <>
      <div className="tiles">
        <Tile label="Projets" value={int(byProject.length)} note="regroupés par répertoire de travail" />
        <Tile
          label="Projet le plus coûteux"
          value={heaviest ? usd0(heaviest.cost) : '—'}
          secondary={heaviest ? `${tokens(totalTokens(heaviest))} tokens` : undefined}
          note={heaviest?.label ?? ''}
        />
        <Tile
          label="Concentration"
          value={heaviest && totals.cost > 0 ? pct((100 * heaviest.cost) / totals.cost, 0) : '—'}
          note="part du premier projet"
        />
      </div>

      <Card title="Coût par projet" sub="Les quinze premiers, le reste agrégé.">
        <BarList
          rows={[
            ...top.map((p) => ({
              key: p.key, label: p.label, value: p.cost, note: p.key,
              secondary: tokens(totalTokens(p)),
            })),
            ...(rest.length > 0
              ? [{
                  key: '__rest',
                  label: `${rest.length} autres projets`,
                  value: restCost,
                  secondary: tokens(rest.reduce((sum, p) => sum + totalTokens(p), 0)),
                }]
              : []),
          ]}
        />
      </Card>

      <Card title="Détail" sub="Trier par colonne, chercher un projet.">
        <DataTable
          rows={byProject}
          columns={columns}
          rowKey={(p) => p.key}
          initialSort={{ key: 'cost', direction: 'desc' }}
          searchPlaceholder="Chercher un projet…"
        />
      </Card>
    </>
  );
}
