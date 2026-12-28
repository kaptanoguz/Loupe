/**
 * Tarayıcıda (vite dev) ve testlerde kullanılan bellek içi katalog.
 * Deterministik: aynı tohum aynı kataloğu üretir. `?mock=100000` ile büyük
 * kütüphane davranışı (sanal kaydırma, düzen süresi) Tauri olmadan denenir.
 */
import { editedAspect, isIdentity, normalized } from "../edit/recipe";
import { layoutError } from "../importLayout";
import type { Backend } from "./backend";
import type {
  AddedLibrary,
  GeoDataDto,
  AutoTone,
  EditRecipe,
  EditStateDto,
  ExportDto,
  ExternalEditorDto,
  AiStatusDto,
  AlbumDto,
  Chip,
  ChipKind,
  CleanupGroupDto,
  CloudSettingsDto,
  CloudTargetDto,
  CloudTargetInput,
  CloudTargetStatusDto,
  ConflictPolicy,
  DeviceDto,
  DuplicateGroupDto,
  EncryptionDto,
  EventCard,
  PlacePin,
  FaceRef,
  ImageSize,
  ImportRequest,
  ImportSessionDto,
  InspectorDetail,
  LibraryDto,
  LibraryPatch,
  MediaPatchRequest,
  MediaPatchResult,
  MemoryCardDto,
  ModelsDto,
  PairingQrDto,
  PaletteRequest,
  PaletteResult,
  PeopleDto,
  PersonCard,
  PhoneDto,
  PlacePinDto,
  RecoveryAnswer,
  RecoveryDraftDto,
  ResourceMode,
  SearchQuery,
  Section,
  SidebarDto,
  SmartAlbumDto,
  StatusDto,
  Suggestion,
  SyncState,
  ThemeGroupDto,
  TileItem,
  TimelineRequest,
  TimelineSlice,
  TrashResultDto,
  VerifyRunDto,
} from "./types";

const MONTHS = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];
const DAYS = ["Pazar", "Pazartesi", "Salı", "Çarşamba", "Perşembe", "Cuma", "Cumartesi"];
const ASPECTS = [1.5, 1.5, 1.5, 0.667, 1.333, 1, 1.778, 0.75, 3.2];
const SYNCS: SyncState[] = ["synced", "synced", "local", "queued", "synced", "error"];
const DEVICES = ["Google Pixel 8", "Samsung Galaxy S24", "Apple iPhone 15 Pro"];

const MOCK_LOCATIONS = [
  { id: 1, name: "Göreme, Nevşehir", locality: "Göreme", admin1: "Nevşehir", country: "Türkiye", lat: 38.6428, lon: 34.8289 },
  { id: 2, name: "Kadıköy, İstanbul", locality: "Kadıköy", admin1: "İstanbul", country: "Türkiye", lat: 40.9901, lon: 29.0292 },
  { id: 3, name: "Alaçatı, İzmir", locality: "Alaçatı", admin1: "İzmir", country: "Türkiye", lat: 38.2821, lon: 26.3736 },
  { id: 4, name: "Kaş, Antalya", locality: "Kaş", admin1: "Antalya", country: "Türkiye", lat: 36.2018, lon: 29.6377 },
  { id: 5, name: "Uzungöl, Trabzon", locality: "Uzungöl", admin1: "Trabzon", country: "Türkiye", lat: 40.6194, lon: 40.2947 },
] as const;

/** mulberry32: küçük, hızlı, tohumlanabilir. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(r: () => number, xs: readonly T[]): T {
  return xs[Math.floor(r() * xs.length)] as T;
}

function hexHash(r: () => number): string {
  let s = "";
  for (let i = 0; i < 64; i++) s += Math.floor(r() * 16).toString(16);
  return s;
}

const DAY_S = 86_400;
const MOCK_NAMES = ["Ayşe Yılmaz", "Mehmet Kaya", "Elif Demir"];
const BASE32 = "QPZRY9X8GF2TVDW0S3JN54KHCE6MUA7L";

/** Paletin tanıdığı belirteç anahtarları (TR/EN). */
const TOKEN_KEYS: Record<string, ChipKind> = {
  person: "person",
  kişi: "person",
  place: "place",
  yer: "place",
  event: "event",
  etkinlik: "event",
  camera: "camera",
  kamera: "camera",
  telefon: "camera",
  device: "camera",
  year: "year",
  yıl: "year",
  favorite: "favorite",
  favori: "favorite",
  archived: "archived",
  arşiv: "archived",
  video: "video",
};

interface MockFace {
  faceId: number;
  mediaId: number;
  cluster: number;
}

interface MockCluster {
  id: number;
  person: number | null;
  ignored: boolean;
}

/** 2025-10-24 12:00 UTC */
const NEWEST = 1_761_307_200;

/** Örnek yerler; fotoğraflar kimliğe göre dağıtılır. */
const MOCK_PLACES: Omit<PlacePin, "count" | "cover">[] = [
  { id: 1, lat: 38.643, lon: 34.829, title: "Göreme", subtitle: "Nevşehir, Türkiye" },
  { id: 2, lat: 41.013, lon: 28.955, title: "İstanbul", subtitle: "İstanbul, Türkiye" },
  { id: 3, lat: 36.885, lon: 30.703, title: "Antalya", subtitle: "Antalya, Türkiye" },
  { id: 4, lat: 39.92, lon: 32.854, title: "Ankara", subtitle: "Ankara, Türkiye" },
  { id: 5, lat: 48.857, lon: 2.352, title: "Paris", subtitle: "Île-de-France, France" },
  { id: 6, lat: 41.893, lon: 12.483, title: "Roma", subtitle: "Lazio, Italy" },
  { id: 7, lat: 35.68, lon: 139.769, title: "Tokyo", subtitle: "Tokyo, Japan" },
  { id: 8, lat: 40.713, lon: -74.006, title: "New York", subtitle: "New York, United States" },
  { id: 9, lat: 38.423, lon: 27.143, title: "İzmir", subtitle: "İzmir, Türkiye" },
];

export class MockBackend implements Backend {
  readonly items: TileItem[] = [];
  phones: PhoneDto[] = [];
  private descriptions = new Map<number, string>();
  private purgedIds = new Set<number>();
  private libraries: LibraryDto[];
  private albums: SmartAlbumDto[] = [
    { id: 1, name: "Favori Anılar", pinned: true },
    { id: 2, name: "Yedeklenmemiş", pinned: false },
  ];
  private persons = new Map<number, string>();
  private clusters: MockCluster[] = [];
  private faces: MockFace[] = [];
  private events: EventCard[] = [];
  private eventMedia = new Map<number, number[]>();
  private cleanupIds: { screenshots: number[]; utility_clutter: number[]; low_quality: number[] } = {
    screenshots: [],
    utility_clutter: [],
    low_quality: [],
  };
  private devices: DeviceDto[] = [];
  private targets: CloudTargetDto[] = [];
  private globalBandwidth: number | null = null;
  private encryption: EncryptionDto = {
    configured: false,
    recipient: null,
    fingerprint: null,
    deviceKey: false,
    createdAt: null,
  };
  private draft: RecoveryDraftDto | null = null;
  private runs: VerifyRunDto[] = [];
  private paused = false;
  private resourceMode: ResourceMode = "balanced";
  private nextId = 100;

  constructor(count = MockBackend.countFromUrl(), seed = 7) {
    const r = rng(seed);
    let t = NEWEST;
    for (let i = 0; i < count; i++) {
      t -= Math.floor(r() * 7200) + (r() < 0.08 ? DAY_S * Math.ceil(r() * 3) : 0);
      this.items.push({
        id: i + 1,
        hash: hexHash(r),
        aspect: pick(r, ASPECTS),
        favorite: r() < 0.08,
        archived: false,
        trashed: false,
        video: r() < 0.03 || (count >= 10 && i === 5),
        durationMs: null,
        sync: pick(r, SYNCS),
        takenAtUtc: t,
        tzOffsetMin: 180,
        edit: 0,
      });
    }
    // "Yıllar Önce Bugün" kartları için son birkaç öğeyi NEWEST gününün 1 ve 2 yıl öncesine tarihle (kronolojik sıra bozulmaz).
    if (count >= 20) {
      const base = new Date(NEWEST * 1000);
      const y1 = Math.floor(Date.UTC(base.getUTCFullYear() - 1, base.getUTCMonth(), base.getUTCDate(), 11, 30) / 1000);
      const y2 = Math.floor(Date.UTC(base.getUTCFullYear() - 2, base.getUTCMonth(), base.getUTCDate(), 15, 10) / 1000);
      const tail = this.items.slice(-6);
      tail.slice(0, 3).forEach((it, k) => {
        it.takenAtUtc = y1 - k * 1200;
      });
      tail.slice(3, 6).forEach((it, k) => {
        it.takenAtUtc = y2 - k * 1200;
      });
    }
    for (const it of this.items) if (it.video) it.durationMs = 5000 + (it.id % 60) * 1000;
    this.libraries = [
      {
        id: 1,
        uuid: "6f1c2a9e-4b7d-4e21-9a55-0c3d8e7f1b42",
        name: "Fotoğraflar",
        kind: "internal",
        state: "online",
        stateReason: null,
        root: "/home/oguz/Resimler/Loupe",
        volumeUuid: "a3e1f0c2-77d1-4c0b-8f5e-2b9d4c6a1e03",
        volumeLabel: null,
        fsType: "ext4",
        managed: true,
        primary: true,
        layoutTemplate: "{yyyy}/{mm}/{dd}",
        defaultImportMode: "copy",
        mediaCount: count,
        totalBytes: 1_000_204_886_016,
        freeBytes: 412_316_860_416,
      },
      {
        id: 2,
        uuid: "d84b7e10-2c3f-4a6e-b1d9-5f0e8a2c7b61",
        name: "Arşiv 2019",
        kind: "external",
        state: "offline",
        stateReason: "disk bağlı değil",
        root: null,
        volumeUuid: "5E2A-91C4",
        volumeLabel: "ARSIV",
        fsType: "exfat",
        managed: false,
        primary: false,
        layoutTemplate: "{yyyy}/{mm}/{dd}",
        defaultImportMode: "copy",
        mediaCount: 0,
        totalBytes: null,
        freeBytes: null,
      },
    ];
    this.seedPeople(r);
    this.seedEvents();
    if (this.items.length >= 20) {
      const tail = this.items.slice(-15, -6).map((i) => i.id);
      this.cleanupIds = {
        screenshots: tail.slice(0, 3),
        utility_clutter: tail.slice(3, 6),
        low_quality: tail.slice(6, 9),
      };
    }
    this.devices = [
      {
        id: 1,
        name: "Oğuz'un telefonu",
        platform: "android",
        conflictPolicy: "keep_both",
        pairedAt: (NEWEST - 30 * DAY_S) * 1000,
        lastSeenAt: NEWEST * 1000,
        lastAddress: "192.168.1.42",
        revoked: false,
        kind: "web",
        received: 1284,
      },
    ];
    this.targets = [
      {
        id: 1,
        name: "B2 Yedek",
        provider: "b2",
        config: { endpoint: "https://s3.eu-central-003.backblazeb2.com", bucket: "loupe-yedek", region: "eu-central-003" },
        keyPrefix: "loupe/",
        encrypted: true,
        bandwidthMbps: 4,
        enabled: true,
        hasCredentials: true,
        user: "003a1b2c3d4e5f60000000001",
      },
    ];
  }

  private placeFor(id: number) {
    return MOCK_LOCATIONS[id % MOCK_LOCATIONS.length]!;
  }

  private activeItems(): TileItem[] {
    return this.items.filter((i) => !this.purgedIds.has(i.id) && !i.trashed && !i.archived);
  }

  private seedPeople(r: () => number): void {
    if (this.items.length === 0) return;
    let face = 1;
    for (let c = 1; c <= 6; c++) {
      const named = c <= MOCK_NAMES.length;
      if (named) this.persons.set(c, MOCK_NAMES[c - 1] as string);
      this.clusters.push({ id: c, person: named ? c : null, ignored: false });
      const n = 4 + Math.floor(r() * 12);
      for (let k = 0; k < n; k++) {
        const mediaId = 1 + Math.floor(r() * this.items.length);
        this.faces.push({ faceId: face++, mediaId, cluster: c });
      }
    }
  }

  private static readonly MOCK_EVENT_THEMES: readonly (readonly [string, string, number])[] = [
    ["family", "Aile ve Buluşma", 100],
    ["birthday", "Doğum Günü", 95],
    ["school", "Okul ve Mezuniyet", 92],
    ["anniversary", "Yıldönümü", 90],
    ["happy_day", "Mutlu Gün", 85],
    ["vacation", "Tatil", 80],
    ["camping", "Kamp", 78],
    ["trip", "Gezi", 75],
  ];

  private seedEvents(): void {
    const per = 40;
    for (let start = 0, id = 1; start + 8 < this.items.length && id <= 60; start += per, id++) {
      const ids = this.items.slice(start, start + 24).map((i) => i.id);
      this.eventMedia.set(id, ids);
      const theme = MockBackend.MOCK_EVENT_THEMES[(id - 1) % MockBackend.MOCK_EVENT_THEMES.length];
      const category = id % 4 === 0 ? null : (theme?.[0] ?? null);
      const title =
        id % 3 === 0
          ? `${theme?.[1] ?? "Gezi"} · Kapadokya ${id}`
          : category && theme
            ? `${theme[1]} · Gün ${id}`
            : `Gün ${id}`;
      this.events.push(this.eventCard(id, title, false, "auto", category));
    }
  }

  private refreshEvents(): void {
    this.events = this.events.map((e) => this.eventCard(e.id, e.title, e.locked, e.origin, e.category));
  }

  private eventCard(
    id: number,
    title: string,
    locked: boolean,
    origin: "auto" | "manual",
    category: string | null = null,
  ): EventCard {
    const ids = this.eventMedia.get(id) ?? [];
    const media = ids.map((m) => this.items[m - 1]).filter((x): x is TileItem => x !== undefined && !x.trashed && !this.purgedIds.has(x.id));
    const times = media.length > 0 ? media.map((m) => m.takenAtUtc) : [NEWEST];
    const start = Math.min(...times);
    const end = Math.max(...times);
    const d0 = new Date(start * 1000);
    const d1 = new Date(end * 1000);
    const range =
      d0.getUTCDate() === d1.getUTCDate() && d0.getUTCMonth() === d1.getUTCMonth()
        ? `${d0.getUTCDate()} ${MONTHS[d0.getUTCMonth()]} ${d0.getUTCFullYear()}`
        : d0.getUTCMonth() === d1.getUTCMonth()
          ? `${d0.getUTCDate()}–${d1.getUTCDate()} ${MONTHS[d1.getUTCMonth()]} ${d1.getUTCFullYear()}`
          : `${d0.getUTCDate()} ${MONTHS[d0.getUTCMonth()]} – ${d1.getUTCDate()} ${MONTHS[d1.getUTCMonth()]} ${d1.getUTCFullYear()}`;
    const cover = media[0];
    return {
      id,
      title,
      category,
      range,
      startUtc: start * 1000,
      endUtc: end * 1000,
      count: media.length,
      coverHash: cover?.hash ?? null,
      coverAspect: cover?.aspect ?? 1.5,
      place: id % 3 === 0 ? "Göreme, Nevşehir" : null,
      locked,
      origin,
    };
  }

  static countFromUrl(): number {
    if (typeof location === "undefined") return 1200;
    const n = Number(new URLSearchParams(location.search).get("mock"));
    return Number.isFinite(n) && n > 0 ? Math.min(n, 500_000) : 1200;
  }

  private viewItems(req: TimelineRequest): TileItem[] {
    const live = this.items.filter((i) => !this.purgedIds.has(i.id));
    switch (req.view.kind) {
      case "trash":
        return live.filter((i) => i.trashed);
      case "archived":
        return live.filter((i) => !i.trashed && i.archived);
      case "favorites":
        return live.filter((i) => !i.trashed && !i.archived && i.favorite);
      case "videos":
        return live.filter((i) => !i.trashed && !i.archived && i.video);
      case "memory": {
        const set = new Set(req.view.ids);
        return live.filter((i) => !i.trashed && set.has(i.id));
      }
      case "album": {
        const ids = this.albumMedia.get(req.view.id) ?? new Set<number>();
        return live.filter((i) => !i.trashed && ids.has(i.id));
      }
      case "library":
        return req.view.id === 1 ? live.filter((i) => !i.trashed && !i.archived) : [];
      case "search":
        return this.searchItems(req.view.query);
      case "person":
      case "cluster": {
        const v = req.view;
        const clusters = new Set(
          this.clusters.filter((c) => (v.kind === "person" ? c.person === v.id : c.id === v.id)).map((c) => c.id),
        );
        const ids = new Set(this.faces.filter((f) => clusters.has(f.cluster)).map((f) => f.mediaId));
        return live.filter((i) => !i.trashed && !i.archived && ids.has(i.id));
      }
      case "event": {
        const ids = new Set(this.eventMedia.get(req.view.id) ?? []);
        return live.filter((i) => !i.trashed && !i.archived && ids.has(i.id));
      }
      case "place": {
        const { id } = req.view;
        const n = MOCK_LOCATIONS.length;
        const at = MOCK_LOCATIONS.findIndex((p) => p.id === id);
        return at < 0 ? [] : this.items.filter((i) => i.id % n === at);
      }
      default:
        return live.filter((i) => !i.trashed && !i.archived);
    }
  }

  async timelineSlice(req: TimelineRequest): Promise<TimelineSlice> {
    const all = this.viewItems(req).slice();
    const value = (it: TileItem): number =>
      req.sort === "taken" ? it.takenAtUtc : req.sort === "size" ? (it.id * 7919) % 1000 : it.id;
    const sign = req.dir === "asc" ? 1 : -1;
    all.sort((a, b) => sign * (value(a) - value(b)) || sign * (a.id - b.id));
    const dated = req.sort === "taken" || req.sort === "added";
    const sections: Section[] = [];
    for (let i = 0; i < all.length; i++) {
      const it = all[i] as TileItem;
      const d = new Date((it.takenAtUtc + (it.tzOffsetMin ?? 0) * 60) * 1000);
      let key: string;
      let title: string;
      let subtitle: string | null = null;
      if (!dated || req.grouping === "none") {
        key = "all";
        title = req.sort === "name" ? "Ada göre" : req.sort === "size" ? "Boyuta göre" : "Tümü";
      } else if (req.grouping === "year") {
        key = `${d.getUTCFullYear()}`;
        title = key;
      } else if (req.grouping === "month") {
        key = `${d.getUTCFullYear()}-${d.getUTCMonth() + 1}`;
        title = `${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
      } else {
        key = `${d.getUTCFullYear()}-${d.getUTCMonth() + 1}-${d.getUTCDate()}`;
        title = `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
        subtitle = DAYS[d.getUTCDay()] ?? null;
      }
      const last = sections.at(-1);
      if (last && last.key === key) {
        last.count++;
        continue;
      }
      sections.push({ key, title, subtitle, start: i, count: 1 });
    }
    return {
      total: all.length,
      offset: req.offset,
      sections,
      items: all.slice(req.offset, req.offset + req.limit).map((i) => ({ ...i })),
    };
  }

  async prioritizeViewport(ids: number[]): Promise<number> {
    return ids.length;
  }

  async inspectorDetail(id: number): Promise<InspectorDetail> {
    const it = this.items[id - 1];
    if (!it || this.purgedIds.has(id)) throw Object.assign(new Error("medya bulunamadı"), { code: "NOT_FOUND" });
    const w = 4032;
    const h = Math.round(w / it.aspect);
    const d = new Date((it.takenAtUtc + 180 * 60) * 1000);
    const pad = (n: number) => String(n).padStart(2, "0");
    const ext = it.video ? "MP4" : "JPG";
    const place = this.placeFor(id);
    const people = this.faces
      .filter((f) => f.mediaId === id)
      .map((f) => {
        const cl = this.clusters.find((c) => c.id === f.cluster);
        const pid = cl?.person ?? null;
        return {
          personId: pid,
          clusterId: cl?.id ?? null,
          name: pid !== null ? (this.persons.get(pid) ?? null) : null,
          face: this.faceRef(f),
        };
      });
    const albums = this.manual
      .filter((a) => this.albumMedia.get(a.id)?.has(id))
      .map((a) => ({ ...a, mediaCount: this.albumMedia.get(a.id)?.size ?? 0 }));
    return {
      id,
      hash: it.hash,
      fileName: `IMG_${String(id).padStart(4, "0")}.${ext}`,
      originalFilename: `IMG_${String(id).padStart(4, "0")}.${ext}`,
      relPath: `${d.getUTCFullYear()}/${pad(d.getUTCMonth() + 1)}/${pad(d.getUTCDate())}/IMG_${String(id).padStart(4, "0")}.${ext}`,
      path: `/home/oguz/Resimler/Loupe/${d.getUTCFullYear()}/${pad(d.getUTCMonth() + 1)}/${pad(d.getUTCDate())}/IMG_${String(id).padStart(4, "0")}.${ext}`,
      libraryName: "Fotoğraflar",
      libraryOnline: true,
      fileType: it.video ? "video" : "image",
      mime: it.video ? "video/mp4" : "image/jpeg",
      sizeBytes: it.video ? 24_810_240 : 4_204_331,
      width: w,
      height: h,
      durationMs: it.durationMs,
      takenAtUtc: it.takenAtUtc,
      tzOffsetMin: 180,
      takenLocal: `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`,
      device: DEVICES[id % DEVICES.length] ?? "Google Pixel 8",
      gps: { lat: place.lat, lon: place.lon, altM: 840, dms: `${place.lat.toFixed(4)}° N, ${place.lon.toFixed(4)}° E` },
      place: {
        display: `${place.name}, ${place.country}`,
        locality: place.locality,
        admin2: null,
        admin1: place.admin1,
        country: place.country,
        countryCode: "TR",
      },
      favorite: it.favorite,
      archived: it.archived,
      trashedAt: it.trashed ? NEWEST * 1000 : null,
      description: this.descriptions.get(id) ?? "",
      people,
      albums,
      sync: [
        {
          target: "B2 Yedek",
          provider: "s3",
          state: it.sync === "synced" ? "synced" : it.sync === "error" ? "error" : "queued",
          encryption: "age",
          keyFingerprint: "age1qyqszqgpqyqszqgpqyqszqgpqyqszqgp",
          uploadedAt: it.sync === "synced" ? NEWEST * 1000 : null,
        },
      ],
    };
  }

  async updateMedia(req: MediaPatchRequest): Promise<MediaPatchResult[]> {
    return req.ids.flatMap((id) => {
      const it = this.items[id - 1];
      if (!it || this.purgedIds.has(id)) return [];
      if (req.favorite !== undefined) it.favorite = req.favorite;
      if (req.archived !== undefined) it.archived = req.archived;
      if (req.description !== undefined) this.descriptions.set(id, req.description.trim());
      return [
        {
          id,
          favorite: it.favorite,
          archived: it.archived,
          description: this.descriptions.get(id) ?? "",
        },
      ];
    });
  }

  async listMemories(): Promise<MemoryCardDto[]> {
    const active = this.activeItems();
    if (active.length < 20) return [];
    const now = new Date(NEWEST * 1000);
    const curYear = now.getUTCFullYear();
    const m = now.getUTCMonth() + 1;
    const d = now.getUTCDate();
    const byYear = new Map<number, TileItem[]>();
    for (const it of active) {
      const dt = new Date(it.takenAtUtc * 1000);
      const y = dt.getUTCFullYear();
      if (y < curYear && Math.abs(dt.getUTCMonth() + 1 - m) === 0 && Math.abs(dt.getUTCDate() - d) <= 3) {
        const list = byYear.get(y) ?? [];
        list.push(it);
        byYear.set(y, list);
      }
    }
    return [...byYear.entries()]
      .sort((a, b) => b[0] - a[0])
      .map(([year, list]) => ({
        year,
        yearsAgo: curYear - year,
        month: m,
        day: d,
        count: list.length,
        coverHash: (list.find((x) => x.favorite) ?? list[0])!.hash,
        mediaIds: list.map((x) => x.id),
      }));
  }

  async listPlaces(): Promise<PlacePinDto[]> {
    const active = this.activeItems();
    if (active.length === 0) return [];
    return MOCK_LOCATIONS.map((p) => {
      const matching = active.filter((it) => this.placeFor(it.id).id === p.id);
      return {
        locationId: p.id,
        name: p.name,
        country: p.country,
        lat: p.lat,
        lon: p.lon,
        count: matching.length,
        coverHash: matching[0]?.hash ?? "",
      };
    }).filter((p) => p.count > 0);
  }

  async listDuplicates(): Promise<DuplicateGroupDto[]> {
    const live = this.items.filter((i) => !this.purgedIds.has(i.id) && !i.trashed && !i.video);
    if (live.length < 6) return [];
    const pairs: [TileItem | undefined, TileItem | undefined][] = [
      [this.items[1], this.items[2]],
      [this.items[6], this.items[7]],
    ];
    const out: DuplicateGroupDto[] = [];
    for (const [a, b] of pairs) {
      if (!a || !b || a.trashed || b.trashed || this.purgedIds.has(a.id) || this.purgedIds.has(b.id)) continue;
      out.push({
        id: out.length + 1,
        recommendedId: a.id,
        items: [
          {
            id: a.id,
            hash: a.hash,
            fileName: `IMG_${String(a.id).padStart(4, "0")}.JPG`,
            sizeBytes: 5_412_800,
            width: 4032,
            height: 3024,
            takenAtUtc: a.takenAtUtc * 1000,
            favorite: a.favorite,
            distance: 0,
          },
          {
            id: b.id,
            hash: b.hash,
            fileName: `IMG_${String(b.id).padStart(4, "0")}_copy.JPG`,
            sizeBytes: 2_814_100,
            width: 2016,
            height: 1512,
            takenAtUtc: b.takenAtUtc * 1000,
            favorite: b.favorite,
            distance: 2,
          },
        ],
      });
    }
    return out;
  }

  async sidebar(): Promise<SidebarDto> {
    const live = this.items.filter((i) => !this.purgedIds.has(i.id));
    const active = live.filter((i) => !i.trashed && !i.archived);
    const dups = await this.listDuplicates();
    const cleanup = await this.listCleanup();
    const places = await this.listPlaces();
    return {
      libraries: this.libraries.map((l) => (l.id === 1 ? { ...l, mediaCount: active.length } : l)),
      views: [
        { key: "all", count: active.length },
        { key: "favorites", count: active.filter((i) => i.favorite).length },
        { key: "videos", count: active.filter((i) => i.video).length },
        { key: "events", count: this.events.filter((e) => e.count > 0).length },
        { key: "people", count: this.persons.size },
        { key: "places", count: places.length },
        { key: "duplicates", count: dups.length },
        { key: "cleanup", count: cleanup.reduce((acc, g) => acc + g.count, 0) },
        { key: "archived", count: live.filter((i) => !i.trashed && i.archived).length },
        { key: "trash", count: live.filter((i) => i.trashed).length },
      ],
      smartAlbums: [...this.albums],
      albums: this.manual.map((a) => ({ ...a, mediaCount: this.albumMedia.get(a.id)?.size ?? 0 })),
    };
  }

  async status(): Promise<StatusDto> {
    const activeCount = this.activeItems().length;
    return {
      totalMedia: activeCount,
      queue: { pending: 0, running: 0, failed: 0, dead: 0 },
      workers: "running",
      importsActive: 0,
      librariesOnline: 1,
      librariesOffline: 1,
      freeBytes: this.libraries[0]?.freeBytes ?? null,
      lan: {
        state: "listening",
        port: 48231,
        pairedDevices: this.devices.filter((d) => !d.revoked).length,
        activeUploads: 0,
        bytesPerSec: 0,
        bytesExpected: 0,
        bytesReceived: 0,
        etaSecs: null,
        verifiedFiles: 0,
        skipped: 0,
        conflicts: 0,
        failed: 0,
        error: null,
      },
      cloud: this.cloudStatus(),
      ai: this.aiDto(),
      verifying: this.runs.filter((r) => r.state === "running").length,
      phones: this.phones.map((p) => ({ ...p, folders: [...p.folders] })),
    };
  }

  async listLibraries(): Promise<LibraryDto[]> {
    return this.libraries;
  }
  async refreshLibraries(): Promise<LibraryDto[]> {
    return this.libraries;
  }
  async pickOrAddLibraryRoot(): Promise<AddedLibrary | null> {
    return null;
  }
  async pickImportSource(): Promise<string | null> {
    return null;
  }
  async findPhones(): Promise<PhoneDto[]> {
    return this.phones.map((p) => ({ ...p, folders: [...p.folders] }));
  }

  async trashMedia(ids: number[]): Promise<number> {
    let n = 0;
    for (const id of ids) {
      const it = this.items[id - 1];
      if (it && !this.purgedIds.has(id) && !it.trashed) {
        it.trashed = true;
        n++;
      }
    }
    if (n > 0) this.refreshEvents();
    return n;
  }

  async restoreMedia(ids: number[]): Promise<number> {
    let n = 0;
    for (const id of ids) {
      const it = this.items[id - 1];
      if (it && !this.purgedIds.has(id) && it.trashed) {
        it.trashed = false;
        n++;
      }
    }
    if (n > 0) this.refreshEvents();
    return n;
  }

  async purgeMedia(ids: number[]): Promise<TrashResultDto> {
    let trashed = 0;
    for (const id of ids) {
      if (!this.purgedIds.has(id) && this.items[id - 1]) {
        this.purgedIds.add(id);
        trashed++;
      }
    }
    if (trashed > 0) this.refreshEvents();
    return { trashed, loupeTrash: 0, loupeTrashDir: null, failed: [] };
  }

  async emptyTrash(): Promise<TrashResultDto> {
    const ids = this.items.filter((i) => !this.purgedIds.has(i.id) && i.trashed).map((i) => i.id);
    return this.purgeMedia(ids);
  }

  async removeLibrary(id: number): Promise<number> {
    const lib = this.libraries.find((l) => l.id === id);
    this.libraries = this.libraries.filter((l) => l.id !== id);
    return lib?.mediaCount ?? 0;
  }
  async openMedia(): Promise<void> {}

  private edits = new Map<number, { recipe: EditRecipe; base: number }>();
  private editRevision = 0;
  exported: number[] = [];
  openedIn: [number, string][] = [];

  private editItem(id: number): TileItem {
    const it = this.items.find((i) => i.id === id);
    if (!it) throw { code: "NOT_FOUND", message: `medya ${id} yok` };
    return it;
  }

  private editDto(it: TileItem): EditStateDto {
    const e = this.edits.get(it.id);
    const recipe = e?.recipe ?? normalized({ quarter: 0, straighten: 0, crop: null, brightness: 0, contrast: 0, temperature: 0 });
    return { id: it.id, revision: it.edit, recipe, aspect: it.aspect };
  }

  async editState(id: number): Promise<EditStateDto> {
    return this.editDto(this.editItem(id));
  }

  async saveEdit(id: number, recipe: EditRecipe): Promise<EditStateDto> {
    const it = this.editItem(id);
    if (it.video) throw { code: "INVALID", message: "videolar düzenlenemez" };
    const base = this.edits.get(id)?.base ?? it.aspect;
    const r = normalized(recipe);
    if (isIdentity(r)) {
      this.edits.delete(id);
      it.edit = 0;
      it.aspect = base;
    } else {
      this.edits.set(id, { recipe: r, base });
      it.edit = ++this.editRevision;
      it.aspect = editedAspect(base, r);
    }
    return this.editDto(it);
  }

  async revertEdit(id: number): Promise<EditStateDto> {
    return this.saveEdit(id, { quarter: 0, straighten: 0, crop: null, brightness: 0, contrast: 0, temperature: 0 });
  }

  async autoTone(id: number): Promise<AutoTone> {
    this.editItem(id);
    return { brightness: 12, contrast: 18, temperature: -6 };
  }

  async exportEdit(id: number): Promise<ExportDto | null> {
    this.editItem(id);
    this.exported.push(id);
    return { path: `/home/oguz/Resimler/2026/10/IMG_${id}-edit.jpg`, width: 6000, height: 4000, lowRes: false };
  }

  async externalEditors(): Promise<ExternalEditorDto[]> {
    return [
      { id: "darktable", name: "Darktable" },
      { id: "gimp", name: "GIMP" },
    ];
  }

  async openInEditor(id: number, editor: ExternalEditorDto["id"]): Promise<void> {
    this.openedIn.push([id, editor]);
  }
  revealed: number[] = [];
  async revealMedia(id: number): Promise<string> {
    this.revealed.push(id);
    return "/home/oguz/Resimler/2026/10";
  }
  async setFullscreen(): Promise<void> {}
  async updateLibrary(id: number, patch: LibraryPatch): Promise<LibraryDto> {
    const lib = this.libraries.find((l) => l.id === id);
    if (!lib) throw new Error(`kütüphane ${id} yok`);
    if (patch.layoutTemplate !== undefined && layoutError(patch.layoutTemplate) !== null) {
      throw new Error("klasör düzeni geçersiz");
    }
    if (patch.primary) for (const l of this.libraries) l.primary = l.id === id;
    Object.assign(lib, {
      name: patch.name?.trim() || lib.name,
      layoutTemplate: patch.layoutTemplate?.trim() ?? lib.layoutTemplate,
      defaultImportMode: patch.defaultImportMode ?? lib.defaultImportMode,
    });
    return { ...lib };
  }
  async startImport(req: ImportRequest): Promise<ImportSessionDto> {
    return {
      id: 1,
      libraryId: req.libraryId,
      mode: req.mode,
      source: req.source,
      state: "done",
      totalFiles: 0,
      totalBytes: 0,
      doneFiles: 0,
      doneBytes: 0,
      skippedDup: 0,
      failedFiles: 0,
      startedAt: NEWEST,
      finishedAt: NEWEST,
      lastError: null,
    };
  }
  async importStatus(id: number): Promise<ImportSessionDto> {
    return { ...(await this.startImport({ libraryId: 1, source: "", mode: "copy" })), id };
  }
  async recentImports(): Promise<ImportSessionDto[]> {
    return [];
  }
  async cancelImport(): Promise<boolean> {
    return false;
  }

  // ───────────────────────────── arama paleti ─────────────────────────────

  private parseInput(input: string): { query: SearchQuery; chips: Chip[]; text: string; last: string } {
    const query: SearchQuery = {};
    const chips: Chip[] = [];
    const words: string[] = [];
    const tokens = input.match(/(?:[^\s"]+:"[^"]*"|\S+)/g) ?? [];
    for (const raw of tokens) {
      const colon = raw.indexOf(":");
      const kind = colon > 0 ? TOKEN_KEYS[raw.slice(0, colon).toLocaleLowerCase("tr")] : undefined;
      if (!kind) {
        if (raw === "♥" || raw === "fav" || raw === "favori") {
          query.favorite = true;
          chips.push({ kind: "favorite", raw, label: "Favori", ok: true, error: null });
        } else words.push(raw);
        continue;
      }
      const value = raw.slice(colon + 1).replace(/^"|"$/g, "");
      const chip: Chip = { kind, raw, label: value, ok: value.length > 0, error: value ? null : "değer yok" };
      switch (kind) {
        case "person": {
          const hit = [...this.persons].find(([, n]) => n.toLocaleLowerCase("tr").startsWith(value.toLocaleLowerCase("tr")));
          if (hit && value) {
            query.persons = { ids: [...(query.persons?.ids ?? []), hit[0]], mode: "all" };
            chip.label = hit[1];
          } else {
            chip.ok = false;
            chip.error = "kişi bulunamadı";
          }
          break;
        }
        case "year": {
          const y = Number(value);
          if (Number.isInteger(y) && y >= 1900 && y <= 2100) query.time = { year: y };
          else {
            chip.ok = false;
            chip.error = "yıl 1900–2100 arası";
          }
          break;
        }
        case "favorite": {
          const yes = ["yes", "true", "1", "evet", "var"].includes(value.toLocaleLowerCase("tr"));
          const no = ["no", "false", "0", "hayır", "yok"].includes(value.toLocaleLowerCase("tr"));
          if (yes || no) {
            query.favorite = yes;
            chip.label = yes ? "Favori" : "Favori değil";
          } else {
            chip.ok = false;
            chip.error = "evet veya hayır";
          }
          break;
        }
        case "archived": {
          const yes = ["yes", "true", "1", "evet", "var"].includes(value.toLocaleLowerCase("tr"));
          query.archived = yes;
          chip.label = yes ? "Arşivde" : "Arşivde değil";
          break;
        }
        case "video": {
          const yes = ["yes", "true", "1", "evet", "var"].includes(value.toLocaleLowerCase("tr"));
          query.video = yes;
          chip.label = yes ? "Video" : "Fotoğraf";
          break;
        }
        case "camera":
          query.camera_model = value;
          break;
        case "place":
          query.place = { locality: value };
          break;
        case "event": {
          const ev = this.events.find((e) => e.title.toLocaleLowerCase("tr").includes(value.toLocaleLowerCase("tr")));
          if (ev && value) {
            query.event_id = ev.id;
            chip.label = ev.title;
          } else {
            chip.ok = false;
            chip.error = "etkinlik bulunamadı";
          }
          break;
        }
        default:
          break;
      }
      chips.push(chip);
    }
    const text = words.join(" ");
    if (text) query.text = text;
    return { query, chips, text, last: input.endsWith(" ") ? "" : (tokens.at(-1) ?? "") };
  }

  private suggestionsFor(last: string): Suggestion[] {
    const colon = last.indexOf(":");
    if (colon <= 0) return [];
    const key = last.slice(0, colon);
    const kind = TOKEN_KEYS[key.toLocaleLowerCase("tr")];
    const value = last.slice(colon + 1).replace(/^"/, "").toLocaleLowerCase("tr");
    if (kind === "person") {
      return [...this.persons.values()]
        .filter((n) => n.toLocaleLowerCase("tr").startsWith(value))
        .map((n) => ({ kind, label: n, insert: `${key}:"${n}"`, detail: "kişi" }));
    }
    if (kind === "place") {
      return MOCK_LOCATIONS.filter((p) => p.locality.toLocaleLowerCase("tr").startsWith(value)).map((p) => ({
        kind,
        label: p.name,
        insert: `${key}:"${p.locality}"`,
        detail: p.country,
      }));
    }
    return [];
  }

  private searchItems(q: SearchQuery): TileItem[] {
    let out = this.items.filter((i) => !this.purgedIds.has(i.id) && !i.trashed);
    if (q.archived === true) out = out.filter((i) => i.archived);
    else if (q.archived !== false) out = out.filter((i) => !i.archived);
    if (q.favorite !== undefined && q.favorite !== null) out = out.filter((i) => i.favorite === q.favorite);
    if (q.video !== undefined && q.video !== null) out = out.filter((i) => i.video === q.video);
    if (q.place && typeof q.place === "object") {
      const loc = String((q.place as Record<string, unknown>).locality ?? "").toLocaleLowerCase("tr");
      if (loc) {
        out = out.filter((i) => {
          const p = this.placeFor(i.id);
          return p.name.toLocaleLowerCase("tr").includes(loc) || p.locality.toLocaleLowerCase("tr").includes(loc);
        });
      }
    }
    if (q.persons?.ids.length) {
      const want = new Set(q.persons.ids);
      const clusters = new Set(this.clusters.filter((c) => c.person !== null && want.has(c.person)).map((c) => c.id));
      const ids = new Set(this.faces.filter((f) => clusters.has(f.cluster)).map((f) => f.mediaId));
      out = out.filter((i) => ids.has(i.id));
    }
    if (q.event_id) {
      const ids = new Set(this.eventMedia.get(q.event_id) ?? []);
      out = out.filter((i) => ids.has(i.id));
    }
    if (q.time?.year) out = out.filter((i) => new Date(i.takenAtUtc * 1000).getUTCFullYear() === q.time?.year);
    if (q.text) {
      const needle = q.text.toLocaleLowerCase("tr");
      const byNote = out.filter((i) => (this.descriptions.get(i.id) ?? "").toLocaleLowerCase("tr").includes(needle));
      if (byNote.length > 0) {
        out = byNote;
      } else {
        const seed = [...q.text].reduce((a, c) => a + c.charCodeAt(0), 0);
        out = out.filter((i) => (i.id * 31 + seed) % 7 === 0);
      }
    }
    return out;
  }

  async searchPalette(req: PaletteRequest): Promise<PaletteResult> {
    const t0 = performance.now();
    const { query, chips, text, last } = this.parseInput(req.input);
    const searched = req.input.trim().length > 0 && chips.every((c) => c.ok);
    const all = searched ? this.searchItems(query) : [];
    return {
      query,
      chips,
      suggestions: this.suggestionsFor(last),
      text: text || null,
      searched,
      total: all.length,
      items: all.slice(0, req.preview ?? 12).map((i) => ({ ...i })),
      semantic: Boolean(text),
      elapsedMs: Math.round(performance.now() - t0),
    };
  }

  async saveSmartAlbum(name: string, _query: SearchQuery, pinned = false): Promise<SmartAlbumDto> {
    if (!name.trim()) throw Object.assign(new Error("ad gerekli"), { code: "INVALID" });
    const a = { id: this.nextId++, name: name.trim(), pinned };
    this.albums.push(a);
    return a;
  }

  async deleteSmartAlbum(id: number): Promise<void> {
    this.albums = this.albums.filter((a) => a.id !== id);
  }

  private manual: AlbumDto[] = [];
  private albumMedia = new Map<number, Set<number>>();

  private manualAlbum(id: number): AlbumDto {
    const a = this.manual.find((x) => x.id === id);
    if (!a) throw Object.assign(new Error(`albüm ${id} yok`), { code: "NOT_FOUND" });
    return a;
  }

  private checkName(name: string, except?: number): string {
    const n = name.trim();
    if (!n) throw Object.assign(new Error("albüm adı boş olamaz"), { code: "INVALID" });
    if (this.manual.some((a) => a.id !== except && a.name.toLocaleLowerCase("tr") === n.toLocaleLowerCase("tr"))) {
      throw Object.assign(new Error(`"${n}" adlı bir albüm zaten var`), { code: "INVALID" });
    }
    return n;
  }

  async createAlbum(name: string): Promise<AlbumDto> {
    const a = { id: this.nextId++, name: this.checkName(name), mediaCount: 0 };
    this.manual.push(a);
    this.albumMedia.set(a.id, new Set());
    return { ...a };
  }

  async renameAlbum(id: number, name: string): Promise<AlbumDto> {
    const a = this.manualAlbum(id);
    a.name = this.checkName(name, id);
    return { ...a, mediaCount: this.albumMedia.get(id)?.size ?? 0 };
  }

  async deleteAlbum(id: number): Promise<void> {
    this.manualAlbum(id);
    this.manual = this.manual.filter((a) => a.id !== id);
    this.albumMedia.delete(id);
  }

  async addToAlbum(id: number, ids: number[]): Promise<number> {
    this.manualAlbum(id);
    const set = this.albumMedia.get(id) ?? new Set<number>();
    const before = set.size;
    for (const m of ids) set.add(m);
    this.albumMedia.set(id, set);
    return set.size - before;
  }

  async removeFromAlbum(id: number, ids: number[]): Promise<number> {
    const set = this.albumMedia.get(id);
    if (!set) return 0;
    let n = 0;
    for (const m of ids) if (set.delete(m)) n++;
    return n;
  }

  // ───────────────────────────── kişiler ─────────────────────────────

  private faceRef(f: MockFace): FaceRef {
    const it = this.items[f.mediaId - 1];
    return {
      faceId: f.faceId,
      mediaId: f.mediaId,
      hash: it?.hash ?? "",
      aspect: it?.aspect ?? 1.5,
      bbox: { x: 0.4, y: 0.25, w: 0.18, h: 0.27 },
    };
  }

  private card(clusters: MockCluster[], person: number | null): PersonCard {
    const ids = new Set(clusters.map((c) => c.id));
    const faces = this.faces.filter((f) => ids.has(f.cluster));
    const biggest = [...clusters].sort(
      (a, b) => this.faces.filter((f) => f.cluster === b.id).length - this.faces.filter((f) => f.cluster === a.id).length,
    )[0];
    return {
      personId: person,
      clusterId: biggest?.id ?? null,
      name: person === null ? null : (this.persons.get(person) ?? null),
      faceCount: faces.length,
      photoCount: new Set(faces.map((f) => f.mediaId)).size,
      cover: faces[0] ? this.faceRef(faces[0]) : null,
    };
  }

  async listPeople(): Promise<PeopleDto> {
    const named = [...this.persons.keys()].map((p) => this.card(this.clusters.filter((c) => c.person === p && !c.ignored), p));
    const unnamed = this.clusters
      .filter((c) => c.person === null && !c.ignored && this.faces.some((f) => f.cluster === c.id))
      .map((c) => this.card([c], null));
    return {
      named: named.sort((a, b) => b.photoCount - a.photoCount),
      unnamed: unnamed.sort((a, b) => b.faceCount - a.faceCount),
      ignored: this.clusters.filter((c) => c.ignored).length,
    };
  }

  async personFaces(target: { person?: number; cluster?: number }, limit = 500): Promise<FaceRef[]> {
    const ids = new Set(
      this.clusters
        .filter((c) => (target.person !== undefined ? c.person === target.person : c.id === target.cluster))
        .map((c) => c.id),
    );
    return this.faces.filter((f) => ids.has(f.cluster)).slice(0, limit).map((f) => this.faceRef(f));
  }

  private personByName(name: string): number {
    const trimmed = name.trim();
    if (!trimmed) throw Object.assign(new Error("ad gerekli"), { code: "INVALID" });
    const hit = [...this.persons].find(([, n]) => n.toLocaleLowerCase("tr") === trimmed.toLocaleLowerCase("tr"));
    if (hit) return hit[0];
    const id = this.nextId++;
    this.persons.set(id, trimmed);
    return id;
  }

  async nameCluster(cluster: number, name: string): Promise<number> {
    const p = this.personByName(name);
    for (const c of this.clusters) if (c.id === cluster) c.person = p;
    return p;
  }

  async renamePerson(person: number, name: string): Promise<number> {
    const trimmed = name.trim();
    const other = [...this.persons].find(([id, n]) => id !== person && n.toLocaleLowerCase("tr") === trimmed.toLocaleLowerCase("tr"));
    if (other) {
      await this.mergePersons(other[0], [person]);
      return other[0];
    }
    this.persons.set(person, trimmed);
    return person;
  }

  async mergeClusters(into: number, from: number[]): Promise<void> {
    for (const f of this.faces) if (from.includes(f.cluster)) f.cluster = into;
    this.clusters = this.clusters.filter((c) => !from.includes(c.id) || c.id === into);
  }

  async mergePersons(into: number, from: number[]): Promise<void> {
    for (const c of this.clusters) if (c.person !== null && from.includes(c.person)) c.person = into;
    for (const p of from) if (p !== into) this.persons.delete(p);
  }

  async moveFace(face: number, cluster: number): Promise<void> {
    const f = this.faces.find((x) => x.faceId === face);
    if (f) f.cluster = cluster;
  }

  async assignFace(face: number, person: number): Promise<void> {
    const c = this.clusters.find((x) => x.person === person);
    if (c) await this.moveFace(face, c.id);
  }

  async detachFace(face: number): Promise<number> {
    const id = this.nextId++;
    this.clusters.push({ id, person: null, ignored: false });
    await this.moveFace(face, id);
    return id;
  }

  async rejectFace(face: number): Promise<void> {
    this.faces = this.faces.filter((f) => f.faceId !== face);
  }

  async ignoreCluster(cluster: number, ignored: boolean): Promise<void> {
    for (const c of this.clusters) if (c.id === cluster) c.ignored = ignored;
  }

  // ───────────────────────────── yerler ─────────────────────────────

  async placePins(): Promise<PlacePin[]> {
    const n = MOCK_PLACES.length;
    return MOCK_PLACES.map((p, at) => {
      const media = this.items.filter((i) => i.id % n === at);
      return { ...p, count: media.length, cover: media[0]?.hash ?? null };
    }).sort((a, b) => b.count - a.count);
  }

  // ───────────────────────────── yapay zekâ temaları ve temizlik ─────────────────────────────

  async listThemes(): Promise<ThemeGroupDto[]> {
    const active = this.activeItems();
    if (active.length === 0) return [];
    const byTheme = new Map<string, { titleTr: string; priority: number; items: TileItem[] }>();
    for (const [key, titleTr, priority] of MockBackend.MOCK_EVENT_THEMES) {
      byTheme.set(key, { titleTr, priority, items: [] });
    }
    for (const ev of this.events) {
      if (!ev.category) continue;
      const bucket = byTheme.get(ev.category);
      if (!bucket) continue;
      for (const id of this.eventMedia.get(ev.id) ?? []) {
        const it = this.items[id - 1];
        if (it && !it.trashed && !it.archived && !this.purgedIds.has(it.id)) {
          bucket.items.push(it);
        }
      }
    }
    const groups: ThemeGroupDto[] = [];
    for (const [key, { titleTr, priority, items }] of byTheme.entries()) {
      const seen = new Set<number>();
      const unique = items.filter((it) => {
        if (seen.has(it.id)) return false;
        seen.add(it.id);
        return true;
      });
      if (unique.length === 0) continue;
      const cover = unique[0];
      groups.push({
        key,
        titleTr,
        priority,
        count: unique.length,
        coverHash: cover?.hash ?? "",
        mediaIds: unique.map((it) => it.id),
      });
    }
    return groups.sort((a, b) => b.priority - a.priority || b.count - a.count || a.key.localeCompare(b.key));
  }

  async listCleanup(): Promise<CleanupGroupDto[]> {
    const activeById = new Map(this.activeItems().map((it) => [it.id, it]));
    const pickIds = (ids: number[]): TileItem[] =>
      ids.map((id) => activeById.get(id)).filter((x): x is TileItem => x !== undefined);
    const makeGroup = (
      key: string,
      titleTr: string,
      items: TileItem[],
      prefix: string,
      reason: string,
      w: number,
      h: number,
      size: number,
    ): CleanupGroupDto | null => {
      if (items.length === 0) return null;
      return {
        key,
        titleTr,
        count: items.length,
        totalBytes: items.length * size,
        items: items.map((it, idx) => ({
          id: it.id,
          hash: it.hash,
          fileName: `${prefix}_${idx + 1}.jpg`,
          sizeBytes: size,
          width: w,
          height: h,
          takenAtUtc: it.takenAtUtc * 1000,
          reason,
        })),
      };
    };
    return [
      makeGroup(
        "screenshots",
        "Ekran Görüntüleri",
        pickIds(this.cleanupIds.screenshots),
        "Screenshot_2025",
        "screenshot_name",
        1080,
        2400,
        420_000,
      ),
      makeGroup(
        "utility_clutter",
        "Belge, Malzeme ve Kayıtlar",
        pickIds(this.cleanupIds.utility_clutter),
        "malzeme_kayit",
        "utility_keyword",
        3000,
        2000,
        1_800_000,
      ),
      makeGroup(
        "low_quality",
        "Kalitesiz ve Bulanık",
        pickIds(this.cleanupIds.low_quality),
        "IMG_bulanik",
        "low_resolution",
        320,
        240,
        21_000,
      ),
    ].filter((g): g is CleanupGroupDto => g !== null);
  }

  // ───────────────────────────── etkinlikler ─────────────────────────────

  async listEvents(): Promise<EventCard[]> {
    return this.events.filter((e) => e.count > 0).map((e) => ({ ...e }));
  }

  async reclusterEvents(): Promise<EventCard[]> {
    this.refreshEvents();
    return this.listEvents();
  }

  private event(id: number): EventCard {
    const e = this.events.find((x) => x.id === id);
    if (!e) throw Object.assign(new Error("etkinlik bulunamadı"), { code: "NOT_FOUND" });
    return e;
  }

  async renameEvent(id: number, title: string): Promise<EventCard> {
    const e = this.event(id);
    if (!title.trim()) throw Object.assign(new Error("başlık gerekli"), { code: "INVALID" });
    e.title = title.trim();
    e.locked = true;
    return { ...e };
  }

  async excludeFromEvent(id: number, media: number[]): Promise<EventCard> {
    const e = this.event(id);
    this.eventMedia.set(id, (this.eventMedia.get(id) ?? []).filter((m) => !media.includes(m)));
    const fresh = this.eventCard(id, e.title, true, e.origin, e.category);
    Object.assign(e, fresh);
    return { ...e };
  }

  async setEventLocked(id: number, locked: boolean): Promise<EventCard> {
    const e = this.event(id);
    e.locked = locked;
    return { ...e };
  }

  // ───────────────────────────── yapay zekâ ─────────────────────────────

  private aiDto(): AiStatusDto {
    const n = this.activeItems().length;
    return {
      mode: "mock",
      reason: null,
      semantic: true,
      paused: this.paused,
      resourceMode: this.resourceMode,
      pending: { faces: 0, clip: 0, clustering: 0 },
      facesDone: n,
      clipDone: n,
      images: n,
    };
  }

  async aiStatus(): Promise<AiStatusDto> {
    return this.aiDto();
  }

  async setPaused(paused: boolean): Promise<AiStatusDto> {
    this.paused = paused;
    return this.aiDto();
  }

  async setResourceMode(mode: ResourceMode): Promise<AiStatusDto> {
    this.resourceMode = mode;
    return this.aiDto();
  }

  // ───────────────────────────── modeller ─────────────────────────────

  private modelStep = -1;
  private modelCancelled = false;

  private static readonly MODEL_FILES: [string, string, number, string | null][] = [
    ["scrfd_10g.onnx", "face_detect", 16_923_827, "InsightFace: yalnızca ticari olmayan araştırma kullanımı"],
    ["arcface_w600k_r50.onnx", "face_embed", 174_383_860, "InsightFace: yalnızca ticari olmayan araştırma kullanımı"],
    ["mclip_image.onnx", "clip_image", 351_000_000, "MIT (M-CLIP), OpenAI CLIP ViT-B/32"],
    ["mclip_text/model.onnx", "clip_text", 2_241_000_000, "MIT (M-CLIP), XLM-RoBERTa"],
    ["mclip_tokenizer.json", "tokenizer", 17_082_660, "MIT"],
    ["libonnxruntime.so", "runtime", 21_042_416, "MIT"],
  ];

  private modelsDto(): ModelsDto {
    const files = MockBackend.MODEL_FILES.map(([file, role, size, license], i) => ({
      file,
      role,
      state: (this.modelStep > i ? "verified" : "missing") as "verified" | "missing",
      size,
      sha256: hexHash(rng(i + 11)).slice(0, 64),
      license,
    }));
    const total = MockBackend.MODEL_FILES.length;
    const running = this.modelStep >= 0 && this.modelStep <= total && !this.modelCancelled;
    const cur = MockBackend.MODEL_FILES[Math.min(Math.max(this.modelStep, 0), total - 1)];
    const ready = files.slice(0, 5).every((f) => f.state === "verified");
    return {
      dir: "/home/oguz/.local/share/loupe/models",
      files,
      ready,
      runtime: files[5]?.state === "verified",
      onnxBuild: true,
      restartNeeded: ready,
      job: {
        running,
        source: running && cur ? cur[0] : null,
        phase: running ? "download" : null,
        done: running && cur ? Math.floor(cur[2] / 2) : 0,
        total: running && cur ? cur[2] : 0,
        installed: this.modelStep > total ? files.map((f) => f.file) : [],
        failed: [],
        error: this.modelCancelled ? "iptal edildi" : null,
      },
    };
  }

  async modelsStatus(): Promise<ModelsDto> {
    if (this.modelStep >= 0 && this.modelStep <= MockBackend.MODEL_FILES.length && !this.modelCancelled) this.modelStep++;
    return this.modelsDto();
  }

  async modelsInstall(): Promise<ModelsDto> {
    if (this.modelStep < 0 || this.modelCancelled) this.modelStep = Math.max(this.modelStep, 0);
    this.modelCancelled = false;
    return this.modelsDto();
  }

  async modelsCancel(): Promise<ModelsDto> {
    this.modelCancelled = true;
    return this.modelsDto();
  }

  /** Örnek kütüphane yer verisiyle gelir; indirme anında biter. */
  async geodataStatus(): Promise<GeoDataDto> {
    return {
      dir: "~/.local/share/loupe/geonames",
      ready: true,
      places: 214_632,
      dataset: "geonames-cities500-3f9a1c0d2b7e",
      withGps: 0,
      located: 0,
      job: { running: false, phase: null, done: 0, total: 0, assigned: 0, error: null },
    };
  }

  async geodataInstall(): Promise<GeoDataDto> {
    return this.geodataStatus();
  }

  // ───────────────────────────── Wi-Fi ─────────────────────────────

  async pairingQr(): Promise<PairingQrDto> {
    const token = hexHash(rng(this.nextId++)).slice(0, 32);
    let d = "";
    const r = rng(token.length + this.nextId);
    for (let y = 0; y < 25; y++) for (let x = 0; x < 25; x++) if (r() < 0.5) d += `M${x + 4},${y + 4}h1v1h-1z`;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 33 33" shape-rendering="crispEdges" role="img" aria-label="Eşleşme QR kodu"><rect width="33" height="33" fill="white"/><path d="${d}" fill="black"/></svg>`;
    return {
      uri: `https://192.168.1.20:48231/m#t=${token}`,
      svg,
      expiresAtMs: Date.now() + 60_000,
      ttlSecs: 60,
      addrs: ["192.168.1.20"],
      port: 48231,
      name: "Loupe masaüstü",
      fingerprint: hexHash(rng(7)).slice(0, 64).toUpperCase().match(/../g)!.join(":"),
    };
  }

  async cancelPairing(): Promise<void> {}

  async listDevices(): Promise<DeviceDto[]> {
    return this.devices.map((d) => ({ ...d }));
  }

  async revokeDevice(id: number): Promise<DeviceDto[]> {
    for (const d of this.devices) if (d.id === id) d.revoked = true;
    return this.listDevices();
  }

  async setConflictPolicy(id: number, policy: ConflictPolicy): Promise<DeviceDto[]> {
    for (const d of this.devices) if (d.id === id) d.conflictPolicy = policy;
    return this.listDevices();
  }

  // ───────────────────────────── bulut ─────────────────────────────

  private cloudStatus(): CloudTargetStatusDto[] {
    return this.targets.map((t) => ({
      id: t.id,
      name: t.name,
      provider: t.provider,
      encrypted: t.encrypted,
      state: !t.enabled ? "disabled" : t.encrypted && !this.encryption.configured ? "needs_setup" : "idle",
      pending: 0,
      synced: 0,
      lastError: null,
    }));
  }

  async cloudSettings(): Promise<CloudSettingsDto> {
    return {
      targets: this.targets.map((t) => ({ ...t })),
      globalBandwidthMbps: this.globalBandwidth,
      encryption: { ...this.encryption },
      secretBackend: "file",
    };
  }

  async saveCloudTarget(id: number | null, input: CloudTargetInput): Promise<CloudSettingsDto> {
    if (!input.name.trim()) throw Object.assign(new Error("ad gerekli"), { code: "INVALID" });
    const existing = id === null ? undefined : this.targets.find((t) => t.id === id);
    if (existing && existing.provider !== input.provider) {
      throw Object.assign(new Error("sağlayıcı değiştirilemez"), { code: "INVALID" });
    }
    const t: CloudTargetDto = {
      id: existing?.id ?? this.nextId++,
      name: input.name.trim(),
      provider: input.provider,
      config: { ...input.config },
      keyPrefix: input.keyPrefix ?? "loupe/",
      encrypted: input.encrypted ?? true,
      bandwidthMbps: input.bandwidthMbps ?? null,
      enabled: input.enabled ?? true,
      hasCredentials: input.provider === "local" || Boolean(input.secret) || (existing?.hasCredentials ?? false),
      user: input.user ?? existing?.user ?? null,
    };
    this.targets = existing ? this.targets.map((x) => (x.id === t.id ? t : x)) : [...this.targets, t];
    return this.cloudSettings();
  }

  async setCloudTargetEnabled(id: number, enabled: boolean): Promise<CloudSettingsDto> {
    for (const t of this.targets) if (t.id === id) t.enabled = enabled;
    return this.cloudSettings();
  }

  async deleteCloudTarget(id: number): Promise<CloudSettingsDto> {
    this.targets = this.targets.filter((t) => t.id !== id);
    return this.cloudSettings();
  }

  async setGlobalBandwidth(mbps: number | null): Promise<CloudSettingsDto> {
    this.globalBandwidth = mbps;
    return this.cloudSettings();
  }

  async startCloudSync(): Promise<CloudTargetStatusDto[]> {
    return this.cloudStatus();
  }

  async generateRecoveryKey(): Promise<RecoveryDraftDto> {
    const r = rng(this.nextId++);
    const body = Array.from({ length: 59 }, () => BASE32[Math.floor(r() * 32)]).join("");
    const groups = body.match(/.{1,4}/g) ?? [];
    this.draft = {
      prefix: "AGE-SECRET-KEY-1",
      groups,
      secret: `AGE-SECRET-KEY-1${body}`,
      recipient: `age1${body.slice(0, 58).toLowerCase()}`,
      challenge: [2, 7, 11],
      replaces: this.encryption.configured,
    };
    return { ...this.draft };
  }

  async exportRecoveryKey(): Promise<string | null> {
    return this.draft ? "/home/oguz/loupe-kurtarma-anahtari.txt" : null;
  }

  async confirmRecoveryKey(answers: RecoveryAnswer[]): Promise<EncryptionDto> {
    const d = this.draft;
    if (!d) throw Object.assign(new Error("bekleyen kurtarma anahtarı yok"), { code: "INVALID" });
    const ok = d.challenge.every((g) => answers.find((a) => a.group === g)?.value.trim().toUpperCase() === d.groups[g]);
    if (!ok) throw Object.assign(new Error("gruplar eşleşmiyor"), { code: "INVALID" });
    this.encryption = {
      configured: true,
      recipient: d.recipient,
      fingerprint: d.recipient.slice(0, 16),
      deviceKey: true,
      createdAt: Date.now(),
    };
    this.draft = null;
    return { ...this.encryption };
  }

  async cancelRecoveryKey(): Promise<void> {
    this.draft = null;
  }

  async checkRecoveryKey(key: string): Promise<boolean> {
    if (!this.encryption.configured) throw Object.assign(new Error("kurtarma anahtarı kurulmamış"), { code: "INVALID" });
    const body = key.replace(/\s+/g, "").toUpperCase().replace(/^AGE-SECRET-KEY-1/, "");
    return `age1${body.slice(0, 58).toLowerCase()}` === this.encryption.recipient;
  }

  // ───────────────────────────── doğrulama ─────────────────────────────

  async verifyLibrary(library?: number): Promise<number[]> {
    const libs = this.libraries.filter((l) => l.state === "online" && (library === undefined || l.id === library));
    const now = Date.now();
    for (const l of libs) {
      this.runs.unshift({
        id: this.nextId++,
        libraryId: l.id,
        library: l.name,
        trigger: "manual",
        state: "done",
        total: this.items.length,
        checked: this.items.length,
        ok: this.items.length - 1,
        missing: 0,
        mismatched: 1,
        unreadable: 0,
        bytesRead: this.items.length * 4_204_331,
        startedAt: now,
        finishedAt: now + 1000,
      });
    }
    return libs.map((l) => l.id);
  }

  async cancelVerify(): Promise<number> {
    return 0;
  }

  async verifyRuns(limit = 10): Promise<VerifyRunDto[]> {
    return this.runs.slice(0, limit).map((r) => ({ ...r }));
  }

  /** Gerçek küçük resim yok: hash'ten türetilmiş sakin ton. */
  thumbUrl(_size: ImageSize, hash: string): string {
    const h = Number.parseInt(hash.slice(0, 2), 16) || 0;
    const r = 46 + (h % 70);
    const g = 52 + ((h * 3) % 70);
    const b = 66 + ((h * 7) % 75);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="4" height="3"><rect width="4" height="3" fill="rgb(${r},${g},${b})"/></svg>`;
    return `data:image/svg+xml,${encodeURIComponent(svg)}`;
  }
}
