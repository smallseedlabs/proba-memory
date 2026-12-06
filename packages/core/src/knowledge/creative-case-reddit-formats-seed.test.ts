import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parseCreativeCaseSeed } from './creative-case-seed.js';

const FILE = fileURLToPath(new URL('../../../../creative-cases-reddit-formats-seed.json', import.meta.url));
const PROVENANCE = ['verified_case', 'agency_reported_case', 'observed_ad', 'practitioner_guidance'] as const;

describe('creative-cases-reddit-formats-seed.json', () => {
  const seed = parseCreativeCaseSeed(JSON.parse(readFileSync(FILE, 'utf8')));

  it('has sourced Reddit format and case examples with valid provenance and https sourceRef', () => {
    expect(seed.cases.length).toBeGreaterThanOrEqual(4);
    for (const c of seed.cases) {
      expect(c.situation.platform).toBe('Reddit');
      expect(c.sourceRef, c.title).toMatch(/^https:\/\//);
      const tag = PROVENANCE.find((p) => c.strongExample.startsWith(`[${p}]`));
      expect(tag, c.title).toBeDefined();
      expect(c.outcome.startsWith(`[${tag}]`), c.title).toBe(true);
      expect(c.strongExample, c.title).toContain(`Source: ${c.sourceRef}`);
    }
  });
});
