/**
 * CLI du scanner : scan | watch | validate | stats
 *
 * Tout est local et en lecture seule : les transcripts ne sont jamais modifiés,
 * et seuls des compteurs agrégés sont écrits dans data/.
 */
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { aggregate } from './aggregate.js';
import { loadCache, pruneCache, saveCache, type ScanCache } from './cache.js';
import { parseFile, type Dialect } from './sources/common.js';
import * as claudeCode from './sources/claudeCode.js';
import * as cowork from './sources/cowork.js';
import { validateAgainstOracle } from './validate.js';
import type { Aggregates, ValidationReport } from '../types.js';
import { deriveRange, type RangeView } from '../derive.js';

// fileURLToPath, et non `.pathname` : le chemin du projet contient une espace,
// que l'URL encode en %20.
const ROOT = fileURLToPath(new URL('../..', import.meta.url));

// L'app macOS exécute ce scanner depuis l'intérieur de son bundle, en lecture
// seule : elle redirige données et configuration vers Application Support.
const DATA_DIR = process.env['DASHBOARD_CLAUDE_DATA_DIR'] ?? join(ROOT, 'data');
const CACHE_PATH = join(DATA_DIR, 'scan-cache.json');
const OUTPUT_PATH = join(DATA_DIR, 'usage.json');
const CONFIG_PATH = process.env['DASHBOARD_CLAUDE_CONFIG'] ?? join(ROOT, 'config.json');

const usd = (v: number): string => `${v.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} $`;
const int = (v: number): string => v.toLocaleString('fr-FR');

/** Notation compacte : `847`, `45k`, `1,1M`, `6,57Md`. */
function tokens(v: number): string {
  const compact = (value: number, unit: string, digits: number): string =>
    `${value.toLocaleString('fr-FR', { minimumFractionDigits: digits, maximumFractionDigits: digits })}${unit}`;
  if (v >= 1e9) return compact(v / 1e9, 'Md', 2);
  if (v >= 1e6) return compact(v / 1e6, 'M', v / 1e6 < 10 ? 1 : 0);
  if (v >= 1e3) return compact(v / 1e3, 'k', v / 1e3 < 10 ? 1 : 0);
  return v.toLocaleString('fr-FR', { maximumFractionDigits: 0 });
}

/** Total des tokens facturés d'un seau. */
function allTokens(b: {
  input: number; output: number; cacheRead: number; cacheWrite5m: number; cacheWrite1h: number;
}): number {
  return b.input + b.output + b.cacheRead + b.cacheWrite5m + b.cacheWrite1h;
}

interface Config {
  subscriptionMonthlyUsd: number | null;
}

function loadConfig(): Config {
  if (!existsSync(CONFIG_PATH)) {
    const fresh: Config = { subscriptionMonthlyUsd: null };
    mkdirSync(dirname(CONFIG_PATH), { recursive: true });
    writeFileSync(CONFIG_PATH, `${JSON.stringify(fresh, null, 2)}\n`);
    return fresh;
  }
  try {
    return JSON.parse(readFileSync(CONFIG_PATH, 'utf8')) as Config;
  } catch {
    return { subscriptionMonthlyUsd: null };
  }
}

interface Target {
  path: string;
  dialect: Dialect;
}

function discoverAll(): Target[] {
  return [
    ...claudeCode.discover().map((path) => ({ path, dialect: claudeCode.dialect })),
    ...cowork.discover().map((path) => ({ path, dialect: cowork.dialect })),
  ];
}

/** Parcourt les cibles avec une parallélisme borné, en affichant l'avancement. */
async function runScan(cache: ScanCache, targets: Target[], quiet: boolean): Promise<{
  unparsable: number;
  withoutId: number;
  duplicateLines: number;
  read: number;
}> {
  let unparsable = 0;
  let withoutId = 0;
  let duplicateLines = 0;
  let read = 0;
  let done = 0;
  let next = 0;

  const worker = async (): Promise<void> => {
    for (;;) {
      const index = next++;
      if (index >= targets.length) return;
      const { path, dialect } = targets[index]!;
      try {
        const result = await parseFile(path, dialect, cache.files[path]);
        cache.files[path] = result.entry;
        unparsable += result.unparsable;
        withoutId += result.withoutId;
        duplicateLines += result.duplicateLines;
        if (result.changed) read += 1;
      } catch (error) {
        if (!quiet) console.warn(`  ! ${path} : ${(error as Error).message}`);
      }
      done += 1;
      if (!quiet && done % 25 === 0) {
        process.stdout.write(`\r  ${done}/${targets.length} transcripts…`);
      }
    }
  };

  await Promise.all(Array.from({ length: 4 }, worker));
  if (!quiet) process.stdout.write(`\r  ${targets.length}/${targets.length} transcripts lus.   \n`);
  return { unparsable, withoutId, duplicateLines, read };
}

function report(result: Aggregates): void {
  const view: RangeView = deriveRange(result);
  const { totals } = view;
  console.log('');
  console.log(`  Coût total          ${usd(totals.cost)}   ${tokens(allTokens(totals))} tokens`);
  console.log(`  Période             ${totals.firstDay ?? '—'} → ${totals.lastDay ?? '—'}`);
  console.log(`  Sessions            ${int(totals.sessions)}`);
  console.log(`  Messages            ${int(totals.messages)}`);
  console.log('');
  console.log('  Par source');
  for (const b of view.bySource) {
    console.log(`    ${b.label.padEnd(14)} ${usd(b.cost).padStart(12)}   ${tokens(allTokens(b)).padStart(8)} tokens   ${int(b.sessions)} sessions, ${int(b.messages)} messages`);
  }
  console.log('');
  console.log('  Postes de tokens');
  const lines: [string, number, number][] = [
    ['Lecture cache', totals.cacheRead, totals.costCacheRead],
    ['Écriture cache', totals.cacheWrite5m + totals.cacheWrite1h, totals.costCacheWrite],
    ['Sortie', totals.output, totals.costOutput],
    ['Entrée', totals.input, totals.costInput],
  ];
  for (const [label, tok, cost] of lines) {
    const share = totals.cost > 0 ? (100 * cost) / totals.cost : 0;
    const sharePct = share.toLocaleString('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    console.log(`    ${label.padEnd(16)} ${tokens(tok).padStart(9)} tokens   ${usd(cost).padStart(12)}   ${sharePct.padStart(5)} %`);
  }
  console.log('');
  console.log(`  Économie du cache   ${usd(totals.costWithoutCache - totals.costCacheRead - totals.costCacheWrite)} évités sur ${usd(totals.costWithoutCache)} sans cache`);

  const unknown = Object.entries(view.issues.unknownModels);
  if (unknown.length > 0) {
    console.log('');
    console.log(`  Modèles non tarifés  ${unknown.map(([m, n]) => `${m} (${n})`).join(', ')}`);
  }
}

function reportValidation(v: ValidationReport): void {
  console.log('');
  console.log('  Calibration contre l’oracle du SDK (Cowork)');
  console.log(`    Reproduction exacte   ${v.exact.records} enregistrements   écart ${v.exact.deltaPct.toFixed(4)} %`);
  console.log(`    Tous enregistrements  ${v.overall.records} enregistrements   oracle ${usd(v.overall.oracle)} / calcul ${usd(v.overall.computed)}   écart ${v.overall.deltaPct.toFixed(1)} %`);
  console.log(`    Périmètre Cowork      oracle ${usd(v.scan.oracle)} / calcul ${usd(v.scan.computed)}   écart ${v.scan.deltaPct.toFixed(1)} %`);
  if (v.worst.length > 0) {
    console.log('    Sessions les plus écartées');
    for (const w of v.worst.slice(0, 5)) {
      console.log(`      ${w.sessionId.slice(0, 28).padEnd(28)} oracle ${usd(w.oracle).padStart(10)}   calcul ${usd(w.computed).padStart(10)}   ${w.deltaPct.toFixed(1)} %`);
    }
  }
}

async function scan(options: { full: boolean; quiet: boolean }): Promise<Aggregates> {
  const started = Date.now();
  const config = loadConfig();
  const targets = discoverAll();
  const cache = options.full ? { version: loadCache(CACHE_PATH).version, files: {} } : loadCache(CACHE_PATH);

  if (!options.quiet) {
    console.log(`\n  ${targets.length} transcripts détectés (${claudeCode.CLAUDE_CODE_ROOT} + Cowork)`);
  }

  const stats = await runScan(cache, targets, options.quiet);
  pruneCache(cache, new Set(targets.map((t) => t.path)));
  saveCache(CACHE_PATH, cache);

  const first = aggregate(cache, {
    subscriptionMonthlyUsd: config.subscriptionMonthlyUsd,
    validation: null,
    unparsableLines: stats.unparsable,
    messagesWithoutId: stats.withoutId,
    // Les redondances intra-fichier sont lues depuis le cache par aggregate() ;
    // ne rien ajouter ici éviterait un double comptage sur un scan complet.
    duplicateLines: 0,
  });

  // La calibration travaille sur le cache : assez peu coûteuse pour être
  // toujours calculée, ce qui garantit que la vue Validation n'est jamais vide.
  const result = { ...first, validation: validateAgainstOracle(cache) };

  mkdirSync(DATA_DIR, { recursive: true });
  writeFileSync(OUTPUT_PATH, JSON.stringify(result));

  if (!options.quiet) {
    console.log(`  ${stats.read} fichiers lus, ${int(result.issues.duplicateLines)} lignes dédoublonnées, ${((Date.now() - started) / 1000).toFixed(1)} s`);
    report(result);
    if (result.validation) reportValidation(result.validation);
    console.log(`\n  → ${OUTPUT_PATH}\n`);
  }
  return result;
}

async function watch(): Promise<void> {
  const { watch: chokidarWatch } = await import('chokidar');
  await scan({ full: false, quiet: false });
  console.log('  Surveillance active. Ctrl+C pour arrêter.\n');

  let pending: NodeJS.Timeout | null = null;
  const rescan = (): void => {
    if (pending) clearTimeout(pending);
    pending = setTimeout(() => {
      void scan({ full: false, quiet: true }).then((r) => {
        const { totals } = deriveRange(r);
        console.log(`  ${new Date().toLocaleTimeString('fr-FR')} — ${usd(totals.cost)} (${int(totals.messages)} messages)`);
      });
    }, 2000);
  };

  chokidarWatch([claudeCode.CLAUDE_CODE_ROOT, cowork.COWORK_ROOT], {
    ignoreInitial: true,
    depth: 4,
    ignored: (path) => path.endsWith('.tmp'),
  }).on('all', (_event, path) => {
    if (path.endsWith('.jsonl')) rescan();
  });
}

/** Échappe une valeur pour un CSV séparé par des points-virgules (tableur FR). */
function csvCell(value: string | number | null): string {
  if (value === null) return '';
  const text = String(value);
  return /[";\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function writeCsv(name: string, header: string[], rows: (string | number | null)[][]): string {
  const path = join(DATA_DIR, name);
  const body = [header, ...rows].map((row) => row.map(csvCell).join(';')).join('\n');
  writeFileSync(path, `${body}\n`);
  return path;
}

/** Exporte les agrégats en CSV, un fichier par dimension. */
function exportCsv(result: Aggregates): void {
  mkdirSync(DATA_DIR, { recursive: true });
  const bucketHeader = [
    'cle', 'libelle', 'cout_usd', 'cout_lecture_cache', 'cout_ecriture_cache', 'cout_sortie',
    'cout_entree', 'tokens_entree', 'tokens_sortie', 'tokens_lecture_cache',
    'tokens_ecriture_5m', 'tokens_ecriture_1h', 'messages', 'sessions', 'cout_sans_cache',
    'premier_jour', 'dernier_jour',
  ];
  const bucketRow = (b: RangeView['byDay'][number]): (string | number | null)[] => [
    b.key, b.label, b.cost.toFixed(6), b.costCacheRead.toFixed(6), b.costCacheWrite.toFixed(6),
    b.costOutput.toFixed(6), b.costInput.toFixed(6), b.input, b.output, b.cacheRead,
    b.cacheWrite5m, b.cacheWrite1h, b.messages, b.sessions, b.costWithoutCache.toFixed(6),
    b.firstDay, b.lastDay,
  ];

  const view = deriveRange(result);
  const written = [
    writeCsv('par-jour.csv', bucketHeader, view.byDay.map(bucketRow)),
    writeCsv('par-projet.csv', bucketHeader, view.byProject.map(bucketRow)),
    writeCsv('par-modele.csv', bucketHeader, view.byModel.map(bucketRow)),
    writeCsv('par-effort.csv', bucketHeader, view.byEffort.map(bucketRow)),
    writeCsv(
      'sessions.csv',
      [...bucketHeader, 'source', 'projet', 'modeles', 'efforts', 'duree_ms', 'cout_oracle'],
      result.sessions.map((s) => [
        ...bucketRow(s), s.source, s.project, s.models.join(' '), s.efforts.join(' '),
        s.durationMs, s.oracleCost === null ? null : s.oracleCost.toFixed(6),
      ]),
    ),
  ];

  console.log('');
  for (const path of written) console.log(`  → ${path}`);
  console.log('');
}

const command = process.argv[2] ?? 'scan';
const full = process.argv.includes('--full');

switch (command) {
  case 'scan':
    await scan({ full, quiet: false });
    break;
  case 'validate': {
    const result = await scan({ full, quiet: true });
    if (result.validation) {
      reportValidation(result.validation);
      const { exact, overall } = result.validation;
      const scan = result.validation.scan;
      const ok =
        exact.records > 0 &&
        Math.abs(exact.deltaPct) < 0.01 &&
        Math.abs(overall.deltaPct) < 20 &&
        Math.abs(scan.deltaPct) < 20;
      console.log(`\n  ${ok ? '✓ critères tenus' : '✗ critères non tenus'}\n`);
      process.exitCode = ok ? 0 : 1;
    }
    break;
  }
  case 'stats': {
    const result = await scan({ full: false, quiet: true });
    report(result);
    console.log('');
    break;
  }
  case 'export': {
    const result = await scan({ full: false, quiet: true });
    exportCsv(result);
    break;
  }
  case 'watch':
    await watch();
    break;
  default:
    console.error(`Commande inconnue : ${command}. Utiliser scan | watch | validate | stats | export.`);
    process.exitCode = 1;
}
