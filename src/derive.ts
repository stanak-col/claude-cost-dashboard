/**
 * Recombinaison des journées sur une période.
 *
 * Le scanner produit une maille journalière ventilée ; c'est ici qu'elle est
 * recomposée pour la période choisie. Implémentation unique, partagée par la
 * CLI et le dashboard : les deux affichent forcément les mêmes chiffres.
 */
import type {
  Aggregates, Bucket, DayFacts, ScanIssues, SessionBucket, ValidationReport,
} from './types.js';

export interface RangeView {
  from: string | null;
  to: string | null;
  days: DayFacts[];
  totals: Bucket;
  byDay: Bucket[];
  byProject: Bucket[];
  byModel: Bucket[];
  byEffort: Bucket[];
  bySource: Bucket[];
  bySubagent: Bucket[];
  sessions: SessionBucket[];
  rateLimitEvents: { day: string; count: number }[];
  issues: ScanIssues;
  validation: ValidationReport | null;
  subscriptionMonthlyUsd: number | null;
}

export function emptyBucket(key: string, label: string): Bucket {
  return {
    key, label,
    input: 0, output: 0, cacheRead: 0, cacheWrite5m: 0, cacheWrite1h: 0, webSearch: 0,
    cost: 0, costCacheRead: 0, costCacheWrite: 0, costOutput: 0, costInput: 0,
    messages: 0, sessions: 0, costWithoutCache: 0,
    firstDay: null, lastDay: null,
  };
}

/** Additionne un seau dans un autre. Le décompte de sessions est repris à part. */
export function addBucket(target: Bucket, source: Bucket): void {
  target.input += source.input;
  target.output += source.output;
  target.cacheRead += source.cacheRead;
  target.cacheWrite5m += source.cacheWrite5m;
  target.cacheWrite1h += source.cacheWrite1h;
  target.webSearch += source.webSearch;
  target.cost += source.cost;
  target.costInput += source.costInput;
  target.costOutput += source.costOutput;
  target.costCacheRead += source.costCacheRead;
  target.costCacheWrite += source.costCacheWrite;
  target.costWithoutCache += source.costWithoutCache;
  target.messages += source.messages;
  if (source.firstDay !== null) {
    if (target.firstDay === null || source.firstDay < target.firstDay) target.firstDay = source.firstDay;
  }
  if (source.lastDay !== null) {
    if (target.lastDay === null || source.lastDay > target.lastDay) target.lastDay = source.lastDay;
  }
}

/** Fusionne les seaux de plusieurs journées, clé par clé. */
function mergeDimension(days: DayFacts[], pick: (d: DayFacts) => Bucket[]): Bucket[] {
  const merged = new Map<string, Bucket>();
  for (const day of days) {
    for (const bucket of pick(day)) {
      let target = merged.get(bucket.key);
      if (!target) {
        target = emptyBucket(bucket.key, bucket.label);
        merged.set(bucket.key, target);
      }
      addBucket(target, bucket);
    }
  }
  return [...merged.values()].sort((a, b) => b.cost - a.cost);
}

/** `true` si `day` tombe dans l'intervalle inclusif, bornes nulles = ouvertes. */
export function inRange(day: string, from: string | null, to: string | null): boolean {
  if (from !== null && day < from) return false;
  if (to !== null && day > to) return false;
  return true;
}

export function deriveRange(
  data: Aggregates,
  from: string | null = null,
  to: string | null = null,
): RangeView {
  const days = data.days.filter((d) => inRange(d.day, from, to));

  const totals = emptyBucket('all', 'Total');
  for (const day of days) addBucket(totals, day.total);

  const byDay = days.map((d) => ({ ...d.total }));

  // Une session est rattachée à la période par sa dernière activité : c'est la
  // seule attribution non ambiguë pour celles qui enjambent minuit.
  const sessions = data.sessions.filter(
    (s) => s.lastDay !== null && inRange(s.lastDay, from, to),
  );
  totals.sessions = sessions.length;

  const byProject = mergeDimension(days, (d) => d.projects);
  const byModel = mergeDimension(days, (d) => d.models);
  const byEffort = mergeDimension(days, (d) => d.efforts);
  const bySource = mergeDimension(days, (d) => d.sources);
  const bySubagent = mergeDimension(days, (d) => d.subagents);

  // Les décomptes de sessions ne s'additionnent pas d'un jour à l'autre : on les
  // recompte sur les sessions de la période.
  countSessions(byProject, sessions, (s) => [s.project]);
  countSessions(bySource, sessions, (s) => [s.source]);
  countSessions(byModel, sessions, (s) => s.models);
  countSessions(byEffort, sessions, (s) => (s.efforts.length > 0 ? s.efforts : ['non renseigné']));

  const rateLimitEvents = days
    .filter((d) => d.rateLimits > 0)
    .map((d) => ({ day: d.day, count: d.rateLimits }));

  return {
    from, to, days, totals, byDay, byProject, byModel, byEffort, bySource, bySubagent,
    sessions, rateLimitEvents,
    issues: data.issues,
    validation: data.validation,
    subscriptionMonthlyUsd: data.subscriptionMonthlyUsd,
  };
}

function countSessions(
  buckets: Bucket[],
  sessions: SessionBucket[],
  keysOf: (s: SessionBucket) => string[],
): void {
  const counts = new Map<string, number>();
  for (const session of sessions) {
    for (const key of new Set(keysOf(session))) {
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  }
  for (const bucket of buckets) bucket.sessions = counts.get(bucket.key) ?? 0;
}
