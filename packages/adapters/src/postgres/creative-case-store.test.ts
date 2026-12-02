import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { CreativeCaseInsert } from '@smallseedlabs/proba-memory-core';
import { getTestPool, testDatabaseUrl, TEST_DIMENSION } from './test-db.js';
import { PostgresCreativeCaseStore } from './creative-case-store.js';
import { HashEmbedder } from '../embedders/hash-embedder.js';
import { runMigrations } from './migrate.js';
import type pg from 'pg';

    10|let pool: pg.Pool;
let store: PostgresCreativeCaseStore;

beforeAll(async () => {
  pool = getTestPool();
  await runMigrations(testDatabaseUrl(), { logger: undefined });
  const embedder = new HashEmbedder({ dimension: TEST_DIMENSION, nodeEnv: 'test', allowLocal: false });
  store = new PostgresCreativeCaseStore(pool, embedder);
});

    20|afterAll(async () => {
  await pool.end();
});

const makeCase = (overrides: Partial<CreativeCaseInsert> = {}): CreativeCaseInsert => ({
  kind: 'creative_case',
  title: 'Meta Feed: B2B SaaS — Hook-first benefit',
  situation: {
    businessType: 'B2B SaaS',
    stage: 'growth',
    audience: 'founders and ops managers',
    30|    goal: 'signups',
    platform: 'Meta',
    proofAvailable: 'product screenshots',
  },
  strongExample: 'Cut manual reporting from 4 hours to 4 minutes. Book a demo.',
  whyItWorks: 'Specific measurable benefit in the first line, concrete pain (manual reporting), clear CTA that matches landing page offer (demo), no filler',
  principles: ['hook-first', 'specific-benefit', 'clear-cta', 'pain-driven'],
  outcome: 'High engagement because the hook names the exact problem busy ops managers face, and the benefit is concrete enough to judge relevance instantly',
  source: 'seed',
  ...overrides,
    40|});

describe('PostgresCreativeCaseStore', () => {
  it('inserts a case with embedding and returns its id', async () => {
    const caseData = makeCase();
    const { id } = await store.insert(caseData);
    expect(id).toBeTruthy();
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
  });
    50|
  it('searches cases by query and returns top k results', async () => {
    await store.insert(makeCase({ title: 'Meta Feed: Hook-first benefit', strongExample: 'specific measurable benefit' }));
    await store.insert(makeCase({ title: 'Reddit: Native tone', strongExample: 'authentic practitioner voice', situation: { ...makeCase().situation, platform: 'Reddit' } }));

    const results = await store.search({ query: 'specific benefit for B2B', k: 5 });
    expect(results.length).toBeGreaterThan(0);
    expect(results.length).toBeLessThanOrEqual(5);
    expect(results[0].case.title).toBeTruthy();
    expect(results[0].score).toBeGreaterThanOrEqual(0);
    expect(results[0].score).toBeLessThanOrEqual(1);
    60|  });

  it('respects k limit (max 10)', async () => {
    const results = await store.search({ query: 'ad creative', k: 3 });
    expect(results.length).toBeLessThanOrEqual(3);
  });

  it('filters by platform when specified', async () => {
    await store.insert(makeCase({ situation: { ...makeCase().situation, platform: 'Meta' } }));
    await store.insert(makeCase({ situation: { ...makeCase().situation, platform: 'Reddit' } }));
    70|
    const metaResults = await store.search({ query: 'ad creative', platform: 'Meta' });
    expect(metaResults.every((r) => r.case.situation.platform === 'META')).toBe(true);

    const redditResults = await store.search({ query: 'ad creative', platform: 'Reddit' });
    expect(redditResults.every((r) => r.case.situation.platform === 'REDDIT')).toBe(true);
  });

  it('deduplicates near-identical cases by updating instead of inserting', async () => {
    const caseData = makeCase({ title: 'Dedup test case', strongExample: 'unique example text 12345' });
    80|    const { id: id1 } = await store.insert(caseData);

    // Insert near-identical case (same strongExample → high similarity).
    const nearDuplicate = makeCase({ title: 'Dedup test case updated', strongExample: 'unique example text 12345' });
    const { id: id2 } = await store.insert(nearDuplicate);

    // Should return the same id (updated, not inserted).
    expect(id2).toBe(id1);
  });

    90|  it('respects kind filter (creative_case only)', async () => {
    await store.insert(makeCase());
    const results = await store.search({ query: 'any query', k: 10 });
    expect(results.every((r) => r.case.kind === 'creative_case')).toBe(true);
  });

  it('seed is idempotent: inserting the same case twice updates it', async () => {
    const caseData = makeCase({ title: 'Idempotent seed test', strongExample: 'idempotent seed example 999' });
    const { id: id1 } = await store.insert(caseData);
    const { id: id2 } = await store.insert(caseData);
   100|    expect(id2).toBe(id1);
  });
});
