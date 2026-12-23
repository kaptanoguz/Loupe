//! Sağ Bilgi (Info) paneli: fotoğrafın açıklaması/notu, çekim tarihi, konumu,
//! fotoğraftaki kişiler (yüz kırpmalarıyla), ait olduğu albümler, cihaz adı,
//! dosya özeti ve bulut yedekleme durumu.

use loupe_core::MediaId;
use loupe_media::format_dms;
use rusqlite::OptionalExtension;
use serde::Serialize;

use crate::albums::AlbumDto;
use crate::library::Libraries;
use crate::people::{BBoxDto, FaceRef};
use crate::{AppError, AppResult};

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GpsDto {
    pub lat: f64,
    pub lon: f64,
    pub alt_m: Option<f64>,
    /// `38° 38' 34.2" N, 034° 49' 43.9" E`
    pub dms: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaceDto {
    /// `Göreme, Nevşehir, Türkiye`
    pub display: String,
    pub locality: Option<String>,
    pub admin2: Option<String>,
    pub admin1: Option<String>,
    pub country: String,
    pub country_code: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncTargetDto {
    pub target: String,
    pub provider: String,
    /// `local_only` | `queued` | `uploading` | `synced` | `conflict` | `error` | `remote_deleted`
    pub state: String,
    /// `none` | `age`
    pub encryption: String,
    pub key_fingerprint: Option<String>,
    pub uploaded_at: Option<i64>,
}

/// Bu fotoğrafta tespit edilen bir yüz ve (varsa) kişi bilgisi.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InspectorPersonDto {
    pub person_id: Option<i64>,
    pub cluster_id: Option<i64>,
    pub name: Option<String>,
    pub face: FaceRef,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InspectorDetail {
    pub id: i64,
    pub hash: String,
    pub file_name: String,
    pub original_filename: String,
    pub rel_path: String,
    /// Disk bağlıysa mutlak yol.
    pub path: Option<String>,
    pub library_name: String,
    pub library_online: bool,
    pub file_type: String,
    pub mime: String,
    pub size_bytes: u64,
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub duration_ms: Option<i64>,
    pub taken_at_utc: i64,
    pub tz_offset_min: Option<i32>,
    /// `2026-10-24 14:32`
    pub taken_local: String,
    /// Okunaklı cihaz/telefon adı (`Apple iPhone 15 Pro`, `Google Pixel 8`).
    pub device: Option<String>,
    pub gps: Option<GpsDto>,
    pub place: Option<PlaceDto>,
    pub favorite: bool,
    pub archived: bool,
    pub trashed_at: Option<i64>,
    pub description: String,
    pub people: Vec<InspectorPersonDto>,
    pub albums: Vec<AlbumDto>,
    pub sync: Vec<SyncTargetDto>,
}

/// `2026-10-24 14:32`
#[must_use]
pub fn format_local(utc_ms: i64, tz_offset_min: Option<i32>) -> String {
    let off = tz_offset_min.unwrap_or(0);
    let local_s = (utc_ms + i64::from(off) * 60_000).div_euclid(1000);
    let (y, mo, d) = loupe_storage::layout::civil_from_days(local_s.div_euclid(86_400));
    let sod = local_s.rem_euclid(86_400);
    format!("{y:04}-{mo:02}-{d:02} {:02}:{:02}", sod / 3600, sod % 3600 / 60)
}

fn clean_device_name(make: Option<String>, model: Option<String>) -> Option<String> {
    let mk = make.unwrap_or_default().trim().to_owned();
    let md = model.unwrap_or_default().trim().to_owned();
    if mk.is_empty() && md.is_empty() {
        return None;
    }
    if mk.is_empty() || md.to_ascii_lowercase().starts_with(&mk.to_ascii_lowercase()) {
        Some(md)
    } else if md.is_empty() {
        Some(mk)
    } else {
        Some(format!("{mk} {md}"))
    }
}

pub fn detail(libs: &Libraries, pool: &loupe_db::Pool, id: MediaId) -> AppResult<InspectorDetail> {
    let roots = libs.roots()?;
    pool.read(|c| {
        let row = c
            .prepare_cached(
                "SELECT m.blake3, m.rel_path, m.original_filename, m.file_type, m.mime,
                        m.size_bytes, m.width, m.height, m.orientation, m.duration_ms,
                        m.taken_at_utc, m.tz_offset_min, m.camera_make, m.camera_model,
                        m.gps_lat, m.gps_lon, m.gps_alt_m,
                        m.is_favorite, m.is_archived, m.soft_deleted_at, m.description,
                        m.library_id, lb.name,
                        l.locality, l.admin2, l.admin1, l.country, l.country_code, l.user_label
                   FROM media_files m
                   JOIN libraries lb ON lb.id = m.library_id
                   LEFT JOIN locations l ON l.id = m.location_id
                  WHERE m.id = ?1",
            )?
            .query_row([id.0], |r| {
                let blake: Vec<u8> = r.get(0)?;
                let hash: String = blake.iter().map(|b| format!("{b:02x}")).collect();
                let rel: String = r.get(1)?;
                let (w, h): (Option<u32>, Option<u32>) = (r.get(6)?, r.get(7)?);
                let orientation: Option<u8> = r.get(8)?;
                let (w, h) = if matches!(orientation, Some(5..=8)) { (h, w) } else { (w, h) };
                let taken: i64 = r.get(10)?;
                let tz: Option<i32> = r.get(11)?;
                let lat: Option<f64> = r.get(14)?;
                let lon: Option<f64> = r.get(15)?;
                let alt: Option<f64> = r.get(16)?;
                let country: Option<String> = r.get(26)?;
                let place = match country {
                    Some(country) => {
                        let (loc, a2, a1): (Option<String>, Option<String>, Option<String>) =
                            (r.get(23)?, r.get(24)?, r.get(25)?);
                        let user: Option<String> = r.get(28)?;
                        let mut parts: Vec<String> = Vec::new();
                        for p in [user.clone().or_else(|| loc.clone()), a2.clone(), a1.clone()].into_iter().flatten() {
                            if !parts.contains(&p) {
                                parts.push(p);
                            }
                        }
                        parts.push(country.clone());
                        Some(PlaceDto {
                            display: parts.join(", "),
                            locality: user.or(loc),
                            admin2: a2,
                            admin1: a1,
                            country,
                            country_code: r.get(27)?,
                        })
                    }
                    None => None,
                };
                let library_id: i64 = r.get(21)?;
                let aspect = match (w, h) {
                    (Some(w), Some(h)) if w > 0 && h > 0 => ((f64::from(w) / f64::from(h)) as f32).clamp(0.1, 10.0),
                    _ => 1.5,
                };
                Ok((
                    InspectorDetail {
                        id: id.0,
                        hash,
                        file_name: rel.rsplit('/').next().unwrap_or(&rel).to_owned(),
                        original_filename: r.get(2)?,
                        rel_path: rel,
                        path: None,
                        library_name: r.get(22)?,
                        library_online: false,
                        file_type: r.get(3)?,
                        mime: r.get(4)?,
                        size_bytes: u64::try_from(r.get::<_, i64>(5)?).unwrap_or(0),
                        width: w,
                        height: h,
                        duration_ms: r.get(9)?,
                        taken_at_utc: taken,
                        tz_offset_min: tz,
                        taken_local: format_local(taken, tz),
                        device: clean_device_name(r.get(12)?, r.get(13)?),
                        gps: lat.zip(lon).map(|(lat, lon)| GpsDto {
                            lat,
                            lon,
                            alt_m: alt,
                            dms: format_dms(lat, lon).unwrap_or_default(),
                        }),
                        place,
                        favorite: r.get(17)?,
                        archived: r.get(18)?,
                        trashed_at: r.get(19)?,
                        description: r.get(20)?,
                        people: Vec::new(),
                        albums: Vec::new(),
                        sync: Vec::new(),
                    },
                    library_id,
                    aspect,
                ))
            })
            .optional()?;
        let Some((mut d, lib, aspect)) = row else { return Ok(None) };

        // Fotoğraftaki yüzler ve kişiler
        let hash_copy = d.hash.clone();
        d.people = c
            .prepare_cached(
                "SELECT f.id, f.cluster_id, fc.person_id, p.name, f.bbox_x, f.bbox_y, f.bbox_w, f.bbox_h
                   FROM faces f
                   LEFT JOIN face_clusters fc ON fc.id = f.cluster_id AND fc.is_ignored = 0
                   LEFT JOIN persons p ON p.id = fc.person_id AND p.is_hidden = 0
                  WHERE f.media_id = ?1 AND f.is_rejected = 0
                  ORDER BY (p.name IS NULL), p.name COLLATE NOCASE, f.bbox_x",
            )?
            .query_map([id.0], |r| {
                let face_id: i64 = r.get(0)?;
                Ok(InspectorPersonDto {
                    cluster_id: r.get(1)?,
                    person_id: r.get(2)?,
                    name: r.get(3)?,
                    face: FaceRef {
                        face_id,
                        media_id: id.0,
                        hash: hash_copy.clone(),
                        aspect,
                        bbox: BBoxDto { x: r.get(4)?, y: r.get(5)?, w: r.get(6)?, h: r.get(7)? },
                    },
                })
            })?
            .collect::<Result<_, _>>()?;

        // Ait olduğu albümler
        d.albums = c
            .prepare_cached(
                "SELECT a.id, a.name, a.media_count
                   FROM album_media am JOIN albums a ON a.id = am.album_id
                  WHERE am.media_id = ?1
                  ORDER BY a.name COLLATE NOCASE",
            )?
            .query_map([id.0], |r| Ok(AlbumDto { id: r.get(0)?, name: r.get(1)?, media_count: r.get(2)? }))?
            .collect::<Result<_, _>>()?;

        // Bulut yedekleme durumu
        d.sync = c
            .prepare_cached(
                "SELECT t.name, t.provider, s.state, s.encryption, s.key_fingerprint, s.uploaded_at
                   FROM sync_status s JOIN cloud_targets t ON t.id = s.target_id
                  WHERE s.media_id = ?1 ORDER BY t.name",
            )?
            .query_map([id.0], |r| {
                Ok(SyncTargetDto {
                    target: r.get(0)?,
                    provider: r.get(1)?,
                    state: r.get(2)?,
                    encryption: r.get(3)?,
                    key_fingerprint: r.get(4)?,
                    uploaded_at: r.get(5)?,
                })
            })?
            .collect::<Result<_, _>>()?;
        Ok(Some((d, lib)))
    })?
    .map(|(mut d, lib)| {
        if let Some(root) = roots.get(&loupe_core::LibraryId(lib)) {
            d.library_online = true;
            d.path = Some(root.join(&d.rel_path).display().to_string());
        }
        d
    })
    .ok_or(AppError::NotFound { entity: "medya", id: id.0 })
}
