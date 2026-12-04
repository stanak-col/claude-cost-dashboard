/**
 * Dédoublonnage global, tarification et roll-ups.
 *
 * Le dédoublonnage se fait ici, sur l'union de tous les fichiers : un même
 * `message.id` peut apparaître dans plusieurs transcripts (reprise de session,
 * compaction), et le compter deux fois double la facture — mesuré à +103 % sur
 * les données réelles.
 */
import { costWithoutCache, priceTokens, resolveModel } from '../pricing/price.js';
import type { CachedFile, CompactRecord, ScanCache } from './cache.js';
import type {
  Aggregates, Bucket, DayFacts, SessionBucket, Source, TokenCounts, ValidationReport,
} from '../types.js';

/** Nombre de jours détaillés à l'heure dans l'agrégat. */
const RECENT_WINDOW_DAYS = 8;

/**
 * Découpe un horodatage ISO (UTC) en jour et heure **locaux**.
 *
 * Trancher la chaîne ISO reviendrait à découper les journées en UTC : à Paris,
 * une session de 1 h du matin serait comptée la veille.
 */
function localDayAndHour(iso: string): { day: string; hour: number } {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return { day: '', hour: -1 };
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const dayOfMonth = String(date.getDate()).padStart(2, '0');
  return { day: `${date.getFullYear()}-${month}-${dayOfMonth}`, hour: date.getHours() };
}

interface Priced {
  messageId: string;
  day: string;
  hour: number;
  model: string;
  effort: string | null;
  source: Source;
  sessionId: string;
  project: string;
  isSubagent: boolean;
  tokens: TokenCounts;
  cost: number;
  costInput: number;
  costOutput: number;
  costCacheRead: number;
  costCacheWrite: number;
  costWithoutCache: number;
}

const weightOf = (r: CompactRecord): number => r[7] + r[8] + r[9] + r[10] + r[11];

function emptyBucket(key: string, label: string): Bucket {
  return {
    key, label,
    input: 0, output: 0, cacheRead: 0, cacheWrite5m: 0, cacheWrite1h: 0, webSearch: 0,
    cost: 0, costCacheRead: 0, costCacheWrite: 0, costOutput: 0, costInput: 0,
    messages: 0, sessions: 0, costWithoutCache: 0,
    firstDay: null, lastDay: null,
  };
}

function add(bucket: Bucket, p: Priced, sessions: Set<string>): void {
  bucket.input += p.tokens.input;
  bucket.output += p.tokens.output;
  bucket.cacheRead += p.tokens.cacheRead;
  bucket.cacheWrite5m += p.tokens.cacheWrite5m;
  bucket.cacheWrite1h += p.tokens.cacheWrite1h;
  bucket.webSearch += p.tokens.webSearch;
  bucket.cost += p.cost;
  bucket.costInput += p.costInput;
  bucket.costOutput += p.costOutput;
  bucket.costCacheRead += p.costCacheRead;
  bucket.costCacheWrite += p.costCacheWrite;
  bucket.costWithoutCache += p.costWithoutCache;
  bucket.messages += 1;
  sessions.add(p.sessionId);
  if (p.day) {
    if (bucket.firstDay === null || p.day < bucket.firstDay) bucket.firstDay = p.day;
    if (bucket.lastDay === null || p.day > bucket.lastDay) bucket.lastDay = p.day;
  }
}

/** Groupe les enregistrements tarifés selon une clé, et compte les sessions. */
function group(
  records: Priced[],
  keyOf: (p: Priced) => string,
  labelOf: (p: Priced) => string = keyOf,
): Bucket[] {
  const buckets = new Map<string, { bucket: Bucket; sessions: Set<string> }>();
  for (const p of records) {
    const key = keyOf(p);
    let slot = buckets.get(key);
    if (!slot) {
      slot = { bucket: emptyBucket(key, labelOf(p)), sessions: new Set() };
      buckets.set(key, slot);
    }
    add(slot.bucket, p, slot.sessions);
  }
  return [...buckets.values()].map(({ bucket, sessions }) => {
    bucket.sessions = sessions.size;
    return bucket;
  });
}

export interface AggregateOptions {
  subscriptionMonthlyUsd: number | null;
  validation: ValidationReport | null;
  unparsableLines: number;
  messagesWithoutId: number;
  duplicateLines: number;
}

export function aggregate(cache: ScanCache, options: AggregateOptions): Aggregates {
  // 1. Dédoublonnage global : pour chaque message.id, l'occurrence la plus lourde.
  const best = new Map<string, { record: CompactRecord; file: CachedFile }>();
  // Redondances intra-fichier déjà écartées à la lecture, plus celles qu'on
  // découvre ici entre fichiers (reprise de session, compaction).
  let duplicates = options.duplicateLines;

  for (const file of Object.values(cache.files)) {
    duplicates += file.duplicateLines;
    for (const record of file.records) {
      const existing = best.get(record[0]);
      if (!existing) {
        best.set(record[0], { record, file });
      } else {
        duplicates += 1;
        if (weightOf(record) > weightOf(existing.record)) best.set(record[0], { record, file });
      }
    }
  }

  // 2. Tarification message par message.
  const unknownModels: Record<string, number> = {};
  const priced: Priced[] = [];

  for (const { record, file } of best.values()) {
    const [messageId, ts, model, effort, , fast, subagent, input, output, cacheRead, w5, w1, ws] = record;
    if (resolveModel(model) === null) {
      unknownModels[model] = (unknownModels[model] ?? 0) + 1;
      continue;
    }
    const tokens: TokenCounts = {
      input, output, cacheRead, cacheWrite5m: w5, cacheWrite1h: w1, webSearch: ws,
    };
    const b = priceTokens(model, tokens, fast === 1);
    const { day, hour } = localDayAndHour(ts);
    priced.push({
      messageId,
      day,
      hour,
      model,
      effort,
      source: file.source,
      sessionId: file.sessionId,
      project: file.project,
      isSubagent: subagent === 1,
      tokens,
      cost: b.cost,
      costInput: b.costInput,
      costOutput: b.costOutput,
      costCacheRead: b.costCacheRead,
      costCacheWrite: b.costCacheWrite,
      costWithoutCache: costWithoutCache(model, tokens, fast === 1),
    });
  }

  // 3. Ventilation par journée, selon toutes les dimensions.
  //    C'est la maille que le dashboard recombine pour la période choisie.
  const byDayGroups = new Map<string, Priced[]>();
  for (const p of priced) {
    const slot = byDayGroups.get(p.day);
    if (slot) slot.push(p);
    else byDayGroups.set(p.day, [p]);
  }

  const dayKeys = [...byDayGroups.keys()].filter((d) => d.length > 0).sort();
  const recentThreshold = dayKeys.length > RECENT_WINDOW_DAYS
    ? dayKeys[dayKeys.length - RECENT_WINDOW_DAYS]!
    : (dayKeys[0] ?? '');

  const days: DayFacts[] = dayKeys.map((dayKey) => {
    const ofDay = byDayGroups.get(dayKey)!;
    const total = emptyBucket(dayKey, dayKey);
    const sessionsOfDay = new Set<string>();
    for (const p of ofDay) add(total, p, sessionsOfDay);
    total.sessions = sessionsOfDay.size;

    const facts: DayFacts = {
      day: dayKey,
      total,
      projects: group(ofDay, (p) => p.project, (p) => shortProject(p.project))
        .sort((a, b) => b.cost - a.cost),
      models: group(ofDay, (p) => p.model).sort((a, b) => b.cost - a.cost),
      efforts: group(ofDay, (p) => p.effort ?? 'non renseigné').sort((a, b) => b.cost - a.cost),
      sources: group(ofDay, (p) => p.source).sort((a, b) => b.cost - a.cost),
      subagents: group(ofDay, (p) => (p.isSubagent ? 'sous-agent' : 'principal')),
      rateLimits: 0,
    };

    // Le détail horaire n'est utile qu'à la vue « Aujourd'hui » : le limiter aux
    // journées récentes évite de multiplier l'agrégat par vingt-quatre.
    if (dayKey >= recentThreshold) {
      const hourly = group(ofDay, (p) => String(p.hour));
      // Les 24 heures sont toutes présentes, vides comprises : une courbe de
      // cumul doit pouvoir se lire sur la journée entière.
      facts.hours = Array.from({ length: 24 }, (_, hour) =>
        hourly.find((h) => h.key === String(hour))
        ?? emptyBucket(String(hour), `${String(hour).padStart(2, '0')} h`));
    }

    return facts;
  });

  // 4. Sessions, enrichies des métadonnées de fichier et de l'oracle.
  const fileBySession = new Map<string, CachedFile>();
  for (const file of Object.values(cache.files)) fileBySession.set(file.sessionId, file);

  const sessionModels = new Map<string, Set<string>>();
  const sessionEfforts = new Map<string, Set<string>>();
  for (const p of priced) {
    if (!sessionModels.has(p.sessionId)) sessionModels.set(p.sessionId, new Set());
    sessionModels.get(p.sessionId)!.add(p.model);
    if (p.effort) {
      if (!sessionEfforts.has(p.sessionId)) sessionEfforts.set(p.sessionId, new Set());
      sessionEfforts.get(p.sessionId)!.add(p.effort);
    }
  }

  const sessions: SessionBucket[] = group(priced, (p) => p.sessionId).map((bucket) => {
    const file = fileBySession.get(bucket.key);
    return {
      ...bucket,
      label: file?.sessionLabel ?? bucket.key,
      source: file?.source ?? 'claude-code',
      project: file ? shortProject(file.project) : '—',
      models: [...(sessionModels.get(bucket.key) ?? [])],
      efforts: [...(sessionEfforts.get(bucket.key) ?? [])],
      durationMs: file && file.durationMs > 0 ? file.durationMs : null,
      oracleCost: file && file.oracleRecords > 0 ? file.oracleCost : null,
    };
  }).sort((a, b) => b.cost - a.cost);

  // 5. Plafonds de débit atteints, reportés sur les journées.
  const rateLimitByDay = new Map<string, number>();
  for (const file of Object.values(cache.files)) {
    for (const [day, count] of Object.entries(file.rateLimitDays)) {
      rateLimitByDay.set(day, (rateLimitByDay.get(day) ?? 0) + count);
    }
  }
  for (const facts of days) facts.rateLimits = rateLimitByDay.get(facts.day) ?? 0;

  return {
    generatedAt: new Date().toISOString(),
    subscriptionMonthlyUsd: options.subscriptionMonthlyUsd,
    firstDay: dayKeys[0] ?? null,
    lastDay: dayKeys[dayKeys.length - 1] ?? null,
    days,
    sessions,
    issues: {
      unknownModels,
      unparsableLines: options.unparsableLines,
      messagesWithoutId: options.messagesWithoutId,
      duplicateLines: duplicates,
    },
    validation: options.validation,
  };
}


/** Raccourcit un chemin de projet en libellé lisible. */
export function shortProject(project: string): string {
  if (project === 'Cowork') return 'Cowork';
  const parts = project.split('/').filter((s) => s.length > 0);
  if (parts.length === 0) return project;
  const last = parts[parts.length - 1]!;
  const parent = parts.length > 1 ? parts[parts.length - 2]! : null;
  return parent && last.length < 24 ? `${parent}/${last}` : last;
}

