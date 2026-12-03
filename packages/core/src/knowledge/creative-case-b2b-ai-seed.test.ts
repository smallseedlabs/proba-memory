import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parseCreativeCaseSeed } from './creative-case-seed.js';

const FILE = fileURLToPath(new URL('../../../../creative-cases-b2b-ai-seed.json', import.meta.url));
const PROVENANCE = ['verified_case', 'agency_reported_case', 'observed_ad', 'practitioner_guidance'] as const;

describe('creative-cases-b2b-ai-seed.json (sourced cases, no invented outcomes)', () => {
  const seed = parseCreativeCaseSeed(JSON.parse(readFileSync(FILE, 'utf8')));

  it('has a source URL and a provenance tag on every case, matching in the example and the outcome', () => {
    expect(seed.cases.length).toBeGreaterThanOrEqual(15);
    for (const c of seed.cases) {
      expect(c.sourceRef, c.title).toMatch(/^https:\/\//);
      const tag = PROVENANCE.find((p) => c.strongExample.startsWith(`[${p}]`));
      expect(tag, c.title).toBeDefined();
      expect(c.outcome.startsWith(`[${tag}]`), c.title).toBe(true);
      expect(c.strongExample, c.title).toContain(`Source: ${c.sourceRef}`);
    }
  });

  it('only reports numbers in the outcome when the provenance is a published or reported case', () => {
    for (const c of seed.cases) {
      if (c.outcome.startsWith('[observed_ad]') || c.outcome.startsWith('[practitioner_guidance]')) {
        expect(c.outcome, c.title).not.toMatch(/\d+(?:\.\d+)?\s*%/);
      }
    }
  });
});
