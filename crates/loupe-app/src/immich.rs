//! Immich tarzı akıllı arşiv özellikleri:
//! - [`memories`]: "Yıllar Önce Bugün" (Anılar) kartları.
//! - [`places`]: İnteraktif harita ve Yerler görünümü için koordinatlı yer iğneleri.
//! - [`duplicates`]: 64-bit algısal özet (`phash`) ve LSH şeritleriyle yakın kopya / benzer fotoğraf grupları.

use std::collections::{BTreeMap, HashMap};

pub use loupe_ai::{CleanupGroup as CleanupGroupDto, CleanupItem as CleanupItemDto, ThemeGroup as ThemeGroupDto};
use loupe_db::Pool;
use serde::Serialize;

use crate::{AppError, AppResult};

/// Yapay zekâ destekli tema ve özel gün grupları (aile, doğum günü, okul, kamp, tatil vb.).
pub fn themes(pool: &Pool, classifier: Option<&loupe_ai::ThemeClassifier>) -> AppResult<Vec<ThemeGroupDto>> {
    let mut out: Option<Result<Vec<ThemeGroupDto>, loupe_ai::AiError>> = None;
    pool.read(|c| {
        out = Some(loupe_ai::themes::group_library_themes(c, classifier));
        Ok(())
    })?;
    out.transpose().map_err(AppError::from).map(|v| v.unwrap_or_default())
}

/// "Silmek İsteyebilirsin": ekran görüntüleri, belge/malzeme/boş oda ve kalitesiz fotoğraflar.
pub fn cleanup(pool: &Pool, classifier: Option<&loupe_ai::ThemeClassifier>) -> AppResult<Vec<CleanupGroupDto>> {
    let mut out: Option<Result<Vec<CleanupGroupDto>, loupe_ai::AiError>> = None;
    pool.read(|c| {
        out = Some(loupe_ai::themes::group_cleanup_candidates(c, classifier));
        Ok(())
    })?;
    out.transpose().map_err(AppError::from).map(|v| v.unwrap_or_default())
}

/// Kenar çubuğu rozeti için hafif temizlik adayı sayısı.
pub fn cleanup_count(pool: &Pool, classifier: Option<&loupe_ai::ThemeClassifier>) -> AppResult<u64> {
    let mut out: Option<Result<u64, loupe_ai::AiError>> = None;
    pool.read(|c| {
        out = Some(loupe_ai::themes::count_cleanup_candidates(c, classifier));
        Ok(())
    })?;
    out.transpose().map_err(AppError::from).map(|v| v.unwrap_or(0))
}

/// Benzer fotoğraf sayılması için en büyük Hamming uzaklığı (64 bit içinde ≤ 6 bit fark).
pub const MAX_DUP_HAMMING: u32 = 6;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MemoryCardDto {
    pub year: i32,
    pub years_ago: i32,
    pub month: u32,
    pub day: u32,
    pub count: u32,
    pub cover_hash: String,
    /// Slayt gösterisi veya görünüm için bu anıdaki medya kimlikleri.
    pub media_ids: Vec<i64>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlacePinDto {
    pub location_id: Option<i64>,
    pub name: String,
    pub country: String,
    pub lat: f64,
    pub lon: f64,
    pub count: u32,
    pub cover_hash: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DuplicateItemDto {
    pub id: i64,
    pub hash: String,
    pub file_name: String,
    pub size_bytes: u64,
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub taken_at_utc: i64,
    pub favorite: bool,
    /// Grup temsilcisine Hamming uzaklığı (`0` = görsel olarak neredeyse aynı).
    pub distance: u32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DuplicateGroupDto {
    pub id: usize,
    /// En yüksek çözünürlük / favori / dosya boyutuna göre tutulması önerilen fotoğraf.
    pub recommended_id: i64,
    pub items: Vec<DuplicateItemDto>,
}

fn hex_of(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// Yılın gün numarası (1..=366); artık yıl farkı ±3 günlük pencerede önemsizdir.
const fn day_of_year(month: u32, day: u32) -> i32 {
    const CUM: [i32; 12] = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
    let idx = if month >= 1 && month <= 12 { (month - 1) as usize } else { 0 };
    CUM[idx] + (day as i32)
}

struct MemoryRow {
    id: i64,
    blake: Vec<u8>,
    taken_utc: i64,
    tz_off: Option<i32>,
    fav: bool,
    clean: bool,
    has_face: bool,
}

struct MemoryBucket {
    cover_score: (bool, bool, bool, i32),
    cover_hash: String,
    month: u32,
    day: u32,
    media_ids: Vec<i64>,
}

/// "Yıllar Önce Bugün": geçmiş yıllarda bugünün takvim gününe (±3 gün penceresinde)
/// denk gelen fotoğraf gruplarını en yakın yıldan eskiye doğru döndürür.
pub fn memories(pool: &Pool, now_utc_ms: i64) -> AppResult<Vec<MemoryCardDto>> {
    let (cur_y_i64, cur_m, cur_d) = loupe_storage::layout::civil_from_days(now_utc_ms.div_euclid(86_400_000));
    let cur_year = i32::try_from(cur_y_i64).unwrap_or(2026);
    let target_doy = day_of_year(cur_m, cur_d);

    let rows: Vec<MemoryRow> = pool.read(|c| {
        Ok(c.prepare_cached(
            "SELECT m.id, m.blake3, m.taken_at_utc, m.tz_offset_min, m.is_favorite,
                    m.file_type, m.original_filename, m.rel_path, m.description,
                    m.width, m.height, m.size_bytes,
                    (m.camera_make IS NOT NULL OR m.camera_model IS NOT NULL),
                    EXISTS(SELECT 1 FROM faces f WHERE f.media_id = m.id AND f.is_rejected = 0)
               FROM media_files m
              WHERE m.soft_deleted_at IS NULL AND m.is_archived = 0
              ORDER BY m.taken_at_utc ASC, m.id ASC",
        )?
        .query_map([], |r| {
            let ft: String = r.get(5)?;
            let fname: String = r.get(6)?;
            let rel: String = r.get(7)?;
            let desc: String = r.get(8)?;
            let w: Option<i64> = r.get(9)?;
            let h: Option<i64> = r.get(10)?;
            let sz: i64 = r.get(11)?;
            let exif: bool = r.get(12)?;
            let has_face: bool = r.get(13)?;
            let clean = loupe_ai::themes::is_clean_cover_metadata(
                &ft,
                &fname,
                &rel,
                &desc,
                w.and_then(|v| u32::try_from(v).ok()),
                h.and_then(|v| u32::try_from(v).ok()),
                u64::try_from(sz).unwrap_or(0),
                exif,
                has_face,
            );
            Ok(MemoryRow {
                id: r.get(0)?,
                blake: r.get(1)?,
                taken_utc: r.get(2)?,
                tz_off: r.get(3)?,
                fav: r.get(4)?,
                clean,
                has_face,
            })
        })?
        .collect::<Result<_, _>>()?)
    })?;

    let mut by_year: BTreeMap<i32, MemoryBucket> = BTreeMap::new();

    for row in rows {
        let local_ms = row.taken_utc + i64::from(row.tz_off.unwrap_or(0)) * 60_000;
        let (y64, m, d) = loupe_storage::layout::civil_from_days(local_ms.div_euclid(86_400_000));
        let Ok(y) = i32::try_from(y64) else { continue };
        if y >= cur_year || y < 1970 {
            continue;
        }
        let doy = day_of_year(m, d);
        let raw_diff = (doy - target_doy).abs();
        let diff = raw_diff.min(365 - raw_diff);
        if diff <= 3 {
            let hash = hex_of(&row.blake);
            // Düzgün (ekran görüntüsü/kalitesiz olmayan), favori, yüz içeren ve tam güne en yakın fotoğraf kapak olur.
            let score = (row.clean, row.fav, row.has_face, -diff);
            let entry = by_year.entry(y).or_insert_with(|| MemoryBucket {
                cover_score: score,
                cover_hash: hash.clone(),
                month: m,
                day: d,
                media_ids: Vec::new(),
            });
            entry.media_ids.push(row.id);
            if score > entry.cover_score {
                entry.cover_score = score;
                entry.cover_hash = hash;
                entry.month = m;
                entry.day = d;
            }
        }
    }

    let mut out: Vec<MemoryCardDto> = by_year
        .into_iter()
        .rev()
        .map(|(year, b)| MemoryCardDto {
            year,
            years_ago: cur_year - year,
            month: b.month,
            day: b.day,
            count: u32::try_from(b.media_ids.len()).unwrap_or(u32::MAX),
            cover_hash: b.cover_hash,
            media_ids: b.media_ids,
        })
        .collect();
    out.truncate(15);
    Ok(out)
}

/// Harita ve Yerler sayfası için konumlu medya grupları.
pub fn places(pool: &Pool) -> AppResult<Vec<PlacePinDto>> {
    pool.read(|c| {
        let mut out: Vec<PlacePinDto> = c
            .prepare_cached(
                "SELECT l.id,
                        COALESCE(l.user_label, l.locality, l.admin2, l.admin1, l.country) AS place_name,
                        l.country,
                        AVG(COALESCE(m.gps_lat, l.lat)) AS lat,
                        AVG(COALESCE(m.gps_lon, l.lon)) AS lon,
                        COUNT(*) AS cnt,
                        (SELECT m2.blake3 FROM media_files m2
                          WHERE m2.location_id = l.id AND m2.soft_deleted_at IS NULL AND m2.is_archived = 0
                          ORDER BY m2.is_favorite DESC, m2.taken_at_utc DESC LIMIT 1)
                   FROM media_files m
                   JOIN locations l ON l.id = m.location_id
                  WHERE m.soft_deleted_at IS NULL AND m.is_archived = 0
                  GROUP BY l.id
                  ORDER BY cnt DESC, place_name COLLATE NOCASE",
            )?
            .query_map([], |r| {
                let blake: Option<Vec<u8>> = r.get(6)?;
                Ok(PlacePinDto {
                    location_id: Some(r.get(0)?),
                    name: r.get(1)?,
                    country: r.get(2)?,
                    lat: r.get(3)?,
                    lon: r.get(4)?,
                    count: u32::try_from(r.get::<_, i64>(5)?).unwrap_or(0),
                    cover_hash: blake.as_deref().map(hex_of).unwrap_or_default(),
                })
            })?
            .collect::<Result<_, _>>()?;

        // GeoNames dizini olmadan yalnızca ham EXIF GPS koordinatı taşıyan fotoğrafları da yaklaşık ızgarada grupla.
        let unlinked: Vec<PlacePinDto> = c
            .prepare_cached(
                "SELECT ROUND(m.gps_lat, 1) AS rlat,
                        ROUND(m.gps_lon, 1) AS rlon,
                        AVG(m.gps_lat),
                        AVG(m.gps_lon),
                        COUNT(*) AS cnt,
                        MIN(m.blake3)
                   FROM media_files m
                  WHERE m.soft_deleted_at IS NULL AND m.is_archived = 0
                    AND m.location_id IS NULL AND m.gps_lat IS NOT NULL AND m.gps_lon IS NOT NULL
                  GROUP BY rlat, rlon
                  ORDER BY cnt DESC",
            )?
            .query_map([], |r| {
                let lat: f64 = r.get(2)?;
                let lon: f64 = r.get(3)?;
                let blake: Vec<u8> = r.get(5)?;
                Ok(PlacePinDto {
                    location_id: None,
                    name: format!("{lat:.2}°, {lon:.2}°"),
                    country: String::new(),
                    lat,
                    lon,
                    count: u32::try_from(r.get::<_, i64>(4)?).unwrap_or(0),
                    cover_hash: hex_of(&blake),
                })
            })?
            .collect::<Result<_, _>>()?;
        out.extend(unlinked);
        Ok(out)
    })
    .map_err(Into::into)
}

struct PhashRow {
    id: i64,
    hash: String,
    file_name: String,
    size_bytes: u64,
    width: Option<u32>,
    height: Option<u32>,
    taken_at_utc: i64,
    favorite: bool,
    phash: u64,
}

const fn hamming(a: u64, b: u64) -> u32 {
    (a ^ b).count_ones()
}

/// 1. Aşama: Yalnızca `(id, phash)` okuyup 8 × 8-bit LSH şeritleriyle yakın kopya kümelerini çıkarır.
fn find_duplicate_id_groups(pool: &Pool) -> AppResult<Vec<Vec<(i64, u64)>>> {
    let entries: Vec<(i64, u64)> = pool.read(|c| {
        Ok(c.prepare_cached(
            "SELECT id, phash
               FROM media_files
              WHERE soft_deleted_at IS NULL AND phash IS NOT NULL
              ORDER BY taken_at_utc DESC, id ASC",
        )?
        .query_map([], |r| {
            let id: i64 = r.get(0)?;
            let phash_i64: i64 = r.get(1)?;
            Ok((id, u64::from_ne_bytes(phash_i64.to_ne_bytes())))
        })?
        .collect::<Result<_, _>>()?)
    })?;

    if entries.len() < 2 {
        return Ok(Vec::new());
    }

    // 8 × 8-bit güvercin yuvası şeritleri: Hamming ≤ 6 olan tüm çiftler en az 2 şeritte tam eşleşir.
    let mut parent: Vec<usize> = (0..entries.len()).collect();
    fn find_root(p: &mut [usize], mut x: usize) -> usize {
        while p[x] != x {
            p[x] = p[p[x]];
            x = p[x];
        }
        x
    }
    let mut buckets: HashMap<(u8, u8), Vec<usize>> = HashMap::new();
    for (idx, &(_, phash)) in entries.iter().enumerate() {
        for band in 0..8u8 {
            let key = (band, ((phash >> (u32::from(band) * 8)) & 0xFF) as u8);
            let slot = buckets.entry(key).or_default();
            // Çok kalabalık tekdüze kovalarda (ör. düz siyah kareler) patlamayı önle.
            for &prev in slot.iter().rev().take(64) {
                if hamming(phash, entries[prev].1) <= MAX_DUP_HAMMING {
                    let ra = find_root(&mut parent, idx);
                    let rb = find_root(&mut parent, prev);
                    if ra != rb {
                        parent[rb] = ra;
                    }
                }
            }
            slot.push(idx);
        }
    }

    let mut groups_map: BTreeMap<usize, Vec<(i64, u64)>> = BTreeMap::new();
    for (i, &entry) in entries.iter().enumerate() {
        let root = find_root(&mut parent, i);
        groups_map.entry(root).or_default().push(entry);
    }

    Ok(groups_map.into_values().filter(|g| g.len() >= 2).collect())
}

/// Kenar çubuğu rozeti için yalnızca benzer grup sayısını hesaplar (dosya adı/hash ayırmaz).
pub fn duplicate_group_count(pool: &Pool) -> AppResult<u64> {
    Ok(find_duplicate_id_groups(pool)?.len() as u64)
}

/// 8 × 8-bit LSH şeritleriyle `O(N)` yakın kopya tespiti (Hamming ≤ 6).
/// Yalnızca gerçekten benzer gruba düşen fotoğrafların ayrıntılarını okur.
pub fn duplicates(pool: &Pool) -> AppResult<Vec<DuplicateGroupDto>> {
    let id_groups = find_duplicate_id_groups(pool)?;
    if id_groups.is_empty() {
        return Ok(Vec::new());
    }

    let mut meta: HashMap<i64, PhashRow> = HashMap::new();
    pool.read(|c| {
        let mut stmt = c.prepare_cached(
            "SELECT id, blake3, original_filename, size_bytes, width, height, orientation, taken_at_utc, is_favorite, phash
               FROM media_files
              WHERE id = ?1 AND soft_deleted_at IS NULL",
        )?;
        for group in &id_groups {
            for &(id, _) in group {
                if meta.contains_key(&id) {
                    continue;
                }
                if let Ok(row) = stmt.query_row([id], |r| {
                    let blake: Vec<u8> = r.get(1)?;
                    let (w, h): (Option<u32>, Option<u32>) = (r.get(4)?, r.get(5)?);
                    let orient: Option<u8> = r.get(6)?;
                    let (w, h) = if matches!(orient, Some(5..=8)) { (h, w) } else { (w, h) };
                    let phash_i64: i64 = r.get(9)?;
                    Ok(PhashRow {
                        id: r.get(0)?,
                        hash: hex_of(&blake),
                        file_name: r.get(2)?,
                        size_bytes: u64::try_from(r.get::<_, i64>(3)?).unwrap_or(0),
                        width: w,
                        height: h,
                        taken_at_utc: r.get(7)?,
                        favorite: r.get(8)?,
                        phash: u64::from_ne_bytes(phash_i64.to_ne_bytes()),
                    })
                }) {
                    meta.insert(id, row);
                }
            }
        }
        Ok(())
    })?;

    let mut out = Vec::with_capacity(id_groups.len());
    for group in id_groups {
        let members: Vec<&PhashRow> = group.iter().filter_map(|(id, _)| meta.get(id)).collect();
        if members.len() < 2 {
            continue;
        }
        // Tutulması önerilen öğe: favori > piksel sayısı > dosya boyutu > daha eski kayıt.
        let best = members
            .iter()
            .copied()
            .max_by_key(|r| {
                let pixels = u64::from(r.width.unwrap_or(0)) * u64::from(r.height.unwrap_or(0));
                (r.favorite, pixels, r.size_bytes, -r.id)
            })
            .unwrap_or(members[0]);
        let anchor_phash = best.phash;
        let best_id = best.id;
        let mut items: Vec<DuplicateItemDto> = members
            .into_iter()
            .map(|r| DuplicateItemDto {
                id: r.id,
                hash: r.hash.clone(),
                file_name: r.file_name.clone(),
                size_bytes: r.size_bytes,
                width: r.width,
                height: r.height,
                taken_at_utc: r.taken_at_utc,
                favorite: r.favorite,
                distance: hamming(anchor_phash, r.phash),
            })
            .collect();
        // Önerilen fotoğraf her zaman solda/ilk sırada görünsün.
        items.sort_by_key(|it| (it.id != best_id, it.distance, it.id));
        out.push(DuplicateGroupDto { id: out.len() + 1, recommended_id: best_id, items });
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hamming_distance_is_exact() {
        assert_eq!(hamming(0b1010, 0b1010), 0);
        assert_eq!(hamming(0b1111, 0b0000), 4);
    }
}
