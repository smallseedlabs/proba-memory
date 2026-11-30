/* eslint-disable @typescript-eslint/no-explicit-any -- response bodies are inspected loosely in tests */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { NOW, TOKENS, createHarness, type Harness } from './harness.testing.js';

let h: Harness;

beforeAll(async () => {
  h = await createHarness({
    contextReader: true,
    env: {
      MEMORY_API_RATE_LIMIT_MAX: '1000',
      MEMORY_API_AUTH_FAILURE_LIMIT_MAX: '1000',
    },
  });
});

afterAll(async () => {
  await h.close();
});

describe('/v1/knowledge/platforms', () => {
  it('allows service callers without X-Act-As to PUT and GET shared platform knowledge', async () => {
    const serviceToken = await h.signers.mintServiceToken();

    const putRes = await h.put(
      '/v1/knowledge/platforms',
      {
        platform: 'meta',
        objective: 'link_clicks',
        currency: 'gbp',
        field: 'min_daily_budget_high_freq',
        minDailyBudget: 3.8,
        source: 'ads.platform_minimums',
        sourceUrl: 'https://developers.facebook.com/docs/marketing-api',
        quote: 'Minimum daily budget for LINK_CLICKS',
        asOf: NOW,
        ttlSeconds: 3600,
        confidence: 'high',
      },
      serviceToken
    );

    expect(putRes.status).toBe(200);
    expect(putRes.body.entry).toMatchObject({
      platform: 'META',
      objective: 'LINK_CLICKS',
      currency: 'GBP',
      field: 'min_daily_budget_high_freq',
      minDailyBudget: 3.8,
      source: 'ads.platform_minimums',
      ttlSeconds: 3600,
      confidence: 'high',
    });

    const getRes = await h.get('/v1/knowledge/platforms?platform=meta&currency=gbp', serviceToken);
    expect(getRes.status).toBe(200);
    expect(getRes.body.entries).toHaveLength(1);
    expect(getRes.body.entries[0].minDailyBudget).toBe(3.8);
  });

  it('enforces auth and roles: anonymous 401, viewer GET 200 / PUT 403, admin PUT 200', async () => {
    expect((await h.get('/v1/knowledge/platforms', null)).status).toBe(401);
    expect((await h.put('/v1/knowledge/platforms', {}, null)).status).toBe(401);

    const viewerGet = await h.get('/v1/knowledge/platforms', TOKENS.viewer);
    expect(viewerGet.status).toBe(200);

    const viewerPut = await h.put(
      '/v1/knowledge/platforms',
      {
        platform: 'reddit',
        objective: 'traffic',
        currency: 'USD',
        minDailyBudget: 5,
        source: 'docs',
        asOf: NOW,
      },
      TOKENS.viewer
    );
    expect(viewerPut.status).toBe(403);
    expect(viewerPut.body.error).toBe('insufficient_role');

    const adminPut = await h.put(
      '/v1/knowledge/platforms',
      {
        platform: 'reddit',
        objective: 'traffic',
        currency: 'USD',
        minDailyBudget: 5,
        source: 'docs',
        asOf: NOW,
        ttlSeconds: 7200,
      },
      TOKENS.admin
    );
    expect(adminPut.status).toBe(200);
    expect(adminPut.body.entry.platform).toBe('REDDIT');
  });

  it('validates payloads and excludes expired entries', async () => {
    const serviceToken = await h.signers.mintServiceToken();

    const badBody = await h.put(
      '/v1/knowledge/platforms',
      {
        platform: 'meta',
        objective: 'reach',
        currency: 'GBP',
        minDailyBudget: -5,
        source: 'docs',
        asOf: NOW,
      },
      serviceToken
    );
    expect(badBody.status).toBe(400);
    expect(badBody.body.error).toBe('invalid_body');

    const badQuery = await h.get('/v1/knowledge/platforms?actorId=someone', serviceToken);
    expect(badQuery.status).toBe(400);
    expect(badQuery.body.error).toBe('invalid_query');

    // Advance past META's 3600s TTL (REDDIT has 7200s TTL).
    h.clock.advance(3600 * 1000);
    const freshServiceToken = await h.signers.mintServiceToken();
    const activeAfterExpiry = await h.get('/v1/knowledge/platforms', freshServiceToken);
    expect(activeAfterExpiry.status).toBe(200);
    expect(activeAfterExpiry.body.entries.map((e: any) => e.platform)).toEqual(['REDDIT']);
  });
});
