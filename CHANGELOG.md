# Changelog

All notable changes to proba-memory. Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/);
versions follow [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Fixed

- **Service JWT on creative-case search:** `POST /v1/knowledge/cases/search` is on the service-knowledge allow-list (`SERVICE_KNOWLEDGE_ROUTES`), so `proba-llm-gateway` short-lived EdDSA tokens (`iss` `proba-context`, `aud` `proba-memory`, `sub` `context-reader`) get `200` without `X-Act-As`. `POST /v1/knowledge/cases` was already allowed. Ops: add the gateway public JWK (with `kid`) to `CONTEXT_SERVICE_PUBLIC_KEY_FILE`; see [docs/CONTEXT_READER.md](docs/CONTEXT_READER.md).

### Added

- **Self memory 2026-11-28.3:** worked example `27-case-minimums-vs-lifetime-total` (a real £10 Reel plan that ignored platform minimums, and how to reason about minimums against a lifetime total); `ads.plan`/`web.search` entries describe `ads.platform_minimums` and `web.read` and no longer imply `ads.plan` knows platform bounds.
- **Bootstrap self memory:** `bootstrap/proba-self.json` (versioned, public data) describes who Proba is, what success means, right and
  wrong behaviour, and its limbs. memory-api upserts it on start into the reserved system workspace `__proba_system__` (idempotent,
  keyed by version; a new version supersedes the old rows, dropped entries are tombstoned) and serves it read-only at `GET /v1/self`
  (also to the `context-reader` role). The write pipeline refuses observations for the system workspace, jobs never run there, and
  the reserved id cannot be configured as a tenant workspace. `MEMORY_SELF_SEED_ENABLED` (default `true`), `MEMORY_SELF_SEED_FILE`.

### Security

- **Production guard for in-memory adapters:** with `NODE_ENV=production`, selecting any in-memory adapter (`MEMORY_STORE`,
  `VECTOR_INDEX`, `OUTBOX_STORE`, `EVENT_BUS`, `SCORING_PROFILE_STORE`, `RETRIEVAL_LOG_STORE`, `JOB_RUN_STORE`, `JOB_CONFIG_STORE`,
  `EMBEDDING_MIGRATION_STORE`, `OUTCOME_LINKER`, `MEMORY_API_RATE_LIMITER`) makes memory-api, memory-ingestor and memory-jobs exit with
  `InMemoryAdaptersNotAllowedError` before anything is created. There is no opt-in: the new `ALLOW_IN_MEMORY_ADAPTERS=true` is itself
  refused in production and has no effect elsewhere. **Upgrade note:** production deployments must select durable adapters (the compose
  `apps` profile already does).
- **Redis authentication and TLS:** in production a `REDIS_URL` without a password makes the service refuse to start
  (`RedisPasswordRequiredError`). `rediss://` (TLS, certificate and host name verified) is supported by the event bus and the rate limiter;
  other schemes are refused. **Upgrade note:** use `redis://<user>:<password>@host:6379`.
- **Compose hardening:** Redis runs with an ACL user and no anonymous access; every published port is bound to `127.0.0.1`
  (memory-api, memory-ingestor and memory-jobs included); `POSTGRES_PASSWORD` and `REDIS_PASSWORD` have no default
  (`${NAME:?set NAME}`). **Upgrade note:** run `scripts/generate-local-env.sh` (or set both) before `docker compose up`, and recreate the
  volumes (`docker compose down -v`) because the Postgres and Redis credentials change.
- CI step `Check docker-compose.yml` (`scripts/check-compose-security.mjs`) fails when a published port is not on `127.0.0.1` or a
  password has a default; the integration job now runs against the compose Postgres and (authenticated) Redis.

### Added

- **`context-reader` service role and per-user memory ownership (Brief 04).** `memory-api` accepts the context bridge's EdDSA service token (`iss` `proba-context`, `aud` `proba-memory`, `sub` `context-reader`, `jti`, at most 2 minutes) together
  with the Hub's `X-Act-As` assertion (`ActAsAssertionClaims`, `iss` `proba-hub`, 30 seconds of clock skew) and `actorId` / `workspaceId` that must equal the assertion (in the body of the search, in the query of the other reads; missing: `400`,
  different: `403`, both audited). The role reaches only `POST /v1/memories/search`, `GET /v1/memories/{id}` and `GET /v1/profiles`; everything else answers `403`. Reads are limited to the memories the acting user owns plus those with
  `visibility = 'workspace'`: the scope (`visibleTo`) is applied inside the vector, full-text and structured candidate queries and in hydration, and another user's memory by id is `404`, never `403`. The search gains `minScore`, `filter.kinds`
  and `filter.tags`. Each read is audited as `memory.retrieved` with actor `service:context-reader`, the user and the assertion's `jti`, never memory text. **Migration `0008`** adds `memories.owner_actor_id` and `memories.visibility`
  (default `owner`), backfills the owner from the observations a memory was created from (only when all of them name the same user) and adds an index; a rollback script is in `migrations/postgres/rollback/`. Enabled by
  `MEMORY_API_CONTEXT_READER_ENABLED`, `CONTEXT_SERVICE_PUBLIC_KEY_FILE` and `HUB_ASSERTION_PUBLIC_KEY_FILE` (JWKS of public keys; `scripts/generate-service-keypair.mjs` creates a pair). The role cannot be enabled without both files;
  with `NODE_ENV=production` the paths must be absolute, the files different and not group/world-writable, and the static token verifier is refused. OpenAPI 1.1.0 documents the role; request/response examples are in
  `docs/contracts/context-reader/`; setup is in `docs/CONTEXT_READER.md`.

- Memory lifecycle jobs (milestone 2): `consolidate`, `promote`, `collapse`, `contradictions`, `reembed`,
  `usage-feedback` and `cleanup`, on the existing job framework. Each is idempotent, leased, audited with
  `memory.*` events (new: `memory.promoted`, `memory.collapsed`, `memory.confidence_adjusted`,
  `memory.contradiction_resolved`, `memory.contradiction_linked`, `memory.reembedded`, `memory.usage_updated`,
  `memory.tombstoned`) and supports a dry-run mode.
- Versioned job rules in the database (`job_configs`, ports `JobConfigStore` and `EmbeddingMigrationStore`,
  migration `0006_jobs_m2.sql`), with `npm run job-config` (seed, show, history, publish).
- `npm run job -- <name> [--dry-run] [--workspace <id>]`; env `JOBS_DRY_RUN`, `JOBS_BATCH_SIZE`,
  `JOBS_LLM_MAX_ATTEMPTS`, `<JOB>_INTERVAL_MS`, `JOB_CONFIG_STORE`, `EMBEDDING_MIGRATION_STORE`.
- Retrieval outcomes (`retrieval_log.outcome`) feeding the learned usefulness feature; zero-downtime re-embed
  through staged vectors and an atomic cutover.
- Contract suites for the new ports; unit and Postgres integration tests for every job.
- Memory lifecycle diagram in `docs/ARCHITECTURE.md`.
- Evaluation harness (milestone 3, part A; `apps/memory-eval`, `docs/EVALUATION.md`): golden sets (YAML/JSON) with a
  loader and validation; recall@k, precision@k, nDCG@k, MRR, avoid rate, token-pack size and latency; time-split
  backtest (explicit splits or rolling windows); side-by-side comparison of scoring profiles with JSON and
  Markdown reports; a regression gate (`npm run eval:gate`, exit 1 on a drop beyond the tolerance, exit 3 on a
  stale baseline) wired into CI on a bundled golden set with the hash embedder and the scripted LLM; and a reader
  for shadow-profile logs (in process, from `retrieval_log`, or from an export). No portal screens (part B).
- CI job `Retrieval Regression Gate`; `npm run eval` and `npm run eval:gate`.

### Changed

- The job runner takes `dryRun` and `workspaceId` options; `decay` honours dry run and reports `changed: 0` then.

### Added (milestone 1)


- Memory service foundation (milestone 1): categories `working`, `episodic`, `semantic`, `procedural`, `super`,
  separate from the audit store, on Postgres + pgvector.
- Ports with swappable adapters chosen by config: memory store, vector index, scoring profiles, retrieval log,
  job runs, outbox, event bus (Redis Streams), embedder and LLM (OpenAI-compatible HTTP, DeepSeek preset),
  token counter, job scheduler, outcome linker (interface), source adapters, token verifier, rate limiter.
- Write path: audit and content sources, redaction, LLM extraction, resolver (merge, supersede, create), embedding,
  idempotent storage, provenance, `memory.ingested` and `memory.consolidated` audit events.
- Audit events with `content` (protocol 0.3.3) are the source of conversation text. There is no Hub content feed;
  the `HubContentSource` port is development-only (`HUB_CONTENT_SOURCE=dev`).
- Retrieval: vector + full-text + structured filters, reciprocal rank fusion, configurable weighted score, MMR,
  optional LLM rerank, token-budget packing, retrieval log, `memory.retrieved` audit events, versioned scoring
  profiles with shadow and canary rollout.
- Read API (`memory-api`) with Firebase sign-in, allow-list roles and OpenAPI contract (`docs/openapi.yaml`).
- Decay job with lease, per-category half-lives and `memory.decayed` events (`memory-jobs`).
- Operator tools: `npm run seed`, `npm run search`, `npm run job -- decay`; Docker images and compose files.
- Audit emitter, outbox and Redis publisher copied from proba-audit with identical interfaces.
