/* eslint-disable no-console -- command-line output is the point of this file */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  CreativeCaseSeedError,
  parseCreativeCaseSeed,
  seedCreativeCases,
  createLogger,
  loadConfigFromEnvironment,
  type CreativeCaseSeed,
} from '@smallseedlabs/proba-memory-core';
import { createRuntime } from '@smallseedlabs/proba-memory-adapters';

const DEFAULT_SEED_FILE = fileURLToPath(new URL('../../../creative-cases-seed.json', import.meta.url));

function loadSeedFile(path: string = DEFAULT_SEED_FILE): CreativeCaseSeed {
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(path, 'utf8'));
  } catch (err) {
    throw new CreativeCaseSeedError(`cannot read the creative case seed file ${path}: ${err instanceof Error ? err.message : String(err)}`);
  }
  return parseCreativeCaseSeed(raw);
}

async function main(): Promise<void> {
  const config = loadConfigFromEnvironment({ serviceName: 'creative-case-seed', defaultPort: 0 });
  const logger = createLogger({ service: config.service.name, level: config.log.level, env: config.env, pretty: config.isDevelopment && Boolean(process.stdout.isTTY) });
  const runtime = await createRuntime(config, { service: 'creative-case-seed', logger, needs: { embedder: true, creativeCases: true } });
  try {
    await runtime.creativeCases.ping();
    const seed = loadSeedFile(process.argv[2]);
    const result = await seedCreativeCases(runtime.creativeCases, seed, { logger });
    console.log(JSON.stringify({ ...result, embedder: `${runtime.embedder.name}/${runtime.embedder.model}` }, null, 2));
    if (result.inserted === 0 && result.updated === 0) {
      console.log('No cases inserted or updated. This is expected if the seed was already run with this version.');
    }
  } finally {
    await runtime.close();
  }
}

main().catch((err) => {
  console.error('fatal: creative case seed failed', err);
  process.exit(1);
});
