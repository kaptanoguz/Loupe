-- =============================================================================
-- Loupe — Katalog şeması, migrasyon 0008: kişisel fotoğraf arşivi (Immich) alanları
--
-- - is_archived: ana zaman çizelgesinden ve anılardan gizlenen fotoğraflar (Arşiv).
-- - description: kullanıcının fotoğrafa eklediği not / açıklama (aranabilir).
-- =============================================================================

PRAGMA user_version = 8;

ALTER TABLE media_files ADD COLUMN is_archived INTEGER NOT NULL DEFAULT 0 CHECK (is_archived IN (0, 1));
ALTER TABLE media_files ADD COLUMN description TEXT NOT NULL DEFAULT '';

CREATE INDEX media_active_timeline ON media_files (taken_at_utc DESC, id DESC)
  WHERE soft_deleted_at IS NULL AND is_archived = 0;

CREATE INDEX media_archived_timeline ON media_files (taken_at_utc DESC, id DESC)
  WHERE soft_deleted_at IS NULL AND is_archived = 1;

CREATE INDEX media_trashed_timeline ON media_files (soft_deleted_at DESC, id DESC)
  WHERE soft_deleted_at IS NOT NULL;
