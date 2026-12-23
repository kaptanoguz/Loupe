//! `thumb://orig/<blake3>`: Loupe'un tam çözünürlüklü görüntüleme ve uygulama
//! içi video oynatma (HTTP `Range` / `206 Partial Content`) uç noktası.
//!
//! - JPEG/PNG/WebP, EXIF yönü 1 (ya da yok): dosyanın kendi baytları.
//! - Yönü 2–8 olan JPEG: bir kez döndürülüp `cache/full/<hh>/<hash>-o<yön>.jpg`
//!   altına yazılır.
//! - Video (`mp4`, `mov`, `webm`, `mkv`…): `Range: bytes=start-end` destekli
//!   parça parça akış (`206 Partial Content`, `Accept-Ranges: bytes`). Tek
//!   yanıtta en çok [`VIDEO_CHUNK_BYTES`] okunur; büyük 4K videolar belleği
//!   şişirmeden ileri/geri sarılabilir.

use std::borrow::Cow;
use std::io::{Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::sync::Arc;

use http::header::{
    ACCEPT_RANGES, ACCESS_CONTROL_ALLOW_ORIGIN, CACHE_CONTROL, CONTENT_LENGTH, CONTENT_RANGE, CONTENT_TYPE, ETAG,
    HeaderValue, IF_NONE_MATCH, RANGE,
};
use http::{Method, Request, Response, StatusCode, Uri};
use image::metadata::Orientation;
use loupe_core::{Blake3Hash, MediaFileType};
use loupe_db::Pool;
use loupe_media::protocol::CACHE_IMMUTABLE;

use crate::library::Libraries;
use crate::{AppError, AppResult};

/// Döndürülmüş kopyaların JPEG kalitesi.
pub const JPEG_QUALITY: u8 = 92;
/// Açık uçlu (`Range: bytes=0-`) video isteklerinde tek seferde gönderilen en büyük dilim (8 MiB).
pub const VIDEO_CHUNK_BYTES: u64 = 8 * 1024 * 1024;

/// Tam çözünürlük kaynağı hazırlanırken verilen karar.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum FullSource {
    /// Dosya (fotoğraf veya video) diskten okunur / akıtılır.
    File { path: PathBuf, mime: String, streamable: bool },
    /// Bellekte hazırlanmış (döndürülmüş JPEG).
    Bytes { bytes: Vec<u8>, mime: &'static str },
}

#[derive(Debug, Clone)]
pub struct FullRes {
    pool: Arc<Pool>,
    libraries: Arc<Libraries>,
    dir: PathBuf,
}

/// `thumb://orig/<hash>` biçiminde mi? Değilse `None` (küçük resim isteğidir).
#[must_use]
pub fn parse(uri: &Uri) -> Option<Blake3Hash> {
    let host = uri.host().unwrap_or("");
    let mut segs = uri.path().split('/').filter(|s| !s.is_empty());
    let kind = match (uri.scheme_str(), host) {
        (Some("thumb"), "localhost") | (Some("http" | "https"), "thumb.localhost") => segs.next()?,
        (Some("thumb"), k) => k,
        _ => return None,
    };
    if !matches!(kind, "orig" | "full") {
        return None;
    }
    let hash = segs.next()?;
    if segs.next().is_some() || hash.len() != 64 {
        return None;
    }
    Blake3Hash::from_hex(hash).ok()
}

#[must_use]
pub fn uri_for(hash: &Blake3Hash) -> String {
    format!("thumb://orig/{}", hash.to_hex())
}

struct Row {
    file_type: MediaFileType,
    mime: String,
    orientation: Option<u8>,
    path: Option<PathBuf>,
}

fn response(code: StatusCode) -> Response<Cow<'static, [u8]>> {
    let mut resp = Response::new(Cow::Borrowed(&[][..]));
    *resp.status_mut() = code;
    if code != StatusCode::NOT_MODIFIED {
        resp.headers_mut().insert(CACHE_CONTROL, HeaderValue::from_static("no-store"));
    }
    resp
}

fn image_mime(t: MediaFileType) -> Option<&'static str> {
    match t {
        MediaFileType::Jpeg => Some("image/jpeg"),
        MediaFileType::Png => Some("image/png"),
        MediaFileType::Webp => Some("image/webp"),
        _ => None,
    }
}

/// `Range: bytes=start-end` ayrıştırıcısı. `(start, end_inclusive)` döner.
#[must_use]
pub fn parse_byte_range(header: &str, total: u64, max_chunk: u64) -> Option<(u64, u64)> {
    if total == 0 {
        return None;
    }
    let spec = header.trim().strip_prefix("bytes=")?;
    // Çoklu aralık istenirse ilkini yanıtla.
    let first = spec.split(',').next()?.trim();
    let (start_s, end_s) = first.split_once('-')?;
    if start_s.is_empty() {
        // Sondan N bayt: `bytes=-500`
        let suffix: u64 = end_s.parse().ok()?;
        if suffix == 0 {
            return None;
        }
        let start = total.saturating_sub(suffix);
        let end = (start + max_chunk - 1).min(total - 1);
        return Some((start, end));
    }
    let start: u64 = start_s.parse().ok()?;
    if start >= total {
        return None;
    }
    let end = if end_s.is_empty() {
        (start + max_chunk - 1).min(total - 1)
    } else {
        let requested: u64 = end_s.parse().ok()?;
        if requested < start {
            return None;
        }
        requested.min(start + max_chunk - 1).min(total - 1)
    };
    Some((start, end))
}

impl FullRes {
    #[must_use]
    pub fn new(pool: Arc<Pool>, libraries: Arc<Libraries>, dir: PathBuf) -> Self {
        Self { pool, libraries, dir }
    }

    fn cache_path(&self, hash: &Blake3Hash, orientation: u8) -> PathBuf {
        let hex = hash.to_hex();
        self.dir.join(&hex[..2]).join(format!("{hex}-o{orientation}.jpg"))
    }

    fn row(&self, hash: &Blake3Hash) -> AppResult<Option<Row>> {
        let Some(id) = self.pool.read(|c| loupe_db::repo::media::find_by_blake3(c, hash))? else { return Ok(None) };
        let Some(m) = self.pool.read(|c| loupe_db::repo::media::get(c, id))? else { return Ok(None) };
        let orientation: Option<i64> = self
            .pool
            .read(|c| Ok(c.query_row("SELECT orientation FROM media_files WHERE id = ?1", [id.0], |r| r.get(0))?))?;
        Ok(Some(Row {
            file_type: m.file_type,
            mime: m.mime.clone(),
            orientation: orientation.and_then(|o| u8::try_from(o).ok()),
            path: self.libraries.media_path(&m)?,
        }))
    }

    /// Tam çözünürlüğün kaynağı. `Ok(None)`: WebView tarafından doğrudan oynatılamayan tür (415).
    pub fn source(&self, hash: &Blake3Hash) -> AppResult<Option<FullSource>> {
        let row = self.row(hash)?.ok_or(AppError::NotFound { entity: "medya", id: 0 })?;
        if row.file_type == MediaFileType::Video {
            let path = row.path.ok_or_else(|| AppError::LibraryOffline(format!("{} kaynağı çevrimdışı", row.mime)))?;
            return Ok(Some(FullSource::File { path, mime: row.mime, streamable: true }));
        }
        let Some(direct) = image_mime(row.file_type) else {
            return Ok(None);
        };
        let orient = row.orientation.filter(|o| (2..=8).contains(o));
        if let Some(o) = orient {
            let cached = self.cache_path(hash, o);
            if cached.is_file() {
                return Ok(Some(FullSource::File { path: cached, mime: "image/jpeg".into(), streamable: false }));
            }
        }
        let path = row.path.ok_or_else(|| AppError::LibraryOffline(format!("{} kaynağı çevrimdışı", row.mime)))?;
        let Some(o) = orient else {
            return Ok(Some(FullSource::File { path, mime: direct.into(), streamable: false }));
        };
        let bytes = std::fs::read(&path).map_err(AppError::io(format!("{}", path.display())))?;
        let rotated = rotate_to_jpeg(&bytes, o)?;
        let out = self.cache_path(hash, o);
        write_atomic(&out, &rotated)?;
        Ok(Some(FullSource::Bytes { bytes: rotated, mime: "image/jpeg" }))
    }

    pub fn handle<B>(&self, req: &Request<B>, hash: &Blake3Hash) -> Response<Cow<'static, [u8]>> {
        let head = match *req.method() {
            Method::GET => false,
            Method::HEAD => true,
            _ => return response(StatusCode::METHOD_NOT_ALLOWED),
        };
        let etag = format!("\"{}-orig\"", hash.to_hex());
        if req.headers().get(IF_NONE_MATCH).is_some_and(|v| v.as_bytes() == etag.as_bytes()) {
            let mut resp = response(StatusCode::NOT_MODIFIED);
            if let Ok(v) = HeaderValue::from_str(&etag) {
                resp.headers_mut().insert(ETAG, v);
            }
            resp.headers_mut().insert(CACHE_CONTROL, HeaderValue::from_static(CACHE_IMMUTABLE));
            return resp;
        }

        match self.source(hash) {
            Ok(Some(FullSource::File { path, mime, streamable })) => {
                Self::serve_file(req, &path, &mime, &etag, head, streamable)
            }
            Ok(Some(FullSource::Bytes { bytes, mime })) => Self::serve_bytes(bytes, mime, &etag, head),
            Ok(None) => response(StatusCode::UNSUPPORTED_MEDIA_TYPE),
            Err(AppError::NotFound { .. }) => response(StatusCode::NOT_FOUND),
            Err(AppError::LibraryOffline(_)) => response(StatusCode::SERVICE_UNAVAILABLE),
            Err(AppError::Media(_)) => response(StatusCode::UNPROCESSABLE_ENTITY),
            Err(_) => response(StatusCode::INTERNAL_SERVER_ERROR),
        }
    }

    fn serve_bytes(bytes: Vec<u8>, mime: &'static str, etag: &str, head: bool) -> Response<Cow<'static, [u8]>> {
        let len = bytes.len();
        let mut resp = Response::new(if head { Cow::Borrowed(&[][..]) } else { Cow::Owned(bytes) });
        let h = resp.headers_mut();
        h.insert(CONTENT_TYPE, HeaderValue::from_static(mime));
        h.insert(CACHE_CONTROL, HeaderValue::from_static(CACHE_IMMUTABLE));
        h.insert(ACCESS_CONTROL_ALLOW_ORIGIN, HeaderValue::from_static("*"));
        h.insert(CONTENT_LENGTH, HeaderValue::from(len));
        if let Ok(v) = HeaderValue::from_str(etag) {
            h.insert(ETAG, v);
        }
        resp
    }

    fn serve_file<B>(
        req: &Request<B>,
        path: &Path,
        mime: &str,
        etag: &str,
        head: bool,
        streamable: bool,
    ) -> Response<Cow<'static, [u8]>> {
        let mut file = match std::fs::File::open(path) {
            Ok(f) => f,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return response(StatusCode::NOT_FOUND),
            Err(_) => return response(StatusCode::INTERNAL_SERVER_ERROR),
        };
        let Ok(meta) = file.metadata() else {
            return response(StatusCode::INTERNAL_SERVER_ERROR);
        };
        let total = meta.len();
        let range_hdr = req.headers().get(RANGE).and_then(|v| v.to_str().ok());

        if let Some(r_str) = range_hdr {
            let Some((start, end)) = parse_byte_range(r_str, total, VIDEO_CHUNK_BYTES) else {
                let mut r416 = response(StatusCode::RANGE_NOT_SATISFIABLE);
                if let Ok(v) = HeaderValue::from_str(&format!("bytes */{total}")) {
                    r416.headers_mut().insert(CONTENT_RANGE, v);
                }
                return r416;
            };
            let chunk_len = end - start + 1;
            let body = if head {
                Cow::Borrowed(&[][..])
            } else {
                if file.seek(SeekFrom::Start(start)).is_err() {
                    return response(StatusCode::INTERNAL_SERVER_ERROR);
                }
                let mut buf = Vec::with_capacity(usize::try_from(chunk_len).unwrap_or(0));
                if file.take(chunk_len).read_to_end(&mut buf).is_err() {
                    return response(StatusCode::INTERNAL_SERVER_ERROR);
                }
                Cow::Owned(buf)
            };
            let mut resp = Response::new(body);
            *resp.status_mut() = StatusCode::PARTIAL_CONTENT;
            let h = resp.headers_mut();
            if let Ok(ct) = HeaderValue::from_str(mime) {
                h.insert(CONTENT_TYPE, ct);
            }
            h.insert(ACCEPT_RANGES, HeaderValue::from_static("bytes"));
            h.insert(ACCESS_CONTROL_ALLOW_ORIGIN, HeaderValue::from_static("*"));
            h.insert(CACHE_CONTROL, HeaderValue::from_static(CACHE_IMMUTABLE));
            h.insert(CONTENT_LENGTH, HeaderValue::from(chunk_len));
            if let Ok(cr) = HeaderValue::from_str(&format!("bytes {start}-{end}/{total}")) {
                h.insert(CONTENT_RANGE, cr);
            }
            if let Ok(v) = HeaderValue::from_str(etag) {
                h.insert(ETAG, v);
            }
            return resp;
        }

        // Range başlığı olmayan büyük video isteğinde ilk dilimi okumak yerine
        // doğrudan dosyayı (veya çok büyükse 200 yerine makul boyutu) döndür.
        let read_len = if streamable { total.min(VIDEO_CHUNK_BYTES * 4) } else { total };
        let body = if head {
            Cow::Borrowed(&[][..])
        } else {
            let mut buf = Vec::with_capacity(usize::try_from(read_len).unwrap_or(0));
            if file.take(read_len).read_to_end(&mut buf).is_err() {
                return response(StatusCode::INTERNAL_SERVER_ERROR);
            }
            Cow::Owned(buf)
        };
        let mut resp = Response::new(body);
        let h = resp.headers_mut();
        if let Ok(ct) = HeaderValue::from_str(mime) {
            h.insert(CONTENT_TYPE, ct);
        }
        h.insert(ACCEPT_RANGES, HeaderValue::from_static("bytes"));
        h.insert(CACHE_CONTROL, HeaderValue::from_static(CACHE_IMMUTABLE));
        h.insert(ACCESS_CONTROL_ALLOW_ORIGIN, HeaderValue::from_static("*"));
        h.insert(CONTENT_LENGTH, HeaderValue::from(if head { total } else { read_len }));
        if let Ok(v) = HeaderValue::from_str(etag) {
            h.insert(ETAG, v);
        }
        resp
    }
}

/// Çözer, EXIF yönünü uygular ve JPEG olarak yeniden kodlar.
pub fn rotate_to_jpeg(bytes: &[u8], exif_orientation: u8) -> AppResult<Vec<u8>> {
    let bad = |e: image::ImageError| AppError::Invalid(format!("görüntü çözülemedi: {e}"));
    let mut img = image::load_from_memory(bytes).map_err(bad)?;
    let orient = Orientation::from_exif(exif_orientation).unwrap_or(Orientation::NoTransforms);
    img.apply_orientation(orient);
    let mut out = Vec::with_capacity(bytes.len());
    image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, JPEG_QUALITY)
        .encode_image(&img.to_rgb8())
        .map_err(bad)?;
    Ok(out)
}

pub(crate) fn write_atomic(path: &Path, bytes: &[u8]) -> AppResult<()> {
    let dir = path.parent().ok_or_else(|| AppError::Invalid("önbellek yolu".into()))?;
    std::fs::create_dir_all(dir).map_err(AppError::io(format!("{}", dir.display())))?;
    let tmp = dir.join(format!(".{}.{}.tmp", std::process::id(), uuid::Uuid::new_v4().simple()));
    let mut f = std::fs::File::create(&tmp).map_err(AppError::io("tam boy önbellek"))?;
    f.write_all(bytes).map_err(AppError::io("tam boy önbellek yazma"))?;
    drop(f);
    std::fs::rename(&tmp, path).map_err(AppError::io("tam boy önbellek rename"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_orig_forms_only() {
        let hex = "cd".repeat(32);
        let want = Some(Blake3Hash([0xcd; 32]));
        for uri in [
            format!("thumb://orig/{hex}"),
            format!("thumb://full/{hex}"),
            format!("thumb://localhost/orig/{hex}"),
            format!("http://thumb.localhost/orig/{hex}"),
        ] {
            assert_eq!(parse(&uri.parse().unwrap()), want, "{uri}");
        }
        for bad in [format!("thumb://sm/{hex}"), format!("thumb://orig/{hex}/x"), "thumb://orig/ab".to_owned()] {
            assert_eq!(parse(&bad.parse().unwrap()), None, "{bad}");
        }
    }

    #[test]
    fn byte_ranges_parse_and_clamp_chunks() {
        assert_eq!(parse_byte_range("bytes=0-", 20_000_000, VIDEO_CHUNK_BYTES), Some((0, VIDEO_CHUNK_BYTES - 1)));
        assert_eq!(parse_byte_range("bytes=100-499", 1000, VIDEO_CHUNK_BYTES), Some((100, 499)));
        assert_eq!(parse_byte_range("bytes=-200", 1000, VIDEO_CHUNK_BYTES), Some((800, 999)));
        assert_eq!(parse_byte_range("bytes=1000-1200", 1000, VIDEO_CHUNK_BYTES), None);
    }

    #[test]
    fn rotation_swaps_dimensions() {
        let img = image::RgbImage::from_pixel(40, 20, image::Rgb([200, 10, 10]));
        let mut jpg = Vec::new();
        image::codecs::jpeg::JpegEncoder::new_with_quality(&mut jpg, 90).encode_image(&img).unwrap();
        let out = rotate_to_jpeg(&jpg, 6).unwrap();
        let back = image::load_from_memory(&out).unwrap();
        assert_eq!((back.width(), back.height()), (20, 40));
    }
}
