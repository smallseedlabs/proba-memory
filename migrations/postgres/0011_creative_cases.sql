-- Creative case study knowledge base: semantic search over worked examples of ad creative.
-- {{EMBEDDING_DIMENSION}} is replaced by the migrator with EMBEDDING_DIMENSION from the configuration.
CREATE TABLE IF NOT EXISTS creative_cases (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kind              TEXT        NOT NULL DEFAULT 'creative_case' CHECK (kind = 'creative_case'),
  title             TEXT        NOT NULL,
  situation_business_type TEXT NOT NULL,
  situation_stage   TEXT,
  situation_audience TEXT NOT NULL,
  situation_goal    TEXT NOT NULL,
    10|  situation_platform TEXT NOT NULL,
  situation_proof_available TEXT NOT NULL,
  weak_example      TEXT,
  strong_example    TEXT        NOT NULL,
  why_it_works      TEXT        NOT NULL,
  principles        TEXT[]      NOT NULL DEFAULT '{}',
  outcome           TEXT        NOT NULL,
  source            TEXT        NOT NULL CHECK (source IN ('seed', 'research', 'campaign_result')),
  source_ref        TEXT,
  embedding         vector({{EMBEDDING_DIMENSION}}),
    20|  embedding_model   TEXT,
  embedding_version TEXT,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS creative_cases_kind_idx ON creative_cases (kind);
CREATE INDEX IF NOT EXISTS creative_cases_platform_idx ON creative_cases (situation_platform);
CREATE INDEX IF NOT EXISTS creative_cases_embedding_hnsw_idx ON creative_cases USING hnsw (embedding vector_cosine_ops);
