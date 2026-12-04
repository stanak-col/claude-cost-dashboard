import {
  Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import type { Bucket } from '../../../src/types.js';
import type { RangeView } from '../../../src/derive.js';
import { Card, Legend, POSTS, Tile, axisStyle, postTokens } from '../charts.js';
import { DataTable, type Column } from '../DataTable.js';
import { day, dayLong, int, pct, tokens, totalTokens, usd, usd0 } from '../format.js';

interface TooltipPayload {
  active?: boolean;
  label?: string;
  payload?: { name: string; value: number; color: string; payload?: Record<string, unknown> }[];
}

function CostTooltip({ active, label, payload }: TooltipPayload): JSX.Element | null {
  if (active !== true || !payload || payload.length === 0) return null;
  const total = payload.reduce((sum, p) => sum + p.value, 0);
  // Le seau d'origine est identique sur toute la pile : on y lit les tokens.
  const row = payload[0]?.payload ?? {};
  return (
    <div className="tooltip">
      <div className="t-title">{dayLong(String(label))}</div>
      {[...POSTS].reverse().map((post) => {
        const entry = payload.find((p) => p.name === post.label);
        if (!entry) return null;
        return (
          <div className="t-row" key={post.key}>
            <span>
              <span
                className="swatch"
                style={{ background: entry.color, display: 'inline-block', width: 8, height: 8, borderRadius: 2, marginRight: 6 }}
              />
              {post.label}
            </span>
            <span className="v">
              {usd(entry.value)}
              <em className="t-tokens">{tokens(postTokens(post, row))}</em>
            </span>
          </div>
        );
      })}
      <div className="t-row t-total">
        <span>Total</span>
        <span className="v">
          {usd(total)}
          <em className="t-tokens">{tokens(totalTokens(row as never))}</em>
        </span>
      </div>
    </div>
  );
}

/** Coût mensuel, pour le comparatif face à l'abonnement. */
function byMonth(byDay: Bucket[]): { month: string; cost: number; tokens: number; days: number }[] {
  const months = new Map<string, { cost: number; tokens: number; days: number }>();
  for (const d of byDay) {
    const key = d.key.slice(0, 7);
    const slot = months.get(key) ?? { cost: 0, tokens: 0, days: 0 };
    slot.cost += d.cost;
    slot.tokens += totalTokens(d);
    slot.days += 1;
    months.set(key, slot);
  }
  return [...months.entries()]
    .map(([month, v]) => ({ month, ...v }))
    .sort((a, b) => a.month.localeCompare(b.month));
}

function RateLimitTooltip({ active, label, payload }: TooltipPayload): JSX.Element | null {
  if (active !== true || !payload || payload.length === 0) return null;
  return (
    <div className="tooltip">
      <div className="t-title">{dayLong(String(label))}</div>
      <div className="t-row">
        <span>Plafonds atteints</span>
        <span className="v">{int(payload[0]!.value)}</span>
      </div>
    </div>
  );
}

export function Overview({ data }: { data: RangeView }): JSX.Element {
  const { totals, byDay } = data;
  const activeDays = byDay.length;
  const months = byMonth(byDay);
  const subscription = data.subscriptionMonthlyUsd;
  const cacheShare = totals.cost > 0 ? (100 * totals.costCacheRead) / totals.cost : 0;
  const allTokens = totalTokens(totals);

  const monthColumns: Column<(typeof months)[number]>[] = [
    {
      key: 'month',
      label: 'Mois',
      value: (m) => m.month,
      render: (m) => new Date(`${m.month}-15T12:00:00`)
        .toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' }),
    },
    { key: 'days', label: 'Jours actifs', align: 'right', value: (m) => m.days },
    { key: 'cost', label: 'Équivalent API', align: 'right', value: (m) => m.cost, render: (m) => usd(m.cost) },
    { key: 'tokens', label: 'Tokens', align: 'right', value: (m) => m.tokens, render: (m) => tokens(m.tokens) },
    ...(subscription === null ? [] : [{
      key: 'multiplier',
      label: 'Multiplicateur',
      align: 'right' as const,
      value: (m: (typeof months)[number]) => m.cost / subscription,
      render: (m: (typeof months)[number]) => <strong>× {(m.cost / subscription).toFixed(1)}</strong>,
    }]),
  ];

  // Les plafonds sont projetés sur les mêmes jours que la courbe de coût, y
  // compris ceux à zéro, pour que les deux graphiques restent superposables.
  const rateLimitByDay = new Map(data.rateLimitEvents.map((r) => [r.day, r.count]));
  const rateLimitSeries = byDay.map((d) => ({ key: d.key, count: rateLimitByDay.get(d.key) ?? 0 }));

  return (
    <>
      <div className="tiles">
        <Tile
          label="Équivalent API"
          value={usd0(totals.cost)}
          secondary={`${tokens(allTokens)} tokens`}
          note={`${activeDays} jours d’activité`}
        />
        <Tile
          label="Par jour actif"
          value={usd0(activeDays > 0 ? totals.cost / activeDays : 0)}
          secondary={`${tokens(activeDays > 0 ? allTokens / activeDays : 0)} tokens`}
          note={`${int(Math.round(totals.messages / Math.max(activeDays, 1)))} messages/jour`}
        />
        <Tile
          label="Par message"
          value={usd(totals.messages > 0 ? totals.cost / totals.messages : 0)}
          secondary={`${tokens(totals.messages > 0 ? allTokens / totals.messages : 0)} tokens`}
          note={`${int(totals.messages)} messages, ${int(totals.sessions)} sessions`}
        />
        <Tile
          label="Lecture de cache"
          value={usd0(totals.costCacheRead)}
          secondary={`${tokens(totals.cacheRead)} tokens`}
          note={`${pct(cacheShare, 0)} du coût total`}
        />
      </div>

      <Card
        title="Coût par jour"
        sub="Ventilé par poste de token. La lecture de cache domine : c’est le prix de la relecture du contexte à chaque tour."
      >
        <Legend items={POSTS.map((p) => ({ label: p.label, color: p.color }))} />
        <div style={{ height: 300 }}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={byDay} margin={{ top: 4, right: 8, bottom: 4, left: 8 }} barCategoryGap="18%">
              <CartesianGrid stroke="var(--grid)" vertical={false} />
              <XAxis
                dataKey="key"
                tickFormatter={day}
                tick={axisStyle}
                stroke="var(--axis)"
                interval="preserveStartEnd"
                minTickGap={28}
              />
              <YAxis
                tickFormatter={(v: number) => usd0(v)}
                tick={axisStyle}
                stroke="var(--axis)"
                width={62}
              />
              <Tooltip
                content={<CostTooltip />}
                cursor={{ fill: 'color-mix(in srgb, var(--text-muted) 12%, transparent)' }}
              />
              {POSTS.map((post, index) => (
                <Bar
                  key={post.key}
                  dataKey={post.key}
                  name={post.label}
                  stackId="cost"
                  fill={post.color}
                  /* Un liseré de la couleur de fond crée l'écart de 2 px entre segments. */
                  stroke="var(--surface-1)"
                  strokeWidth={1}
                  radius={index === POSTS.length - 1 ? [3, 3, 0, 0] : undefined}
                  /* Sans cette ligne, l'animation reste figée à hauteur nulle sous
                     le double montage de StrictMode — et rien ne s'affiche. */
                  isAnimationActive={false}
                />
              ))}
            </BarChart>
          </ResponsiveContainer>
        </div>
      </Card>

      {data.rateLimitEvents.length > 0 && (
        <Card
          title="Plafonds de débit atteints"
          sub={`${int(data.rateLimitEvents.reduce((sum, r) => sum + r.count, 0))} événements. Même axe des jours que la courbe ci-dessus — un second axe vertical sur le même graphique ne serait pas lisible.`}
        >
          <div style={{ height: 96 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={rateLimitSeries}
                margin={{ top: 4, right: 8, bottom: 4, left: 8 }}
                barCategoryGap="18%"
              >
                <CartesianGrid stroke="var(--grid)" vertical={false} />
                <XAxis
                  dataKey="key"
                  tickFormatter={day}
                  tick={axisStyle}
                  stroke="var(--axis)"
                  interval="preserveStartEnd"
                  minTickGap={28}
                />
                <YAxis tick={axisStyle} stroke="var(--axis)" width={62} allowDecimals={false} />
                <Tooltip content={<RateLimitTooltip />} cursor={{ fill: 'color-mix(in srgb, var(--text-muted) 12%, transparent)' }} />
                <Bar
                  dataKey="count"
                  name="Plafonds atteints"
                  fill="var(--status-warning)"
                  radius={[3, 3, 0, 0]}
                  isAnimationActive={false}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      )}

      <Card
        title="Équivalent API face à l’abonnement"
        sub={
          subscription === null
            ? 'Renseigner subscriptionMonthlyUsd dans config.json pour obtenir le multiplicateur de valeur.'
            : `Abonnement à ${usd(subscription)} par mois.`
        }
      >
        <DataTable
          rows={months}
          columns={monthColumns}
          rowKey={(m) => m.month}
          initialSort={{ key: 'month', direction: 'desc' }}
          minRowsForControls={99}
        />
      </Card>

      <Card title="Répartition par source" sub="Claude Code et Cowork, côte à côte.">
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Source</th>
                <th className="num">Coût</th>
                <th className="num">Part</th>
                <th className="num">Sessions</th>
                <th className="num">Messages</th>
                <th className="num">Coût / session</th>
              </tr>
            </thead>
            <tbody>
              {data.bySource.map((s) => (
                <tr key={s.key}>
                  <td>{s.key === 'claude-code' ? 'Claude Code' : 'Cowork'}</td>
                  <td className="num">{usd(s.cost)}</td>
                  <td className="num">{pct(totals.cost > 0 ? (100 * s.cost) / totals.cost : 0, 0)}</td>
                  <td className="num">{int(s.sessions)}</td>
                  <td className="num">{int(s.messages)}</td>
                  <td className="num">{usd(s.sessions > 0 ? s.cost / s.sessions : 0)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  );
}
