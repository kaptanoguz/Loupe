//! Kişisel medya düzenlemeleri: favori, arşiv ve açıklama/not.
//! Orijinal dosyalara veya yanlarında `.xmp` yan dosyalarına dokunulmaz;
//! her şey yerel SQLite kataloğunda tek transaction ile saklanır.

use loupe_core::now_ms;
use loupe_db::Pool;
use rusqlite::{OptionalExtension, TransactionBehavior, params};
use serde::{Deserialize, Serialize};

use crate::{AppError, AppResult};

/// Toplu seçimde en fazla öğe.
pub const MAX_IDS: usize = 10_000;
/// Açıklama metninin üst sınırı (karakter).
pub const MAX_DESCRIPTION_LEN: usize = 2_000;

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaPatchRequest {
    pub ids: Vec<i64>,
    pub favorite: Option<bool>,
    pub archived: Option<bool>,
    pub description: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaPatchResult {
    pub id: i64,
    pub favorite: bool,
    pub archived: bool,
    pub description: String,
}

pub fn apply(pool: &Pool, req: &MediaPatchRequest) -> AppResult<Vec<MediaPatchResult>> {
    if req.ids.is_empty() || req.ids.len() > MAX_IDS {
        return Err(AppError::Invalid(format!("1–{MAX_IDS} medya seçilmeli")));
    }
    if req.favorite.is_none() && req.archived.is_none() && req.description.is_none() {
        return Err(AppError::Invalid("değiştirilecek alan yok".into()));
    }
    let clean_desc = match &req.description {
        Some(d) => {
            let trimmed = d.trim();
            if trimmed.chars().count() > MAX_DESCRIPTION_LEN {
                return Err(AppError::Invalid(format!("açıklama en çok {MAX_DESCRIPTION_LEN} karakter olmalı")));
            }
            Some(trimmed.to_owned())
        }
        None => None,
    };

    let now = now_ms();
    pool.write(|c| {
        let tx = c.transaction_with_behavior(TransactionBehavior::Immediate)?;
        let mut out = Vec::with_capacity(req.ids.len());
        for &id in &req.ids {
            if let Some(fav) = req.favorite {
                tx.execute(
                    "UPDATE media_files SET is_favorite = ?2, updated_at = ?3 WHERE id = ?1",
                    params![id, i64::from(fav), now],
                )?;
            }
            if let Some(arch) = req.archived {
                tx.execute(
                    "UPDATE media_files SET is_archived = ?2, updated_at = ?3 WHERE id = ?1",
                    params![id, i64::from(arch), now],
                )?;
            }
            if let Some(desc) = &clean_desc {
                tx.execute(
                    "UPDATE media_files SET description = ?2, updated_at = ?3 WHERE id = ?1",
                    params![id, desc, now],
                )?;
            }
            let row: Option<(bool, bool, String)> = tx
                .prepare_cached("SELECT is_favorite, is_archived, description FROM media_files WHERE id = ?1")?
                .query_row([id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))
                .optional()?;
            if let Some((favorite, archived, description)) = row {
                out.push(MediaPatchResult { id, favorite, archived, description });
            }
        }
        tx.commit()?;
        Ok(out)
    })
    .map_err(AppError::from)
}
