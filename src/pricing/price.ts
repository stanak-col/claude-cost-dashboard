/**
 * Tarification d'un bloc `usage`.
 *
 * La table de base est validée à la 6e décimale contre `modelUsage.costUSD` des
 * enregistrements `result` de Cowork. Le point non trivial est le TTL du cache :
 * une écriture en TTL 1 h coûte 2x le prix d'entrée contre 1,25x en TTL 5 min, et
 * `modelUsage` du SDK écrase cette distinction. On lit donc toujours le détail
 * `cache_creation.ephemeral_{5m,1h}_input_tokens`.
 */
import table from './models.json' with { type: 'json' };
import type { CostBreakdown, RawUsage, TokenCounts } from '../types.js';

interface ModelRate {
  input: number;
  output: number;
  cacheRead?: number;
  fast?: { input: number; output: number };
}

const MODELS = table.models as Record<string, ModelRate>;
const M = table.multipliers;
const WEB_SEARCH_PER_THOUSAND = table.webSearchPerThousand;

export const knownModels = Object.keys(MODELS);

/** Tolère les suffixes de date que l'API n'exige plus mais que les logs portent parfois. */
export function resolveModel(model: string | null | undefined): ModelRate | null {
  if (!model) return null;
  const direct = MODELS[model];
  if (direct) return direct;
  const stripped = model.replace(/-\d{8}$/, '');
  return MODELS[stripped] ?? null;
}

const n = (v: number | undefined): number => (typeof v === 'number' && v > 0 ? v : 0);

/**
 * Extrait les cinq postes de tokens d'un bloc `usage`.
 *
 * Quand `iterations` est présent (Claude Code découpe alors un message en
 * plusieurs requêtes d'API, chacune facturée), on somme les itérations plutôt
 * que de lire les compteurs de tête.
 */
export function extractTokens(usage: RawUsage): TokenCounts {
  if (usage.iterations && usage.iterations.length > 1) {
    const zero: TokenCounts = {
      input: 0, output: 0, cacheRead: 0, cacheWrite5m: 0, cacheWrite1h: 0, webSearch: 0,
    };
    return usage.iterations.reduce<TokenCounts>((acc, it) => {
      const t = extractTokens({ ...it, iterations: undefined });
      acc.input += t.input;
      acc.output += t.output;
      acc.cacheRead += t.cacheRead;
      acc.cacheWrite5m += t.cacheWrite5m;
      acc.cacheWrite1h += t.cacheWrite1h;
      acc.webSearch += t.webSearch;
      return acc;
    }, zero);
  }

  const cc = usage.cache_creation ?? {};
  let write5m = n(cc.ephemeral_5m_input_tokens);
  let write1h = n(cc.ephemeral_1h_input_tokens);

  // Logs anciens : seul le total d'écriture est présent, sans ventilation de TTL.
  // On le rattache au TTL 5 min (hypothèse prudente, la moins chère).
  if (write5m === 0 && write1h === 0) write5m = n(usage.cache_creation_input_tokens);

  return {
    input: n(usage.input_tokens),
    output: n(usage.output_tokens),
    cacheRead: n(usage.cache_read_input_tokens),
    cacheWrite5m: write5m,
    cacheWrite1h: write1h,
    webSearch: n(usage.server_tool_use?.web_search_requests),
  };
}

/** Tarifie des compteurs déjà extraits. `fast` bascule sur le tarif du mode fast. */
export function priceTokens(model: string, tokens: TokenCounts, fast = false): CostBreakdown {
  const rate = resolveModel(model);
  if (!rate) {
    return {
      ...tokens,
      cost: 0, costInput: 0, costOutput: 0,
      costCacheRead: 0, costCacheWrite: 0, costWebSearch: 0,
    };
  }

  const active = fast && rate.fast ? rate.fast : rate;
  const inPrice = active.input;
  const outPrice = active.output;
  // Fable 5.1 lit son cache à 0,025x, Opus 5.5 à 0,05x, et non 0,1x : le
  // multiplicateur est par modèle. C'est un multiplicateur, pas un prix en $/M.
  const readPrice = inPrice * (rate.cacheRead ?? M.cacheRead);

  const costInput = (tokens.input * inPrice) / 1e6;
  const costOutput = (tokens.output * outPrice) / 1e6;
  const costCacheRead = (tokens.cacheRead * readPrice) / 1e6;
  const costCacheWrite =
    (tokens.cacheWrite5m * inPrice * M.cacheWrite5m + tokens.cacheWrite1h * inPrice * M.cacheWrite1h) / 1e6;
  const costWebSearch = (tokens.webSearch * WEB_SEARCH_PER_THOUSAND) / 1000;

  return {
    ...tokens,
    costInput,
    costOutput,
    costCacheRead,
    costCacheWrite,
    costWebSearch,
    cost: costInput + costOutput + costCacheRead + costCacheWrite + costWebSearch,
  };
}

/** Tarifie un bloc `usage` brut. */
export function priceUsage(model: string, usage: RawUsage): CostBreakdown {
  return priceTokens(model, extractTokens(usage), usage.speed === 'fast');
}

/**
 * Ce que les tokens de cache auraient coûté sans cache du tout : chaque lecture
 * et chaque écriture aurait été facturée au plein tarif d'entrée. Base du calcul
 * d'économie affiché dans la vue Cache.
 */
export function costWithoutCache(model: string, tokens: TokenCounts, fast = false): number {
  const rate = resolveModel(model);
  if (!rate) return 0;
  const active = fast && rate.fast ? rate.fast : rate;
  const raw = tokens.cacheRead + tokens.cacheWrite5m + tokens.cacheWrite1h;
  return (raw * active.input) / 1e6;
}
