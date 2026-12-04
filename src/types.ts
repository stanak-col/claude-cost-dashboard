/** Types partagés entre le scanner, la tarification et le dashboard. */

/** Bloc `usage` tel que journalisé par Claude Code et Cowork. */
export interface RawUsage {
  input_tokens?: number;
  output_tokens?: number;
  cache_read_input_tokens?: number;
  cache_creation_input_tokens?: number;
  cache_creation?: {
    ephemeral_5m_input_tokens?: number;
    ephemeral_1h_input_tokens?: number;
  };
  server_tool_use?: {
    web_search_requests?: number;
    web_fetch_requests?: number;
  };
  service_tier?: string;
  speed?: string;
  /** Claude Code découpe parfois un message en plusieurs itérations d'API. */
  iterations?: RawUsage[];
}

/** Les cinq postes de tokens, séparés — la base de toutes les vues. */
export interface TokenCounts {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite5m: number;
  cacheWrite1h: number;
  webSearch: number;
}

/** Ventilation monétaire, en USD, poste par poste. */
export interface CostBreakdown extends TokenCounts {
  cost: number;
  costInput: number;
  costOutput: number;
  costCacheRead: number;
  costCacheWrite: number;
  costWebSearch: number;
}

export type Source = 'claude-code' | 'cowork';

/** Un message d'assistant normalisé, dédoublonné et tarifé. */
export interface UsageRecord {
  messageId: string;
  source: Source;
  /** Session technique : sessionId (Claude Code) ou local_<agentId> (Cowork). */
  sessionId: string;
  /** Regroupement lisible : chemin du cwd (Claude Code) ou conversationId (Cowork). */
  project: string;
  day: string;
  timestamp: string;
  model: string;
  effort: string | null;
  serviceTier: string | null;
  fast: boolean;
  isSubagent: boolean;
  gitBranch: string | null;
  entrypoint: string | null;
  tokens: TokenCounts;
  cost: number;
  breakdown: CostBreakdown;
}

/** Un bucket d'agrégation : compteurs cumulés + coût. */
export interface Bucket extends TokenCounts {
  key: string;
  label: string;
  cost: number;
  costCacheRead: number;
  costCacheWrite: number;
  costOutput: number;
  costInput: number;
  messages: number;
  sessions: number;
  /** Coût qu'auraient représenté les tokens de cache sans cache du tout. */
  costWithoutCache: number;
  firstDay: string | null;
  lastDay: string | null;
}

/**
 * Une journée, ventilée selon toutes les dimensions.
 *
 * C'est la maille de sortie du scanner : le dashboard recombine ces journées
 * pour la période choisie, ce qui permet à un sélecteur d'échelle de temps
 * d'agir sur tous les écrans sans relancer de scan.
 */
export interface DayFacts {
  day: string;
  total: Bucket;
  projects: Bucket[];
  models: Bucket[];
  efforts: Bucket[];
  sources: Bucket[];
  subagents: Bucket[];
  rateLimits: number;
  /** 24 seaux en heure locale, présents seulement sur les journées récentes. */
  hours?: Bucket[];
}

export interface SessionBucket extends Bucket {
  source: Source;
  project: string;
  models: string[];
  efforts: string[];
  durationMs: number | null;
  /** Coût rapporté par le SDK lui-même, si disponible (Cowork uniquement). */
  oracleCost: number | null;
}

/** Anomalies remontées à l'UI plutôt que silencieusement ignorées. */
export interface ScanIssues {
  unknownModels: Record<string, number>;
  unparsableLines: number;
  messagesWithoutId: number;
  duplicateLines: number;
}

export interface Aggregates {
  generatedAt: string;
  /** Coût mensuel de l'abonnement, pour le comparatif équivalent API. */
  subscriptionMonthlyUsd: number | null;
  firstDay: string | null;
  lastDay: string | null;
  /** Toutes les journées d'activité, ventilées. Le dashboard les recombine. */
  days: DayFacts[];
  sessions: SessionBucket[];
  issues: ScanIssues;
  validation: ValidationReport | null;
}

export interface ValidationReport {
  /** Enregistrements `result` de Cowork dont les écritures sont 100 % TTL 5 min. */
  exact: { records: number; oracle: number; computed: number; deltaPct: number };
  /** Tous les enregistrements `result`, TTL mélangés. */
  overall: { records: number; oracle: number; computed: number; deltaPct: number };
  /** Comparaison au niveau du scan complet (messages dédoublonnés vs oracle). */
  scan: { oracle: number; computed: number; deltaPct: number };
  worst: { sessionId: string; oracle: number; computed: number; deltaPct: number }[];
}
