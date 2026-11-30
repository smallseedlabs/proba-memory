/**
 * Shared platform knowledge store: global, non-tenant-scoped facts (such as per-platform,
 * per-objective minimum daily budgets) with TTL expiry.
 */

export const DEFAULT_PLATFORM_KNOWLEDGE_TTL_SECONDS = 86_400;

export interface PlatformKnowledgeEntry {
  platform: string;
  objective: string;
  currency: string;
  field: string | null;
  minDailyBudget: number;
  source: string;
  sourceUrl: string | null;
  quote: string | null;
  asOf: string;
  ttlSeconds: number;
  confidence: string | null;
  updatedAt: string;
}

export interface UpsertPlatformKnowledgeInput {
  platform: string;
  objective: string;
  currency: string;
  field?: string | null;
  minDailyBudget: number;
  source: string;
  sourceUrl?: string | null;
  quote?: string | null;
  asOf: string;
  ttlSeconds?: number;
  confidence?: string | null;
}

export interface PlatformKnowledgeFilter {
  platform?: string;
  currency?: string;
}

export interface PlatformKnowledgeStore {
  /** Return non-expired entries (`asOf + ttlSeconds > now`), optionally filtered by platform and/or currency. */
  list(filter?: PlatformKnowledgeFilter, now?: Date): Promise<PlatformKnowledgeEntry[]>;
  /** Insert or update an entry keyed by `(platform, objective, currency)`. */
  upsert(input: UpsertPlatformKnowledgeInput, now?: Date): Promise<PlatformKnowledgeEntry>;
  ping(): Promise<void>;
  close(): Promise<void>;
}
