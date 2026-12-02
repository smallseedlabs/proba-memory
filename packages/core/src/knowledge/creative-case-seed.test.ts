import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parseCreativeCaseSeed, CreativeCaseSeedError } from './creative-case-seed.js';

const SEED_FILE_PATH = fileURLToPath(new URL('../../../../creative-cases-seed.json', import.meta.url));

describe('parseCreativeCaseSeed', () => {
  it('parses the real creative-cases-seed.json file', () => {
    const raw = JSON.parse(readFileSync(SEED_FILE_PATH, 'utf8'));
    const seed = parseCreativeCaseSeed(raw);
    
    expect(seed.schema).toBe('proba.creative-cases/v1');
    expect(seed.version).toBeTruthy();
    expect(seed.cases.length).toBeGreaterThan(0);
    
    // Verify all cases have required fields
    for (const c of seed.cases) {
      expect(c.title).toBeTruthy();
      expect(c.situation.businessType).toBeTruthy();
      expect(c.situation.audience).toBeTruthy();
      expect(c.situation.goal).toBeTruthy();
      expect(c.situation.platform).toBeTruthy();
      expect(c.situation.proofAvailable).toBeTruthy();
      expect(c.strongExample).toBeTruthy();
      expect(c.whyItWorks).toBeTruthy();
      expect(c.principles.length).toBeGreaterThan(0);
      expect(c.outcome).toBeTruthy();
    }
  });

  it('accepts null weakExample and sourceRef', () => {
    const seed = parseCreativeCaseSeed({
      schema: 'proba.creative-cases/v1',
      version: 'test-1.0',
      cases: [
        {
          title: 'Test Case',
          situation: {
            businessType: 'B2B SaaS',
            audience: 'founders',
            goal: 'signups',
            platform: 'Meta',
            proofAvailable: 'screenshots',
          },
          weakExample: null,
          strongExample: 'Strong example text',
          whyItWorks: 'Because it works',
          principles: ['test'],
          outcome: 'Good outcome',
          sourceRef: null,
        },
      ],
    });
    
    expect(seed.cases[0].weakExample).toBeNull();
    expect(seed.cases[0].sourceRef).toBeNull();
  });

  it('accepts omitted weakExample and sourceRef', () => {
    const seed = parseCreativeCaseSeed({
      schema: 'proba.creative-cases/v1',
      version: 'test-1.0',
      cases: [
        {
          title: 'Test Case',
          situation: {
            businessType: 'B2B SaaS',
            audience: 'founders',
            goal: 'signups',
            platform: 'Meta',
            proofAvailable: 'screenshots',
          },
          strongExample: 'Strong example text',
          whyItWorks: 'Because it works',
          principles: ['test'],
          outcome: 'Good outcome',
        },
      ],
    });
    
    expect(seed.cases[0].weakExample).toBeUndefined();
    expect(seed.cases[0].sourceRef).toBeUndefined();
  });

  it('rejects invalid schema', () => {
    expect(() => parseCreativeCaseSeed({ schema: 'wrong' })).toThrow(CreativeCaseSeedError);
  });

  it('rejects empty cases array', () => {
    expect(() =>
      parseCreativeCaseSeed({
        schema: 'proba.creative-cases/v1',
        version: 'test-1.0',
        cases: [],
      })
    ).toThrow(CreativeCaseSeedError);
  });
});
