/**
 * Request schemas of the memory API. Every route parses its query or body through one of these:
 * unknown fields are rejected (so nobody can pass a workspaceId or any other scope), every string is
 * bounded, every list is capped. The workspace never appears here: it comes from the authenticated session.
 */

import { z } from 'zod';
import { MEMORY_CATEGORIES, MEMORY_LIST_DEFAULT_LIMIT, MEMORY_LIST_MAX_LIMIT, MEMORY_STATUSES, type MemoryFilter } from '@smallseedlabs/proba-memory-core';
import { ApiError } from './errors.js';

/** Caps of the API. Exported so docs, the portal and tests agree with the code. */
export const API_LIMITS = {
  search: { maxQueryChars: 2000, defaultLimit: 10, maxLimit: 50, maxTokenBudget: 8000, maxTags: 8, maxTagChars: 64 },
  /** The `context-reader` role asks for fewer, smaller answers: at most 20 memories, and its default is 5. */
  contextReader: { defaultLimit: 5, maxLimit: 20, maxTokenBudget: 4000 },
  list: { defaultLimit: MEMORY_LIST_DEFAULT_LIMIT, maxLimit: MEMORY_LIST_MAX_LIMIT },
  retrievals: { defaultLimit: 50, maxLimit: 100 },
  jobs: { defaultLimit: 50, maxLimit: 200 },
  idMaxLength: 128,
  cursorMaxLength: 512,
  bodyMaxBytes: 32 * 1024,
} as const;

export const JOB_STATUSES = ['running', 'succeeded', 'failed'] as const;
export const JOB_TRIGGERS = ['schedule', 'manual'] as const;

export const SOURCE_KINDS = ['audit', 'goal', 'approval', 'thread', 'analytics', 'other'] as const;

const isoUtc = z
  .string()
  .datetime({ message: 'must be an ISO 8601 UTC timestamp ending in Z, for example 2026-10-25T10:00:00Z' })
  .transform((v) => new Date(v).toISOString());
const idToken = z
  .string()
  .min(1)
  .max(API_LIMITS.idMaxLength)
  .regex(/^[A-Za-z0-9_.:@/-]+$/, 'letters, digits and _ . : @ / - only');
const unit = z.number().min(0, 'between 0 and 1').max(1, 'between 0 and 1');

/** Query lists are written `a,b` or by repeating the parameter. */
const listOf = <T extends z.ZodTypeAny>(item: T) =>
  z.preprocess((v) => {
    if (v === undefined) return undefined;
    const parts = (Array.isArray(v) ? v : [v]).flatMap((x) => (typeof x === 'string' ? x.split(',') : [x]));
    return parts.map((x) => (typeof x === 'string' ? x.trim() : x)).filter((x) => x !== '');
  }, z.array(item).min(1).max(8));

const tagSchema = z
  .string()
  .min(1)
  .max(API_LIMITS.search.maxTagChars)
  .regex(/^[A-Za-z0-9_.:-]+$/, 'letters, digits and _ . : - only');

const categorySchema = z.enum(MEMORY_CATEGORIES);
const statusSchema = z.enum(MEMORY_STATUSES);
const sourceKindSchema = z.enum(SOURCE_KINDS);

/** The filter object of a search request. */
export const filterBodySchema = z
  .object({
    categories: z.array(categorySchema).min(1).max(MEMORY_CATEGORIES.length).optional(),
    /** The kinds of memory wanted: the same values as `categories` (use one of the two). */
    kinds: z.array(categorySchema).min(1).max(MEMORY_CATEGORIES.length).optional(),
    /** At least one of these tags: the signals a memory was learned from, such as `approval.rejected`. */
    tags: z.array(tagSchema).min(1).max(API_LIMITS.search.maxTags).optional(),
    /** Administrators only: viewers always get active memories. */
    statuses: z.array(statusSchema).min(1).max(MEMORY_STATUSES.length).optional(),
    minConfidence: unit.optional(),
    minImportance: unit.optional(),
    goalId: idToken.optional(),
    threadId: idToken.optional(),
    sourceKind: sourceKindSchema.optional(),
    createdFrom: isoUtc.optional(),
    createdTo: isoUtc.optional(),
  })
  .strict();

export const searchBodySchema = z
  .object({
    query: z.string().trim().min(1, 'must not be empty').max(API_LIMITS.search.maxQueryChars),
    filter: filterBodySchema.optional(),
    limit: z.number().int().min(1).max(API_LIMITS.search.maxLimit).optional(),
    tokenBudget: z.number().int().min(1).max(API_LIMITS.search.maxTokenBudget).optional(),
    rerank: z.boolean().optional(),
    /** Drop results whose score is below this (0..1). The scoring profile's own floor still applies. */
    minScore: unit.optional(),
    /** Administrators only: return every candidate with its features. */
    includeCandidates: z.boolean().optional(),
  })
  .strict();
export type SearchBody = z.output<typeof searchBodySchema>;

const limitParam = z.coerce.number().int().min(1, 'must be at least 1').max(API_LIMITS.list.maxLimit, `at most ${API_LIMITS.list.maxLimit}`).default(API_LIMITS.list.defaultLimit);

export const listQuerySchema = z
  .object({
    category: listOf(categorySchema).optional(),
    status: listOf(statusSchema).optional(),
    minConfidence: z.coerce.number().min(0).max(1).optional(),
    minImportance: z.coerce.number().min(0).max(1).optional(),
    goalId: idToken.optional(),
    threadId: idToken.optional(),
    sourceKind: sourceKindSchema.optional(),
    createdFrom: isoUtc.optional(),
    createdTo: isoUtc.optional(),
    limit: limitParam,
    cursor: z.string().min(1).max(API_LIMITS.cursorMaxLength).optional(),
  })
  .strict();
export type ListQuery = z.output<typeof listQuerySchema>;

export const memoryParamsSchema = z.object({ id: z.string().uuid().transform((v) => v.toLowerCase()) }).strict();

export const retrievalParamsSchema = z.object({ id: z.string().uuid().transform((v) => v.toLowerCase()) }).strict();

const retrievalsLimitParam = z.coerce
  .number()
  .int()
  .min(1, 'must be at least 1')
  .max(API_LIMITS.retrievals.maxLimit, `at most ${API_LIMITS.retrievals.maxLimit}`)
  .default(API_LIMITS.retrievals.defaultLimit);

export const memoryRetrievalsQuerySchema = z.object({ limit: retrievalsLimitParam }).strict();
export type MemoryRetrievalsQuery = z.output<typeof memoryRetrievalsQuerySchema>;

const jobsLimitParam = z.coerce
  .number()
  .int()
  .min(1, 'must be at least 1')
  .max(API_LIMITS.jobs.maxLimit, `at most ${API_LIMITS.jobs.maxLimit}`)
  .default(API_LIMITS.jobs.defaultLimit);

export const jobRunsQuerySchema = z
  .object({
    job: z
      .string()
      .trim()
      .min(1)
      .max(64)
      .regex(/^[A-Za-z0-9_-]+$/, 'letters, digits, _ and - only')
      .optional(),
    status: z.enum(JOB_STATUSES).optional(),
    limit: jobsLimitParam,
  })
  .strict();
export type JobRunsQuery = z.output<typeof jobRunsQuerySchema>;

export const noQuerySchema = z.object({}).strict();

export const platformKnowledgeQuerySchema = z
  .object({
    platform: z.string().trim().min(1).max(64).regex(/^[A-Za-z0-9_.-]+$/, 'letters, digits and _ . - only').optional(),
    currency: z.string().trim().min(1).max(16).regex(/^[A-Za-z0-9_-]+$/, 'letters, digits, _ and - only').optional(),
  })
  .strict();
export type PlatformKnowledgeQuery = z.output<typeof platformKnowledgeQuerySchema>;

export const platformKnowledgeUpsertBodySchema = z
  .object({
    platform: z.string().trim().min(1, 'must not be empty').max(64),
    objective: z.string().trim().min(1, 'must not be empty').max(128),
    currency: z.string().trim().min(1, 'must not be empty').max(16),
    field: z.string().trim().min(1).max(128).nullable().optional(),
    minDailyBudget: z.number().finite().min(0, 'must be non-negative'),
    source: z.string().trim().min(1, 'must not be empty').max(128),
    sourceUrl: z.string().trim().url('must be a valid URL').max(2048).nullable().optional(),
    quote: z.string().trim().min(1).max(2000).nullable().optional(),
    asOf: z.string().datetime({ offset: true, message: 'must be an ISO 8601 timestamp' }).transform((v) => new Date(v).toISOString()),
    ttlSeconds: z.number().int().min(1, 'must be at least 1').max(365 * 24 * 60 * 60).optional(),
    confidence: z.string().trim().min(1).max(32).nullable().optional(),
  })
  .strict();
export type PlatformKnowledgeUpsertBody = z.output<typeof platformKnowledgeUpsertBodySchema>;

/** The two parameters every `context-reader` call carries; checked against the assertion before any route runs. */
export const actAsParamsSchema = z.object({ actorId: z.string().min(1).max(API_LIMITS.idMaxLength), workspaceId: z.string().min(1).max(API_LIMITS.idMaxLength) });

export const creativeCaseSearchBodySchema = z
  .object({
    query: z.string().trim().min(1, 'must not be empty').max(API_LIMITS.search.maxQueryChars),
    kind: z.literal('creative_case'),
    k: z.number().int().min(1).max(10).optional(),
    platform: z.string().trim().min(1).max(32).optional(),
  })
  .strict();

export const creativeCaseInsertBodySchema = z
  .object({
    kind: z.literal('creative_case'),
    title: z.string().trim().min(1).max(200),
    situation: z.object({
      businessType: z.string().trim().min(1).max(100),
      stage: z.string().trim().min(1).max(100).optional(),
      audience: z.string().trim().min(1).max(200),
      goal: z.string().trim().min(1).max(100),
      platform: z.string().trim().min(1).max(32),
      proofAvailable: z.string().trim().min(1).max(100),
    }),
    weakExample: z.string().trim().min(1).max(2000).optional(),
    strongExample: z.string().trim().min(1).max(2000),
    whyItWorks: z.string().trim().min(1).max(2000),
    principles: z.array(z.string().trim().min(1).max(100)).max(20),
    outcome: z.string().trim().min(1).max(1000),
    source: z.enum(['seed', 'research', 'campaign_result']),
    sourceRef: z.string().trim().min(1).max(500).optional(),
  })
  .strict();

/** Turn the validated filter fields into the store's MemoryFilter (dropping what is not set). */
export function toMemoryFilter(f: {
  categories?: readonly string[];
  tags?: readonly string[];
  statuses?: readonly string[];
  minConfidence?: number;
  minImportance?: number;
  goalId?: string;
  threadId?: string;
  sourceKind?: string;
  createdFrom?: string;
  createdTo?: string;
}): MemoryFilter {
  const out: MemoryFilter = {};
  if (f.categories?.length) out.categories = [...new Set(f.categories)] as MemoryFilter['categories'];
  if (f.tags?.length) out.tags = [...new Set(f.tags)];
  if (f.statuses?.length) out.statuses = [...new Set(f.statuses)] as MemoryFilter['statuses'];
  if (f.minConfidence !== undefined) out.minConfidence = f.minConfidence;
  if (f.minImportance !== undefined) out.minImportance = f.minImportance;
  if (f.goalId !== undefined) out.goalId = f.goalId;
  if (f.threadId !== undefined) out.threadId = f.threadId;
  if (f.sourceKind !== undefined) out.sourceKind = f.sourceKind as MemoryFilter['sourceKind'];
  if (f.createdFrom !== undefined) out.createdFrom = f.createdFrom;
  if (f.createdTo !== undefined) out.createdTo = f.createdTo;
  return out;
}

/** Parse `input` or throw a 400 naming every problem (parameter path and message, never the value). */
export function parseWith<S extends z.ZodTypeAny>(schema: S, input: unknown, what: 'query' | 'path' | 'body' = 'query'): z.output<S> {
  const parsed = schema.safeParse(input ?? {});
  if (parsed.success) return parsed.data;
  const label = what === 'query' ? 'query parameters' : what === 'path' ? 'path parameters' : 'request body fields';
  throw new ApiError(
    400,
    what === 'query' ? 'invalid_query' : what === 'path' ? 'invalid_path' : 'invalid_body',
    `Some ${label} are not valid.`,
    parsed.error.issues.map((i) => ({
      path: i.path.join('.') || '(root)',
      message: i.code === 'unrecognized_keys' ? `unknown field: ${i.keys.join(', ')}` : i.message,
    }))
  );
}
