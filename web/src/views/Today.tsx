/**
 * « Aujourd'hui » — où en est la journée en cours.
 *
 * Un chiffre de coût seul ne dit rien : chaque indicateur est donc rapporté à
 * une référence (hier, la moyenne des sept derniers jours, le rang du jour dans
 * l'historique). La courbe de cumul répond à la question réelle — est-ce que je
 * suis au-dessus ou en dessous de mon rythme habituel à cette heure-ci ?
 */
import {
  Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import type { Aggregates, Bucket, DayFacts, SessionBucket } from '../../../src/types.js';
import { BarList, Card, Legend, POSTS, Tile, axisStyle, postTokens } from '../charts.js';
import { DataTable, type Column } from '../DataTable.js';
import { int, modelName, pct, tokens, totalTokens, usd, usd0 } from '../format.js';
import { formatWeekday, todayKey } from '../dates.js';

const HOURS = Array.from({ length: 24 }, (_, hour) => hour);

/** Cumul horaire d'une journée, en dollars. */
function cumulative(day: DayFacts | undefined): number[] {
  const hours = day?.hours;
  if (!hours) return [];
  let running = 0;
  return hours.map((hour) => {
    running += hour.cost;
    return running;
  });
}

interface Comparison {
  label: string;
  value: string;
  note: string;
  tone?: 'up' | 'down';
}

/** Écart relatif, formulé du point de vue de la dépense. */
function delta(current: number, reference: number | null, label: string): Comparison {
  if (reference === null || reference === 0) {
    return { label, value: '—', note: 'pas de référence' };
  }
  const change = (100 * (current - reference)) / reference;
  return {
    label,
    value: `${change >= 0 ? '+' : '−'}${pct(Math.abs(change), 0)}`,
    note: `${usd0(reference)} en référence`,
    tone: change >= 0 ? 'up' : 'down',
  };
}

export function Today({ data }: { data: Aggregates }): JSX.Element {
  const today = todayKey();
  const byDay = new Map(data.days.map((d) => [d.day, d]));
  const current = byDay.get(today);

  // Les jours antérieurs à aujourd'hui, du plus récent au plus ancien.
  const previous = data.days.filter((d) => d.day < today).reverse();
  const yesterday = previous[0];
  const lastSeven = previous.slice(0, 7);
  const averageSeven = lastSeven.length > 0
    ? lastSeven.reduce((sum, d) => sum + d.total.cost, 0) / lastSeven.length
    : null;

  const cost = current?.total.cost ?? 0;
  const dayTokens = current ? totalTokens(current.total) : 0;
  const rank = data.days.filter((d) => d.total.cost > cost).length + 1;

  // Courbe de cumul : aujourd'hui, hier, et la moyenne des jours disponibles à
  // l'heure. Même unité, même axe — trois lignes comparables.
  const todayCumulative = cumulative(current);
  const yesterdayCumulative = cumulative(yesterday);
  const withHours = previous.filter((d) => d.hours !== undefined);
  const averageCumulative = withHours.length > 0
    ? HOURS.map((hour) => {
        const series = withHours.map((d) => cumulative(d)[hour] ?? 0);
        return series.reduce((sum, v) => sum + v, 0) / series.length;
      })
    : [];

  const currentHour = new Date().getHours();
  const cumulativeSeries = HOURS.map((hour) => ({
    hour,
    label: `${String(hour).padStart(2, '0')} h`,
    // Au-delà de l'heure courante, la journée n'a pas eu lieu : couper la ligne
    // plutôt que la laisser filer à plat jusqu'à minuit.
    aujourdhui: hour <= currentHour ? (todayCumulative[hour] ?? 0) : null,
    hier: yesterdayCumulative[hour] ?? null,
    moyenne: averageCumulative[hour] ?? null,
  }));

  const paceReference = averageCumulative[currentHour] ?? null;
  const paceNow = todayCumulative[currentHour] ?? 0;

  const sessionsToday = data.sessions.filter((s) => s.lastDay === today);
  const hourly = current?.hours ?? [];

  const modelColumns: Column<Bucket>[] = [
    { key: 'label', label: 'Modèle', value: (m) => modelName(m.key), title: (m) => m.key },
    { key: 'cost', label: 'Coût', align: 'right', value: (m) => m.cost, render: (m) => usd(m.cost) },
    { key: 'tokens', label: 'Tokens', align: 'right', value: totalTokens, render: (m) => tokens(totalTokens(m)) },
    { key: 'messages', label: 'Messages', align: 'right', value: (m) => m.messages, render: (m) => int(m.messages) },
    {
      key: 'perMessage',
      label: 'Coût / message',
      align: 'right',
      value: (m) => (m.messages > 0 ? m.cost / m.messages : 0),
      render: (m) => usd(m.messages > 0 ? m.cost / m.messages : 0),
    },
  ];

  const sessionColumns: Column<SessionBucket>[] = [
    {
      key: 'label',
      label: 'Session',
      value: (s) => s.label,
      title: (s) => s.label,
      render: (s) => <span className="trunc" style={{ maxWidth: 320 }}>{s.label}</span>,
    },
    {
      key: 'project',
      label: 'Projet',
      facet: true,
      value: (s) => s.project,
      render: (s) => <span className="trunc" style={{ maxWidth: 180 }}>{s.project}</span>,
    },
    { key: 'messages', label: 'Messages', align: 'right', value: (s) => s.messages, render: (s) => int(s.messages) },
    { key: 'cost', label: 'Coût', align: 'right', value: (s) => s.cost, render: (s) => usd(s.cost) },
    { key: 'tokens', label: 'Tokens', align: 'right', value: totalTokens, render: (s) => tokens(totalTokens(s)) },
  ];

  return (
    <>
      <div className="tiles">
        <Tile
          label="Coût du jour"
          value={usd0(cost)}
          secondary={`${tokens(dayTokens)} tokens`}
          note={formatWeekday(today)}
        />
        <DeltaTile {...delta(cost, yesterday?.total.cost ?? null, 'Face à hier')} />
        <DeltaTile {...delta(cost, averageSeven, 'Face aux 7 derniers jours')} />
        <Tile
          label="Rang du jour"
          value={cost > 0 ? `${rank}ᵉ` : '—'}
          note={`sur ${int(data.days.length)} jours d’activité`}
        />
      </div>

      <div className="tiles">
        <Tile
          label="Messages"
          value={int(current?.total.messages ?? 0)}
          secondary={current && current.total.messages > 0
            ? `${tokens(dayTokens / current.total.messages)} tokens / message`
            : undefined}
        />
        <Tile label="Sessions" value={int(sessionsToday.length)} />
        <Tile
          label="Contexte relu"
          value={usd0(current?.total.costCacheRead ?? 0)}
          secondary={`${tokens(current?.total.cacheRead ?? 0)} tokens relus`}
          note="lecture de cache"
        />
        <Tile
          label={`Rythme à ${String(currentHour).padStart(2, '0')} h`}
          value={paceReference === null || paceReference === 0
            ? '—'
            : `× ${(paceNow / paceReference).toLocaleString('fr-FR', { maximumFractionDigits: 1 })}`}
          note={paceReference === null ? 'pas de référence horaire' : 'du cumul habituel à cette heure'}
        />
      </div>

      {cost === 0 && (
        <Card title="Rien aujourd’hui" sub="Aucune requête enregistrée sur la journée en cours.">
          <p className="today-empty">
            {yesterday
              ? <>Dernière activité le {formatWeekday(yesterday.day)} : <strong>{usd(yesterday.total.cost)}</strong> pour {int(yesterday.total.messages)} messages.</>
              : <>Aucun historique.</>}
          </p>
        </Card>
      )}

      {cost > 0 && (
        <Card title="Coût par heure" sub="Ventilé par poste de token, en heure locale.">
          <Legend items={POSTS.map((p) => ({ label: p.label, color: p.color }))} />
          <div style={{ height: 210 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={hourly.map((h, hour) => ({ ...h, label: `${String(hour).padStart(2, '0')} h` }))}
                margin={{ top: 4, right: 8, bottom: 4, left: 8 }}
                barCategoryGap="16%"
              >
                <CartesianGrid stroke="var(--grid)" vertical={false} />
                <XAxis dataKey="label" tick={axisStyle} stroke="var(--axis)" interval={1} />
                <YAxis tickFormatter={(v: number) => usd0(v)} tick={axisStyle} stroke="var(--axis)" width={58} />
                <Tooltip content={<HourTooltip />} cursor={{ fill: 'color-mix(in srgb, var(--text-muted) 12%, transparent)' }} />
                {POSTS.map((post, index) => (
                  <Bar
                    key={post.key}
                    dataKey={post.key}
                    name={post.label}
                    stackId="cost"
                    fill={post.color}
                    stroke="var(--surface-1)"
                    strokeWidth={1}
                    radius={index === POSTS.length - 1 ? [3, 3, 0, 0] : undefined}
                    isAnimationActive={false}
                  />
                ))}
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      )}

      <Card
        title="Cumul de la journée"
        sub="Aujourd’hui face à hier et à la moyenne des jours détaillés. Trois lignes, une même unité, un même axe."
      >
        <Legend
          items={[
            { label: 'Aujourd’hui', color: 'var(--series-1)' },
            { label: 'Hier', color: 'var(--series-2)' },
            { label: 'Moyenne récente', color: 'var(--series-3)' },
          ]}
        />
        <div style={{ height: 240 }}>
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={cumulativeSeries} margin={{ top: 4, right: 12, bottom: 4, left: 8 }}>
              <CartesianGrid stroke="var(--grid)" vertical={false} />
              <XAxis dataKey="label" tick={axisStyle} stroke="var(--axis)" interval={1} />
              <YAxis tickFormatter={(v: number) => usd0(v)} tick={axisStyle} stroke="var(--axis)" width={58} />
              <Tooltip content={<CumulativeTooltip />} />
              <Line type="monotone" dataKey="moyenne" name="Moyenne récente" stroke="var(--series-3)" strokeWidth={2} dot={false} connectNulls isAnimationActive={false} />
              <Line type="monotone" dataKey="hier" name="Hier" stroke="var(--series-2)" strokeWidth={2} dot={false} connectNulls isAnimationActive={false} />
              <Line type="monotone" dataKey="aujourdhui" name="Aujourd’hui" stroke="var(--series-1)" strokeWidth={2.5} dot={false} isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </Card>

      {cost > 0 && (
        <>
          <Card title="Projets du jour" sub="Où est passée la journée.">
            <BarList
              rows={(current?.projects ?? []).map((p) => ({
                key: p.key, label: p.label, value: p.cost, note: p.key,
                secondary: tokens(totalTokens(p)),
              }))}
            />
          </Card>

          <Card title="Modèles du jour">
            <DataTable
              rows={current?.models ?? []}
              columns={modelColumns}
              rowKey={(m) => m.key}
              initialSort={{ key: 'cost', direction: 'desc' }}
            />
          </Card>

          <Card title="Sessions du jour" sub="Les sessions dont la dernière activité tombe aujourd’hui.">
            <DataTable
              rows={sessionsToday}
              columns={sessionColumns}
              rowKey={(s) => s.key}
              initialSort={{ key: 'cost', direction: 'desc' }}
              searchPlaceholder="Chercher une session…"
            />
          </Card>
        </>
      )}

      {(current?.rateLimits ?? 0) > 0 && (
        <Card
          title="Plafonds de débit"
          sub={`${int(current!.rateLimits)} fois aujourd’hui — le rythme a été bridé.`}
        >
          <p className="today-empty">
            À mettre en regard du cumul ci-dessus : un plafond atteint plafonne aussi la dépense.
          </p>
        </Card>
      )}
    </>
  );
}

function DeltaTile({ label, value, note, tone }: Comparison): JSX.Element {
  return (
    <div className="tile">
      <div className="label">{label}</div>
      <div className={`value ${tone === 'up' ? 'delta-up' : tone === 'down' ? 'delta-down' : ''}`}>
        {value}
      </div>
      <div className="note">{note}</div>
    </div>
  );
}

interface TipProps {
  active?: boolean;
  label?: string;
  payload?: { name: string; value: number | null; color: string; payload?: Record<string, unknown> }[];
}

function HourTooltip({ active, label, payload }: TipProps): JSX.Element | null {
  if (active !== true || !payload || payload.length === 0) return null;
  const total = payload.reduce((sum, p) => sum + (p.value ?? 0), 0);
  const row = payload[0]?.payload ?? {};
  return (
    <div className="tooltip">
      <div className="t-title">{label}</div>
      {[...POSTS].reverse().map((post) => {
        const entry = payload.find((p) => p.name === post.label);
        if (!entry) return null;
        return (
          <div className="t-row" key={post.key}>
            <span>{post.label}</span>
            <span className="v">
              {usd(entry.value ?? 0)}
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

function CumulativeTooltip({ active, label, payload }: TipProps): JSX.Element | null {
  if (active !== true || !payload || payload.length === 0) return null;
  return (
    <div className="tooltip">
      <div className="t-title">{label}</div>
      {payload.filter((p) => p.value !== null).map((p) => (
        <div className="t-row" key={p.name}>
          <span>
            <span
              className="swatch"
              style={{ background: p.color, display: 'inline-block', width: 8, height: 8, borderRadius: 2, marginRight: 6 }}
            />
            {p.name}
          </span>
          <span className="v">{usd(p.value ?? 0)}</span>
        </div>
      ))}
    </div>
  );
}
