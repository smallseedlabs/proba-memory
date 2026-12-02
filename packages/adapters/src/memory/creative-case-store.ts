import { randomUUID } from 'node:crypto';
import type {
  CreativeCase,
  CreativeCaseInsert,
  CreativeCaseSearchOptions,
  CreativeCaseSearchResult,
  CreativeCaseStore,
  Embedder,
} from '@smallseedlabs/proba-memory-core';

function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length) return 0;
  let dot = 0;
  let magA = 0;
  let magB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    magA += a[i] * a[i];
    magB += b[i] * b[i];
  }
  return dot / (Math.sqrt(magA) * Math.sqrt(magB));
}

function embeddingTextOf(caseData: CreativeCaseInsert | CreativeCase): string {
  const sit = caseData.situation;
  return [
    caseData.title,
    `${sit.businessType} ${sit.stage ?? ''} ${sit.audience} ${sit.goal} ${sit.platform} ${sit.proofAvailable}`.trim(),
    caseData.strongExample,
    caseData.whyItWorks,
  ].join(' ');
}

interface StoredCase extends CreativeCase {
  embedding: number[];
}

export class InMemoryCreativeCaseStore implements CreativeCaseStore {
  private readonly cases = new Map<string, StoredCase>();

  constructor(private readonly embedder: Embedder) {}

  async search(options: CreativeCaseSearchOptions): Promise<CreativeCaseSearchResult[]> {
    const k = Math.min(options.k ?? 5, 10);
    const [queryVector] = await this.embedder.embed([options.query]);

    let candidates = Array.from(this.cases.values()).filter((c) => c.kind === 'creative_case');

    if (options.platform) {
      const platformUpper = options.platform.toUpperCase();
      candidates = candidates.filter((c) => c.situation.platform === platformUpper);
    }

    const scored = candidates.map((c) => ({
      case: this.toPublicCase(c),
      score: cosineSimilarity(queryVector, c.embedding),
    }));

    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, k);
  }

  async insert(caseData: CreativeCaseInsert): Promise<{ id: string }> {
    const embeddingText = embeddingTextOf(caseData);
    const [_embedding] = await this.embedder.embed([embeddingText]);

    for (const existing of this.cases.values()) {
      if (cosineSimilarity(embedding, existing.embedding) > 0.98) {
        const updated: StoredCase = {
          ...existing,
          title: caseData.title,
          situation: {
            businessType: caseData.situation.businessType.toUpperCase(),
            stage: caseData.situation.stage ?? null,
            audience: caseData.situation.audience,
            goal: caseData.situation.goal,
            platform: caseData.situation.platform.toUpperCase(),
            proofAvailable: caseData.situation.proofAvailable,
          },
          weakExample: caseData.weakExample ?? null,
          strongExample: caseData.strongExample,
          whyItWorks: caseData.whyItWorks,
          principles: caseData.principles,
          outcome: caseData.outcome,
          source: caseData.source,
          sourceRef: caseData.sourceRef ?? null,
          embedding,
          updatedAt: new Date().toISOString(),
        };
        this.cases.set(existing.id, updated);
        return { id: existing.id };
      }
    }

    const id = randomUUID();
    const now = new Date().toISOString();
    const stored: StoredCase = {
      id,
      kind: 'creative_case',
      title: caseData.title,
      situation: {
        businessType: caseData.situation.businessType.toUpperCase(),
        stage: caseData.situation.stage ?? null,
        audience: caseData.situation.audience,
        goal: caseData.situation.goal,
        platform: caseData.situation.platform.toUpperCase(),
        proofAvailable: caseData.situation.proofAvailable,
      },
      weakExample: caseData.weakExample ?? null,
      strongExample: caseData.strongExample,
      whyItWorks: caseData.whyItWorks,
      principles: caseData.principles,
      outcome: caseData.outcome,
      source: caseData.source,
      sourceRef: caseData.sourceRef ?? null,
      embedding,
      createdAt: now,
      updatedAt: now,
    };

    this.cases.set(id, stored);
    return { id };
  }

  private toPublicCase(stored: StoredCase): CreativeCase {
    const { embedding: _embedding, ...publicFields } = stored;
    return publicFields as CreativeCase;
  }

  async ping(): Promise<void> {
    // Always reachable.
  }

  async close(): Promise<void> {
    // Nothing to release.
  }
}
