-- Shared platform knowledge store (minimum daily budgets per platform, objective, currency).
CREATE TABLE IF NOT EXISTS platform_knowledge (
  platform         TEXT           NOT NULL,
  objective        TEXT           NOT NULL,
  currency         TEXT           NOT NULL,
  field            TEXT,
  min_daily_budget NUMERIC(12,4)  NOT NULL,
  source           TEXT           NOT NULL,
  source_url       TEXT,
  quote            TEXT,
  as_of            TIMESTAMPTZ    NOT NULL,
  ttl_seconds      INTEGER        NOT NULL DEFAULT 86400,
  confidence       TEXT,
  updated_at       TIMESTAMPTZ    NOT NULL DEFAULT now(),
  PRIMARY KEY (platform, objective, currency)
);

CREATE INDEX IF NOT EXISTS idx_platform_knowledge_lookup
  ON platform_knowledge (platform, currency);
