import { describe, expect, it } from 'vitest';
import { InMemoryPlatformKnowledgeStore } from './platform-knowledge-store.js';
import { ManualClock } from './clock-ids.js';

describe('InMemoryPlatformKnowledgeStore', () => {
  it('upserts, normalizes keys, filters by platform/currency, and excludes expired entries', async () => {
    const clock = new ManualClock('2026-11-29T10:00:00.000Z');
    const store = new InMemoryPlatformKnowledgeStore(clock);

    const inserted = await store.upsert({
      platform: 'meta',
      objective: 'link_clicks',
      currency: 'gbp',
      field: 'min_daily_budget_high_freq',
      minDailyBudget: 3.8,
      source: 'ads.platform_minimums',
      sourceUrl: 'https://developers.facebook.com/docs/marketing-api',
      quote: 'Minimum daily budget for link clicks',
      asOf: '2026-11-29T10:00:00.000Z',
      ttlSeconds: 3600,
      confidence: 'high',
    });

    expect(inserted).toMatchObject({
      platform: 'META',
      objective: 'LINK_CLICKS',
      currency: 'GBP',
      field: 'min_daily_budget_high_freq',
      minDailyBudget: 3.8,
      ttlSeconds: 3600,
      updatedAt: '2026-11-29T10:00:00.000Z',
    });

    await store.upsert({
      platform: 'reddit',
      objective: 'traffic',
      currency: 'USD',
      minDailyBudget: 5,
      source: 'docs',
      asOf: '2026-11-29T10:00:00.000Z',
      ttlSeconds: 7200,
    });

    expect(await store.list()).toHaveLength(2);
    expect(await store.list({ platform: 'meta' })).toHaveLength(1);
    expect(await store.list({ currency: 'usd' })).toHaveLength(1);

    // Advance past META's 3600s TTL, but before REDDIT's 7200s TTL.
    clock.advance(3600 * 1000);
    const remaining = await store.list();
    expect(remaining).toHaveLength(1);
    expect(remaining[0].platform).toBe('REDDIT');
  });

  it('overwrites existing entry on conflict and validates inputs', async () => {
    const clock = new ManualClock('2026-11-29T10:00:00.000Z');
    const store = new InMemoryPlatformKnowledgeStore(clock);

    await store.upsert({
      platform: 'META',
      objective: 'LINK_CLICKS',
      currency: 'GBP',
      minDailyBudget: 3.72,
      source: 'web.read',
      asOf: '2026-11-29T09:00:00.000Z',
    });

    clock.advance(60_000);
    const updated = await store.upsert({
      platform: 'meta',
      objective: 'link_clicks',
      currency: 'gbp',
      minDailyBudget: 3.85,
      source: 'ads.platform_minimums',
      asOf: '2026-11-29T10:01:00.000Z',
    });

    expect(updated.minDailyBudget).toBe(3.85);
    expect(updated.updatedAt).toBe('2026-11-29T10:01:00.000Z');
    expect(await store.list()).toHaveLength(1);

    await expect(
      store.upsert({ platform: ' ', objective: 'LINK_CLICKS', currency: 'GBP', minDailyBudget: 1, source: 'test', asOf: '2026-11-29T10:00:00Z' })
    ).rejects.toThrow(RangeError);
    await expect(
      store.upsert({ platform: 'META', objective: 'LINK_CLICKS', currency: 'GBP', minDailyBudget: -1, source: 'test', asOf: '2026-11-29T10:00:00Z' })
    ).rejects.toThrow(RangeError);
    await expect(
      store.upsert({ platform: 'META', objective: 'LINK_CLICKS', currency: 'GBP', minDailyBudget: 1, source: 'test', asOf: 'not-a-date' })
    ).rejects.toThrow(RangeError);
  });
});
