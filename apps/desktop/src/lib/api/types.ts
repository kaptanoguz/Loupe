/**
 * IPC sözleşmesi: crates/loupe-app'teki serde DTO'larının birebir TypeScript
 * karşılığı (camelCase). Rust tarafında bir alan değişirse burası da değişir;
 * apps/desktop/src-tauri/tests/ipc.rs alan adlarını doğrular.
 */

export type View =
  | { kind: "all" }
  | { kind: "explore" }
  | { kind: "favorites" }
  | { kind: "videos" }
  | { kind: "archived" }
  | { kind: "trash" }
  | { kind: "duplicates" }
  | { kind: "cleanup" }
  | { kind: "library"; id: number }
  | { kind: "events" }
  | { kind: "people" }
  | { kind: "places" }
  | { kind: "smart_album"; id: number }
  | { kind: "album"; id: number }
  | { kind: "search"; query: SearchQuery }
  | { kind: "person"; id: number }
  | { kind: "cluster"; id: number }
  | { kind: "event"; id: number }
  | { kind: "memory"; ids: number[] }
  | { kind: "place"; id: number };

export type ViewKey =
  | "all"
  | "explore"
  | "favorites"
  | "videos"
  | "events"
  | "people"
  | "places"
  | "duplicates"
  | "cleanup"
  | "archived"
  | "trash";

/** Tarih sıralamalarında bölümleme; `none` tek bölüm. */
export type Grouping = "day" | "month" | "year" | "none";
export type SortKey = "taken" | "added" | "name" | "size";
export type SortDir = "desc" | "asc";

/** Fotoğraf görünümünün dizilişi (görünümler arasında ortak, kalıcı). */
export interface Arrange {
  sort: SortKey;
  dir: SortDir;
  grouping: Grouping;
}

export interface TimelineRequest extends Arrange {
  view: View;
  offset: number;
  limit: number;
}

export interface Section {
  key: string;
  title: string;
  subtitle: string | null;
  /** Görünümdeki ilk öğenin sırası. */
  start: number;
  count: number;
}

export type SyncState = "local" | "queued" | "synced" | "error" | "offline";

export interface TileItem {
  id: number;
  hash: string;
  aspect: number;
  favorite: boolean;
  archived: boolean;
  trashed: boolean;
  video: boolean;
  /** Video süresi (ms). */
  durationMs: number | null;
  /** `takenAtUtc`: milisaniye veya saniye (çekirdek milisaniye döndürür). */
  sync: SyncState;
  takenAtUtc: number;
  tzOffsetMin: number | null;
  /** Düzenleme revizyonu (`thumb://…?e=`); düzenlenmemişse 0. */
  edit: number;
}

export interface TimelineSlice {
  total: number;
  offset: number;
  sections: Section[];
  items: TileItem[];
}

export interface GpsDto {
  lat: number;
  lon: number;
  altM: number | null;
  dms: string;
}

export interface PlaceDto {
  display: string;
  locality: string | null;
  admin2: string | null;
  admin1: string | null;
  country: string;
  countryCode: string;
}

export interface SyncTargetDto {
  target: string;
  provider: string;
  state: "local_only" | "queued" | "uploading" | "synced" | "conflict" | "error" | "remote_deleted";
  encryption: "none" | "age";
  keyFingerprint: string | null;
  uploadedAt: number | null;
}

export interface InspectorPersonDto {
  personId: number | null;
  clusterId: number | null;
  name: string | null;
  face: FaceRef;
}

export interface InspectorDetail {
  id: number;
  hash: string;
  fileName: string;
  originalFilename: string;
  relPath: string;
  path: string | null;
  libraryName: string;
  libraryOnline: boolean;
  fileType: string;
  mime: string;
  sizeBytes: number;
  width: number | null;
  height: number | null;
  durationMs: number | null;
  takenAtUtc: number;
  tzOffsetMin: number | null;
  takenLocal: string;
  device: string | null;
  gps: GpsDto | null;
  place: PlaceDto | null;
  favorite: boolean;
  archived: boolean;
  trashedAt: number | null;
  description: string;
  people: InspectorPersonDto[];
  albums: AlbumDto[];
  sync: SyncTargetDto[];
}

export interface MediaPatchRequest {
  ids: number[];
  favorite?: boolean;
  archived?: boolean;
  description?: string;
}

export interface MediaPatchResult {
  id: number;
  favorite: boolean;
  archived: boolean;
  description: string;
}

export interface LibraryDto {
  id: number;
  uuid: string;
  name: string;
  kind: string;
  state: "online" | "offline" | "readonly" | "error";
  stateReason: string | null;
  root: string | null;
  volumeUuid: string | null;
  volumeLabel: string | null;
  fsType: string | null;
  managed: boolean;
  primary: boolean;
  /** İçe aktarmanın varsayılan klasör düzeni, ör. `{yyyy}/{mm}/{dd}`. */
  layoutTemplate: string;
  defaultImportMode: ImportMode;
  mediaCount: number;
  totalBytes: number | null;
  freeBytes: number | null;
}

export type ImportMode = "copy" | "move" | "hardlink";

export interface ImportRequest {
  libraryId: number;
  source: string;
  mode: ImportMode;
  /** Bu aktarıma özel klasör düzeni (ör. `Telefon/{yyyy}/{mm}`); yoksa kütüphanenin varsayılanı. */
  layout?: string | null;
}

/** Ayarlar → Kütüphaneler; verilmeyen alan değişmez. */
export interface LibraryPatch {
  name?: string;
  layoutTemplate?: string;
  defaultImportMode?: ImportMode;
  primary?: boolean;
}

/** Kalıcı silme / sistem Çöp Kutusu'na taşıma sonucu. */
export interface TrashResultDto {
  trashed: number;
  /** Sistem Çöp Kutusu kurulamayan diskte `.loupe/trash/` klasörüne taşınanlar. */
  loupeTrash: number;
  loupeTrashDir: string | null;
  failed: { id: number; reason: string }[];
}

export type PhoneKind = "android" | "iphone";

export interface PhoneFolderDto {
  label: string;
  path: string;
}

/** USB ile bağlı Android (MTP/PTP/USB depolama) veya iPhone (AFC). */
export interface PhoneDto {
  id: string;
  kind: PhoneKind;
  name: string;
  dcim: string;
  folders: PhoneFolderDto[];
}

export interface MemoryCardDto {
  year: number;
  yearsAgo: number;
  month: number;
  day: number;
  count: number;
  coverHash: string;
  mediaIds: number[];
}

export interface ThemeGroupDto {
  key: string;
  titleTr: string;
  priority: number;
  count: number;
  coverHash: string;
  mediaIds: number[];
}

export interface CleanupItemDto {
  id: number;
  hash: string;
  fileName: string;
  sizeBytes: number;
  width: number | null;
  height: number | null;
  takenAtUtc: number;
  reason: string;
}

export interface CleanupGroupDto {
  key: string;
  titleTr: string;
  count: number;
  totalBytes: number;
  items: CleanupItemDto[];
}

export interface PlacePinDto {
  locationId: number | null;
  name: string;
  country: string;
  lat: number;
  lon: number;
  count: number;
  coverHash: string;
}

export interface DuplicateItemDto {
  id: number;
  hash: string;
  fileName: string;
  sizeBytes: number;
  width: number | null;
  height: number | null;
  takenAtUtc: number;
  favorite: boolean;
  distance: number;
}

export interface DuplicateGroupDto {
  id: number;
  recommendedId: number;
  items: DuplicateItemDto[];
}

export interface ImportSessionDto {
  id: number;
  libraryId: number;
  mode: string;
  source: string;
  state: "scanning" | "running" | "done" | "failed" | "cancelled" | "paused";
  totalFiles: number;
  totalBytes: number;
  doneFiles: number;
  doneBytes: number;
  skippedDup: number;
  failedFiles: number;
  startedAt: number;
  finishedAt: number | null;
  lastError: string | null;
}

export interface AddedLibrary {
  library: LibraryDto;
  scan: ImportSessionDto | null;
}

export interface SmartAlbumDto {
  id: number;
  name: string;
  pinned: boolean;
}

export interface SidebarDto {
  libraries: LibraryDto[];
  views: { key: ViewKey; count: number }[];
  smartAlbums: SmartAlbumDto[];
  albums: AlbumDto[];
}

/** Elle oluşturulan albüm. */
export interface AlbumDto {
  id: number;
  name: string;
  mediaCount: number;
}

export interface LanStatusDto {
  state: "off" | "listening" | "no_library" | "error";
  port: number | null;
  pairedDevices: number;
  activeUploads: number;
  bytesPerSec: number;
  bytesExpected: number;
  bytesReceived: number;
  /** Kalan süre (sn); hız bilinmiyorsa `null`. */
  etaSecs: number | null;
  verifiedFiles: number;
  skipped: number;
  conflicts: number;
  failed: number;
  error: string | null;
}

export interface CloudTargetStatusDto {
  id: number;
  name: string;
  provider: string;
  encrypted: boolean;
  state: "idle" | "uploading" | "needs_setup" | "error" | "disabled";
  pending: number;
  synced: number;
  lastError: string | null;
}

export interface StatusDto {
  totalMedia: number;
  queue: { pending: number; running: number; failed: number; dead: number };
  workers: string;
  importsActive: number;
  librariesOnline: number;
  librariesOffline: number;
  freeBytes: number | null;
  lan: LanStatusDto;
  cloud: CloudTargetStatusDto[];
  ai: AiStatusDto;
  /** Süren "Kütüphaneyi Doğrula" sayısı. */
  verifying: number;
  /** Otomatik algılanan bağlı USB telefonlar (Android / iPhone). */
  phones: PhoneDto[];
}

/** Rust `AppError` serileştirmesi. */
export interface AppErrorDto {
  code: string;
  message: string;
}

export type ThumbSize = "sm" | "md" | "lg";
/** `orig`: tam çözünürlük görüntü ya da Range destekli video akışı. */
export type ImageSize = ThumbSize | "orig";

// ───────────────────────────── arama paleti ─────────────────────────────

export interface SearchQuery {
  persons?: { ids: number[]; mode?: "all" | "any" } | null;
  place?: Record<string, unknown> | null;
  time?: { from_utc?: number | null; to_utc?: number | null; year?: number | null; month?: number | null; day?: number | null } | null;
  event_id?: number | null;
  favorite?: boolean | null;
  archived?: boolean | null;
  video?: boolean | null;
  camera_model?: string | null;
  text?: string | null;
  limit?: number | null;
  sort?: "relevance" | "taken_desc" | "taken_asc";
}

export type ChipKind = "person" | "place" | "event" | "camera" | "year" | "favorite" | "archived" | "video";

export interface Chip {
  kind: ChipKind;
  raw: string;
  label: string;
  ok: boolean;
  error: string | null;
}

export interface Suggestion {
  kind: ChipKind;
  label: string;
  /** Son belirtecin yerine yazılacak metin. */
  insert: string;
  detail: string | null;
}

export interface PaletteRequest {
  input: string;
  preview?: number;
}

export interface PaletteResult {
  query: SearchQuery;
  chips: Chip[];
  suggestions: Suggestion[];
  text: string | null;
  searched: boolean;
  total: number;
  items: TileItem[];
  semantic: boolean;
  elapsedMs: number;
}

// ───────────────────────────── kişiler ─────────────────────────────

export interface FaceRef {
  faceId: number;
  mediaId: number;
  hash: string;
  aspect: number;
  /** Küçük resme göre 0..1. */
  bbox: { x: number; y: number; w: number; h: number };
}

export interface PersonCard {
  personId: number | null;
  clusterId: number | null;
  name: string | null;
  faceCount: number;
  photoCount: number;
  cover: FaceRef | null;
}

export interface PeopleDto {
  named: PersonCard[];
  unnamed: PersonCard[];
  ignored: number;
}

// ───────────────────────────── etkinlikler ─────────────────────────────

export interface EventCard {
  id: number;
  title: string;
  category: string | null;
  range: string;
  startUtc: number;
  endUtc: number;
  count: number;
  coverHash: string | null;
  coverAspect: number;
  place: string | null;
  /** Kullanıcı kilidi: yeniden kümeleme dokunmaz. */
  locked: boolean;
  origin: "auto" | "manual";
}

// ───────────────────────────── yapay zekâ ─────────────────────────────

export type ResourceMode = "quiet" | "balanced" | "full";

export interface AiStatusDto {
  mode: "off" | "mock" | "onnx";
  reason: string | null;
  semantic: boolean;
  paused: boolean;
  resourceMode: ResourceMode;
  pending: { faces: number; clip: number; clustering: number };
  facesDone: number;
  clipDone: number;
  images: number;
}

export type ModelFileState = "missing" | "verified" | "corrupt" | "unpinned" | "incomplete";

export interface ModelFileDto {
  file: string;
  /** `face_detect` | `face_embed` | `clip_image` | `clip_text` | `tokenizer` | `runtime` */
  role: string;
  state: ModelFileState;
  size: number | null;
  sha256: string | null;
  license: string | null;
}

export interface ModelJobDto {
  running: boolean;
  source: string | null;
  phase: "resolve" | "download" | "verify" | "extract" | "done" | null;
  done: number;
  total: number;
  installed: string[];
  failed: { source: string; files: string[]; reason: string }[];
  error: string | null;
}

export interface ModelsDto {
  dir: string;
  files: ModelFileDto[];
  ready: boolean;
  runtime: boolean;
  onnxBuild: boolean;
  restartNeeded: boolean;
  job: ModelJobDto;
}

export interface GeoJobDto {
  running: boolean;
  phase: "download" | "verify" | "assign" | "done" | null;
  done: number;
  total: number;
  assigned: number;
  error: string | null;
}

/** Çevrimdışı ters coğrafi kodlama verisi (GeoNames). */
export interface GeoDataDto {
  dir: string;
  ready: boolean;
  places: number;
  dataset: string | null;
  withGps: number;
  located: number;
  job: GeoJobDto;
}

// ───────────────────────────── Wi-Fi eşleştirme ─────────────────────────────

export interface PairingQrDto {
  /** `https://<adres>:<port>/m#t=…`: kamera tarayıcıda açar. Tek kullanımlık belirteç içerir. */
  uri: string;
  /** Yalnızca `<rect>` ve `<path>`. */
  svg: string;
  expiresAtMs: number;
  ttlSecs: number;
  addrs: string[];
  port: number;
  name: string;
  /** Sunucu sertifikasının SHA-256 parmak izi (`AB:CD:…`). */
  fingerprint: string;
}

export type ConflictPolicy = "ask_user" | "replace_with_newer" | "keep_both" | "skip";

export interface DeviceDto {
  id: number;
  name: string;
  platform: string;
  conflictPolicy: ConflictPolicy;
  pairedAt: number;
  lastSeenAt: number | null;
  lastAddress: string | null;
  revoked: boolean;
  /** `app` (mTLS) | `web` (tarayıcı oturumu). */
  kind: "app" | "web";
  received: number;
}

// ───────────────────────────── bulut ─────────────────────────────

export type CloudProvider = "s3" | "b2" | "r2" | "wasabi" | "webdav" | "local";

export interface CloudTargetInput {
  name: string;
  provider: CloudProvider;
  /** `endpoint`, `bucket`, `region`, `url`, `path`. */
  config: Record<string, string>;
  /** Güncellemede `null`: değişmez. */
  user?: string | null;
  secret?: string | null;
  keyPrefix?: string;
  encrypted?: boolean;
  bandwidthMbps?: number | null;
  enabled?: boolean;
}

export interface CloudTargetDto {
  id: number;
  name: string;
  provider: CloudProvider;
  config: Record<string, unknown>;
  keyPrefix: string;
  encrypted: boolean;
  bandwidthMbps: number | null;
  enabled: boolean;
  hasCredentials: boolean;
  user: string | null;
}

export interface EncryptionDto {
  configured: boolean;
  recipient: string | null;
  fingerprint: string | null;
  deviceKey: boolean;
  createdAt: number | null;
}

export interface CloudSettingsDto {
  targets: CloudTargetDto[];
  globalBandwidthMbps: number | null;
  encryption: EncryptionDto;
  secretBackend: "secret-service" | "file";
}

export interface RecoveryDraftDto {
  prefix: string;
  groups: string[];
  secret: string;
  recipient: string;
  /** Geri yazılacak grup numaraları (0'dan). */
  challenge: number[];
  replaces: boolean;
}

export interface RecoveryAnswer {
  group: number;
  value: string;
}

// ───────────────────────────── doğrulama ─────────────────────────────

export interface VerifyRunDto {
  id: number;
  libraryId: number;
  library: string;
  trigger: "manual" | "scheduled" | "remount";
  state: "running" | "paused" | "done" | "cancelled" | "failed";
  total: number;
  checked: number;
  ok: number;
  missing: number;
  mismatched: number;
  unreadable: number;
  bytesRead: number;
  startedAt: number;
  finishedAt: number | null;
}

/** Kırpma: döndürülmüş çerçeve içinde 0–1 normalleştirilmiş dikdörtgen. */
export interface EditCrop {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Tahribatsız düzenleme tarifi (çekirdekte `loupe_media::edit::Recipe`). */
export interface EditRecipe {
  /** Saat yönünde 90° dönüş sayısı, 0–3. */
  quarter: number;
  /** Derece, −45…45. */
  straighten: number;
  crop: EditCrop | null;
  /** −100…100 */
  brightness: number;
  contrast: number;
  temperature: number;
}

export interface EditStateDto {
  id: number;
  revision: number;
  recipe: EditRecipe;
  aspect: number;
}

export interface AutoTone {
  brightness: number;
  contrast: number;
  temperature: number;
}

export interface ExportDto {
  path: string;
  width: number;
  height: number;
  /** Orijinal çözülemedi; önizlemeden (1920 px) üretildi. */
  lowRes: boolean;
}

export interface ExternalEditorDto {
  id: "darktable" | "gimp";
  name: string;
}

/** Yerler haritasında bir işaret: fotoğrafı olan bir yer. */
export interface PlacePin {
  id: number;
  lat: number;
  lon: number;
  title: string;
  subtitle: string | null;
  count: number;
  /** En yeni fotoğrafın BLAKE3 hex'i. */
  cover: string | null;
}
