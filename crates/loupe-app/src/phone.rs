//! Kabloyla bağlı telefonları (Android MTP/PTP/USB depolama ve iPhone AFC)
//! otomatik algılama, bağlama ve fotoğraf klasörlerini (`DCIM`, `Pictures`) bulma.
//!
//! - **Android**: Linux masaüstlerinde (GNOME, Cinnamon, KDE, XFCE) gvfs MTP
//!   (`$XDG_RUNTIME_DIR/gvfs/mtp:host=…/<Depolama>/DCIM`) veya PTP
//!   (`gphoto2:host=…/DCIM`) üzerinden bağlanır. Henüz bağlanmamış USB
//!   telefonlar `gio mount -li` çıktısındaki `activation_root=mtp://…` veya
//!   `gphoto2://…` adresleriyle otomatik bağlanır. Ayrıca `/run/media/$USER`,
//!   `/media/$USER` ve `/Volumes` altındaki Android USB birimleri de taranır.
//! - **iPhone**: `$XDG_RUNTIME_DIR/gvfs/afc:host=<UDID>/DCIM` taranır; bağlı
//!   değilse `gio mount -li` veya `idevice_id -l` ile bulunup `gio mount afc://…`
//!   çağrılır.

use std::collections::BTreeSet;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};

/// Telefonda "Bu bilgisayara güven" veya "Dosya aktarımına izin ver" onayı için bekleme.
const MOUNT_TIMEOUT: Duration = Duration::from_secs(15);

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum PhoneKind {
    Android,
    Iphone,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PhoneFolderDto {
    /// Kullanıcıya gösterilen kısa ad (`DCIM`, `Pictures`, `SD · DCIM`).
    pub label: String,
    /// İçe aktarma kaynağı olarak kullanılacak mutlak dizin yolu.
    pub path: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PhoneDto {
    /// Kararlı cihaz anahtarı (`mtp:Google_Pixel_8`, `afc:00008110-…`).
    pub id: String,
    pub kind: PhoneKind,
    /// Okunaklı cihaz adı (`Google Pixel 8`, `Galaxy S24`, `iPhone`).
    pub name: String,
    /// Varsayılan içe aktarma klasörü (`…/DCIM`).
    pub dcim: String,
    /// Telefondaki seçilebilir medya klasörleri (`DCIM`, varsa `Pictures`, SD kart).
    pub folders: Vec<PhoneFolderDto>,
}

/// Halihazırda sisteme bağlanmış telefonları dış süreç çalıştırmadan hızlıca tarar.
/// Durum çubuğu / kenar çubuğu yoklamasında (otomatik algılama) güvenle çağrılır.
#[must_use]
pub fn scan_mounted() -> Vec<PhoneDto> {
    let mut out = Vec::new();
    if let Some(gvfs) = gvfs_dir() {
        out.extend(scan_gvfs(&gvfs));
    }
    for root in media_mount_roots() {
        for phone in scan_usb_mounts(&root) {
            if !out.iter().any(|p| p.dcim == phone.dcim) {
                out.push(phone);
            }
        }
    }
    out.sort_by(|a, b| a.kind.cmp(&b.kind).then_with(|| a.name.cmp(&b.name)).then_with(|| a.id.cmp(&b.id)));
    out
}

/// Bağlı tüm telefonları bulur; henüz bağlanmamış Android (MTP/PTP) ve iPhone (AFC)
/// cihazlarını otomatik olarak bağlamayı dener.
#[must_use]
pub fn find() -> Vec<PhoneDto> {
    // Önce bağlanmamış USB telefon var mı kontrol et; varsa bağla ki halihazırda
    // bir telefon bağlıyken ikinci takılan telefon da görünsün.
    let mut uris = BTreeSet::new();
    if let Ok(out) = Command::new("gio").args(["mount", "-li"]).stderr(Stdio::null()).output() {
        let text = String::from_utf8_lossy(&out.stdout);
        for uri in parse_gio_activation_uris(&text) {
            uris.insert(uri);
        }
    }
    for udid in connected_iphone_udids() {
        uris.insert(format!("afc://{udid}/"));
    }

    let existing = scan_mounted();
    for uri in uris {
        if !is_uri_already_mounted(&uri, &existing) {
            let _mounted = mount_uri(&uri);
        }
    }
    scan_mounted()
}

fn is_uri_already_mounted(uri: &str, mounted: &[PhoneDto]) -> bool {
    if let Some(udid) = uri.strip_prefix("afc://").map(|s| s.trim_end_matches('/')) {
        return mounted.iter().any(|p| p.id == format!("afc:{udid}"));
    }
    if let Some(host) = uri.strip_prefix("mtp://").or_else(|| uri.strip_prefix("gphoto2://")) {
        let clean = percent_decode(host.trim_matches('/'));
        return !clean.is_empty() && mounted.iter().any(|p| p.id.contains(&clean));
    }
    false
}

fn gvfs_dir() -> Option<PathBuf> {
    if let Some(dir) = std::env::var_os("XDG_RUNTIME_DIR") {
        let p = PathBuf::from(dir).join("gvfs");
        if p.is_dir() {
            return Some(p);
        }
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        let meta = std::fs::metadata("/proc/self")
            .or_else(|_| std::env::var_os("HOME").map_or_else(|| std::fs::metadata("."), std::fs::metadata));
        if let Ok(m) = meta {
            let fallback = PathBuf::from(format!("/run/user/{}/gvfs", m.uid()));
            if fallback.is_dir() {
                return Some(fallback);
            }
        }
    }
    None
}

fn media_mount_roots() -> Vec<PathBuf> {
    let mut roots = Vec::new();
    if let Some(user) = std::env::var_os("USER").or_else(|| std::env::var_os("USERNAME")) {
        let u = user.to_string_lossy();
        roots.push(PathBuf::from(format!("/run/media/{u}")));
        roots.push(PathBuf::from(format!("/media/{u}")));
    }
    roots.push(PathBuf::from("/Volumes"));
    roots.into_iter().filter(|p| p.is_dir()).collect()
}

/// GVFS bağlama dizinindeki iPhone (`afc:host=…`) ve Android (`mtp:host=…`, `gphoto2:host=…`)
/// telefonlarını tarar.
#[must_use]
pub fn scan_gvfs(gvfs: &Path) -> Vec<PhoneDto> {
    let Ok(entries) = std::fs::read_dir(gvfs) else { return Vec::new() };
    let mut out = Vec::new();
    for entry in entries.flatten() {
        let Ok(name) = entry.file_name().into_string() else { continue };
        let path = entry.path();
        if let Some(udid) = name.strip_prefix("afc:host=") {
            // `,port=3` gibi ekler uygulama belgeleri deposudur; fotoğraf deposu yalın UDID'dir.
            if udid.is_empty() || udid.contains(',') {
                continue;
            }
            let dcim = path.join("DCIM");
            if dcim.is_dir() {
                let dcim_str = dcim.display().to_string();
                out.push(PhoneDto {
                    id: format!("afc:{udid}"),
                    kind: PhoneKind::Iphone,
                    name: iphone_name(udid),
                    dcim: dcim_str.clone(),
                    folders: vec![PhoneFolderDto { label: "DCIM".into(), path: dcim_str }],
                });
            }
        } else if let Some(raw_host) = name.strip_prefix("mtp:host=").or_else(|| name.strip_prefix("gphoto2:host=")) {
            if raw_host.is_empty() {
                continue;
            }
            let folders = collect_android_folders(&path);
            if let Some(first) = folders.first() {
                let decoded = percent_decode(raw_host);
                out.push(PhoneDto {
                    id: format!("mtp:{decoded}"),
                    kind: PhoneKind::Android,
                    name: prettify_android_host(&decoded),
                    dcim: first.path.clone(),
                    folders,
                });
            }
        }
    }
    out.sort_by(|a, b| a.id.cmp(&b.id));
    out
}

/// `/run/media/$USER` gibi dizinlerde bağlı Android telefon depolamalarını bulur.
/// Sıradan USB belleklerden/NAS paylaşımlarından ayırmak için `DCIM` yanında
/// `Android` klasörü veya `DCIM/Camera` alt klasörü aranır.
#[must_use]
pub fn scan_usb_mounts(media_root: &Path) -> Vec<PhoneDto> {
    let Ok(entries) = std::fs::read_dir(media_root) else { return Vec::new() };
    let mut out = Vec::new();
    for entry in entries.flatten() {
        let Ok(label) = entry.file_name().into_string() else { continue };
        if label.starts_with('.') {
            continue;
        }
        let mount = entry.path();
        let dcim = mount.join("DCIM");
        if !dcim.is_dir() {
            continue;
        }
        let looks_like_android = mount.join("Android").is_dir() || dcim.join("Camera").is_dir();
        let looks_like_iphone = dcim.join("100APPLE").is_dir() || dcim.join("100CLOUD").is_dir();
        if !looks_like_android && !looks_like_iphone {
            continue;
        }
        let kind = if looks_like_iphone { PhoneKind::Iphone } else { PhoneKind::Android };
        let mut folders = vec![PhoneFolderDto { label: "DCIM".into(), path: dcim.display().to_string() }];
        let pictures = mount.join("Pictures");
        if kind == PhoneKind::Android && pictures.is_dir() {
            folders.push(PhoneFolderDto { label: "Pictures".into(), path: pictures.display().to_string() });
        }
        out.push(PhoneDto {
            id: format!("usb:{label}"),
            kind,
            name: prettify_android_host(&label),
            dcim: dcim.display().to_string(),
            folders,
        });
    }
    out.sort_by(|a, b| a.id.cmp(&b.id));
    out
}

/// Android MTP kökünde doğrudan `DCIM` olabileceği gibi çoğunlukla bir alt seviyede
/// depolama birimleri (`Internal shared storage`, `Dahili paylaşılan depolama`, SD kart)
/// altında `DCIM` ve `Pictures` bulunur.
fn collect_android_folders(mount: &Path) -> Vec<PhoneFolderDto> {
    let mut folders = Vec::new();
    let direct_dcim = mount.join("DCIM");
    if direct_dcim.is_dir() {
        folders.push(PhoneFolderDto { label: "DCIM".into(), path: direct_dcim.display().to_string() });
        let direct_pics = mount.join("Pictures");
        if direct_pics.is_dir() {
            folders.push(PhoneFolderDto { label: "Pictures".into(), path: direct_pics.display().to_string() });
        }
        return folders;
    }

    let Ok(storages) = std::fs::read_dir(mount) else { return folders };
    let mut storage_dirs: Vec<(String, PathBuf)> = storages
        .flatten()
        .filter_map(|e| {
            let name = e.file_name().into_string().ok()?;
            if name.starts_with('.') {
                return None;
            }
            let p = e.path();
            p.is_dir().then_some((name, p))
        })
        .collect();
    // Dahili depolama her zaman önce gelsin.
    storage_dirs.sort_by(|(a, _), (b, _)| is_internal_storage(b).cmp(&is_internal_storage(a)).then_with(|| a.cmp(b)));

    let multi = storage_dirs.len() > 1;
    for (storage_name, storage_path) in storage_dirs {
        let prefix =
            if multi && !is_internal_storage(&storage_name) { format!("{storage_name} · ") } else { String::new() };
        let dcim = storage_path.join("DCIM");
        if dcim.is_dir() {
            folders.push(PhoneFolderDto { label: format!("{prefix}DCIM"), path: dcim.display().to_string() });
        }
        let pictures = storage_path.join("Pictures");
        if pictures.is_dir() {
            folders.push(PhoneFolderDto { label: format!("{prefix}Pictures"), path: pictures.display().to_string() });
        }
    }
    folders
}

fn is_internal_storage(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    lower.contains("internal") || lower.contains("dahili") || lower == "phone" || lower == "telefon"
}

/// `gio mount -li` çıktısından bağlanabilir MTP, PTP ve AFC köklerini ayıklar.
#[must_use]
pub fn parse_gio_activation_uris(output: &str) -> Vec<String> {
    let mut out = Vec::new();
    for line in output.lines() {
        let trimmed = line.trim();
        let Some(uri) = trimmed.strip_prefix("activation_root=") else { continue };
        let uri = uri.trim();
        if (uri.starts_with("mtp://") || uri.starts_with("gphoto2://") || uri.starts_with("afc://"))
            && !uri.contains(",port=")
            && !out.iter().any(|u| u == uri)
        {
            out.push(uri.to_owned());
        }
    }
    out
}

/// Yüzde kodlu GVFS adlarını (`%20`, `%5B` vb.) UTF-8'e çözer.
#[must_use]
pub fn percent_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%'
            && i + 2 < bytes.len()
            && let (Some(hi), Some(lo)) = (hex_val(bytes[i + 1]), hex_val(bytes[i + 2]))
        {
            out.push((hi << 4) | lo);
            i += 3;
            continue;
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

const fn hex_val(b: u8) -> Option<u8> {
    match b {
        b'0'..=b'9' => Some(b - b'0'),
        b'a'..=b'f' => Some(b - b'a' + 10),
        b'A'..=b'F' => Some(b - b'A' + 10),
        _ => None,
    }
}

/// `Samsung_Electronics_Co.___Ltd._Galaxy_S24_R5CX123456A` → `Samsung Galaxy S24`
/// `Google_Pixel_8_39121FDJH0005F` → `Google Pixel 8`
#[must_use]
pub fn prettify_android_host(raw: &str) -> String {
    if raw.starts_with("[usb:") {
        return "Android Telefon".into();
    }
    let cleaned = raw
        .replace("Electronics_Co.___Ltd.", "")
        .replace("Electronics_Co.,_Ltd.", "")
        .replace("Communications_Co.,_Ltd.", "")
        .replace('_', " ");
    let mut tokens: Vec<&str> = cleaned.split_whitespace().collect();
    // Sondaki uzun seri numarasını (ör. R5CX123456A, 39121FDJH0005F) gizle.
    if tokens.len() > 1
        && let Some(last) = tokens.last()
        && last.len() >= 8
        && last.chars().all(|c| c.is_ascii_alphanumeric())
        && last.chars().any(|c| c.is_ascii_digit())
    {
        tokens.pop();
    }
    let joined = tokens.join(" ");
    let trimmed = joined.trim_matches(|c: char| c == '-' || c == '.' || c.is_whitespace());
    if trimmed.is_empty() { "Android Telefon".into() } else { trimmed.to_owned() }
}

fn iphone_name(udid: &str) -> String {
    if let Ok(out) = Command::new("ideviceinfo").args(["-u", udid, "-k", "DeviceName"]).stderr(Stdio::null()).output()
        && out.status.success()
    {
        let name = String::from_utf8_lossy(&out.stdout).trim().to_owned();
        if !name.is_empty() {
            return name;
        }
    }
    "iPhone".into()
}

fn connected_iphone_udids() -> Vec<String> {
    let Ok(out) = Command::new("idevice_id").arg("-l").stderr(Stdio::null()).output() else { return Vec::new() };
    String::from_utf8_lossy(&out.stdout)
        .lines()
        .map(str::trim)
        .filter(|l| !l.is_empty() && l.chars().all(|c| c.is_ascii_alphanumeric() || c == '-'))
        .map(str::to_owned)
        .collect()
}

fn mount_uri(uri: &str) -> bool {
    let Ok(mut child) = Command::new("gio")
        .args(["mount", uri])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
    else {
        return false;
    };
    let start = Instant::now();
    loop {
        match child.try_wait() {
            Ok(Some(status)) => return status.success(),
            Ok(None) if start.elapsed() < MOUNT_TIMEOUT => std::thread::sleep(Duration::from_millis(200)),
            _ => {
                let _ignored = child.kill();
                let _ignored = child.wait();
                return false;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_iphone_and_android_mtp_and_ignores_non_photo_stores() {
        let dir = tempfile::tempdir().unwrap();
        // iPhone: fotoğraf deposu + belge deposu + kilitli telefon
        std::fs::create_dir_all(dir.path().join("afc:host=00008110-ABC/DCIM/100APPLE")).unwrap();
        std::fs::create_dir_all(dir.path().join("afc:host=00008110-ABC,port=3/Documents")).unwrap();
        std::fs::create_dir_all(dir.path().join("afc:host=LOCKED")).unwrap();

        // Android MTP: Türkçe dahili depolama + Pictures + SD kart
        std::fs::create_dir_all(
            dir.path().join("mtp:host=Google_Pixel_8_39121FDJH0005F/Dahili paylaşılan depolama/DCIM/Camera"),
        )
        .unwrap();
        std::fs::create_dir_all(
            dir.path().join("mtp:host=Google_Pixel_8_39121FDJH0005F/Dahili paylaşılan depolama/Pictures/Screenshots"),
        )
        .unwrap();
        std::fs::create_dir_all(dir.path().join("mtp:host=Google_Pixel_8_39121FDJH0005F/34A1-9B02/DCIM")).unwrap();

        // Sıradan SMB paylaşımı yok sayılmalı
        std::fs::create_dir_all(dir.path().join("smb-share:server=nas/DCIM")).unwrap();

        let found = scan_gvfs(dir.path());
        assert_eq!(found.len(), 2);

        let iphone = found.iter().find(|p| p.kind == PhoneKind::Iphone).unwrap();
        assert_eq!(iphone.id, "afc:00008110-ABC");
        assert!(iphone.dcim.ends_with("afc:host=00008110-ABC/DCIM"));

        let android = found.iter().find(|p| p.kind == PhoneKind::Android).unwrap();
        assert_eq!(android.name, "Google Pixel 8");
        assert!(android.dcim.ends_with("Dahili paylaşılan depolama/DCIM"));
        assert_eq!(android.folders.len(), 3);
        assert_eq!(android.folders[0].label, "DCIM");
        assert_eq!(android.folders[1].label, "Pictures");
        assert_eq!(android.folders[2].label, "34A1-9B02 · DCIM");
    }

    #[test]
    fn prettifies_samsung_and_usb_host_names() {
        assert_eq!(
            prettify_android_host("Samsung_Electronics_Co.___Ltd._Galaxy_S24_R5CX123456A"),
            "Samsung Galaxy S24"
        );
        assert_eq!(prettify_android_host(&percent_decode("[usb%3A001%2C012]")), "Android Telefon");
    }

    #[test]
    fn parses_gio_mount_activation_roots() {
        let sample = "\
Drive(0): Samsung Android
  Type: GProxyDrive (GProxyVolumeMonitorMTP)
  Volume(0): Samsung Galaxy S24
    Type: GProxyVolume (GProxyVolumeMonitorMTP)
    activation_root=mtp://Samsung_Galaxy_S24_R5CX123456A/
  Volume(1): Belgeler
    activation_root=afc://00008110-ABC,port=3/
  Volume(2): iPhone
    activation_root=afc://00008110-ABC/
";
        assert_eq!(
            parse_gio_activation_uris(sample),
            vec!["mtp://Samsung_Galaxy_S24_R5CX123456A/", "afc://00008110-ABC/"]
        );
    }

    #[test]
    fn scans_usb_mounted_android_storage_and_skips_plain_usb_sticks() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(dir.path().join("PIXEL_9/DCIM/Camera")).unwrap();
        std::fs::create_dir_all(dir.path().join("PIXEL_9/Android")).unwrap();
        std::fs::create_dir_all(dir.path().join("PIXEL_9/Pictures")).unwrap();
        // Sıradan SD kart (Android klasörü ve Camera klasörü yok): telefon sayılmaz.
        std::fs::create_dir_all(dir.path().join("EOS_DIGITAL/DCIM/100CANON")).unwrap();

        let found = scan_usb_mounts(dir.path());
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].kind, PhoneKind::Android);
        assert_eq!(found[0].name, "PIXEL 9");
        assert_eq!(found[0].folders.len(), 2);
    }
}
