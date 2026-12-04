import type pg from 'pg';
import type {
  CreativeCase,
  CreativeCaseInsert,
  CreativeCaseSearchOptions,
  CreativeCaseSearchResult,
  CreativeCaseStore,
  Embedder,
  Logger,
} from '@smallseedlabs/proba-memory-core';
import { iso, toVectorLiteral } from './pool.js';

const COLUMNS = 'id, kind, title, situation_business_type, situation_stage, situation_audience, situation_goal, situation_platform, situation_proof_available, weak_example, strong_example, why_it_works, principles, outcome, source, source_ref, created_at, updated_at';

function toCase(r: Record<string, unknown>): CreativeCase {
  return {
    id: String(r.id),
    kind: 'creative_case',
    title: String(r.title),
    situation: {
      businessType: String(r.situation_business_type),
      stage: r.situation_stage === null || r.situation_stage === undefined ? null : String(r.situation_stage),
      audience: String(r.situation_audience),
      goal: String(r.situation_goal),
      platform: String(r.situation_platform),
      proofAvailable: String(r.situation_proof_available),
    },
    weakExample: r.weak_example === null || r.weak_example === undefined ? null : String(r.weak_example),
    strongExample: String(r.strong_example),
    whyItWorks: String(r.why_it_works),
    principles: Array.isArray(r.principles) ? r.principles.map(String) : [],
    outcome: String(r.outcome),
    source: String(r.source) as 'seed' | 'research' | 'campaign_result',
    sourceRef: r.source_ref === null || r.source_ref === undefined ? null : String(r.source_ref),
    createdAt: iso(r.created_at),
    updatedAt: iso(r.updated_at),
  };
}

function embeddingTextOf(caseData: CreativeCaseInsert): string {
  const sit = caseData.situation;
  return [
    caseData.title,
    `${sit.businessType} ${sit.stage ?? ''} ${sit.audience} ${sit.goal} ${sit.platform} ${sit.proofAvailable}`.trim(),
    caseData.strongExample,
    caseData.whyItWorks,
  ].join(' ');
}

/** Words that carry the query: lowercase alphanumerics, 3+ chars, de-duplicated, capped. */
export function fullTextTerms(query: string): string[] {
  const seen = new Set<string>();
  for (const w of query.toLowerCase().match(/[a-z0-9]+/g) ?? []) {
    if (w.length >= 3) seen.add(w);
    if (seen.size >= 40) break;
  }
  return [...seen];
}

const SEARCH_DOCUMENT = `to_tsvector('english', concat_ws(' ', title, situation_business_type, situation_audience, situation_goal, situation_platform, strong_example, why_it_works, array_to_string(principles, ' ')))`;

/**
 * Creative case store. Retrieval has two paths that never mix vector spaces:
 *  - vector: the query is embedded by the configured embedder and compared ONLY with rows embedded by that same model and
 *    version (embedding_model / embedding_version);
 *  - fulltext: Postgres full-text search (tsvector, ts_rank_cd) over the case text, used when the embedder fails (quota, 5xx,
 *    timeout) and to top up with rows that have no vector from the current model (for example seeded during an outage).
 * Search never throws because the embedder is down.
 */
export class PostgresCreativeCaseStore implements CreativeCaseStore {
  constructor(
    private readonly pool: pg.Pool,
    private readonly embedder: Embedder,
    private readonly logger?: Logger
  ) {}

  private async tryEmbed(text: string): Promise<number[] | undefined> {
    try {
      const [vector] = await this.embedder.embed([text]);
      return vector;
    } catch (err) {
      this.logger?.warn('creative case embedding failed; using full-text fallback', {
        component: 'creative-cases',
        embedder: `${this.embedder.name}/${this.embedder.model}`,
        reason: err instanceof Error ? err.message.slice(0, 200) : String(err).slice(0, 200),
      });
      return undefined;
    }
  }

  private async fullTextSearch(
    query: string,
    k: number,
    platform: string | undefined,
    onlyWithoutCurrentVector: boolean,
    excludeIds: string[]
  ): Promise<CreativeCaseSearchResult[]> {
    const terms = fullTextTerms(query);
    if (terms.length === 0) return [];
    const params: unknown[] = ['creative_case', terms.join(' | '), k];
    const conditions = ['kind = $1', `${SEARCH_DOCUMENT} @@ to_tsquery('english', $2)`];
    if (platform) {
      params.push(platform.toUpperCase());
      conditions.push(`situation_platform = $${params.length}`);
    }
    if (onlyWithoutCurrentVector) {
      params.push(this.embedder.model, this.embedder.version);
      conditions.push(`(embedding IS NULL OR embedding_model IS DISTINCT FROM $${params.length - 1} OR embedding_version IS DISTINCT FROM $${params.length})`);
    }
    if (excludeIds.length > 0) {
      params.push(excludeIds);
      conditions.push(`id <> ALL($${params.length}::uuid[])`);
    }
    const r = await this.pool.query(
      `SELECT ${COLUMNS}, ts_rank_cd(${SEARCH_DOCUMENT}, to_tsquery('english', $2), 32) AS score
       FROM creative_cases
       WHERE ${conditions.join(' AND ')}
       ORDER BY score DESC, title
       LIMIT $3`,
      params
    );
    return r.rows.map((row) => ({ case: toCase(row), score: Number(row.score), path: 'fulltext' as const }));
  }

  async search(options: CreativeCaseSearchOptions): Promise<CreativeCaseSearchResult[]> {
    const k = Math.min(options.k ?? 5, 10);
    const queryVector = await this.tryEmbed(options.query);

    let results: CreativeCaseSearchResult[];
    if (queryVector) {
      const conditions: string[] = ['kind = $1', 'embedding IS NOT NULL', 'embedding_model = $4', 'embedding_version = $5'];
      const params: unknown[] = ['creative_case', toVectorLiteral(queryVector), k, this.embedder.model, this.embedder.version];
      if (options.platform) {
        params.push(options.platform.toUpperCase());
        conditions.push(`situation_platform = $${params.length}`);
      }
      const r = await this.pool.query(
        `SELECT ${COLUMNS}, 1 - (embedding <=> $2::vector) AS score
         FROM creative_cases
         WHERE ${conditions.join(' AND ')}
         ORDER BY embedding <=> $2::vector
         LIMIT $3`,
        params
      );
      results = r.rows.map((row) => ({ case: toCase(row), score: Number(row.score), path: 'vector' as const }));
      if (results.length < k) {
        // Rows without a vector from this model are only reachable by text; add them after the vector hits.
        const extra = await this.fullTextSearch(options.query, k - results.length, options.platform, true, results.map((x) => x.case.id));
        results = [...results, ...extra];
      }
    } else {
      results = await this.fullTextSearch(options.query, k, options.platform, false, []);
    }

    this.logger?.info('creative case search', {
      component: 'creative-cases',
      path: queryVector ? (results.some((x) => x.path === 'fulltext') ? 'vector+fulltext' : 'vector') : 'fulltext',
      returned: results.length,
      k,
    });
    return results;
  }

  async insert(caseData: CreativeCaseInsert): Promise<{ id: string }> {
    const embedding = await this.tryEmbed(embeddingTextOf(caseData));

    // Same title: update in place (re-seeding is idempotent and adds a vector to rows seeded during an outage).
    const byTitle = await this.pool.query(`SELECT id FROM creative_cases WHERE kind = 'creative_case' AND lower(title) = lower($1) LIMIT 1`, [caseData.title]);
    let existingId: string | undefined = byTitle.rows.length > 0 ? String(byTitle.rows[0].id) : undefined;

    if (!existingId && embedding) {
      const duplicateCheck = await this.pool.query(
        `SELECT id, 1 - (embedding <=> $1::vector) AS similarity
         FROM creative_cases
         WHERE kind = 'creative_case' AND embedding IS NOT NULL AND embedding_model = $2 AND embedding_version = $3
         ORDER BY embedding <=> $1::vector
         LIMIT 1`,
        [toVectorLiteral(embedding), this.embedder.model, this.embedder.version]
      );
      if (duplicateCheck.rows.length > 0 && Number(duplicateCheck.rows[0].similarity) > 0.98) {
        existingId = String(duplicateCheck.rows[0].id);
      }
    }

    const vectorParams = embedding
      ? [toVectorLiteral(embedding), this.embedder.model, this.embedder.version]
      : [null, null, null];
    const common = [
      caseData.title,
      caseData.situation.businessType.toUpperCase(),
      caseData.situation.stage ?? null,
      caseData.situation.audience,
      caseData.situation.goal,
      caseData.situation.platform.toUpperCase(),
      caseData.situation.proofAvailable,
      caseData.weakExample ?? null,
      caseData.strongExample,
      caseData.whyItWorks,
      caseData.principles,
      caseData.outcome,
      caseData.source,
      caseData.sourceRef ?? null,
      ...vectorParams,
    ];

    if (existingId) {
      await this.pool.query(
        `UPDATE creative_cases SET
           title = $1, situation_business_type = $2, situation_stage = $3, situation_audience = $4,
           situation_goal = $5, situation_platform = $6, situation_proof_available = $7,
           weak_example = $8, strong_example = $9, why_it_works = $10, principles = $11,
           outcome = $12, source = $13, source_ref = $14,
           embedding = COALESCE($15::vector, embedding),
           embedding_model = CASE WHEN $15::vector IS NULL THEN embedding_model ELSE $16 END,
           embedding_version = CASE WHEN $15::vector IS NULL THEN embedding_version ELSE $17 END,
           updated_at = now()
         WHERE id = $18`,
        [...common, existingId]
      );
      return { id: existingId };
    }

    const r = await this.pool.query(
      `INSERT INTO creative_cases (
         kind, title,
         situation_business_type, situation_stage, situation_audience, situation_goal, situation_platform, situation_proof_available,
         weak_example, strong_example, why_it_works, principles, outcome, source, source_ref,
         embedding, embedding_model, embedding_version
       )
       VALUES (
         'creative_case', $1,
         $2, $3, $4, $5, $6, $7,
         $8, $9, $10, $11, $12, $13, $14,
         $15::vector, $16, $17
       )
       RETURNING id`,
      common
    );
    return { id: String(r.rows[0].id) };
  }

  async ping(): Promise<void> {
    await this.pool.query('SELECT 1');
  }

  async close(): Promise<void> {
    // The pool belongs to the runtime that created it.
  }
}
