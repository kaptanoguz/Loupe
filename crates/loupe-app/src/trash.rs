//! İki aşamalı Çöp Kutusu (Immich tarzı):
//!
//! 1. [`soft_trash`]: Seçili fotoğrafları uygulama içi Çöp Kutusu'na alır
//!    (`soft_deleted_at = now_ms()`). Dosyalar diskte yerinde kalır; yanlışlıkla
//!    silinen fotoğraflar [`restore`] ile tek tıkta kayıpsız geri yüklenir.
//! 2. [`purge_media`] / [`empty_trash`]: Çöp Kutusu'ndaki fotoğrafları kalıcı
//!    olarak katalogdan çıkarır ve dosyaları işletim sisteminin Çöp Kutusu'na
//!    (veya `.loupe/trash/` altına) taşır.

use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

use loupe_core::{MediaId, now_ms};
use loupe_db::Pool;
use loupe_db::repo::media;
use rusqlite::{TransactionBehavior, params};
use serde::Serialize;

use crate::library::Libraries;
use crate::{AppError, AppResult};

/// Bir Çöp Kutusu çağrısındaki en çok dosya.
const CHUNK: usize = if cfg!(windows) { 100 } else { 200 };

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TrashFailure {
    pub id: i64,
    pub reason: String,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TrashResultDto {
    pub trashed: u64,
    /// `trashed` içinden, sistem Çöp Kutusu yerine `.loupe/trash/`e taşınanlar.
    pub loupe_trash: u64,
    /// Örnek bir `.loupe/trash` klasörü.
    pub loupe_trash_dir: Option<String>,
    pub failed: Vec<TrashFailure>,
}

/// Dosyaları işletim sistemi Çöp Kutusu'na taşıyan arka uç (testlerde sahte).
pub trait Trasher: Send + Sync {
    fn trash(&self, paths: &[PathBuf]) -> AppResult<String>;
}

/// İşletim sisteminin Çöp Kutusu.
#[derive(Debug, Default, Clone, Copy)]
pub struct SystemTrash;

impl Trasher for SystemTrash {
    fn trash(&self, paths: &[PathBuf]) -> AppResult<String> {
        let out = trash_command(paths)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::piped())
            .output()
            .map_err(AppError::io("Çöp Kutusu aracı çalıştırılamadı"))?;
        Ok(String::from_utf8_lossy(&out.stderr).trim().to_owned())
    }
}

#[cfg(not(any(target_os = "macos", windows)))]
fn trash_command(paths: &[PathBuf]) -> Command {
    let mut c = Command::new("gio");
    c.arg("trash").arg("--").args(paths);
    c
}

#[cfg(target_os = "macos")]
fn trash_command(paths: &[PathBuf]) -> Command {
    let quote = |p: &PathBuf| {
        let s = p.to_string_lossy().replace('\\', "\\\\").replace('"', "\\\"");
        format!("POSIX file \"{s}\"")
    };
    let list = paths.iter().map(quote).collect::<Vec<_>>().join(", ");
    let mut c = Command::new("osascript");
    c.arg("-e").arg(format!("tell application \"Finder\" to delete {{{list}}}"));
    c
}

#[cfg(windows)]
fn trash_command(paths: &[PathBuf]) -> Command {
    let list = paths.iter().map(|p| p.to_string_lossy().into_owned()).collect::<Vec<_>>().join("\n");
    let script = "Add-Type -AssemblyName Microsoft.VisualBasic; \
        foreach ($p in ($env:LOUPE_TRASH -split \"`n\")) { if ($p) { \
        try { [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile($p, 'OnlyErrorDialogs', 'SendToRecycleBin') } \
        catch { [Console]::Error.WriteLine($_.Exception.Message) } } }";
    let mut c = Command::new("powershell");
    c.args(["-NoProfile", "-NonInteractive", "-Command", script]).env("LOUPE_TRASH", list);
    c
}

fn refresh_affected_containers(
    tx: &rusqlite::Transaction<'_>,
    event_ids: &[i64],
    album_ids: &[i64],
    now: i64,
) -> rusqlite::Result<()> {
    let mut ev_stmt = tx.prepare_cached(
        "UPDATE events SET
            start_utc = COALESCE((SELECT min(m.taken_at_utc) FROM event_media em JOIN media_files m ON m.id = em.media_id
                                   WHERE em.event_id = ?1 AND em.source <> 'user_excluded' AND m.soft_deleted_at IS NULL), start_utc),
            end_utc   = COALESCE((SELECT max(m.taken_at_utc) FROM event_media em JOIN media_files m ON m.id = em.media_id
                                   WHERE em.event_id = ?1 AND em.source <> 'user_excluded' AND m.soft_deleted_at IS NULL), end_utc),
            cover_media_id = COALESCE(
                (SELECT emc.media_id FROM event_media emc JOIN media_files mc ON mc.id = emc.media_id
                  WHERE emc.event_id = ?1 AND emc.media_id = events.cover_media_id
                    AND emc.source <> 'user_excluded' AND mc.soft_deleted_at IS NULL
                  LIMIT 1),
                (SELECT em.media_id FROM event_media em JOIN media_files m ON m.id = em.media_id
                  WHERE em.event_id = ?1 AND em.source <> 'user_excluded' AND m.soft_deleted_at IS NULL
                  ORDER BY m.rating DESC, m.is_favorite DESC, m.taken_at_utc, m.id LIMIT 1)
            ),
            media_count = (SELECT count(*) FROM event_media em JOIN media_files m ON m.id = em.media_id
                            WHERE em.event_id = ?1 AND em.source <> 'user_excluded' AND m.soft_deleted_at IS NULL),
            updated_at = ?2
          WHERE id = ?1",
    )?;
    for &eid in event_ids {
        ev_stmt.execute(params![eid, now])?;
    }

    let mut al_stmt = tx.prepare_cached(
        "UPDATE albums SET
            cover_media_id = COALESCE(
                (SELECT amc.media_id FROM album_media amc JOIN media_files mc ON mc.id = amc.media_id
                  WHERE amc.album_id = ?1 AND amc.media_id = albums.cover_media_id AND mc.soft_deleted_at IS NULL
                  LIMIT 1),
                (SELECT am.media_id FROM album_media am JOIN media_files m ON m.id = am.media_id
                  WHERE am.album_id = ?1 AND m.soft_deleted_at IS NULL
                  ORDER BY am.position, am.media_id LIMIT 1)
            ),
            updated_at = ?2
          WHERE id = ?1",
    )?;
    for &aid in album_ids {
        al_stmt.execute(params![aid, now])?;
    }
    Ok(())
}

fn collect_affected_containers(tx: &rusqlite::Transaction<'_>, ids: &[i64]) -> rusqlite::Result<(Vec<i64>, Vec<i64>)> {
    use std::collections::{BTreeSet, HashMap, HashSet};

    let id_set: HashSet<i64> = ids.iter().copied().collect();
    let mut events = BTreeSet::new();
    let mut albums = BTreeSet::new();

    // Kapak eşleşmelerini her fotoğraf için tam tablo taramak yerine tek geçişte topla.
    {
        let mut stmt = tx.prepare_cached("SELECT id, cover_media_id FROM events WHERE cover_media_id IS NOT NULL")?;
        for row in stmt.query_map([], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, i64>(1)?)))? {
            let (eid, cover) = row?;
            if id_set.contains(&cover) {
                events.insert(eid);
            }
        }
    }
    {
        let mut stmt = tx.prepare_cached("SELECT id, cover_media_id FROM albums WHERE cover_media_id IS NOT NULL")?;
        for row in stmt.query_map([], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, i64>(1)?)))? {
            let (aid, cover) = row?;
            if id_set.contains(&cover) {
                albums.insert(aid);
            }
        }
    }

    // Üyelik eşleşmeleri (`event_media.media_id` / `album_media.media_id` indeksli).
    let mut ev_q = tx.prepare_cached("SELECT event_id FROM event_media WHERE media_id = ?1")?;
    let mut al_q = tx.prepare_cached("SELECT album_id FROM album_media WHERE media_id = ?1")?;
    let mut seen: HashMap<i64, ()> = HashMap::with_capacity(ids.len());
    for &id in ids {
        if seen.insert(id, ()).is_some() {
            continue;
        }
        for r in ev_q.query_map([id], |r| r.get::<_, i64>(0))? {
            events.insert(r?);
        }
        for r in al_q.query_map([id], |r| r.get::<_, i64>(0))? {
            albums.insert(r?);
        }
    }
    Ok((events.into_iter().collect(), albums.into_iter().collect()))
}

/// Toplu yumuşak silme/geri yükleme parçası: SQLite yazma kilidini kısa tutar.
const SOFT_BATCH: usize = 500;

/// Seçili fotoğrafları uygulama içi Çöp Kutusu'na alır (`soft_deleted_at`).
pub fn soft_trash(pool: &Pool, ids: &[i64]) -> AppResult<u64> {
    if ids.is_empty() {
        return Ok(0);
    }
    let now = now_ms();
    let mut total = 0u64;
    for chunk in ids.chunks(SOFT_BATCH) {
        let count = pool.write(|c| {
            let tx = c.transaction_with_behavior(TransactionBehavior::Immediate)?;
            let (event_ids, album_ids) = collect_affected_containers(&tx, chunk)?;
            let mut n = 0u64;
            {
                let mut upd = tx.prepare_cached(
                    "UPDATE media_files SET soft_deleted_at = ?2, updated_at = ?2
                      WHERE id = ?1 AND soft_deleted_at IS NULL",
                )?;
                for &id in chunk {
                    let changed = upd.execute(params![id, now])?;
                    n += changed as u64;
                }
            }
            if n > 0 && (!event_ids.is_empty() || !album_ids.is_empty()) {
                refresh_affected_containers(&tx, &event_ids, &album_ids, now)?;
            }
            tx.commit()?;
            Ok(n)
        })?;
        total += count;
    }
    Ok(total)
}

/// Uygulama içi Çöp Kutusu'ndaki fotoğrafları zaman çizelgesine geri yükler.
pub fn restore(pool: &Pool, ids: &[i64]) -> AppResult<u64> {
    if ids.is_empty() {
        return Ok(0);
    }
    let now = now_ms();
    let mut total = 0u64;
    for chunk in ids.chunks(SOFT_BATCH) {
        let count = pool.write(|c| {
            let tx = c.transaction_with_behavior(TransactionBehavior::Immediate)?;
            let (event_ids, album_ids) = collect_affected_containers(&tx, chunk)?;
            let mut n = 0u64;
            {
                let mut upd = tx.prepare_cached(
                    "UPDATE media_files SET soft_deleted_at = NULL, updated_at = ?2
                      WHERE id = ?1 AND soft_deleted_at IS NOT NULL",
                )?;
                for &id in chunk {
                    let changed = upd.execute(params![id, now])?;
                    n += changed as u64;
                }
            }
            if n > 0 && (!event_ids.is_empty() || !album_ids.is_empty()) {
                refresh_affected_containers(&tx, &event_ids, &album_ids, now)?;
            }
            tx.commit()?;
            Ok(n)
        })?;
        total += count;
    }
    Ok(total)
}

/// Uygulama içi Çöp Kutusu'ndaki tüm öğeleri kalıcı olarak siler.
pub fn empty_trash(pool: &Pool, libs: &Libraries, trasher: &dyn Trasher) -> AppResult<TrashResultDto> {
    let ids: Vec<i64> = pool.read(|c| {
        Ok(c.prepare_cached("SELECT id FROM media_files WHERE soft_deleted_at IS NOT NULL")?
            .query_map([], |r| r.get(0))?
            .collect::<Result<_, _>>()?)
    })?;
    if ids.is_empty() {
        return Ok(TrashResultDto::default());
    }
    purge_media(pool, libs, trasher, &ids)
}

/// Seçili medyayı diskten (sistem Çöp Kutusu'na veya `.loupe/trash/` altına)
/// taşır ve katalogdan kalıcı olarak çıkarır.
pub fn purge_media(pool: &Pool, libs: &Libraries, trasher: &dyn Trasher, ids: &[i64]) -> AppResult<TrashResultDto> {
    let mut out = TrashResultDto::default();
    let mut pending: Vec<(MediaId, PathBuf, PathBuf)> = Vec::new();
    let mut gone: Vec<MediaId> = Vec::new();
    for &id in ids {
        let id = MediaId(id);
        let Some(m) = pool.read(|c| media::get(c, id))? else { continue };
        match libs.root(m.library_id)? {
            None => out.failed.push(TrashFailure { id: id.0, reason: "disk bağlı değil".into() }),
            Some(root) => {
                let p = m.rel_path.to_path(&root);
                if p.exists() { pending.push((id, p, root)) } else { gone.push(id) }
            }
        }
    }
    let day = {
        let (y, m, d) = loupe_storage::layout::civil_from_days(now_ms().div_euclid(86_400_000));
        format!("{y:04}-{m:02}-{d:02}")
    };
    for chunk in pending.chunks(CHUNK) {
        let paths: Vec<PathBuf> = chunk.iter().map(|(_, p, _)| p.clone()).collect();
        let diag = trasher.trash(&paths)?;
        for (id, p, root) in chunk {
            if !p.exists() {
                gone.push(*id);
                continue;
            }
            let bin = root.join(".loupe").join("trash").join(&day);
            match move_into(root, &bin, p) {
                Ok(()) => {
                    gone.push(*id);
                    out.loupe_trash += 1;
                    out.loupe_trash_dir.get_or_insert_with(|| bin.display().to_string());
                }
                Err(e) => {
                    let why = diag.lines().last().filter(|l| !l.is_empty()).unwrap_or("Çöp Kutusu'na taşınamadı");
                    out.failed.push(TrashFailure { id: id.0, reason: format!("{why}; .loupe/trash: {e}") });
                }
            }
        }
    }
    let now = now_ms();
    for batch in gone.chunks(500) {
        let raw_ids: Vec<i64> = batch.iter().map(|id| id.0).collect();
        pool.write(|c| {
            let tx = c.transaction_with_behavior(TransactionBehavior::Immediate)?;
            let (event_ids, album_ids) = collect_affected_containers(&tx, &raw_ids)?;
            for id in batch {
                tx.execute("DELETE FROM sync_status WHERE media_id = ?1", [id.0])?;
                media::delete(&tx, *id)?;
            }
            refresh_affected_containers(&tx, &event_ids, &album_ids, now)?;
            tx.commit()?;
            Ok(())
        })?;
        out.trashed += batch.len() as u64;
    }
    Ok(out)
}

fn move_into(root: &Path, bin: &Path, p: &Path) -> std::io::Result<()> {
    let rel = p.strip_prefix(root).map_err(|_| std::io::Error::other("kütüphane dışında"))?;
    let mut dest = bin.join(rel);
    let mut n = 1;
    while dest.exists() {
        let name = rel.file_name().map(|f| f.to_string_lossy().into_owned()).unwrap_or_default();
        dest = bin.join(rel).with_file_name(format!("{n}-{name}"));
        n += 1;
    }
    if let Some(dir) = dest.parent() {
        std::fs::create_dir_all(dir)?;
    }
    std::fs::rename(p, &dest)
}
