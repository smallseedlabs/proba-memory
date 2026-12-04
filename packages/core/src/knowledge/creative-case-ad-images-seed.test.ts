import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parseCreativeCaseSeed } from './creative-case-seed.js';

const FILE = fileURLToPath(new URL('../../../../creative-cases-ad-images-seed.json', import.meta.url));
const PROVENANCE = ['verified_case', 'agency_reported_case', 'observed_ad', 'practitioner_guidance'] as const;

describe('creative-cases-ad-images-seed.json (sourced ad image cases, no invented outcomes)', () => {
  const seed = parseCreativeCaseSeed(JSON.parse(readFileSync(FILE, 'utf8')));

  it('has a source URL and a provenance tag on every case, matching in the example and the outcome', () => {
    expect(seed.cases.length).toBeGreaterThanOrEqual(10);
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

describe('creative-cases-ad-images-seed.json (image cases)', () => {
  const seed = parseCreativeCaseSeed(JSON.parse(readFileSync(FILE, 'utf8')));
  it('describes the visual concept, the tie to the hook and the format, and includes anti-patterns', () => {
    for (const c of seed.cases) {
      expect(c.title.startsWith('Ad image:'), c.title).toBe(true);
      expect(c.strongExample, c.title).toMatch(/Visual concept: .+\nTie to hook: .+\nFormat: .+/);
    }
    expect(seed.cases.filter((c) => c.principles.includes('anti-pattern')).length).toBeGreaterThanOrEqual(3);
    expect(seed.cases.some((c) => c.principles.includes('no-brand-pun'))).toBe(true);
  });
});
