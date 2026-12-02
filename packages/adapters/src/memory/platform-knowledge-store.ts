import {
  DEFAULT_PLATFORM_KNOWLEDGE_TTL_SECONDS,
  type Clock,
  type PlatformKnowledgeEntry,
  type PlatformKnowledgeFilter,
  type PlatformKnowledgeStore,
  type UpsertPlatformKnowledgeInput,
} from '@smallseedlabs/proba-memory-core';
import { SystemClock } from '../runtime/system.js';

export interface NormalizedPlatformKnowledgeInput {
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
}

const optionalText = (value: string | null | undefined): string | null => {
  if (value === undefined || value === null) return null;
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
};

/** Validate and normalise platform knowledge input identically across adapters. */
export function normalizePlatformKnowledgeInput(input: UpsertPlatformKnowledgeInput): NormalizedPlatformKnowledgeInput {
  const platform = input.platform.trim().toUpperCase();
  const objective = input.objective.trim().toUpperCase();
  const currency = input.currency.trim().toUpperCase();
  const source = input.source.trim();
  if (!platform) throw new RangeError('platform must not be empty');
  if (!objective) throw new RangeError('objective must not be empty');
  if (!currency) throw new RangeError('currency must not be empty');
  if (!source) throw new RangeError('source must not be empty');
  if (!Number.isFinite(input.minDailyBudget) || input.minDailyBudget < 0) {
    throw new RangeError('minDailyBudget must be a finite non-negative number');
  }
  const asOfMs = Date.parse(input.asOf);
  if (Number.isNaN(asOfMs)) {
    throw new RangeError('asOf must be a valid ISO 8601 timestamp');
  }
  const ttlSeconds = input.ttlSeconds ?? DEFAULT_PLATFORM_KNOWLEDGE_TTL_SECONDS;
  if (!Number.isInteger(ttlSeconds) || ttlSeconds <= 0) {
    throw new RangeError('ttlSeconds must be a positive integer');
  }
  return {
    platform,
    objective,
    currency,
    field: optionalText(input.field),
    minDailyBudget: Number(input.minDailyBudget.toFixed(4)),
    source,
    sourceUrl: optionalText(input.sourceUrl),
    quote: optionalText(input.quote),
    asOf: new Date(asOfMs).toISOString(),
    ttlSeconds,
    confidence: optionalText(input.confidence),
  };
}

const keyOf = (platform: string, objective: string, currency: string): string => `${platform}\0${objective}\0${currency}`;

/** In-process PlatformKnowledgeStore. */
export class InMemoryPlatformKnowledgeStore implements PlatformKnowledgeStore {
  private readonly entries = new Map<string, PlatformKnowledgeEntry>();

  constructor(private readonly clock: Clock = new SystemClock()) {}

  async list(filter: PlatformKnowledgeFilter = {}, now: Date = this.clock.now()): Promise<PlatformKnowledgeEntry[]> {
    const nowMs = now.getTime();
    const platform = filter.platform?.trim().toUpperCase();
    const currency = filter.currency?.trim().toUpperCase();
    const results: PlatformKnowledgeEntry[] = [];
    for (const entry of this.entries.values()) {
      if (platform && entry.platform !== platform) continue;
      if (currency && entry.currency !== currency) continue;
      const expiresAtMs = Date.parse(entry.asOf) + entry.ttlSeconds * 1000;
      if (expiresAtMs <= nowMs) continue;
      results.push(structuredClone(entry));
    }
    return results.sort((a, b) => a.platform.localeCompare(b.platform) || a.objective.localeCompare(b.objective) || a.currency.localeCompare(b.currency));
  }

  async upsert(input: UpsertPlatformKnowledgeInput, now: Date = this.clock.now()): Promise<PlatformKnowledgeEntry> {
    const normalized = normalizePlatformKnowledgeInput(input);
    const entry: PlatformKnowledgeEntry = {
      ...normalized,
      updatedAt: now.toISOString(),
    };
    this.entries.set(keyOf(entry.platform, entry.objective, entry.currency), entry);
    return structuredClone(entry);
  }

  async ping(): Promise<void> {
    // Always reachable.
  }

  async close(): Promise<void> {
    // Nothing to release.
  }
}
