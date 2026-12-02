import type pg from 'pg';
import type {
  CreativeCase,
  CreativeCaseInsert,
  CreativeCaseSearchOptions,
  CreativeCaseSearchResult,
  CreativeCaseStore,
  Embedder,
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

export class PostgresCreativeCaseStore implements CreativeCaseStore {
  constructor(
    private readonly pool: pg.Pool,
    private readonly embedder: Embedder
  ) {}

  async search(options: CreativeCaseSearchOptions): Promise<CreativeCaseSearchResult[]> {
    const k = Math.min(options.k ?? 5, 10);
    const [queryVector] = await this.embedder.embed([options.query]);

    const conditions: string[] = ['kind = $1'];
    const params: unknown[] = ['creative_case', toVectorLiteral(queryVector), k];

    if (options.platform) {
      params.push(options.platform.toUpperCase());
      conditions.push(`situation_platform = $${params.length}`);
    }

    const r = await this.pool.query(
      `SELECT ${COLUMNS}, 1 - (embedding <=> $2::vector) AS score
       FROM creative_cases
       WHERE ${conditions.join(' AND ')} AND embedding IS NOT NULL
       ORDER BY embedding <=> $2::vector
       LIMIT $3`,
      params
    );

    return r.rows.map((row) => ({
      case: toCase(row),
      score: Number(row.score),
    }));
  }

  async insert(caseData: CreativeCaseInsert): Promise<{ id: string }> {
    const embeddingText = embeddingTextOf(caseData);
    const [embedding] = await this.embedder.embed([embeddingText]);

    const duplicateCheck = await this.pool.query(
      `SELECT id, 1 - (embedding <=> $1::vector) AS similarity
       FROM creative_cases
       WHERE kind = 'creative_case' AND embedding IS NOT NULL
       ORDER BY embedding <=> $1::vector
       LIMIT 1`,
      [toVectorLiteral(embedding)]
    );

    if (duplicateCheck.rows.length > 0 && Number(duplicateCheck.rows[0].similarity) > 0.98) {
      const existingId = String(duplicateCheck.rows[0].id);
      await this.pool.query(
        `UPDATE creative_cases SET
           title = $1, situation_business_type = $2, situation_stage = $3, situation_audience = $4,
           situation_goal = $5, situation_platform = $6, situation_proof_available = $7,
           weak_example = $8, strong_example = $9, why_it_works = $10, principles = $11,
           outcome = $12, source = $13, source_ref = $14,
           embedding = $15::vector, embedding_model = $16, embedding_version = $17, updated_at = now()
         WHERE id = $18`,
        [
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
          toVectorLiteral(embedding),
          this.embedder.model,
          this.embedder.version,
          existingId,
        ]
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
      [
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
        toVectorLiteral(embedding),
        this.embedder.model,
        this.embedder.version,
      ]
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
