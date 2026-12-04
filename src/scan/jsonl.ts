/**
 * Lecture en flux de fichiers JSONL, à partir d'un offset en octets.
 *
 * Les transcripts sont append-only et pèsent jusqu'à plusieurs Go : on ne les
 * charge jamais en mémoire, et on ne relit jamais ce qui a déjà été scanné.
 * L'offset rendu ne couvre que des lignes complètes, pour qu'une reprise après
 * une écriture partielle ne perde ni ne duplique rien.
 */
import { createReadStream } from 'node:fs';

const NEWLINE = 0x0a;

export interface LineBatch {
  lines: string[];
  /** Offset en octets après la dernière ligne complète lue. */
  offset: number;
}

/** Lit les lignes complètes de `path` à partir de `start`, par paquets. */
export async function* readLinesFrom(path: string, start = 0): AsyncGenerator<LineBatch> {
  const stream = createReadStream(path, { start });
  let pending: Buffer<ArrayBufferLike> = Buffer.alloc(0);
  let offset = start;

  for await (const chunk of stream) {
    pending = pending.length === 0 ? (chunk as Buffer) : Buffer.concat([pending, chunk as Buffer]);
    const lines: string[] = [];
    let cursor = 0;

    for (;;) {
      const nl = pending.indexOf(NEWLINE, cursor);
      if (nl === -1) break;
      lines.push(pending.subarray(cursor, nl).toString('utf8'));
      cursor = nl + 1;
    }

    if (cursor > 0) {
      offset += cursor;
      pending = pending.subarray(cursor);
    }
    if (lines.length > 0) yield { lines, offset };
  }
  // Un éventuel reliquat sans saut de ligne final est délibérément laissé de côté :
  // il sera relu au prochain scan, une fois la ligne terminée.
}
