/**
 * Cowork : ~/Library/Application Support/Claude/local-agent-mode-sessions/
 *          <accountId>/<workspaceId>/local_<agentId>/audit.jsonl
 *
 * Un fichier = une tâche d'agent. Le niveau `workspaceId` ne discrimine rien
 * (271 sessions sur un seul) : la dimension utile est donc la session, pas le
 * projet — toutes sont regroupées sous « Cowork ».
 *
 * Ces transcripts sont les seuls à publier `total_cost_usd` : ils servent
 * d'oracle de calibration à la tarification.
 */
import { homedir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { readdirSync, statSync } from 'node:fs';
import type { Dialect, FileMeta } from './common.js';
import type { OracleRecord } from '../cache.js';

export const COWORK_ROOT = join(
  homedir(), 'Library', 'Application Support', 'Claude', 'local-agent-mode-sessions',
);

/** Parcourt les répertoires accountId, workspaceId puis local_<agentId>. */
export function discover(root = COWORK_ROOT): string[] {
  const out: string[] = [];
  const dirs = (p: string): string[] => {
    try {
      return readdirSync(p).filter((d) => {
        try {
          return statSync(join(p, d)).isDirectory();
        } catch {
          return false;
        }
      });
    } catch {
      return [];
    }
  };
  for (const account of dirs(root)) {
    for (const workspace of dirs(join(root, account))) {
      for (const agent of dirs(join(root, account, workspace))) {
        if (!agent.startsWith('local_')) continue;
        const file = join(root, account, workspace, agent, 'audit.jsonl');
        try {
          if (statSync(file).isFile()) out.push(file);
        } catch {
          continue;
        }
      }
    }
  }
  return out;
}

const str = (v: unknown): string | null => (typeof v === 'string' && v.length > 0 ? v : null);

/** Premier prompt utilisateur, tronqué : sert de libellé de session. */
function promptLabel(line: Record<string, unknown>): string | null {
  const message = line['message'] as Record<string, unknown> | undefined;
  if (!message || message['role'] !== 'user') return null;
  const content = message['content'];
  let text: string | null = null;
  if (typeof content === 'string') text = content;
  else if (Array.isArray(content)) {
    const block = content.find(
      (b): b is { type: string; text: string } =>
        typeof b === 'object' && b !== null && (b as { type?: string }).type === 'text',
    );
    text = block ? block.text : null;
  }
  if (!text) return null;
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length === 0 || clean.startsWith('<')) return null;
  return clean.length > 100 ? `${clean.slice(0, 100)}…` : clean;
}

export const dialect: Dialect = {
  source: 'cowork',

  metaFromPath(path: string): FileMeta {
    const agentDir = basename(dirname(path));
    return {
      source: 'cowork',
      sessionId: agentDir,
      project: 'Cowork',
      gitBranch: null,
      entrypoint: 'cowork',
    };
  },

  timestampOf: (line) => str(line['_audit_timestamp']),
  // L'effort n'est pas journalisé côté Cowork.
  effortOf: () => null,
  // Un tour délégué à un sous-agent porte l'id de l'appel d'outil parent.
  isSubagent: (line) => typeof line['parent_tool_use_id'] === 'string',

  enrich(line, meta) {
    if (meta.sessionLabel === undefined) {
      const label = promptLabel(line);
      if (label) meta.sessionLabel = label;
    }
  },

  oracleOf(line) {
    const cost = line['total_cost_usd'];
    if (typeof cost !== 'number') return null;
    const duration = line['duration_ms'];

    // `modelUsage` est en camelCase et ne ventile pas le TTL des écritures :
    // c'est précisément ce qui rend la valeur du SDK approximative, et ce qu'on
    // conserve pour le mesurer.
    const usage = line['modelUsage'] as Record<string, Record<string, number>> | undefined;
    let detail: OracleRecord | null = null;
    if (usage && typeof usage === 'object') {
      const models: Record<string, [number, number, number, number]> = {};
      for (const [model, u] of Object.entries(usage)) {
        models[model] = [
          u['inputTokens'] ?? 0,
          u['outputTokens'] ?? 0,
          u['cacheReadInputTokens'] ?? 0,
          u['cacheCreationInputTokens'] ?? 0,
        ];
      }
      detail = { cost, models };
    }

    return { cost, durationMs: typeof duration === 'number' ? duration : 0, detail };
  },
};
