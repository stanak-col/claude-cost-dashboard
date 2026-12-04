/**
 * Claude Code : ~/.claude/projects/<slug>/<sessionId>.jsonl
 *
 * Le `slug` est le chemin du projet aplati ; on préfère le `cwd` que portent les
 * lignes, plus lisible et exact. Chaque fichier est une session.
 */
import { homedir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { readdirSync, statSync } from 'node:fs';
import type { Dialect, FileMeta } from './common.js';

export const CLAUDE_CODE_ROOT = join(homedir(), '.claude', 'projects');

/** Liste les transcripts, en ignorant les répertoires illisibles. */
export function discover(root = CLAUDE_CODE_ROOT): string[] {
  const out: string[] = [];
  let projects: string[];
  try {
    projects = readdirSync(root);
  } catch {
    return out;
  }
  for (const project of projects) {
    const dir = join(root, project);
    try {
      if (!statSync(dir).isDirectory()) continue;
      for (const file of readdirSync(dir)) {
        if (file.endsWith('.jsonl')) out.push(join(dir, file));
      }
    } catch {
      continue;
    }
  }
  return out;
}

const str = (v: unknown): string | null => (typeof v === 'string' && v.length > 0 ? v : null);

export const dialect: Dialect = {
  source: 'claude-code',

  metaFromPath(path: string): FileMeta {
    return {
      source: 'claude-code',
      sessionId: basename(path, '.jsonl'),
      project: basename(dirname(path)),
      gitBranch: null,
      entrypoint: null,
    };
  },

  timestampOf: (line) => str(line['timestamp']),
  effortOf: (line) => str(line['effort']),
  isSubagent: (line) => line['isSidechain'] === true,

  enrich(line, meta) {
    // `cwd` donne le vrai chemin du projet ; `aiTitle`/`customTitle` le libellé
    // de session affiché dans l'app.
    const cwd = str(line['cwd']);
    if (cwd) meta.project = cwd;
    const branch = str(line['gitBranch']);
    if (branch) meta.gitBranch = branch;
    const entrypoint = str(line['entrypoint']);
    if (entrypoint) meta.entrypoint = entrypoint;
    const title = str(line['customTitle']) ?? str(line['aiTitle']) ?? str(line['slug']);
    if (title) meta.sessionLabel = title;
  },
};
