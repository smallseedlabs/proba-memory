import { describe, expect, it, vi } from 'vitest';
import type { Embedder } from '@smallseedlabs/proba-memory-core';
import type pg from 'pg';
import { fullTextTerms, PostgresCreativeCaseStore } from './creative-case-store.js';

const row = (id: string, title: string) => ({
  id,
  kind: 'creative_case',
  title,
  situation_business_type: 'B2B',
  situation_stage: null,
  situation_audience: 'ops leads',
  situation_goal: 'traffic',
  situation_platform: 'META',
  situation_proof_available: 'none',
  weak_example: null,
  strong_example: 's',
  why_it_works: 'w',
  principles: ['ad-image'],
  outcome: 'o',
  source: 'seed',
  source_ref: null,
  created_at: new Date(),
  updated_at: new Date(),
  score: 0.5,
});

function fakePool(handler: (sql: string, params: unknown[]) => unknown[]) {
  const calls: Array<{ sql: string; params: unknown[] }> = [];
  const pool = {
    query: vi.fn(async (sql: string, params: unknown[] = []) => {
      calls.push({ sql, params });
      return { rows: handler(sql, params) };
    }),
  } as unknown as pg.Pool;
  return { pool, calls };
}

const embedder = (impl: () => Promise<number[][]>): Embedder =>
  ({ name: 'openai-compatible', model: 'gemini-embedding-001', version: 'v1', dimension: 3, embed: vi.fn(impl), ping: vi.fn(), close: vi.fn() }) as unknown as Embedder;

describe('creative case store: embedder failure never becomes an error', () => {
  it.each([['429 quota'], ['503 unavailable'], ['timeout']])('falls back to Postgres full-text search on %s', async (reason) => {
    const { pool, calls } = fakePool(() => [row('00000000-0000-4000-8000-000000000001', 'Ad image: a')]);
    const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn(), child: vi.fn() };
    const store = new PostgresCreativeCaseStore(pool, embedder(async () => { throw new Error(reason); }), logger as never);
    const res = await store.search({ query: 'AI pilot stalled operations manager', k: 3 });
    expect(res).toHaveLength(1);
    expect(res[0]!.path).toBe('fulltext');
    expect(calls.every((c) => !c.sql.includes('<=>'))).toBe(true);
    expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('full-text fallback'), expect.objectContaining({ reason: expect.stringContaining(reason) }));
    expect(logger.info).toHaveBeenCalledWith('creative case search', expect.objectContaining({ path: 'fulltext', returned: 1 }));
  });

  it('insert stores the case without a vector (no model recorded) when the embedder is down', async () => {
    const { pool, calls } = fakePool((sql) => (sql.startsWith('INSERT') ? [{ id: 'new-id' }] : []));
    const store = new PostgresCreativeCaseStore(pool, embedder(async () => { throw new Error('429'); }));
    const out = await store.insert({
      kind: 'creative_case', title: 't', situation: { businessType: 'b', audience: 'a', goal: 'g', platform: 'meta', proofAvailable: 'p' },
      strongExample: 's', whyItWorks: 'w', principles: [], outcome: 'o', source: 'seed',
    } as never);
    expect(out.id).toBe('new-id');
    const insert = calls.find((c) => c.sql.startsWith('INSERT'))!;
    expect(insert.params.slice(14, 17)).toEqual([null, null, null]);
  });
});

describe('creative case store: re-seeding during an outage', () => {
  it('keeps the existing vector and its model when the embedder is down (never nulls or relabels it)', async () => {
    const { pool, calls } = fakePool((sql) => (sql.includes('lower(title)') ? [{ id: 'existing' }] : []));
    const store = new PostgresCreativeCaseStore(pool, embedder(async () => { throw new Error('429'); }));
    await store.insert({
      kind: 'creative_case', title: 't', situation: { businessType: 'b', audience: 'a', goal: 'g', platform: 'meta', proofAvailable: 'p' },
      strongExample: 's', whyItWorks: 'w', principles: [], outcome: 'o', source: 'seed',
    } as never);
    const update = calls.find((c) => c.sql.startsWith('UPDATE'))!;
    expect(update.sql).toContain('COALESCE($15::vector, embedding)');
    expect(update.sql).toMatch(/CASE WHEN \$15::vector IS NULL THEN embedding_model/);
    expect(update.params.slice(14, 17)).toEqual([null, null, null]);
  });
});

describe('creative case store: vector spaces are never mixed', () => {
  it('compares only with rows embedded by the same model and version, and tops up by text only', async () => {
    const { pool, calls } = fakePool((sql) => (sql.includes('<=>') ? [row('00000000-0000-4000-8000-000000000002', 'Ad image: v')] : [row('00000000-0000-4000-8000-000000000003', 'Ad image: t')]));
    const store = new PostgresCreativeCaseStore(pool, embedder(async () => [[0.1, 0.2, 0.3]]));
    const res = await store.search({ query: 'stalled pilot', k: 3 });
    expect(res.map((r) => r.path)).toEqual(['vector', 'fulltext']);
    const vec = calls.find((c) => c.sql.includes('<=>'))!;
    expect(vec.sql).toContain('embedding_model = $4');
    expect(vec.sql).toContain('embedding_version = $5');
    expect(vec.params).toContain('gemini-embedding-001');
    const text = calls.find((c) => !c.sql.includes('<=>'))!;
    expect(text.sql).toMatch(/embedding IS NULL OR embedding_model IS DISTINCT FROM/);
    expect(text.sql).not.toContain('<=>');
  });

  it('duplicate detection by vector is restricted to the same model as well', async () => {
    const { pool, calls } = fakePool((sql) => (sql.startsWith('INSERT') ? [{ id: 'x' }] : []));
    const store = new PostgresCreativeCaseStore(pool, embedder(async () => [[0.1, 0.2, 0.3]]));
    await store.insert({
      kind: 'creative_case', title: 't', situation: { businessType: 'b', audience: 'a', goal: 'g', platform: 'meta', proofAvailable: 'p' },
      strongExample: 's', whyItWorks: 'w', principles: [], outcome: 'o', source: 'seed',
    } as never);
    expect(calls.find((c) => c.sql.includes('<=>'))!.sql).toContain('embedding_model = $2');
  });

  it('builds an OR query from distinctive words', () => {
    expect(fullTextTerms('The AI pilot, the pilot stalled!')).toEqual(['the', 'pilot', 'stalled']);
  });
});
