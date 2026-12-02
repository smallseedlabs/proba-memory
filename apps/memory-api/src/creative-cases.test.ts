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

describe('/v1/knowledge/cases', () => {
  it('allows service callers to POST creative cases with source=research or campaign_result', async () => {
    const serviceToken = await h.signers.mintServiceToken();

    const researchCase = await h.post(
      '/v1/knowledge/cases',
      {
        kind: 'creative_case',
        title: 'Test Research Case',
        situation: {
          businessType: 'B2B SaaS',
          audience: 'founders',
          goal: 'signups',
          platform: 'Meta',
          proofAvailable: 'none',
        },
        strongExample: 'Strong example text',
        whyItWorks: 'It works because reasons',
        principles: ['test-principle'],
        outcome: 'Positive outcome',
        source: 'research',
      },
      serviceToken
    );

    expect(researchCase.status).toBe(200);
    expect(researchCase.body.id).toBeTruthy();

    const campaignCase = await h.post(
      '/v1/knowledge/cases',
      {
        kind: 'creative_case',
        title: 'Test Campaign Case',
        situation: {
          businessType: 'B2C',
          audience: 'consumers',
          goal: 'purchases',
          platform: 'Reddit',
          proofAvailable: 'campaign results',
        },
        strongExample: 'Campaign example',
        whyItWorks: 'Real campaign data',
        principles: ['data-driven'],
        outcome: 'Measured result',
        source: 'campaign_result',
        sourceRef: 'https://example.com/campaign/123',
      },
      serviceToken
    );

    expect(campaignCase.status).toBe(200);
    expect(campaignCase.body.id).toBeTruthy();
  });

  it('rejects service caller attempting to create cases with source=seed', async () => {
    const serviceToken = await h.signers.mintServiceToken();

    const seedCase = await h.post(
      '/v1/knowledge/cases',
      {
        kind: 'creative_case',
        title: 'Test Seed Case',
        situation: {
          businessType: 'B2B SaaS',
          audience: 'founders',
          goal: 'signups',
          platform: 'Meta',
          proofAvailable: 'none',
        },
        strongExample: 'Seed example',
        whyItWorks: 'From seed data',
        principles: ['seed-principle'],
        outcome: 'Seed outcome',
        source: 'seed',
      },
      serviceToken
    );

    expect(seedCase.status).toBe(403);
    expect(seedCase.body.error).toBe('insufficient_role');
  });

  it('allows admin to create cases with any source including seed', async () => {
    const seedCase = await h.post(
      '/v1/knowledge/cases',
      {
        kind: 'creative_case',
        title: 'Admin Seed Case',
        situation: {
          businessType: 'B2B SaaS',
          audience: 'founders',
          goal: 'signups',
          platform: 'Meta',
          proofAvailable: 'none',
        },
        strongExample: 'Admin seed example',
        whyItWorks: 'Admin created',
        principles: ['admin-principle'],
        outcome: 'Admin outcome',
        source: 'seed',
      },
      TOKENS.admin
    );

    expect(seedCase.status).toBe(200);
    expect(seedCase.body.id).toBeTruthy();
  });

  it('enforces auth: anonymous 401, viewer 403', async () => {
    const payload = {
      kind: 'creative_case',
      title: 'Test',
      situation: {
        businessType: 'B2B SaaS',
        audience: 'founders',
        goal: 'signups',
        platform: 'Meta',
        proofAvailable: 'none',
      },
      strongExample: 'Example',
      whyItWorks: 'Reasoning',
      principles: ['test'],
      outcome: 'Result',
      source: 'research',
    };

    expect((await h.post('/v1/knowledge/cases', payload, null)).status).toBe(401);

    const viewerPost = await h.post('/v1/knowledge/cases', payload, TOKENS.viewer);
    expect(viewerPost.status).toBe(403);
    expect(viewerPost.body.error).toBe('insufficient_role');
  });

  it('allows search by any authenticated user', async () => {
    // Insert a case first
    await h.post(
      '/v1/knowledge/cases',
      {
        kind: 'creative_case',
        title: 'Searchable Case',
        situation: {
          businessType: 'B2B SaaS',
          audience: 'founders',
          goal: 'signups',
          platform: 'Meta',
          proofAvailable: 'product screenshots',
        },
        strongExample: 'Specific measurable benefit',
        whyItWorks: 'Concrete pain point addressed',
        principles: ['hook-first', 'specific-benefit'],
        outcome: 'High engagement',
        source: 'research',
      },
      TOKENS.admin
    );

    const searchRes = await h.post(
      '/v1/knowledge/cases/search',
      {
        query: 'B2B SaaS specific benefit',
        kind: 'creative_case',
        k: 5,
      },
      TOKENS.viewer
    );

    expect(searchRes.status).toBe(200);
    expect(Array.isArray(searchRes.body.cases)).toBe(true);
  });
});
