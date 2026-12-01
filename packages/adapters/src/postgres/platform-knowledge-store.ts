import type pg from 'pg';
import type {
  PlatformKnowledgeEntry,
  PlatformKnowledgeFilter,
  PlatformKnowledgeStore,
  UpsertPlatformKnowledgeInput,
} from '@smallseedlabs/proba-memory-core';
import { normalizePlatformKnowledgeInput } from '../memory/platform-knowledge-store.js';
import { iso } from './pool.js';

const COLUMNS = 'platform, objective, currency, field, min_daily_budget, source, source_url, quote, as_of, ttl_seconds, confidence, updated_at';

function toEntry(r: Record<string, unknown>): PlatformKnowledgeEntry {
  return {
    platform: String(r.platform),
    objective: String(r.objective),
    currency: String(r.currency),
    field: r.field === null || r.field === undefined ? null : String(r.field),
    minDailyBudget: Number(r.min_daily_budget),
    source: String(r.source),
    sourceUrl: r.source_url === null || r.source_url === undefined ? null : String(r.source_url),
    quote: r.quote === null || r.quote === undefined ? null : String(r.quote),
    asOf: iso(r.as_of),
    ttlSeconds: Number(r.ttl_seconds),
    confidence: r.confidence === null || r.confidence === undefined ? null : String(r.confidence),
    updatedAt: iso(r.updated_at),
  };
}

/** PlatformKnowledgeStore on Postgres (`platform_knowledge`). */
export class PostgresPlatformKnowledgeStore implements PlatformKnowledgeStore {
  constructor(private readonly pool: pg.Pool) {}

  async list(filter: PlatformKnowledgeFilter = {}, now?: Date): Promise<PlatformKnowledgeEntry[]> {
    const conditions: string[] = [];
    const params: unknown[] = [];

    if (now) {
      params.push(now.toISOString());
      conditions.push(`as_of + ttl_seconds * interval '1 second' > $${params.length}::timestamptz`);
    } else {
      conditions.push(`as_of + ttl_seconds * interval '1 second' > now()`);
    }

    const platform = filter.platform?.trim().toUpperCase();
    if (platform) {
      params.push(platform);
      conditions.push(`platform = $${params.length}`);
    }

    const currency = filter.currency?.trim().toUpperCase();
    if (currency) {
      params.push(currency);
      conditions.push(`currency = $${params.length}`);
    }

    const r = await this.pool.query(
      `SELECT ${COLUMNS} FROM platform_knowledge WHERE ${conditions.join(' AND ')} ORDER BY platform, objective, currency`,
      params
    );
    return r.rows.map(toEntry);
  }

  async upsert(input: UpsertPlatformKnowledgeInput, now: Date = new Date()): Promise<PlatformKnowledgeEntry> {
    const n = normalizePlatformKnowledgeInput(input);
    const r = await this.pool.query(
      `INSERT INTO platform_knowledge (
         platform, objective, currency, field, min_daily_budget,
         source, source_url, quote, as_of, ttl_seconds, confidence, updated_at
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::timestamptz, $10, $11, $12::timestamptz)
       ON CONFLICT (platform, objective, currency) DO UPDATE SET
         field            = EXCLUDED.field,
         min_daily_budget = EXCLUDED.min_daily_budget,
         source           = EXCLUDED.source,
         source_url       = EXCLUDED.source_url,
         quote            = EXCLUDED.quote,
         as_of            = EXCLUDED.as_of,
         ttl_seconds      = EXCLUDED.ttl_seconds,
         confidence       = EXCLUDED.confidence,
         updated_at       = EXCLUDED.updated_at
       RETURNING ${COLUMNS}`,
      [
        n.platform,
        n.objective,
        n.currency,
        n.field,
        n.minDailyBudget,
        n.source,
        n.sourceUrl,
        n.quote,
        n.asOf,
        n.ttlSeconds,
        n.confidence,
        now.toISOString(),
      ]
    );
    return toEntry(r.rows[0] as Record<string, unknown>);
  }

  async ping(): Promise<void> {
    await this.pool.query('SELECT 1');
  }

  async close(): Promise<void> {
    // The pool belongs to the runtime that created it.
  }
}
