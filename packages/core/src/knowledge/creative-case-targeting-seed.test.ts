import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parseCreativeCaseSeed } from './creative-case-seed.js';

const FILE = fileURLToPath(new URL('../../../../creative-cases-targeting-seed.json', import.meta.url));

describe('creative-cases-targeting-seed.json', () => {
  const seed = parseCreativeCaseSeed(JSON.parse(readFileSync(FILE, 'utf8')));

  it('parses cleanly with platform-specific targeting guidance for Meta and Reddit', () => {
    expect(seed.cases.length).toBeGreaterThanOrEqual(12);
    const meta = seed.cases.filter((c) => c.situation.platform === 'Meta');
    const reddit = seed.cases.filter((c) => c.situation.platform === 'Reddit');
    expect(meta.length).toBeGreaterThanOrEqual(6);
    expect(reddit.length).toBeGreaterThanOrEqual(6);

    for (const c of meta) {
      expect(c.strongExample, c.title).toContain('interests=');
      expect(c.strongExample, c.title).toContain('bidStrategy=');
    }
    for (const c of reddit) {
      expect(c.strongExample, c.title).toContain('communities=');
    }
  });
});
