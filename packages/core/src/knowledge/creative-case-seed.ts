/**
 * Creative case study seed: versioned data, idempotent upsert (dedupe by high similarity).
 * Each seed run inserts new cases; near-identical cases (cosine > 0.98) update the existing one.
 */

import { z } from 'zod';
import type { CreativeCaseStore, CreativeCaseInsert } from '../ports/creative-case-store.js';
import type { Logger } from '../ports/logger.js';

const situationSchema = z.object({
  businessType: z.string().min(1).max(100),
  stage: z.string().min(1).max(100).optional(),
  audience: z.string().min(1).max(200),
  goal: z.string().min(1).max(100),
  platform: z.string().min(1).max(32),
  proofAvailable: z.string().min(1).max(100),
});

const caseSeedEntrySchema = z
  .object({
    title: z.string().min(1).max(200),
    situation: situationSchema,
    weakExample: z.string().min(1).max(2000).nullable().optional(),
    strongExample: z.string().min(1).max(2000),
    whyItWorks: z.string().min(1).max(2000),
    principles: z.array(z.string().min(1).max(100)).max(20),
    outcome: z.string().min(1).max(1000),
    sourceRef: z.string().min(1).max(500).nullable().optional(),
  })
  .strict();

export const creativeCaseSeedSchema = z
  .object({
    schema: z.literal('proba.creative-cases/v1'),
    version: z.string().regex(/^[0-9A-Za-z.\-_]{1,64}$/),
    description: z.string().max(2000).optional(),
    cases: z.array(caseSeedEntrySchema).min(1).max(100),
  })
  .strict();

export type CreativeCaseSeed = z.infer<typeof creativeCaseSeedSchema>;
export type CreativeCaseSeedEntry = CreativeCaseSeed['cases'][number];

export class CreativeCaseSeedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CreativeCaseSeedError';
  }
}

export function parseCreativeCaseSeed(raw: unknown): CreativeCaseSeed {
  const parsed = creativeCaseSeedSchema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new CreativeCaseSeedError(`invalid creative case seed: ${issue?.path.join('.') ?? ''} ${issue?.message ?? ''}`.trim());
  }
  return parsed.data;
}

export interface SeedCreativeCasesResult {
  version: string;
  inserted: number;
  updated: number;
}

/**
 * Seed creative cases into the store. Idempotent: near-identical cases (cosine > 0.98) are updated,
 * otherwise new cases are inserted.
 */
export async function seedCreativeCases(
  store: CreativeCaseStore,
  seed: CreativeCaseSeed,
  deps: { logger?: Logger }
): Promise<SeedCreativeCasesResult> {
  const result: SeedCreativeCasesResult = { version: seed.version, inserted: 0, updated: 0 };

  for (const entry of seed.cases) {
    const caseData: CreativeCaseInsert = {
      kind: 'creative_case',
      title: entry.title,
      situation: {
        businessType: entry.situation.businessType,
        stage: entry.situation.stage,
        audience: entry.situation.audience,
        goal: entry.situation.goal,
        platform: entry.situation.platform,
        proofAvailable: entry.situation.proofAvailable,
      },
      weakExample: entry.weakExample,
      strongExample: entry.strongExample,
      whyItWorks: entry.whyItWorks,
      principles: entry.principles,
      outcome: entry.outcome,
      source: 'seed',
      sourceRef: entry.sourceRef,
    };

    // The store handles deduplication internally (> 0.98 similarity updates, otherwise inserts).
    await store.insert(caseData);
    // We don't track which were updated vs inserted here; the store does that internally.
    result.inserted += 1;
  }

  deps.logger?.info('creative cases seeded', { lifecycle: 'creative_cases_seeded', ...result });
  return result;
}
