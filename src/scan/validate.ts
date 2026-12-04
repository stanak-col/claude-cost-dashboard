/**
 * Calibration de la tarification contre l'oracle du SDK.
 *
 * Cowork publie, dans ses enregistrements `result`, le coût que le SDK
 * s'attribue (`total_cost_usd`) et sa ventilation par modèle (`modelUsage`).
 * Deux mesures en découlent :
 *
 * 1. « exact » — en tarifant `modelUsage` avec les écritures à 1,25x, on doit
 *    reproduire `total_cost_usd` au centième de pourcent près. C'est la preuve
 *    que la table de base est juste. Les enregistrements qui ne collent pas sont
 *    ceux dont les écritures sont en TTL 1 h, facturées 2x : le SDK les tarife
 *    correctement mais `modelUsage` ne permet pas de le refaire, faute de
 *    ventilation du TTL.
 * 2. « overall » et « scan » — le même périmètre Cowork, tarifé au TTL réel lu
 *    message par message, face au total de l'oracle. L'écart résiduel mesure ce
 *    que les transcripts ne journalisent pas (tours délégués à des sous-agents
 *    consignés ailleurs, requêtes de compaction, modèles synthétiques) : le
 *    calcul par message passe globalement en dessous de l'oracle.
 */
import { priceTokens, resolveModel } from '../pricing/price.js';
import type { OracleRecord, ScanCache } from './cache.js';
import type { TokenCounts, ValidationReport } from '../types.js';

/** Seuil au-delà duquel un enregistrement n'est plus considéré comme reproduit. */
const EXACT_THRESHOLD_PCT = 0.01;

const pct = (computed: number, oracle: number): number =>
  oracle === 0 ? 0 : (100 * (computed - oracle)) / oracle;

/** Tarifie un `modelUsage`, toutes écritures supposées en TTL 5 min (1,25x). */
function priceOracleRecord(record: OracleRecord): number | null {
  let total = 0;
  for (const [model, [input, output, cacheRead, cacheWrite]] of Object.entries(record.models)) {
    if (resolveModel(model) === null) return null;
    const tokens: TokenCounts = {
      input, output, cacheRead, cacheWrite5m: cacheWrite, cacheWrite1h: 0, webSearch: 0,
    };
    total += priceTokens(model, tokens).cost;
  }
  return total;
}

/**
 * L'oracle ne couvre que Cowork : la comparaison globale doit donc se restreindre
 * au même périmètre, en dédoublonnant comme le fait l'agrégation.
 */
function coworkComputedCost(cache: ScanCache): number {
  const best = new Map<string, { model: string; tokens: TokenCounts; fast: boolean; weight: number }>();
  for (const file of Object.values(cache.files)) {
    if (file.source !== 'cowork') continue;
    for (const r of file.records) {
      const tokens: TokenCounts = {
        input: r[7], output: r[8], cacheRead: r[9],
        cacheWrite5m: r[10], cacheWrite1h: r[11], webSearch: r[12],
      };
      const weight = r[7] + r[8] + r[9] + r[10] + r[11];
      const existing = best.get(r[0]);
      if (!existing || weight > existing.weight) {
        best.set(r[0], { model: r[2], tokens, fast: r[5] === 1, weight });
      }
    }
  }
  let total = 0;
  for (const { model, tokens, fast } of best.values()) {
    if (resolveModel(model) !== null) total += priceTokens(model, tokens, fast).cost;
  }
  return total;
}

export function validateAgainstOracle(cache: ScanCache): ValidationReport {
  let exactRecords = 0;
  let exactOracle = 0;
  let exactComputed = 0;
  let allRecords = 0;
  let allOracle = 0;
  let allComputed = 0;
  let scanOracle = 0;

  const coworkComputed = coworkComputedCost(cache);
  const worst: ValidationReport['worst'] = [];

  for (const file of Object.values(cache.files)) {
    scanOracle += file.oracleCost;

    for (const record of file.oracleDetail) {
      const computed = priceOracleRecord(record);
      if (computed === null) continue;
      allRecords += 1;
      allOracle += record.cost;
      allComputed += computed;
      if (Math.abs(pct(computed, record.cost)) < EXACT_THRESHOLD_PCT) {
        exactRecords += 1;
        exactOracle += record.cost;
        exactComputed += computed;
      }
    }

    // Écart par session, en ne retenant que celles qui pèsent réellement.
    if (file.oracleRecords > 0 && file.oracleCost > 1) {
      const computed = file.records.reduce((sum, r) => {
        const tokens: TokenCounts = {
          input: r[7], output: r[8], cacheRead: r[9],
          cacheWrite5m: r[10], cacheWrite1h: r[11], webSearch: r[12],
        };
        return resolveModel(r[2]) === null ? sum : sum + priceTokens(r[2], tokens, r[5] === 1).cost;
      }, 0);
      worst.push({
        sessionId: file.sessionId,
        oracle: file.oracleCost,
        computed,
        deltaPct: pct(computed, file.oracleCost),
      });
    }
  }

  worst.sort((a, b) => Math.abs(b.deltaPct) - Math.abs(a.deltaPct));

  return {
    exact: {
      records: exactRecords,
      oracle: exactOracle,
      computed: exactComputed,
      deltaPct: pct(exactComputed, exactOracle),
    },
    overall: {
      records: allRecords,
      oracle: allOracle,
      computed: allComputed,
      deltaPct: pct(allComputed, allOracle),
    },
    scan: {
      oracle: scanOracle,
      computed: coworkComputed,
      deltaPct: pct(coworkComputed, scanOracle),
    },
    worst: worst.slice(0, 10),
  };
}
