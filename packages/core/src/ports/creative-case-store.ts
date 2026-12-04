/**
 * Creative case study knowledge base: semantic search over worked examples of ad creative.
 * Each case describes a situation, weak vs strong execution, why the strong version works,
 * and the outcome. Proba retrieves relevant cases by embedding query similarity.
 */

export interface CreativeCase {
  id: string;
  kind: 'creative_case';
  title: string;
  situation: {
    businessType: string;
    stage: string | null;
    audience: string;
    goal: string;
    platform: string;
    proofAvailable: string;
  };
  weakExample: string | null;
  strongExample: string;
  whyItWorks: string;
  principles: string[];
  outcome: string;
  source: 'seed' | 'research' | 'campaign_result';
  sourceRef: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreativeCaseInsert {
  kind: 'creative_case';
  title: string;
  situation: {
    businessType: string;
    stage?: string | null;
    audience: string;
    goal: string;
    platform: string;
    proofAvailable: string;
  };
  weakExample?: string | null;
  strongExample: string;
  whyItWorks: string;
  principles: string[];
  outcome: string;
  source: 'seed' | 'research' | 'campaign_result';
  sourceRef?: string | null;
}

export interface CreativeCaseSearchResult {
  case: CreativeCase;
  score: number;
  /** How this hit was found: embedding similarity (same model only) or Postgres full-text search. */
  path?: 'vector' | 'fulltext';
}

export interface CreativeCaseSearchOptions {
  query: string;
  k?: number;
  platform?: string;
}

export interface CreativeCaseStore {
  /**
   * Search for cases by embedding similarity. Embed the query, cosine-rank candidates, optionally
   * filter by platform, and return top k (default 5, max 10).
   */
  search(options: CreativeCaseSearchOptions): Promise<CreativeCaseSearchResult[]>;
  /**
   * Insert a new case with its embedding. Near-identical cases (high similarity, e.g. > 0.98)
   * update the existing one instead of creating a duplicate.
   */
  insert(caseData: CreativeCaseInsert): Promise<{ id: string }>;
  ping(): Promise<void>;
  close(): Promise<void>;
}
