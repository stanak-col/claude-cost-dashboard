import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Aggregates } from '../../src/types.js';
import { deriveRange } from '../../src/derive.js';
import { Today } from './views/Today.js';
import { Overview } from './views/Overview.js';
import { Projects } from './views/Projects.js';
import { Sessions } from './views/Sessions.js';
import { Cache } from './views/Cache.js';
import { Models } from './views/Models.js';
import { Validation } from './views/Validation.js';
import { RangePicker, defaultRange, type Range } from './RangePicker.js';
import { formatRange } from './dates.js';

const TABS = [
  { id: 'today', label: 'Aujourd’hui' },
  { id: 'overview', label: 'Vue d’ensemble' },
  { id: 'projects', label: 'Projets' },
  { id: 'sessions', label: 'Sessions' },
  { id: 'cache', label: 'Cache' },
  { id: 'models', label: 'Modèles & effort' },
  { id: 'validation', label: 'Validation' },
] as const;

type TabId = (typeof TABS)[number]['id'];

type ScanState = 'idle' | 'running' | 'error';

/**
 * L'app macOS pilote ces deux fonctions depuis Swift : elle signale l'avancée du
 * scan, puis recharge les agrégats sans recharger la page.
 */
declare global {
  interface Window {
    __dashboardScan?: (state: ScanState, message?: string) => void;
    __dashboardReload?: () => void;
  }
}

export function App(): JSX.Element {
  const [data, setData] = useState<Aggregates | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<TabId>('today');
  const [range, setRange] = useState<Range>(defaultRange);
  const [scan, setScan] = useState<ScanState>('idle');
  const [scanMessage, setScanMessage] = useState<string | null>(null);

  const load = useCallback(() => {
    // Paramètre anti-cache : le scan vient de réécrire le fichier.
    fetch(`/usage.json?t=${Date.now()}`)
      .then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.json() as Promise<Aggregates>;
      })
      .then((next) => {
        setData(next);
        setError(null);
      })
      .catch((cause: unknown) => setError((cause as Error).message));
  }, []);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    window.__dashboardScan = (state, message) => {
      setScan(state);
      setScanMessage(message ?? null);
    };
    window.__dashboardReload = load;
    return () => {
      delete window.__dashboardScan;
      delete window.__dashboardReload;
    };
  }, [load]);

  // La période ne s'applique qu'aux écrans d'historique : « Aujourd'hui » est
  // par définition la journée en cours.
  const scoped = tab !== 'today';
  const view = useMemo(
    () => (data === null ? null : deriveRange(data, range.from, range.to)),
    [data, range.from, range.to],
  );
  const activeDays = useMemo(
    () => new Set((data?.days ?? []).map((d) => d.day)),
    [data],
  );

  if (data === null || view === null) {
    return (
      <div className="app">
        <p className="empty">
          {scan === 'running'
            ? 'Analyse des transcripts en cours…'
            : error !== null
              ? <>Impossible de charger les agrégats ({error}).<br />Lancer <code>npm run scan</code> d’abord.</>
              : 'Chargement…'}
        </p>
      </div>
    );
  }

  const period = scoped
    ? formatRange(view.totals.firstDay, view.totals.lastDay)
    : formatRange(data.firstDay, data.lastDay);

  return (
    <div className="app">
      <header className="masthead">
        <h1>Coût des conversations Claude</h1>
        <span className="meta">{period}</span>
        {scan === 'running' && <span className="pill pill-live">Analyse en cours…</span>}
        {scan === 'error' && (
          <span className="pill pill-warn" title={scanMessage ?? undefined}>
            Analyse impossible — données précédentes
          </span>
        )}
        {scoped && (
          <RangePicker
            range={range}
            onChange={setRange}
            activeDays={activeDays}
            firstDay={data.firstDay}
            lastDay={data.lastDay}
          />
        )}
      </header>

      <nav className="tabs">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            aria-current={tab === t.id}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </nav>

      {scoped && view.totals.messages === 0 && (
        <p className="empty">
          Aucune activité sur la période choisie ({formatRange(range.from, range.to)}).
        </p>
      )}

      {tab === 'today' && <Today data={data} />}
      {scoped && view.totals.messages > 0 && (
        <>
          {tab === 'overview' && <Overview data={view} />}
          {tab === 'projects' && <Projects data={view} />}
          {tab === 'sessions' && <Sessions data={view} />}
          {tab === 'cache' && <Cache data={view} />}
          {tab === 'models' && <Models data={view} />}
          {tab === 'validation' && <Validation data={view} />}
        </>
      )}
    </div>
  );
}
