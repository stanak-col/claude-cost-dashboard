import {
  CartesianGrid, ReferenceLine, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis,
} from 'recharts';
import type { RangeView } from '../../../src/derive.js';
import { Card, Tile, axisStyle } from '../charts.js';
import { DataTable, type Column } from '../DataTable.js';
import { dec, int, pct, tokens, totalTokens, usd, usd0 } from '../format.js';

/**
 * Seuils d'amortissement, exprimés en ratio lecture / écriture de cache.
 *
 * Une écriture en TTL 1 h coûte 2x le prix d'entrée, une lecture 0,1x. Écrire
 * n'est donc rentable que si les relectures dépassent ce qu'aurait coûté le
 * même contexte payé plein tarif : 0,1·L + 2·E < L + E, soit L/E > 1,11.
 * En TTL 5 min (écriture à 1,25x), le seuil tombe à 0,28.
 */
const BREAK_EVEN_1H = 10 / 9;
const BREAK_EVEN_5M = 0.28;

/** Décade englobante d'une valeur : 2,3 M devient 1 M vers le bas, 10 M vers le haut. */
function decade(value: number, direction: 'down' | 'up'): number {
  if (!Number.isFinite(value) || value <= 0) return 1;
  const exponent = Math.log10(value);
  return 10 ** (direction === 'down' ? Math.floor(exponent) : Math.ceil(exponent));
}

/**
 * Borne supérieure « ronde » au-dessus de `value` : 1, 2 ou 5 fois une puissance
 * de dix. Monter jusqu'à la décade suivante laisserait une bande vide entière.
 */
function niceCeiling(value: number): number {
  const base = decade(value, 'down');
  for (const step of [1, 2, 5]) {
    if (value <= base * step) return base * step;
  }
  return base * 10;
}

/**
 * Domaine et graduations d'un axe logarithmique, ajustés aux données.
 *
 * Un domaine figé laisse des décades vides — de la place perdue qui écrase le
 * nuage dans un coin. On cale donc le bas sur la décade inférieure et le haut
 * sur le palier rond juste au-dessus du maximum réel.
 */
function logAxis(values: number[]): { domain: [number, number]; ticks: number[] } {
  const positive = values.filter((v) => v > 0);
  if (positive.length === 0) return { domain: [1, 10], ticks: [1, 10] };
  const low = decade(Math.min(...positive), 'down');
  const high = Math.max(niceCeiling(Math.max(...positive)), low * 10);
  const ticks: number[] = [];
  for (let tick = low; tick < high; tick *= 10) ticks.push(tick);
  // La borne haute est graduée même si ce n'est pas une décade : sans elle, le
  // bord de l'axe n'est pas lisible.
  if (ticks[ticks.length - 1] !== high) ticks.push(high);
  return { domain: [low, high], ticks };
}

export function Cache({ data }: { data: RangeView }): JSX.Element {
  const { totals, sessions } = data;
  const writes = totals.cacheWrite5m + totals.cacheWrite1h;
  const ratio = writes > 0 ? totals.cacheRead / writes : 0;
  const cacheCost = totals.costCacheRead + totals.costCacheWrite;
  const saved = totals.costWithoutCache - cacheCost;
  const share1h = writes > 0 ? (100 * totals.cacheWrite1h) / writes : 0;

  // Sessions où l'écriture n'est pas amortie : le cache y a coûté plus qu'il n'a
  // rapporté. Filtrées sur un volume significatif pour éviter le bruit.
  const points = sessions
    .filter((s) => s.cacheWrite5m + s.cacheWrite1h > 100_000)
    .map((s) => {
      const w = s.cacheWrite5m + s.cacheWrite1h;
      const dominant1h = s.cacheWrite1h >= s.cacheWrite5m;
      return {
        key: s.key,
        label: s.label,
        project: s.project,
        write: w,
        read: s.cacheRead,
        ratio: w > 0 ? s.cacheRead / w : 0,
        threshold: dominant1h ? BREAK_EVEN_1H : BREAK_EVEN_5M,
        cost: s.cost,
        cacheCost: s.costCacheRead + s.costCacheWrite,
        withoutCache: s.costWithoutCache,
      };
    });

  const unamortized = points.filter((p) => p.ratio < p.threshold);
  const wasted = unamortized.reduce((sum, p) => sum + (p.cacheCost - p.withoutCache), 0);
  // Les moins bien amorties, déficitaires ou non : la vue reste informative même
  // quand tout est rentable, et le seuil reste vérifiable.
  const leastAmortized = [...points].sort((a, b) => a.ratio - b.ratio).slice(0, 20);

  const amortizationColumns: Column<(typeof points)[number]>[] = [
    {
      key: 'label',
      label: 'Session',
      value: (p) => p.label,
      title: (p) => p.label,
      render: (p) => <span className="trunc" style={{ maxWidth: 300 }}>{p.label}</span>,
    },
    {
      key: 'project',
      label: 'Projet',
      facet: true,
      value: (p) => p.project,
      render: (p) => <span className="trunc" style={{ maxWidth: 160 }}>{p.project}</span>,
    },
    { key: 'write', label: 'Écrit', align: 'right', value: (p) => p.write, render: (p) => tokens(p.write) },
    { key: 'read', label: 'Relu', align: 'right', value: (p) => p.read, render: (p) => tokens(p.read) },
    {
      key: 'ratio',
      label: 'Ratio',
      align: 'right',
      value: (p) => p.ratio,
      render: (p) => (
        <span className={p.ratio < p.threshold ? 'warn' : 'good'}>× {dec(p.ratio)}</span>
      ),
    },
    {
      key: 'cacheCost',
      label: 'Coût du cache',
      align: 'right',
      value: (p) => p.cacheCost,
      render: (p) => usd(p.cacheCost),
    },
  ];

  const xAxis = logAxis(points.map((p) => p.write));
  const yAxis = logAxis(points.map((p) => p.read));

  return (
    <>
      <div className="tiles">
        <Tile
          label="Ratio lecture / écriture"
          value={`× ${dec(ratio, 1)}`}
          secondary={`${tokens(totals.cacheRead)} relus / ${tokens(writes)} écrits`}
          note={`seuil de rentabilité × ${dec(BREAK_EVEN_1H)} en TTL 1 h`}
        />
        <Tile
          label="Économie réalisée"
          value={usd0(saved)}
          secondary={`${tokens(totals.cacheRead)} tokens relus`}
          note={`sur ${usd0(totals.costWithoutCache)} sans cache`}
        />
        <Tile
          label="Coût du cache"
          value={usd0(cacheCost)}
          secondary={`${tokens(totals.cacheRead + writes)} tokens`}
          note={`${pct(totals.cost > 0 ? (100 * cacheCost) / totals.cost : 0, 0)} de la facture`}
        />
        <Tile
          label="Écritures en TTL 1 h"
          value={pct(share1h, 0)}
          note="facturées 2×, contre 1,25× en TTL 5 min"
        />
      </div>

      <Card
        title="Amortissement par session"
        sub={`Chaque point est une session, en échelles logarithmiques. Au-dessus de la diagonale, les relectures ont payé l’écriture ; en dessous, le cache a coûté plus qu’il n’a rapporté — ${
          unamortized.length === 0
            ? `aucune des ${int(points.length)} sessions`
            : `${int(unamortized.length)} des ${int(points.length)} sessions`
        }.`}
      >
        <div style={{ height: 320 }}>
          <ResponsiveContainer width="100%" height="100%">
            <ScatterChart margin={{ top: 8, right: 16, bottom: 20, left: 8 }}>
              <CartesianGrid stroke="var(--grid)" />
              <XAxis
                type="number"
                dataKey="write"
                scale="log"
                domain={xAxis.domain}
                ticks={xAxis.ticks}
                tickFormatter={tokens}
                tick={axisStyle}
                stroke="var(--axis)"
                label={{ value: 'Tokens écrits en cache', position: 'insideBottom', offset: -12, fill: 'var(--text-muted)', fontSize: 11 }}
              />
              <YAxis
                type="number"
                dataKey="read"
                scale="log"
                domain={yAxis.domain}
                ticks={yAxis.ticks}
                tickFormatter={tokens}
                tick={axisStyle}
                stroke="var(--axis)"
                width={64}
                label={{ value: 'Tokens relus', angle: -90, position: 'insideLeft', fill: 'var(--text-muted)', fontSize: 11 }}
              />
              <ReferenceLine
                segment={[
                  { x: xAxis.domain[0], y: xAxis.domain[0] * BREAK_EVEN_1H },
                  { x: xAxis.domain[1], y: xAxis.domain[1] * BREAK_EVEN_1H },
                ]}
                stroke="var(--status-warning)"
                strokeDasharray="4 3"
              />
              <Tooltip content={<PointTooltip />} />
              <Scatter
                data={points}
                fill="var(--series-1)"
                fillOpacity={0.75}
                stroke="var(--surface-1)"
                strokeWidth={1}
                shape="circle"
                isAnimationActive={false}
              />
            </ScatterChart>
          </ResponsiveContainer>
        </div>
      </Card>

      <Card
        title="Sessions les moins bien amorties"
        sub={
          unamortized.length > 0
            ? `${int(unamortized.length)} sessions sous leur seuil : écriture payée pour trop peu de relectures, surcoût cumulé ${usd(Math.max(wasted, 0))}.`
            : 'Aucune session sous son seuil : partout, les relectures ont plus que payé l’écriture.'
        }
      >
          <DataTable
            rows={leastAmortized}
            columns={amortizationColumns}
            rowKey={(p) => p.key}
            initialSort={{ key: 'ratio', direction: 'asc' }}
            searchPlaceholder="Chercher une session…"
          />
        <p className="sub" style={{ marginTop: 12, marginBottom: 0 }}>
          Seuil d’amortissement : × {dec(BREAK_EVEN_1H)} en TTL 1 h, × {dec(BREAK_EVEN_5M)}
          {' '}en TTL 5 min. En dessous, le contexte aurait coûté moins cher payé plein tarif.
        </p>
      </Card>
    </>
  );
}

interface PointPayload {
  active?: boolean;
  payload?: { payload: { label: string; project: string; write: number; read: number; ratio: number; threshold: number; cacheCost: number } }[];
}

function PointTooltip({ active, payload }: PointPayload): JSX.Element | null {
  if (active !== true || !payload || payload.length === 0) return null;
  const p = payload[0]!.payload;
  const ok = p.ratio >= p.threshold;
  return (
    <div className="tooltip">
      <div className="t-title">{p.label.slice(0, 60)}</div>
      <div className="t-row"><span>Projet</span><span className="v">{p.project}</span></div>
      <div className="t-row"><span>Écrit</span><span className="v">{tokens(p.write)}</span></div>
      <div className="t-row"><span>Relu</span><span className="v">{tokens(p.read)}</span></div>
      <div className="t-row"><span>Coût du cache</span><span className="v">{usd(p.cacheCost)}</span></div>
      <div className="t-row t-total">
        <span>Ratio</span>
        <span className={`v ${ok ? 'good' : 'warn'}`}>
          × {dec(p.ratio)} {ok ? '· amorti' : '· non amorti'}
        </span>
      </div>
    </div>
  );
}
