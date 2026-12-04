/** Briques communes aux deux lecteurs de transcripts. */
import { statSync } from 'node:fs';
import { extractTokens } from '../../pricing/price.js';
import type { CachedFile, CompactRecord, OracleRecord } from '../cache.js';
import type { RawUsage, Source } from '../../types.js';
import { readLinesFrom } from '../jsonl.js';

export interface FileMeta {
  source: Source;
  sessionId: string;
  project: string;
  gitBranch: string | null;
  entrypoint: string | null;
  /** Libellé lisible de la session : titre Claude Code, ou premier prompt Cowork. */
  sessionLabel?: string;
}

/** Ce qu'un dialecte doit savoir extraire d'une ligne de transcript. */
export interface Dialect {
  source: Source;
  /** Métadonnées déductibles du seul chemin, avant toute lecture. */
  metaFromPath(path: string): FileMeta;
  timestampOf(line: Record<string, unknown>): string | null;
  effortOf(line: Record<string, unknown>): string | null;
  isSubagent(line: Record<string, unknown>): boolean;
  /** Enrichit les métadonnées à partir d'une ligne (cwd, branche, titre...). */
  enrich?(line: Record<string, unknown>, meta: FileMeta): void;
  /** Coût rapporté par le SDK, s'il en publie un. */
  oracleOf?(
    line: Record<string, unknown>,
  ): { cost: number; durationMs: number; detail: OracleRecord | null } | null;
}

export interface ParseResult {
  entry: CachedFile;
  /** Vrai si le fichier a effectivement été lu (nouveau ou agrandi). */
  changed: boolean;
  unparsable: number;
  withoutId: number;
  duplicateLines: number;
}

const day = (ts: string): string => ts.slice(0, 10);

/**
 * Lit un transcript à partir de l'offset connu et renvoie l'entrée de cache mise
 * à jour. Le dédoublonnage local garde, pour un `message.id` donné, l'occurrence
 * la plus chère : une même réponse est journalisée une fois par bloc de contenu
 * (jusqu'à 7 fois observées), avec un `usage` cumulatif.
 */
export async function parseFile(
  path: string,
  dialect: Dialect,
  previous: CachedFile | undefined,
): Promise<ParseResult> {
  const stat = statSync(path);
  const reusable =
    previous !== undefined && previous.size <= stat.size && previous.mtimeMs <= stat.mtimeMs;

  const entry: CachedFile = reusable
    ? {
        ...previous!,
        records: [...previous!.records],
        rateLimitDays: { ...previous!.rateLimitDays },
        oracleDetail: [...previous!.oracleDetail],
      }
    : {
        ...dialect.metaFromPath(path),
        size: 0,
        mtimeMs: 0,
        offset: 0,
        records: [],
        oracleCost: 0,
        oracleRecords: 0,
        oracleDetail: [],
        rateLimitDays: {},
        durationMs: 0,
        duplicateLines: 0,
      };

  if (reusable && previous!.offset >= stat.size) {
    entry.size = stat.size;
    entry.mtimeMs = stat.mtimeMs;
    return { entry, changed: false, unparsable: 0, withoutId: 0, duplicateLines: 0 };
  }

  // Index des enregistrements déjà connus, pour appliquer le « plus cher gagne »
  // aux lignes qui arrivent après une reprise.
  const byId = new Map<string, number>();
  entry.records.forEach((r, i) => byId.set(r[0], i));

  let unparsable = 0;
  let withoutId = 0;
  let duplicateLines = 0;
  let offset = entry.offset;

  for await (const batch of readLinesFrom(path, entry.offset)) {
    for (const raw of batch.lines) {
      if (raw.length === 0) continue;
      let line: Record<string, unknown>;
      try {
        line = JSON.parse(raw) as Record<string, unknown>;
      } catch {
        unparsable += 1;
        continue;
      }

      dialect.enrich?.(line, entry);

      const type = line['type'];

      if (type === 'rate_limit_event') {
        const ts = dialect.timestampOf(line);
        if (ts) entry.rateLimitDays[day(ts)] = (entry.rateLimitDays[day(ts)] ?? 0) + 1;
        continue;
      }

      if (type === 'result') {
        const oracle = dialect.oracleOf?.(line);
        if (oracle) {
          entry.oracleCost += oracle.cost;
          entry.oracleRecords += 1;
          entry.durationMs += oracle.durationMs;
          if (oracle.detail) entry.oracleDetail.push(oracle.detail);
        }
        continue;
      }

      if (type !== 'assistant') continue;

      const message = line['message'] as Record<string, unknown> | undefined;
      const usage = message?.['usage'] as RawUsage | undefined;
      if (!usage || !message) continue;

      const messageId = typeof message['id'] === 'string' ? message['id'] : null;
      if (!messageId) {
        withoutId += 1;
        continue;
      }

      const model = typeof message['model'] === 'string' ? message['model'] : '<unknown>';
      const ts = dialect.timestampOf(line) ?? '';
      const t = extractTokens(usage);
      // Poids de comparaison : la somme brute suffit à départager deux snapshots
      // du même message sans dépendre du tarif.
      const weight = t.input + t.output + t.cacheRead + t.cacheWrite5m + t.cacheWrite1h;

      const record: CompactRecord = [
        messageId,
        ts,
        model,
        dialect.effortOf(line),
        typeof usage.service_tier === 'string' ? usage.service_tier : null,
        usage.speed === 'fast' ? 1 : 0,
        dialect.isSubagent(line) ? 1 : 0,
        t.input, t.output, t.cacheRead, t.cacheWrite5m, t.cacheWrite1h, t.webSearch,
      ];

      const existing = byId.get(messageId);
      if (existing === undefined) {
        byId.set(messageId, entry.records.length);
        entry.records.push(record);
      } else {
        duplicateLines += 1;
        entry.duplicateLines += 1;
        const prev = entry.records[existing]!;
        const prevWeight = prev[7] + prev[8] + prev[9] + prev[10] + prev[11];
        if (weight > prevWeight) entry.records[existing] = record;
      }
    }
    offset = batch.offset;
  }

  entry.offset = offset;
  entry.size = stat.size;
  entry.mtimeMs = stat.mtimeMs;

  return { entry, changed: true, unparsable, withoutId, duplicateLines };
}
