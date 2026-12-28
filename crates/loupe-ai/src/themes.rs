//! Yapay zekâ tabanlı anlamsal tema, özel gün gruplama ve temizlik önerileri.
//!
//! Çok dilli CLIP (`ClipTextEncoder` + `vec_media_clip`) gömme vektörlerini ve
//! fotoğraf açıklaması / dosya yolu / çözünürlük ipuçlarını birleştirerek:
//! 1. Fotoğrafları ve etkinlikleri anlamlı yaşam temalarına (aile, doğum günü,
//!    okul, yıldönümü, düğün, mutlu gün, tatil, kamp, gezi, doğa, plaj, yemek,
//!    kış, gün batımı, evcil hayvanlar, konser, spor) ayırır ve önceliklendirir.
//! 2. Ekran görüntüleri, kalitesiz/bulanık kareler ile belge/malzeme/boş oda
//!    kayıtlarını "Silmek İsteyebilirsin" (`cleanup`) listesinde toplar; bu
//!    fotoğrafları tema listelerinde ve kapaklarda öne çıkarmaz.

use std::collections::{HashMap, HashSet};

use loupe_db::turkish_lowercase;
use rusqlite::Connection;
use serde::{Deserialize, Serialize};

use crate::AiError;
use crate::embedding::from_blob;
use crate::engine::ClipTextEncoder;

/// Desteklenen anlamsal fotoğraf/etkinlik teması.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ThemeDef {
    pub key: &'static str,
    pub title_tr: &'static str,
    /// Listelerde gösterim önceliği (yüksek değer önce gelir: aile, doğum günü, okul vb.).
    pub priority: u8,
    pub prompts: &'static [&'static str],
    pub keywords: &'static [&'static str],
}

/// Yerleşik özel gün ve yaşam temaları (öncelik sıralı: aile, doğum günü, okul, yıldönümü...).
pub const THEMES: &[ThemeDef] = &[
    ThemeDef {
        key: "family",
        title_tr: "Aile ve Buluşma",
        priority: 100,
        prompts: &[
            "family portrait parents children gathered at home",
            "multigenerational family reunion cozy living room smiling",
            "aile fotoğrafı anne baba çocuklar ev buluşması",
        ],
        keywords: &["aile", "family", "bayram", "buluşma", "bulusma", "reunion", "anne", "baba", "çocuk", "cocuk"],
    },
    ThemeDef {
        key: "birthday",
        title_tr: "Doğum Günü",
        priority: 95,
        prompts: &[
            "birthday cake with lit candles",
            "birthday party celebration with balloons and gifts",
            "doğum günü pastası mum üfleme ve kutlama",
        ],
        keywords: &["doğum günü", "dogum gunu", "dogumgunu", "birthday", "bday", "pasta", "iyi ki doğdun"],
    },
    ThemeDef {
        key: "school",
        title_tr: "Okul ve Mezuniyet",
        priority: 92,
        prompts: &[
            "school classroom students graduation ceremony cap and gown",
            "university campus friends classmates school yard diploma",
            "okul sınıf öğrenciler mezuniyet töreni karne üniversite",
        ],
        keywords: &[
            "okul",
            "school",
            "mezuniyet",
            "graduation",
            "sınıf",
            "sinif",
            "karne",
            "üniversite",
            "universite",
            "ders",
            "öğrenci",
            "ogrenci",
            "kreş",
            "anaokulu",
        ],
    },
    ThemeDef {
        key: "anniversary",
        title_tr: "Yıldönümü",
        priority: 90,
        prompts: &[
            "romantic anniversary candlelit dinner couple toast",
            "romantic bouquet of roses rings love celebration",
            "yıldönümü romantik yemek çiçek ve kutlama",
        ],
        keywords: &["yıldönümü", "yildonumu", "yıl dönümü", "yil donumu", "anniversary", "sevgililer"],
    },
    ThemeDef {
        key: "wedding",
        title_tr: "Düğün ve Kutlama",
        priority: 88,
        prompts: &[
            "wedding ceremony bride and groom celebration",
            "engagement party wedding dress flowers banquet",
            "düğün gelin damat nikah nişan töreni",
        ],
        keywords: &["düğün", "dugun", "nikah", "nişan", "nisan", "kına", "wedding", "bride", "groom"],
    },
    ThemeDef {
        key: "happy_day",
        title_tr: "Mutlu Gün",
        priority: 85,
        prompts: &[
            "happy smiling friends and family laughing together",
            "joyful group celebration hugging smiling outdoors",
            "mutlu gün gülümseyen mutlu insanlar kutlama",
        ],
        keywords: &["mutlu gün", "mutlu gun", "mutluluk", "happy day", "kutlama", "celebration", "parti", "party"],
    },
    ThemeDef {
        key: "vacation",
        title_tr: "Tatil",
        priority: 80,
        prompts: &[
            "summer vacation hotel resort swimming pool",
            "relaxing holiday getaway suitcase lounge chair",
            "yaz tatili otel havuz ve tatil keyfi",
        ],
        keywords: &["tatil", "vacation", "holiday", "resort", "yazlık", "yazlik"],
    },
    ThemeDef {
        key: "camping",
        title_tr: "Kamp",
        priority: 78,
        prompts: &[
            "camping tent pitched outdoors in nature",
            "campfire campsite sleeping bag outdoor adventure",
            "çadır kampı kamp ateşi ve karavan",
        ],
        keywords: &["kamp", "camping", "çadır", "cadir", "camp", "karavan", "kamp ateşi"],
    },
    ThemeDef {
        key: "trip",
        title_tr: "Gezi",
        priority: 75,
        prompts: &[
            "travel sightseeing historic landmarks city exploration",
            "road trip travel photography scenic viewpoint",
            "gezi seyahat turistik yerler keşif",
        ],
        keywords: &["gezi", "seyahat", "trip", "travel", "tur", "yolculuk", "road trip"],
    },
    ThemeDef {
        key: "beach",
        title_tr: "Deniz ve Plaj",
        priority: 70,
        prompts: &[
            "blue sea ocean waves sandy beach coastline",
            "turquoise water shoreline seaside summer",
            "deniz sahil plaj kumsal mavi su",
        ],
        keywords: &["deniz", "plaj", "sahil", "kumsal", "beach", "sea", "ocean", "koy"],
    },
    ThemeDef {
        key: "nature",
        title_tr: "Doğa ve Yürüyüş",
        priority: 68,
        prompts: &[
            "green forest trees hiking trail mountain valley",
            "lush nature waterfall woods park landscape",
            "orman ağaç yeşil doğa yürüyüşü dağ manzarası",
        ],
        keywords: &["doğa", "doga", "orman", "yürüyüş", "yuruyus", "hiking", "trekking", "dağ", "yayla", "şelale"],
    },
    ThemeDef {
        key: "sunset",
        title_tr: "Gün Batımı",
        priority: 60,
        prompts: &[
            "orange golden hour sunset sky horizon glow",
            "warm sunrise dusk silhouette clouds evening sky",
            "gün batımı turuncu gökyüzü akşam kızıllığı",
        ],
        keywords: &["gün batımı", "gun batimi", "günbatımı", "sunset", "sunrise", "gün doğumu"],
    },
    ThemeDef {
        key: "dining",
        title_tr: "Yemek ve Sofra",
        priority: 55,
        prompts: &[
            "delicious food restaurant dinner table feast",
            "coffee cup dessert breakfast plate cafe table",
            "yemek masası restoran sofra kahvaltı ve kahve",
        ],
        keywords: &["yemek", "sofra", "restoran", "kahvaltı", "kahvalti", "akşam yemeği", "dinner", "food", "brunch"],
    },
    ThemeDef {
        key: "pets",
        title_tr: "Evcil Hayvanlar",
        priority: 52,
        prompts: &[
            "cute dog puppy cat kitten pet portrait",
            "playful pet animal companion indoors or grass",
            "sevimli kedi köpek evcil hayvan portresi",
        ],
        keywords: &["kedi", "köpek", "kopek", "evcil", "pet", "cat", "dog", "puppy", "kitten"],
    },
    ThemeDef {
        key: "concert",
        title_tr: "Konser ve Etkinlik",
        priority: 50,
        prompts: &[
            "live music concert stage lights dark crowd",
            "night festival performance spotlight audience",
            "konser sahne ışıkları gece festivali canlı müzik",
        ],
        keywords: &["konser", "concert", "festival", "sahne", "tiyatro", "show", "gösteri"],
    },
    ThemeDef {
        key: "sports",
        title_tr: "Spor ve Aktivite",
        priority: 48,
        prompts: &[
            "outdoor sports running cycling football match",
            "athletic workout basketball tennis swimming fitness",
            "spor koşu bisiklet futbol basketbol antrenman",
        ],
        keywords: &["spor", "sport", "koşu", "kosu", "bisiklet", "futbol", "maç", "mac", "maraton", "fitness"],
    },
    ThemeDef {
        key: "winter",
        title_tr: "Kış ve Kar",
        priority: 45,
        prompts: &[
            "white snowy winter landscape skiing snow",
            "snowfall winter coat frozen mountain village",
            "kar kış manzarası karlı sokak beyaz kayak",
        ],
        keywords: &["kış", "kis", "kar", "snow", "winter", "kayak", "ski", "uludağ", "erciyes"],
    },
];

/// "Silmek İsteyebilirsin" temizlik kategorisi tanımı.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct CleanupDef {
    pub key: &'static str,
    pub title_tr: &'static str,
    pub prompts: &'static [&'static str],
    pub keywords: &'static [&'static str],
}

/// Ekran görüntüsü, belge/malzeme/boş oda kayıtları ve kalitesiz kareler.
pub const CLEANUP_CATEGORIES: &[CleanupDef] = &[
    CleanupDef {
        key: "screenshots",
        title_tr: "Ekran Görüntüleri",
        prompts: &[
            "mobile phone screenshot app user interface chat messages screen",
            "computer desktop screenshot browser window text software menu",
            "telefon ekran görüntüsü uygulama arayüzü mesajlaşma ekranı",
        ],
        keywords: &[
            "screenshot",
            "screen shot",
            "ekran görüntüsü",
            "ekran goruntusu",
            "ekrangoruntusu",
            "snip",
            "screenrecord",
            "screenshots",
        ],
    },
    CleanupDef {
        key: "utility_clutter",
        title_tr: "Belge, Malzeme ve Kayıtlar",
        prompts: &[
            "empty apartment room bare walls floor real estate rental inspection photo",
            "industrial ship engine room machinery metal spare parts tools cargo inventory",
            "paper receipt invoice document serial number barcode label utility meter",
            "boş ev odası duvar hasar kiracı kaydı gemi malzeme yedek parça fiş fatura belge",
        ],
        keywords: &[
            "fiş",
            "fis",
            "fatura",
            "belge",
            "evrak",
            "dekont",
            "kimlik",
            "sözleşme",
            "sozlesme",
            "kiracı",
            "kiraci",
            "emlak",
            "boş oda",
            "bos oda",
            "hasar",
            "tadilat",
            "sayaç",
            "sayac",
            "malzeme",
            "yedek parça",
            "yedek parca",
            "parça",
            "parca",
            "envanter",
            "ekipman",
            "barkod",
            "seri no",
            "receipt",
            "invoice",
            "document",
            "scan",
            "meter",
            "damage",
            "inventory",
            "spare",
            "equipment",
            "parts",
            "rental",
            "cargo",
        ],
    },
    CleanupDef {
        key: "low_quality",
        title_tr: "Kalitesiz ve Bulanık",
        prompts: &[
            "blurry out of focus motion blur low quality accidental snapshot",
            "accidental pocket photo pitch black grainy noisy bad blurry shot",
            "bulanık net olmayan karanlık kalitesiz kazara çekilmiş fotoğraf",
        ],
        keywords: &["blurry", "bulanık", "bulanik", "test_shot", "junk", "trash_shot"],
    },
];

/// Anahtar adından tema tanımını bulur.
#[must_use]
pub fn find_theme(key: &str) -> Option<&'static ThemeDef> {
    THEMES.iter().find(|t| t.key == key)
}

/// Tema anahtarının gösterim önceliği (yoksa 0).
#[must_use]
pub fn theme_priority(key: Option<&str>) -> u8 {
    key.and_then(find_theme).map_or(0, |t| t.priority)
}

/// Keşfet ekranı için yapay zekâ tema koleksiyonu.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ThemeGroup {
    pub key: String,
    pub title_tr: String,
    pub priority: u8,
    pub count: usize,
    pub cover_hash: String,
    pub media_ids: Vec<i64>,
}

/// "Silmek İsteyebilirsin" ekranında tek fotoğraf adayı.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CleanupItem {
    pub id: i64,
    pub hash: String,
    pub file_name: String,
    pub size_bytes: u64,
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub taken_at_utc: i64,
    pub reason: String,
}

/// "Silmek İsteyebilirsin" ekranında kategori grubu.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CleanupGroup {
    pub key: String,
    pub title_tr: String,
    pub count: usize,
    pub total_bytes: u64,
    pub items: Vec<CleanupItem>,
}

/// Önbelleğe alınmış CLIP tema ve temizlik prototipleri.
#[derive(Debug, Clone)]
pub struct ThemeClassifier {
    prototypes: Vec<(&'static ThemeDef, Vec<f32>)>,
    cleanup_prototypes: Vec<(&'static CleanupDef, Vec<f32>)>,
}

fn normalize(v: &[f32]) -> Option<Vec<f32>> {
    let norm = v.iter().map(|x| x * x).sum::<f32>().sqrt();
    if !norm.is_finite() || norm <= f32::EPSILON {
        return None;
    }
    Some(v.iter().map(|x| x / norm).collect())
}

fn dot(a: &[f32], b: &[f32]) -> f32 {
    if a.len() != b.len() {
        return -1.0;
    }
    a.iter().zip(b).map(|(x, y)| x * y).sum()
}

fn average_prompts(encoder: &dyn ClipTextEncoder, prompts: &[&str]) -> Result<Option<Vec<f32>>, AiError> {
    let mut sum: Vec<f32> = Vec::new();
    for prompt in prompts {
        let emb = encoder.encode_text(prompt)?;
        let slice = emb.as_slice();
        if sum.is_empty() {
            sum = vec![0.0; slice.len()];
        }
        if sum.len() == slice.len() {
            for (s, x) in sum.iter_mut().zip(slice) {
                *s += x;
            }
        }
    }
    Ok(normalize(&sum))
}

#[derive(Debug, Serialize, Deserialize)]
struct ThemeClassifierCache {
    model: String,
    themes: Vec<(String, Vec<f32>)>,
    cleanup: Vec<(String, Vec<f32>)>,
}

impl ThemeClassifier {
    /// Tüm tema ve temizlik istemlerini bir kez kodlayıp ortalama birim prototipleri üretir.
    pub fn build(encoder: &dyn ClipTextEncoder) -> Result<Self, AiError> {
        let mut prototypes = Vec::with_capacity(THEMES.len());
        for def in THEMES {
            if let Some(norm) = average_prompts(encoder, def.prompts)? {
                prototypes.push((def, norm));
            }
        }
        let mut cleanup_prototypes = Vec::with_capacity(CLEANUP_CATEGORIES.len());
        for def in CLEANUP_CATEGORIES {
            if let Some(norm) = average_prompts(encoder, def.prompts)? {
                cleanup_prototypes.push((def, norm));
            }
        }
        Ok(Self { prototypes, cleanup_prototypes })
    }

    /// Prototip vektörlerini SQLite `settings` tablosunda saklanabilecek JSON değerine çevirir.
    #[must_use]
    pub fn to_cache_value(&self, model_sig: &str) -> serde_json::Value {
        let payload = ThemeClassifierCache {
            model: model_sig.to_owned(),
            themes: self.prototypes.iter().map(|(d, v)| (d.key.to_owned(), v.clone())).collect(),
            cleanup: self.cleanup_prototypes.iter().map(|(d, v)| (d.key.to_owned(), v.clone())).collect(),
        };
        serde_json::to_value(payload).unwrap_or(serde_json::Value::Null)
    }

    /// Önceden saklanmış prototip vektörlerinden sınıflandırıcıyı milisaniyede geri yükler.
    #[must_use]
    pub fn from_cache_value(val: &serde_json::Value, model_sig: &str) -> Option<Self> {
        let parsed: ThemeClassifierCache = serde_json::from_value(val.clone()).ok()?;
        if parsed.model != model_sig
            || parsed.themes.len() != THEMES.len()
            || parsed.cleanup.len() != CLEANUP_CATEGORIES.len()
        {
            return None;
        }
        let mut prototypes = Vec::with_capacity(THEMES.len());
        for (k, v) in parsed.themes {
            let def = find_theme(&k)?;
            if v.is_empty() || v.iter().any(|x| !x.is_finite()) {
                return None;
            }
            prototypes.push((def, v));
        }
        let mut cleanup_prototypes = Vec::with_capacity(CLEANUP_CATEGORIES.len());
        for (k, v) in parsed.cleanup {
            let def = CLEANUP_CATEGORIES.iter().find(|c| c.key == k)?;
            if v.is_empty() || v.iter().any(|x| !x.is_finite()) {
                return None;
            }
            cleanup_prototypes.push((def, v));
        }
        Some(Self { prototypes, cleanup_prototypes })
    }

    /// Normalize görüntü vektörünü tüm temalara karşı puanlar (azalan sırada).
    #[must_use]
    pub fn score_embedding(&self, emb: &[f32]) -> Vec<(&'static ThemeDef, f32)> {
        let Some(v) = normalize(emb) else { return Vec::new() };
        let mut out: Vec<(&'static ThemeDef, f32)> =
            self.prototypes.iter().map(|(def, proto)| (*def, dot(&v, proto))).collect();
        out.sort_by(|a, b| b.1.total_cmp(&a.1).then(a.0.key.cmp(b.0.key)));
        out
    }

    /// Tek bir görüntü vektörü için en güçlü temayı seçer (belirsizse `None`).
    #[must_use]
    pub fn classify_embedding(&self, emb: &[f32]) -> Option<(&'static ThemeDef, f32)> {
        let scores = self.score_embedding(emb);
        pick_confident(&scores, 0.21, 0.032, 0.014)
    }

    /// Görüntü vektörü yaşam temalarından belirgin biçimde daha çok bir temizlik
    /// kategorisine (ekran görüntüsü, belge/malzeme/boş oda, bulanık) benziyorsa onu döndürür.
    #[must_use]
    pub fn classify_cleanup_embedding(&self, emb: &[f32]) -> Option<(&'static CleanupDef, f32)> {
        let v = normalize(emb)?;
        let theme_scores: Vec<f32> = self.prototypes.iter().map(|(_, p)| dot(&v, p)).collect();
        let best_theme = theme_scores.iter().copied().fold(-1.0_f32, f32::max);
        #[allow(clippy::cast_precision_loss)]
        let mean_theme =
            if theme_scores.is_empty() { 0.0 } else { theme_scores.iter().sum::<f32>() / theme_scores.len() as f32 };

        let mut clean_scores: Vec<(&'static CleanupDef, f32)> =
            self.cleanup_prototypes.iter().map(|(def, p)| (*def, dot(&v, p))).collect();
        clean_scores.sort_by(|a, b| b.1.total_cmp(&a.1).then(a.0.key.cmp(b.0.key)));

        let &(best_def, best_s) = clean_scores.first()?;
        let second_s = clean_scores.get(1).map_or(-1.0_f32, |(_, s)| *s);
        // Temizlik kategorisi hem yaşam temalarının en iyisini hem de ortalamayı belirgin geçmeli.
        if best_s >= 0.23 && best_s >= best_theme + 0.025 && best_s - mean_theme >= 0.045 && best_s - second_s >= 0.012
        {
            Some((best_def, best_s))
        } else {
            None
        }
    }

    /// Tek bir görüntü için Keşfet'te görünecek güçlü temaları döndürür (en çok 2).
    #[must_use]
    pub fn match_embedding_multi(&self, emb: &[f32]) -> Vec<(&'static ThemeDef, f32)> {
        let scores = self.score_embedding(emb);
        if scores.is_empty() {
            return Vec::new();
        }
        #[allow(clippy::cast_precision_loss)]
        let mean = scores.iter().map(|(_, s)| *s).sum::<f32>() / scores.len() as f32;
        let Some(&(first_def, first_s)) = scores.first() else { return Vec::new() };
        let second_s = scores.get(1).map_or(-1.0_f32, |(_, s)| *s);
        let third_s = scores.get(2).map_or(-1.0_f32, |(_, s)| *s);

        let mut matched = Vec::new();
        if first_s >= 0.21 && first_s - mean >= 0.032 && first_s - second_s >= 0.012 {
            matched.push((first_def, first_s));
            if let Some(&(sec_def, sec_val)) = scores.get(1)
                && sec_val >= 0.23
                && sec_val - mean >= 0.045
                && sec_val - third_s >= 0.015
            {
                matched.push((sec_def, sec_val));
            }
        } else if first_s >= 0.23
            && first_s - mean >= 0.048
            && second_s >= 0.23
            && second_s - mean >= 0.045
            && second_s - third_s >= 0.02
        {
            matched.push((first_def, first_s));
            if let Some(&(sec_def, sec_val)) = scores.get(1) {
                matched.push((sec_def, sec_val));
            }
        }
        matched
    }
}

fn pick_confident(
    scores: &[(&'static ThemeDef, f32)],
    min_sim: f32,
    min_lift: f32,
    min_margin: f32,
) -> Option<(&'static ThemeDef, f32)> {
    let &(best_def, best_s) = scores.first()?;
    let second_s = scores.get(1).map_or(-1.0_f32, |(_, s)| *s);
    #[allow(clippy::cast_precision_loss)]
    let mean = scores.iter().map(|(_, s)| *s).sum::<f32>() / scores.len().max(1) as f32;
    if best_s >= min_sim && best_s - mean >= min_lift && best_s - second_s >= min_margin {
        Some((best_def, best_s))
    } else {
        None
    }
}

/// Açıklama, dosya adı ve göreli klasör yolundan kelime sınırına duyarlı tema eşleşmeleri.
#[must_use]
pub fn match_text_themes(description: &str, filename: &str, rel_path: &str) -> Vec<&'static ThemeDef> {
    let combined = format!("{description} {filename} {rel_path}");
    let normalized = normalize_tokens(&combined);
    if normalized.len() <= 2 {
        return Vec::new();
    }
    let mut hits = Vec::new();
    for def in THEMES {
        let matched = def.keywords.iter().any(|kw| {
            let needle = format!(" {kw} ");
            normalized.contains(&needle)
        });
        if matched {
            hits.push(def);
        }
    }
    hits
}

fn normalize_tokens(input: &str) -> String {
    let lower = turkish_lowercase(input);
    let mut out = String::with_capacity(lower.len() + 2);
    out.push(' ');
    let mut prev_space = true;
    for ch in lower.chars() {
        if ch.is_alphanumeric() {
            out.push(ch);
            prev_space = false;
        } else if !prev_space {
            out.push(' ');
            prev_space = true;
        }
    }
    if !prev_space {
        out.push(' ');
    }
    out
}

/// Meta veri, dosya adı, çözünürlük ve isteğe bağlı CLIP vektörüne göre bir
/// fotoğrafın temizlik adayı olup olmadığını belirler.
/// Favori veya 3+ yıldızlı fotoğraflar asla temizlik adayı yapılmaz.
#[allow(clippy::too_many_arguments)]
#[must_use]
pub fn detect_cleanup_category(
    file_type: &str,
    filename: &str,
    rel_path: &str,
    description: &str,
    width: Option<u32>,
    height: Option<u32>,
    size_bytes: u64,
    favorite: bool,
    rating: i64,
    has_camera_exif: bool,
    has_face: bool,
    clip_vec: Option<&[f32]>,
    classifier: Option<&ThemeClassifier>,
) -> Option<(&'static str, &'static str)> {
    if favorite || rating >= 3 {
        return None;
    }
    let normalized = normalize_tokens(&format!("{description} {filename} {rel_path}"));
    let lower_name = turkish_lowercase(filename);

    // 1. Ekran görüntüsü (dosya adı/klasör veya kamera EXIF'siz ekran PNG'si).
    let is_screenshot_name = CLEANUP_CATEGORIES[0].keywords.iter().any(|kw| normalized.contains(&format!(" {kw} ")))
        || lower_name.starts_with("scr_")
        || lower_name.starts_with("screenshot");
    if is_screenshot_name {
        return Some(("screenshots", "screenshot_name"));
    }
    if file_type == "png"
        && !has_camera_exif
        && !has_face
        && let (Some(w), Some(h)) = (width, height)
    {
        let max_d = w.max(h);
        let min_d = w.min(h);
        // Tipik telefon/masaüstü ekran çözünürlükleri (EXIF'siz PNG).
        if max_d >= 800 && min_d >= 480 {
            return Some(("screenshots", "png_no_exif"));
        }
    }

    // 2. Açık belge / malzeme / emlak-kiracı / kayıt anahtar sözcükleri.
    let is_utility_kw = CLEANUP_CATEGORIES[1].keywords.iter().any(|kw| normalized.contains(&format!(" {kw} ")));
    if is_utility_kw && !has_face {
        return Some(("utility_clutter", "utility_keyword"));
    }

    // 3. Çok düşük çözünürlük veya aşırı küçük dosya (video hariç; boyutları bilinen görsellerde).
    if file_type != "video"
        && !has_face
        && let (Some(w), Some(h)) = (width, height)
        && w > 0
        && h > 0
    {
        let pixels = u64::from(w) * u64::from(h);
        let tiny_dims = w.min(h) < 400 || pixels < 350_000;
        let tiny_file = size_bytes > 0 && size_bytes < 10_000 && pixels < 600_000;
        if tiny_dims || tiny_file {
            return Some(("low_quality", "low_resolution"));
        }
    }

    // 4. CLIP görsel sınıflandırma (ekran görüntüsü / malzeme-boş oda-belge / bulanık).
    if let (Some(clf), Some(vec)) = (classifier, clip_vec)
        && let Some((cdef, _)) = clf.classify_cleanup_embedding(vec)
        && (cdef.key == "screenshots" || !has_face)
    {
        return Some((cdef.key, "ai_visual"));
    }

    None
}

/// Dosya adı ve boyut/çözünürlükten hızlıca fotoğrafın kapak için uygun olup olmadığını söyler.
#[allow(clippy::too_many_arguments)]
#[must_use]
pub fn is_clean_cover_metadata(
    file_type: &str,
    filename: &str,
    rel_path: &str,
    description: &str,
    width: Option<u32>,
    height: Option<u32>,
    size_bytes: u64,
    has_camera_exif: bool,
    has_face: bool,
) -> bool {
    detect_cleanup_category(
        file_type,
        filename,
        rel_path,
        description,
        width,
        height,
        size_bytes,
        false,
        0,
        has_camera_exif,
        has_face,
        None,
        None,
    )
    .is_none()
}

/// Bir etkinlikteki fotoğrafları (CLIP gömmeleri + açıklama/yol anahtar sözcükleri)
/// kullanarak baskın anlamsal temaya sınıflandırır.
pub fn classify_event_media(
    conn: &Connection,
    media_ids: &[i64],
    classifier: Option<&ThemeClassifier>,
) -> Result<Option<&'static ThemeDef>, AiError> {
    if media_ids.is_empty() {
        return Ok(None);
    }

    // 1. Açıklama / dosya yolu anahtar sözcük sinyali (kullanıcı niyeti en yüksek öncelikli).
    let mut kw_votes: HashMap<&'static str, usize> = HashMap::new();
    let mut meta_stmt = conn.prepare_cached(
        "SELECT description, original_filename, rel_path FROM media_files WHERE id = ?1 AND soft_deleted_at IS NULL",
    )?;
    for &id in media_ids {
        let row: Option<(String, String, String)> =
            meta_stmt.query_row([id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?))).ok();
        if let Some((desc, fname, rel)) = row {
            for def in match_text_themes(&desc, &fname, &rel) {
                *kw_votes.entry(def.key).or_default() += 1;
            }
        }
    }

    let min_kw_votes = if media_ids.len() >= 3 { 2 } else { 1 };
    if let Some((best_key, best_cnt)) = kw_votes
        .iter()
        .max_by_key(|&(k, cnt)| (*cnt, theme_priority(Some(k)), std::cmp::Reverse(*k)))
        .map(|(&k, &c)| (k, c))
    {
        #[allow(clippy::cast_precision_loss)]
        let share = best_cnt as f32 / media_ids.len() as f32;
        if best_cnt >= min_kw_votes && share >= 0.4 {
            return Ok(find_theme(best_key));
        }
    }

    // 2. CLIP anlamsal görsel sınıflandırma.
    let Some(clf) = classifier else { return Ok(None) };
    let mut vec_stmt = conn.prepare_cached("SELECT embedding FROM vec_media_clip WHERE media_id = ?1")?;
    let mut sum: Vec<f32> = Vec::new();
    let mut clip_count = 0usize;
    let mut photo_votes: HashMap<&'static str, usize> = HashMap::new();

    for &id in media_ids {
        let blob: Option<Vec<u8>> = vec_stmt.query_row([id], |r| r.get(0)).ok();
        let Some(blob) = blob else { continue };
        let v = from_blob(&blob)?;
        if sum.is_empty() {
            sum = vec![0.0; v.len()];
        }
        if sum.len() == v.len() {
            for (s, x) in sum.iter_mut().zip(&v) {
                *s += x;
            }
            clip_count += 1;
        }
        if let Some((def, _)) = clf.classify_embedding(&v) {
            *photo_votes.entry(def.key).or_default() += 1;
        }
    }

    if clip_count == 0 {
        return Ok(None);
    }

    let scores = clf.score_embedding(&sum);
    if let Some((def, _)) = pick_confident(&scores, 0.21, 0.030, 0.012) {
        return Ok(Some(def));
    }

    if let Some((top_key, top_cnt)) =
        photo_votes.into_iter().max_by_key(|&(k, cnt)| (cnt, theme_priority(Some(k)), std::cmp::Reverse(k)))
    {
        #[allow(clippy::cast_precision_loss)]
        let share = top_cnt as f32 / clip_count as f32;
        if top_cnt >= 2 && share >= 0.4 {
            return Ok(find_theme(top_key));
        }
    }

    Ok(None)
}

struct CandidatePhoto {
    id: i64,
    hash: String,
    rating: i64,
    favorite: bool,
    has_face: bool,
    pixels: u64,
    taken_at: i64,
    score: f32,
}

/// Kütüphanedeki düzgün fotoğrafları yapay zekâ temalarına göre gruplar (Keşfet görünümü).
/// Ekran görüntüleri, kalitesiz kareler ve malzeme/belge fotoğrafları tema listelerine
/// alınmaz; aile, doğum günü, okul, yıldönümü gibi anlamlı temalar en önde sıralanır.
pub fn group_library_themes(
    conn: &Connection,
    classifier: Option<&ThemeClassifier>,
) -> Result<Vec<ThemeGroup>, AiError> {
    let mut event_categories: HashMap<i64, Vec<&'static str>> = HashMap::new();
    {
        let mut stmt = conn.prepare_cached(
            "SELECT em.media_id, e.category
               FROM event_media em
               JOIN events e ON e.id = em.event_id
              WHERE em.source <> 'user_excluded' AND e.category IS NOT NULL",
        )?;
        let rows = stmt.query_map([], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?)))?;
        for row in rows {
            let (mid, cat) = row?;
            if let Some(def) = find_theme(&cat) {
                event_categories.entry(mid).or_default().push(def.key);
            }
        }
    }

    let mut stmt = conn.prepare_cached(
        "SELECT m.id, lower(hex(m.blake3)), m.file_type, m.rating, m.is_favorite, m.taken_at_utc,
                m.description, m.original_filename, m.rel_path, m.width, m.height, m.size_bytes,
                (m.camera_make IS NOT NULL OR m.camera_model IS NOT NULL),
                EXISTS(SELECT 1 FROM faces f WHERE f.media_id = m.id AND f.is_rejected = 0),
                vc.embedding
           FROM media_files m
           LEFT JOIN vec_media_clip vc ON vc.media_id = m.id
          WHERE m.soft_deleted_at IS NULL AND m.is_archived = 0
          ORDER BY m.taken_at_utc DESC, m.id DESC",
    )?;

    let mut buckets: HashMap<&'static str, Vec<CandidatePhoto>> = HashMap::new();
    let rows = stmt.query_map([], |r| {
        Ok((
            r.get::<_, i64>(0)?,
            r.get::<_, String>(1)?,
            r.get::<_, String>(2)?,
            r.get::<_, i64>(3)?,
            r.get::<_, bool>(4)?,
            r.get::<_, i64>(5)?,
            r.get::<_, String>(6)?,
            r.get::<_, String>(7)?,
            r.get::<_, String>(8)?,
            r.get::<_, Option<i64>>(9)?,
            r.get::<_, Option<i64>>(10)?,
            r.get::<_, i64>(11)?,
            r.get::<_, bool>(12)?,
            r.get::<_, bool>(13)?,
            r.get::<_, Option<Vec<u8>>>(14)?,
        ))
    })?;

    for row in rows {
        let (
            id,
            hash,
            file_type,
            rating,
            favorite,
            taken_at,
            desc,
            fname,
            rel,
            w,
            h,
            size_bytes,
            has_exif,
            has_face,
            clip_blob,
        ) = row?;
        let width = w.and_then(|v| u32::try_from(v).ok());
        let height = h.and_then(|v| u32::try_from(v).ok());
        let size_u64 = u64::try_from(size_bytes).unwrap_or(0);
        let clip_vec = clip_blob.as_deref().and_then(|b| from_blob(b).ok());

        // Ekran görüntüsü, kalitesiz kare veya malzeme/belge/boş oda fotoğraflarını yaşam temalarından çıkar.
        if detect_cleanup_category(
            &file_type,
            &fname,
            &rel,
            &desc,
            width,
            height,
            size_u64,
            favorite,
            rating,
            has_exif,
            has_face,
            clip_vec.as_deref(),
            classifier,
        )
        .is_some()
        {
            continue;
        }

        let mut assigned: HashMap<&'static str, f32> = HashMap::new();

        for def in match_text_themes(&desc, &fname, &rel) {
            assigned.entry(def.key).and_modify(|s| *s = s.max(0.85)).or_insert(0.85);
        }
        if let Some(cats) = event_categories.get(&id) {
            for &cat_key in cats {
                assigned.entry(cat_key).and_modify(|s| *s = s.max(0.75)).or_insert(0.75);
            }
        }
        if let (Some(clf), Some(vec)) = (classifier, clip_vec.as_deref()) {
            for (def, score) in clf.match_embedding_multi(vec) {
                assigned.entry(def.key).and_modify(|s| *s = s.max(score)).or_insert(score);
            }
        }

        let pixels = u64::from(width.unwrap_or(0)) * u64::from(height.unwrap_or(0));
        for (key, score) in assigned {
            buckets.entry(key).or_default().push(CandidatePhoto {
                id,
                hash: hash.clone(),
                rating,
                favorite,
                has_face,
                pixels,
                taken_at,
                score,
            });
        }
    }

    let mut groups: Vec<ThemeGroup> = Vec::new();
    for def in THEMES {
        let Some(mut photos) = buckets.remove(def.key) else { continue };
        if photos.is_empty() {
            continue;
        }
        let mut seen = HashSet::with_capacity(photos.len());
        photos.retain(|p| seen.insert(p.id));
        photos.sort_by(|a, b| b.taken_at.cmp(&a.taken_at).then(b.id.cmp(&a.id)));

        // Kapak için düzgün, net, mümkünse yüz içeren ve yüksek kaliteli fotoğrafı seç.
        let cover_hash = photos
            .iter()
            .max_by(|a, b| {
                a.favorite
                    .cmp(&b.favorite)
                    .then(a.rating.cmp(&b.rating))
                    .then(a.has_face.cmp(&b.has_face))
                    .then((a.pixels >= 1_000_000).cmp(&(b.pixels >= 1_000_000)))
                    .then(a.score.total_cmp(&b.score))
                    .then(a.taken_at.cmp(&b.taken_at))
            })
            .map(|p| p.hash.clone())
            .unwrap_or_default();

        let media_ids: Vec<i64> = photos.iter().map(|p| p.id).collect();
        groups.push(ThemeGroup {
            key: def.key.to_owned(),
            title_tr: def.title_tr.to_owned(),
            priority: def.priority,
            count: media_ids.len(),
            cover_hash,
            media_ids,
        });
    }

    // Öncelikli yaşam temaları (aile, doğum günü, okul, yıldönümü...) en üstte!
    groups.sort_by(|a, b| b.priority.cmp(&a.priority).then(b.count.cmp(&a.count)).then(a.key.cmp(&b.key)));
    Ok(groups)
}

/// "Silmek İsteyebilirsin" menüsü için ekran görüntüleri, belge/malzeme/boş oda
/// fotoğrafları ve kalitesiz/bulanık kareleri kategoriler halinde toplar.
pub fn group_cleanup_candidates(
    conn: &Connection,
    classifier: Option<&ThemeClassifier>,
) -> Result<Vec<CleanupGroup>, AiError> {
    struct CleanupRow {
        id: i64,
        hash: String,
        file_type: String,
        fname: String,
        rel: String,
        desc: String,
        w: Option<i64>,
        h: Option<i64>,
        size_bytes: i64,
        taken_at: i64,
        has_exif: bool,
        has_face: bool,
        clip_blob: Option<Vec<u8>>,
    }

    let sql = if classifier.is_some() {
        "SELECT m.id, lower(hex(m.blake3)), m.file_type, m.original_filename, m.rel_path,
                m.description, m.width, m.height, m.size_bytes, m.taken_at_utc,
                (m.camera_make IS NOT NULL OR m.camera_model IS NOT NULL),
                EXISTS(SELECT 1 FROM faces f WHERE f.media_id = m.id AND f.is_rejected = 0),
                vc.embedding
           FROM media_files m
           LEFT JOIN vec_media_clip vc ON vc.media_id = m.id
          WHERE m.soft_deleted_at IS NULL AND m.is_archived = 0
            AND m.is_favorite = 0 AND m.rating < 3
          ORDER BY m.taken_at_utc DESC, m.id DESC"
    } else {
        "SELECT m.id, lower(hex(m.blake3)), m.file_type, m.original_filename, m.rel_path,
                m.description, m.width, m.height, m.size_bytes, m.taken_at_utc,
                (m.camera_make IS NOT NULL OR m.camera_model IS NOT NULL),
                EXISTS(SELECT 1 FROM faces f WHERE f.media_id = m.id AND f.is_rejected = 0),
                NULL
           FROM media_files m
          WHERE m.soft_deleted_at IS NULL AND m.is_archived = 0
            AND m.is_favorite = 0 AND m.rating < 3
          ORDER BY m.taken_at_utc DESC, m.id DESC"
    };

    let mut stmt = conn.prepare_cached(sql)?;
    let mut buckets: HashMap<&'static str, Vec<CleanupItem>> = HashMap::new();
    let rows = stmt.query_map([], |r| {
        Ok(CleanupRow {
            id: r.get(0)?,
            hash: r.get(1)?,
            file_type: r.get(2)?,
            fname: r.get(3)?,
            rel: r.get(4)?,
            desc: r.get(5)?,
            w: r.get(6)?,
            h: r.get(7)?,
            size_bytes: r.get(8)?,
            taken_at: r.get(9)?,
            has_exif: r.get(10)?,
            has_face: r.get(11)?,
            clip_blob: r.get(12)?,
        })
    })?;

    for row in rows {
        let r = row?;
        let width = r.w.and_then(|v| u32::try_from(v).ok());
        let height = r.h.and_then(|v| u32::try_from(v).ok());
        let size_u64 = u64::try_from(r.size_bytes).unwrap_or(0);
        let clip_vec = if classifier.is_some() { r.clip_blob.as_deref().and_then(|b| from_blob(b).ok()) } else { None };

        if let Some((cat_key, reason)) = detect_cleanup_category(
            &r.file_type,
            &r.fname,
            &r.rel,
            &r.desc,
            width,
            height,
            size_u64,
            false,
            0,
            r.has_exif,
            r.has_face,
            clip_vec.as_deref(),
            classifier,
        ) {
            buckets.entry(cat_key).or_default().push(CleanupItem {
                id: r.id,
                hash: r.hash,
                file_name: r.fname,
                size_bytes: size_u64,
                width,
                height,
                taken_at_utc: r.taken_at,
                reason: reason.to_owned(),
            });
        }
    }

    let mut groups = Vec::new();
    for def in CLEANUP_CATEGORIES {
        let Some(items) = buckets.remove(def.key) else { continue };
        if items.is_empty() {
            continue;
        }
        let total_bytes = items.iter().map(|i| i.size_bytes).sum();
        groups.push(CleanupGroup {
            key: def.key.to_owned(),
            title_tr: def.title_tr.to_owned(),
            count: items.len(),
            total_bytes,
            items,
        });
    }
    Ok(groups)
}

/// Kenar çubuğu rozeti için hafif temizlik adayı sayacı (hash/öğe listesi oluşturmaz).
pub fn count_cleanup_candidates(conn: &Connection, classifier: Option<&ThemeClassifier>) -> Result<u64, AiError> {
    struct CountRow {
        ft: String,
        fname: String,
        rel: String,
        desc: String,
        w: Option<i64>,
        h: Option<i64>,
        sz: i64,
        has_exif: bool,
        has_face: bool,
        clip_blob: Option<Vec<u8>>,
    }
    let sql = if classifier.is_some() {
        "SELECT m.file_type, m.original_filename, m.rel_path, m.description,
                m.width, m.height, m.size_bytes,
                (m.camera_make IS NOT NULL OR m.camera_model IS NOT NULL),
                EXISTS(SELECT 1 FROM faces f WHERE f.media_id = m.id AND f.is_rejected = 0),
                vc.embedding
           FROM media_files m
           LEFT JOIN vec_media_clip vc ON vc.media_id = m.id
          WHERE m.soft_deleted_at IS NULL AND m.is_archived = 0
            AND m.is_favorite = 0 AND m.rating < 3"
    } else {
        "SELECT m.file_type, m.original_filename, m.rel_path, m.description,
                m.width, m.height, m.size_bytes,
                (m.camera_make IS NOT NULL OR m.camera_model IS NOT NULL),
                EXISTS(SELECT 1 FROM faces f WHERE f.media_id = m.id AND f.is_rejected = 0),
                NULL
           FROM media_files m
          WHERE m.soft_deleted_at IS NULL AND m.is_archived = 0
            AND m.is_favorite = 0 AND m.rating < 3"
    };
    let mut stmt = conn.prepare_cached(sql)?;
    let rows = stmt.query_map([], |r| {
        Ok(CountRow {
            ft: r.get(0)?,
            fname: r.get(1)?,
            rel: r.get(2)?,
            desc: r.get(3)?,
            w: r.get(4)?,
            h: r.get(5)?,
            sz: r.get(6)?,
            has_exif: r.get(7)?,
            has_face: r.get(8)?,
            clip_blob: r.get(9)?,
        })
    })?;
    let mut total = 0u64;
    for row in rows {
        let r = row?;
        let width = r.w.and_then(|v| u32::try_from(v).ok());
        let height = r.h.and_then(|v| u32::try_from(v).ok());
        let size_u64 = u64::try_from(r.sz).unwrap_or(0);
        let clip_vec = if classifier.is_some() { r.clip_blob.as_deref().and_then(|b| from_blob(b).ok()) } else { None };
        if detect_cleanup_category(
            &r.ft,
            &r.fname,
            &r.rel,
            &r.desc,
            width,
            height,
            size_u64,
            false,
            0,
            r.has_exif,
            r.has_face,
            clip_vec.as_deref(),
            classifier,
        )
        .is_some()
        {
            total += 1;
        }
    }
    Ok(total)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::engine::ClipImageEncoder;
    use crate::mock::MockClip;
    use image::{Rgb, RgbImage};

    #[test]
    fn keyword_matcher_recognizes_turkish_and_english_occasions() {
        let bday = match_text_themes("Annemin doğum günü kutlaması", "IMG_01.jpg", "2026/05/IMG_01.jpg");
        assert!(bday.iter().any(|t| t.key == "birthday"));

        let school = match_text_themes("Okul mezuniyet töreni", "IMG_03.jpg", "2026/06/IMG_03.jpg");
        assert!(school.iter().any(|t| t.key == "school"));

        let camp = match_text_themes("", "kamp_cadir_01.jpg", "2026/Kamp/kamp_cadir_01.jpg");
        assert!(camp.iter().any(|t| t.key == "camping"));

        let anniv = match_text_themes("5. yıl dönümü yemeği", "IMG_02.jpg", "2026/06/IMG_02.jpg");
        assert!(anniv.iter().any(|t| t.key == "anniversary"));

        // Alt sözcük yanlış pozitif üretmemeli ("kampanya" -> kamp değil).
        let no_fp = match_text_themes("kampanya afişi", "kampanya.jpg", "2026/kampanya.jpg");
        assert!(!no_fp.iter().any(|t| t.key == "camping"));
    }

    #[test]
    fn cleanup_detector_catches_screenshots_utility_and_low_quality_but_protects_favorites() {
        assert_eq!(
            detect_cleanup_category(
                "png",
                "Screenshot_20261024.png",
                "Screenshots/Screenshot_20261024.png",
                "",
                Some(1080),
                Some(2400),
                200_000,
                false,
                0,
                false,
                false,
                None,
                None,
            )
            .map(|(k, _)| k),
            Some("screenshots")
        );

        assert_eq!(
            detect_cleanup_category(
                "jpeg",
                "IMG_4421.jpg",
                "2026/gemide_malzeme_envanter.jpg",
                "Gemi yedek parça envanter",
                Some(4000),
                Some(3000),
                2_000_000,
                false,
                0,
                true,
                false,
                None,
                None,
            )
            .map(|(k, _)| k),
            Some("utility_clutter")
        );

        assert_eq!(
            detect_cleanup_category(
                "jpeg",
                "IMG_tiny.jpg",
                "2026/IMG_tiny.jpg",
                "",
                Some(320),
                Some(240),
                18_000,
                false,
                0,
                false,
                false,
                None,
                None,
            )
            .map(|(k, _)| k),
            Some("low_quality")
        );

        // Favori fotoğraf asla temizlik listesine düşmez.
        assert_eq!(
            detect_cleanup_category(
                "png",
                "Screenshot_20261024.png",
                "Screenshots/Screenshot_20261024.png",
                "",
                Some(1080),
                Some(2400),
                200_000,
                true,
                0,
                false,
                false,
                None,
                None,
            ),
            None
        );
    }

    #[test]
    fn mock_clip_classifies_distinct_visual_themes() {
        let clip = MockClip::default();
        let clf = ThemeClassifier::build(&clip).unwrap();

        let sunset = clip.encode_image(&RgbImage::from_pixel(64, 64, Rgb([240, 140, 40]))).unwrap();
        let sea = clip.encode_image(&RgbImage::from_pixel(64, 64, Rgb([30, 90, 200]))).unwrap();
        let forest = clip.encode_image(&RgbImage::from_pixel(64, 64, Rgb([40, 170, 50]))).unwrap();
        let snow = clip.encode_image(&RgbImage::from_pixel(64, 64, Rgb([240, 240, 240]))).unwrap();

        assert_eq!(clf.classify_embedding(sunset.as_slice()).map(|(t, _)| t.key), Some("sunset"));
        assert_eq!(clf.classify_embedding(sea.as_slice()).map(|(t, _)| t.key), Some("beach"));
        assert_eq!(clf.classify_embedding(forest.as_slice()).map(|(t, _)| t.key), Some("nature"));
        assert_eq!(clf.classify_embedding(snow.as_slice()).map(|(t, _)| t.key), Some("winter"));
    }
}
