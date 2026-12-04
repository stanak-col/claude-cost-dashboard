import type { Bucket } from '../../../src/types.js';
import type { RangeView } from '../../../src/derive.js';
import { BarList, Card, Tile } from '../charts.js';
import { DataTable, type Column } from '../DataTable.js';
import { int, modelName, pct, tokens, totalTokens, usd, usd0 } from '../format.js';

export function Models({ data }: { data: RangeView }): JSX.Element {
  const { byModel, byEffort, bySubagent, totals } = data;
  const dominant = byModel[0];
  const subagent = bySubagent.find((b) => b.key === 'sous-agent');

  const perMessage = (b: Bucket): number => (b.messages > 0 ? b.cost / b.messages : 0);

  const modelColumns: Column<Bucket>[] = [
    { key: 'label', label: 'Modèle', value: (m) => modelName(m.key), title: (m) => m.key },
    { key: 'cost', label: 'Coût', align: 'right', value: (m) => m.cost, render: (m) => usd(m.cost) },
    { key: 'tokens', label: 'Tokens', align: 'right', value: totalTokens, render: (m) => tokens(totalTokens(m)) },
    {
      key: 'share',
      label: 'Part',
      align: 'right',
      value: (m) => (totals.cost > 0 ? (100 * m.cost) / totals.cost : 0),
      render: (m) => pct(totals.cost > 0 ? (100 * m.cost) / totals.cost : 0, 1),
    },
    { key: 'messages', label: 'Messages', align: 'right', value: (m) => m.messages, render: (m) => int(m.messages) },
    { key: 'sessions', label: 'Sessions', align: 'right', value: (m) => m.sessions, render: (m) => int(m.sessions) },
    { key: 'perMessage', label: 'Coût / message', align: 'right', value: perMessage, render: (m) => usd(perMessage(m)) },
    { key: 'cacheRead', label: 'Lecture cache', align: 'right', value: (m) => m.cacheRead, render: (m) => tokens(m.cacheRead) },
    { key: 'output', label: 'Sortie', align: 'right', value: (m) => m.output, render: (m) => tokens(m.output) },
  ];

  const effortColumns: Column<Bucket>[] = [
    { key: 'label', label: 'Effort', value: (e) => e.key },
    { key: 'cost', label: 'Coût', align: 'right', value: (e) => e.cost, render: (e) => usd(e.cost) },
    { key: 'tokens', label: 'Tokens', align: 'right', value: totalTokens, render: (e) => tokens(totalTokens(e)) },
    { key: 'messages', label: 'Messages', align: 'right', value: (e) => e.messages, render: (e) => int(e.messages) },
    { key: 'perMessage', label: 'Coût / message', align: 'right', value: perMessage, render: (e) => usd(perMessage(e)) },
    {
      key: 'outputPerMessage',
      label: 'Sortie / message',
      align: 'right',
      value: (e) => (e.messages > 0 ? Math.round(e.output / e.messages) : 0),
      render: (e) => tokens(e.messages > 0 ? Math.round(e.output / e.messages) : 0),
    },
  ];

  const unknown = Object.entries(data.issues.unknownModels)
    .map(([model, count]) => ({ model, count }));

  return (
    <>
      <div className="tiles">
        <Tile
          label="Modèle dominant"
          value={dominant ? modelName(dominant.key) : '—'}
          secondary={dominant ? `${usd0(dominant.cost)} · ${tokens(totalTokens(dominant))} tokens` : undefined}
          note={dominant && totals.cost > 0 ? `${pct((100 * dominant.cost) / totals.cost, 0)} du coût` : ''}
        />
        <Tile label="Modèles utilisés" value={int(byModel.length)} />
        <Tile
          label="Part des sous-agents"
          value={subagent && totals.cost > 0 ? pct((100 * subagent.cost) / totals.cost, 1) : '0 %'}
          note={subagent ? `${int(subagent.messages)} tours délégués` : 'aucun tour délégué'}
        />
        <Tile
          label="Par message"
          value={usd(totals.messages > 0 ? totals.cost / totals.messages : 0)}
          secondary={totals.messages > 0
            ? `${tokens(totalTokens(totals) / totals.messages)} tokens`
            : undefined}
          note="en moyenne"
        />
      </div>

      <Card title="Coût par modèle" sub="Trié par coût décroissant.">
        <BarList
          rows={byModel.map((m) => ({
            key: m.key, label: modelName(m.key), value: m.cost, note: m.key,
            secondary: tokens(totalTokens(m)),
          }))}
        />
      </Card>

      <Card title="Détail par modèle" sub="Le coût par message révèle le poids réel du contexte relu.">
        <DataTable
          rows={byModel}
          columns={modelColumns}
          rowKey={(m) => m.key}
          initialSort={{ key: 'cost', direction: 'desc' }}
          searchPlaceholder="Chercher un modèle…"
        />
      </Card>

      <Card
        title="Niveau d’effort"
        sub="L’effort n’est journalisé que par Claude Code : les tours Cowork apparaissent en « non renseigné »."
      >
        <DataTable
          rows={byEffort}
          columns={effortColumns}
          rowKey={(e) => e.key}
          initialSort={{ key: 'cost', direction: 'desc' }}
        />
      </Card>

      {unknown.length > 0 && (
        <Card title="Lignes non tarifées" sub="Modèles absents de la table tarifaire, exclus des totaux.">
          <DataTable
            rows={unknown}
            columns={[
              { key: 'model', label: 'Modèle', value: (u) => u.model },
              { key: 'count', label: 'Messages', align: 'right', value: (u) => u.count, render: (u) => int(u.count) },
            ]}
            rowKey={(u) => u.model}
          />
        </Card>
      )}

      <p className="sub" style={{ color: 'var(--text-muted)', fontSize: 12 }}>
        Total tarifé : {usd0(totals.cost)} pour {tokens(totalTokens(totals))} tokens.
      </p>
    </>
  );
}
