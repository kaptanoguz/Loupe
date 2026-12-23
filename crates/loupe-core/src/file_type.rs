//! Uzantıdan dosya türü ve MIME. Yalnızca son kullanıcı fotoğraf ve video
//! biçimleri kabul edilir; profesyonel kamera RAW dosyaları yok sayılır.

use std::path::Path;

use crate::MediaFileType;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct FileKind {
    pub file_type: MediaFileType,
    pub raw_format: Option<&'static str>,
    pub mime: &'static str,
}

impl FileKind {
    /// pHash için tek geçişte çözülebilen biçim mi?
    #[must_use]
    pub const fn decodable_for_phash(&self) -> bool {
        matches!(self.file_type, MediaFileType::Jpeg | MediaFileType::Png)
    }

    /// Fotoğraf veya video mu? (İzleyici ve tarayıcı yalnızca bunları ele alır.)
    #[must_use]
    pub const fn is_media(&self) -> bool {
        !matches!(self.file_type, MediaFileType::Other)
    }
}

#[must_use]
pub fn classify(path: &Path) -> FileKind {
    let ext = path.extension().and_then(|e| e.to_str()).map(str::to_ascii_lowercase).unwrap_or_default();
    let simple = |file_type, mime| FileKind { file_type, raw_format: None, mime };
    match ext.as_str() {
        "jpg" | "jpeg" | "jpe" => simple(MediaFileType::Jpeg, "image/jpeg"),
        "heic" | "heif" | "hif" => simple(MediaFileType::Heic, "image/heic"),
        "avif" => simple(MediaFileType::Avif, "image/avif"),
        "png" => simple(MediaFileType::Png, "image/png"),
        "tif" | "tiff" => simple(MediaFileType::Tiff, "image/tiff"),
        "webp" => simple(MediaFileType::Webp, "image/webp"),
        "jxl" => simple(MediaFileType::Jxl, "image/jxl"),
        "mp4" | "m4v" => simple(MediaFileType::Video, "video/mp4"),
        "mov" => simple(MediaFileType::Video, "video/quicktime"),
        "mkv" => simple(MediaFileType::Video, "video/x-matroska"),
        "webm" => simple(MediaFileType::Video, "video/webm"),
        "avi" => simple(MediaFileType::Video, "video/x-msvideo"),
        "mts" | "m2ts" => simple(MediaFileType::Video, "video/mp2t"),
        "3gp" => simple(MediaFileType::Video, "video/3gpp"),
        _ => simple(MediaFileType::Other, "application/octet-stream"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn known_types_and_raw_ignored() {
        assert_eq!(classify(Path::new("a/B.JPG")).file_type, MediaFileType::Jpeg);
        assert_eq!(classify(Path::new("IMG_001.HEIC")).file_type, MediaFileType::Heic);
        assert_eq!(classify(Path::new("VID_001.MP4")).file_type, MediaFileType::Video);
        // RAW ve DNG biçimleri desteklenmez; içe aktarılmaz.
        for raw in ["DSC_0412.NEF", "IMG_001.CR2", "IMG_002.CR3", "A7.ARW", "PRO.DNG", "FUJI.RAF"] {
            let k = classify(Path::new(raw));
            assert_eq!(k.file_type, MediaFileType::Other, "{raw}");
            assert!(!k.is_media(), "{raw}");
        }
        assert_eq!(classify(Path::new("x.txt")).file_type, MediaFileType::Other);
        assert_eq!(classify(Path::new("noext")).file_type, MediaFileType::Other);
    }
}
