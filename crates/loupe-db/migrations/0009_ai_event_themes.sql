-- =============================================================================
-- Loupe — Katalog şeması, migrasyon 0009: yapay zekâ etkinlik temaları
--
-- - events.category: CLIP veya meta veri tabanlı anlamsal tema anahtarı
--   (ör. birthday, camping, vacation, anniversary, trip, happy_day vb.).
-- =============================================================================

PRAGMA user_version = 9;

ALTER TABLE events ADD COLUMN category TEXT;

CREATE INDEX events_category ON events (category, start_utc DESC)
  WHERE category IS NOT NULL;
