/**
 * Index de scan incrémental.
 *
 * Pour chaque transcript on mémorise sa taille, sa mtime, l'offset atteint et
 * les enregistrements déjà extraits, sous forme compacte. Un scan suivant ne lit
 * que les octets ajoutés, puis le dédoublonnage global est rejoué sur l'union —
 * ce qui garantit qu'un `message.id` réparti sur plusieurs fichiers ne soit
 * jamais compté deux fois.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { Source } from '../types.js';

export const CACHE_VERSION = 4;

/** [messageId, timestamp, model, effort, tier, fast, subagent, in, out, cacheRead, w5m, w1h, webSearch] */
export type CompactRecord = [
  string, string, string, string | null, string | null, 0 | 1, 0 | 1,
  number, number, number, number, number, number,
];

/**
 * Détail d'un enregistrement `result` de Cowork : le coût que le SDK s'attribue,
 * et sa ventilation par modèle sous la forme [entrée, sortie, lecture, écriture].
 * Conservé pour que la commande `validate` travaille depuis le cache, sans
 * relire les 5,7 Go de transcripts.
 */
export interface OracleRecord {
  cost: number;
  models: Record<string, [number, number, number, number]>;
}

export interface CachedFile {
  size: number;
  mtimeMs: number;
  offset: number;
  source: Source;
  sessionId: string;
  project: string;
  sessionLabel?: string;
  gitBranch: string | null;
  entrypoint: string | null;
  records: CompactRecord[];
  /** Coût rapporté par le SDK (enregistrements `result` de Cowork). */
  oracleCost: number;
  oracleRecords: number;
  oracleDetail: OracleRecord[];
  rateLimitDays: Record<string, number>;
  durationMs: number;
  /**
   * Occurrences écartées à l'intérieur de ce transcript : une réponse y est
   * journalisée une fois par bloc de contenu. Persisté pour que le compteur ne
   * dépende pas de ce qu'un scan incrémental a relu.
   */
  duplicateLines: number;
}

export interface ScanCache {
  version: number;
  files: Record<string, CachedFile>;
}

export function loadCache(path: string): ScanCache {
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8')) as ScanCache;
    if (parsed.version === CACHE_VERSION) return parsed;
  } catch {
    // Cache absent, illisible ou d'une version antérieure : on repart de zéro.
  }
  return { version: CACHE_VERSION, files: {} };
}

export function saveCache(path: string, cache: ScanCache): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(cache));
}

/** Écarte les fichiers disparus et les enregistrements plus vieux que `days`. */
export function pruneCache(cache: ScanCache, alive: Set<string>, days = 180): void {
  const cutoff = new Date(Date.now() - days * 86_400_000).toISOString();
  for (const path of Object.keys(cache.files)) {
    if (!alive.has(path)) {
      delete cache.files[path];
      continue;
    }
    const entry = cache.files[path]!;
    if (entry.records.length > 0 && entry.records[entry.records.length - 1]![1] < cutoff) {
      delete cache.files[path];
    }
  }
}
