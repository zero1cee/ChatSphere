-- Case-insensitive message search uses ILIKE '%query%'. A partial trigram GIN
-- index keeps content search efficient while excluding deleted/media-only rows.
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE INDEX "Message_content_trgm_idx"
  ON "Message" USING GIN ("content" gin_trgm_ops)
  WHERE "deletedAt" IS NULL AND "content" IS NOT NULL;
