import type { SessionBucket } from '../../../src/types.js';
import type { RangeView } from '../../../src/derive.js';
import { Card, Tile } from '../charts.js';
import { DataTable, type Column } from '../DataTable.js';
import { duration, int, modelName, tokens, totalTokens, usd, usd0 } from '../format.js';

const SOURCE_LABEL: Record<string, string> = {
  'claude-code': 'Claude Code',
  cowork: 'Cowork',
};

export function Sessions({ data }: { data: RangeView }): JSX.Element {
  const sessions = data.sessions;
  const costs = sessions.map((s) => s.cost).sort((a, b) => a - b);
  const median = costs.length === 0 ? 0 : costs[Math.floor(costs.length / 2)]!;
  const heaviest = [...sessions].sort((a, b) => b.cost - a.cost)[0];

  const columns: Column<SessionBucket>[] = [
    {
      key: 'label',
      label: 'Session',
      value: (s) => s.label,
      title: (s) => s.label,
      render: (s) => <span className="trunc" style={{ maxWidth: 340 }}>{s.label}</span>,
    },
    {
      key: 'source',
      label: 'Source',
      facet: true,
      value: (s) => SOURCE_LABEL[s.source] ?? s.source,
      render: (s) => <span className="pill">{SOURCE_LABEL[s.source] ?? s.source}</span>,
    },
    {
      key: 'project',
      label: 'Projet',
      facet: true,
      value: (s) => s.project,
      render: (s) => <span className="trunc" style={{ maxWidth: 180 }}>{s.project}</span>,
    },
    {
      key: 'models',
      label: 'Modèles',
      value: (s) => s.models.map(modelName).join(', '),
    },
    { key: 'messages', label: 'Messages', align: 'right', value: (s) => s.messages, render: (s) => int(s.messages) },
    {
      key: 'duration',
      label: 'Durée',
      align: 'right',
      value: (s) => s.durationMs,
      render: (s) => (s.durationMs === null ? '—' : duration(s.durationMs)),
    },
    { key: 'lastDay', label: 'Dernier jour', align: 'right', value: (s) => s.lastDay },
    {
      key: 'cost',
      label: 'Coût',
      align: 'right',
      value: (s) => s.cost,
      render: (s) => <strong>{usd(s.cost)}</strong>,
    },
    {
      key: 'tokens',
      label: 'Tokens',
      align: 'right',
      value: totalTokens,
      render: (s) => tokens(totalTokens(s)),
    },
  ];

  return (
    <>
      <div className="tiles">
        <Tile label="Sessions" value={int(sessions.length)} />
        <Tile label="Coût médian" value={usd(median)} note="par session" />
        <Tile
          label="Session la plus chère"
          value={heaviest ? usd0(heaviest.cost) : '—'}
          secondary={heaviest ? `${tokens(totalTokens(heaviest))} tokens` : undefined}
          note={heaviest?.project ?? ''}
        />
        <Tile
          label="Coût moyen"
          value={usd(sessions.length > 0 ? data.totals.cost / sessions.length : 0)}
          secondary={sessions.length > 0
            ? `${tokens(totalTokens(data.totals) / sessions.length)} tokens`
            : undefined}
          note="par session"
        />
      </div>

      <Card
        title="Sessions"
        sub="Trier par n’importe quelle colonne, filtrer par source ou par projet, chercher dans les libellés. Cliquer une ligne pour la ventilation."
      >
        <DataTable
          rows={sessions}
          columns={columns}
          rowKey={(s) => s.key}
          initialSort={{ key: 'cost', direction: 'desc' }}
          searchPlaceholder="Chercher une session…"
          expand={(s) => <SessionDetail session={s} />}
        />
      </Card>
    </>
  );
}

function SessionDetail({ session }: { session: SessionBucket }): JSX.Element {
  return (
    <table style={{ maxWidth: 560 }}>
      <tbody>
        <tr>
          <td>Lecture de cache</td>
          <td className="num">{usd(session.costCacheRead)}</td>
          <td className="num">{tokens(session.cacheRead)}</td>
        </tr>
        <tr>
          <td>Écriture de cache</td>
          <td className="num">{usd(session.costCacheWrite)}</td>
          <td className="num">{tokens(session.cacheWrite5m + session.cacheWrite1h)}</td>
        </tr>
        <tr>
          <td>Sortie</td>
          <td className="num">{usd(session.costOutput)}</td>
          <td className="num">{tokens(session.output)}</td>
        </tr>
        <tr>
          <td>Entrée</td>
          <td className="num">{usd(session.costInput)}</td>
          <td className="num">{tokens(session.input)}</td>
        </tr>
        <tr>
          <td><strong>Total</strong></td>
          <td className="num"><strong>{usd(session.cost)}</strong></td>
          <td className="num"><strong>{tokens(totalTokens(session))}</strong></td>
        </tr>
        {session.efforts.length > 0 && (
          <tr><td>Niveaux d’effort</td><td className="num">{session.efforts.join(', ')}</td></tr>
        )}
        {session.oracleCost !== null && (
          <tr><td>Coût rapporté par le SDK</td><td className="num">{usd(session.oracleCost)}</td></tr>
        )}
        <tr>
          <td>Sans cache, ce contexte aurait coûté</td>
          <td className="num">{usd(session.costWithoutCache)}</td>
        </tr>
      </tbody>
    </table>
  );
}
