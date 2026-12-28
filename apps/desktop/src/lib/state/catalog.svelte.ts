/**
 * Katalog durumu (Svelte 5 runes). Tek kaynak: görünüm, zaman çizelgesi
 * sayfaları, seçim, tema, anılar, panel durumları ve kişisel düzenlemeler.
 */
import { DEFAULT_ZOOM, ROW_HEIGHTS, type ZoomLevel } from "../design/layout";
import type { Backend } from "../api/backend";
import type {
  AiStatusDto,
  Arrange,
  EditStateDto,
  ExternalEditorDto,
  Grouping,
  InspectorDetail,
  MediaPatchRequest,
  MemoryCardDto,
  Section,
  SidebarDto,
  SortKey,
  StatusDto,
  TileItem,
  View,
} from "../api/types";
import type { JustifiedLayout } from "../layout/justified";
import { neighbor } from "../layout/virtual";
import { type Action, patchRequestFor } from "./keymap";
import { t } from "../i18n";

/** İlk sayfa küçük (ilk ekran hızlı), sonrakiler çekirdeğin üst sınırında. */
export const FIRST_PAGE = 600;
export const PAGE = 5000;

export type Theme = "dark" | "light";
const THEME_KEY = "loupe.theme";

function loadTheme(): Theme {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === "light" || saved === "dark") return saved;
  } catch {
    // Varsayılan koyu tema.
  }
  return "dark";
}

function applyTheme(theme: Theme): void {
  if (typeof document !== "undefined") {
    document.documentElement.dataset.theme = theme;
  }
}

export function sameView(a: View, b: View): boolean {
  if (a.kind === "search" || b.kind === "search") {
    return a.kind === b.kind && JSON.stringify("query" in a ? a.query : null) === JSON.stringify("query" in b ? b.query : null);
  }
  if (a.kind === "memory" || b.kind === "memory") {
    return a.kind === b.kind && JSON.stringify("ids" in a ? a.ids : null) === JSON.stringify("ids" in b ? b.ids : null);
  }
  return a.kind === b.kind && ("id" in a ? a.id : null) === ("id" in b ? b.id : null);
}

/** Izgara yerine kendi tam sayfası olan görünümler. */
export function isPageView(v: View): boolean {
  return (
    v.kind === "explore" ||
    v.kind === "people" ||
    v.kind === "events" ||
    v.kind === "duplicates" ||
    v.kind === "cleanup"
  );
}

export interface Heading {
  title: string;
  subtitle?: string | null;
  input?: string;
}

export type Overlay = "palette" | "wifi" | "settings" | "trash" | "empty_trash" | "import" | "album" | null;
export type SettingsTab = "libraries" | "phone" | "cloud" | "encryption" | "verify" | "ai";

export const DEFAULT_ARRANGE: Arrange = { sort: "taken", dir: "desc", grouping: "day" };
const ARRANGE_KEY = "loupe.arrange";
const VALID_SORTS: readonly SortKey[] = ["taken", "added", "name", "size"];

/** Tarihe göre olmayan sıralamalar kendi bölümlerini kurar; gruplama uygulanmaz. */
export function groupable(a: Arrange): boolean {
  return a.sort === "taken" || a.sort === "added";
}

function loadArrange(): Arrange {
  try {
    const raw = localStorage.getItem(ARRANGE_KEY);
    if (!raw) return DEFAULT_ARRANGE;
    const a = JSON.parse(raw) as Partial<Arrange>;
    const sort = a.sort && VALID_SORTS.includes(a.sort) ? a.sort : DEFAULT_ARRANGE.sort;
    return {
      sort,
      dir: a.dir ?? DEFAULT_ARRANGE.dir,
      grouping: a.grouping ?? DEFAULT_ARRANGE.grouping,
    };
  } catch {
    return DEFAULT_ARRANGE;
  }
}

/** Slayt gösterisi: gösterilecek öğe sırası (dizin) ve konum. */
export interface Slideshow {
  order: number[];
  pos: number;
  paused: boolean;
}

export interface SlideOptions {
  seconds: number;
  shuffle: boolean;
}

export const SLIDE_SECONDS = [3, 5, 10] as const;
export const DEFAULT_SLIDE: SlideOptions = { seconds: 5, shuffle: false };
const SLIDE_KEY = "loupe.slideshow";

function loadSlide(): SlideOptions {
  try {
    const s = JSON.parse(localStorage.getItem(SLIDE_KEY) ?? "{}") as Partial<SlideOptions>;
    return {
      seconds: SLIDE_SECONDS.includes(s.seconds as 3) ? (s.seconds as number) : DEFAULT_SLIDE.seconds,
      shuffle: s.shuffle === true,
    };
  } catch {
    return DEFAULT_SLIDE;
  }
}

/** Bilgi notu durum çubuğunda bu kadar kalır (ms). */
export const NOTICE_MS = 4000;

/** Yerler görünümünün biçimi ve haritanın çevrimiçi katmanı. */
export interface MapOptions {
  /** Yerler haritada mı (yoksa yer başlıklı ızgarada mı) gösterilir. */
  map: boolean;
  /** OpenStreetMap karoları: varsayılan kapalı, ağ isteği yapar. */
  osm: boolean;
}

export const DEFAULT_MAP: MapOptions = { map: true, osm: false };
const MAP_KEY = "loupe.map";

function loadMap(): MapOptions {
  try {
    const m = JSON.parse(localStorage.getItem(MAP_KEY) ?? "{}") as Partial<MapOptions>;
    return { map: m.map !== false, osm: m.osm === true };
  } catch {
    return DEFAULT_MAP;
  }
}

export class Catalog {
  view = $state<View>({ kind: "all" });
  theme = $state<Theme>("dark");
  sort = $state<Arrange["sort"]>(DEFAULT_ARRANGE.sort);
  dir = $state<Arrange["dir"]>(DEFAULT_ARRANGE.dir);
  grouping = $state<Grouping>(DEFAULT_ARRANGE.grouping);
  total = $state(0);
  loaded = $state(0);
  opened = $state(false);
  sections = $state.raw<Section[]>([]);
  rev = $state(0);
  aspectsRev = $state(0);
  selected = $state(-1);
  marked = $state.raw<ReadonlySet<number>>(new Set());
  private anchor = -1;
  inspectorOpen = $state(true);
  loupeOpen = $state(false);
  loupeActual = $state(false);
  /** Düzenleme ekranı seçili fotoğraf için açık. */
  editorOpen = $state(false);
  /** Kurulu dış düzenleyiciler (Darktable, GIMP); ilk istekte yüklenir. */
  editors = $state.raw<ExternalEditorDto[]>([]);
  zoom = $state<ZoomLevel>(DEFAULT_ZOOM);
  detail = $state.raw<InspectorDetail | null>(null);
  memories = $state.raw<MemoryCardDto[]>([]);
  sidebar = $state.raw<SidebarDto | null>(null);
  status = $state.raw<StatusDto | null>(null);
  error = $state<string | null>(null);
  notice = $state<string | null>(null);
  overlay = $state<Overlay>(null);
  settingsTab = $state<SettingsTab>("libraries");
  heading = $state.raw<Heading | null>(null);
  menu = $state.raw<{ x: number; y: number } | null>(null);
  slideshow = $state.raw<Slideshow | null>(null);
  slide = $state.raw<SlideOptions>(DEFAULT_SLIDE);
  mapOptions = $state.raw<MapOptions>(DEFAULT_MAP);
  /** Son düzen hesabının süresi (ms), durum çubuğunda. */
  layoutMs = $state(0);
  layout: JustifiedLayout | null = null;

  items: (TileItem | undefined)[] = [];
  aspects = new Float32Array(0);
  private loadToken = 0;
  private statusInFlight = false;
  private statusEpoch = 0;
  private sidebarInFlight = false;
  private detailTimer: ReturnType<typeof setTimeout> | undefined;
  private noticeTimer: ReturnType<typeof setTimeout> | undefined;

  readonly backend: Backend;

  constructor(backend: Backend) {
    this.backend = backend;
    const a = loadArrange();
    this.sort = a.sort;
    this.dir = a.dir;
    this.grouping = a.grouping;
    this.slide = loadSlide();
    this.theme = loadTheme();
    applyTheme(this.theme);
    this.mapOptions = loadMap();
  }

  setTheme(theme: Theme): void {
    this.theme = theme;
    applyTheme(theme);
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      // Oturum boyunca geçerli kalır.
    }
  }

  toggleTheme(): void {
    this.setTheme(this.theme === "dark" ? "light" : "dark");
  }

  /** Harita/ızgara ve OSM katmanı tercihi; saklanır. */
  setMap(patch: Partial<MapOptions>): void {
    this.mapOptions = { ...this.mapOptions, ...patch };
    try {
      localStorage.setItem(MAP_KEY, JSON.stringify(this.mapOptions));
    } catch {
      // Bu oturumda geçerli kalır.
    }
  }

  get arrange(): Arrange {
    return { sort: this.sort, dir: this.dir, grouping: this.grouping };
  }

  async setArrange(patch: Partial<Arrange>): Promise<void> {
    const next = { ...this.arrange, ...patch };
    this.sort = next.sort;
    this.dir = next.dir;
    try {
      localStorage.setItem(ARRANGE_KEY, JSON.stringify(next));
    } catch {
      // Saklanamazsa bu oturumda geçerli kalır.
    }
    await this.open(this.view, next.grouping);
  }

  get targetRowHeight(): number {
    return ROW_HEIGHTS[this.zoom];
  }

  get selectedItem(): TileItem | undefined {
    void this.rev;
    return this.selected >= 0 ? this.items[this.selected] : undefined;
  }

  async refreshMemories(): Promise<void> {
    try {
      this.memories = await this.backend.listMemories();
    } catch {
      this.memories = [];
    }
  }

  /** Görünümü açar: sayfaları sırayla çeker, her sayfada düzen güncellenir. */
  async open(view: View, grouping: Grouping = this.grouping, heading: Heading | null = null): Promise<void> {
    const token = ++this.loadToken;
    const same = sameView(view, this.view);
    const keepId = same ? this.selectedItem?.id : undefined;
    if (!same || heading) this.heading = heading;
    if (!same) {
      this.clearMarks();
      this.stopSlideshow();
    }
    this.menu = null;
    this.view = view;
    this.grouping = grouping;
    this.error = null;
    if (view.kind === "all") void this.refreshMemories();
    if (isPageView(view)) {
      this.items = [];
      this.aspects = new Float32Array(0);
      this.total = 0;
      this.loaded = 0;
      this.sections = [];
      this.selected = -1;
      this.detail = null;
      this.opened = true;
      this.closeLoupe();
      this.rev++;
      this.aspectsRev++;
      return;
    }
    try {
      const order = { sort: this.sort, dir: this.dir, grouping };
      let first = await this.backend.timelineSlice({ view, ...order, offset: 0, limit: FIRST_PAGE });
      if (token !== this.loadToken) return;
      this.items = new Array(first.total);
      this.aspects = new Float32Array(first.total).fill(1.5);
      this.total = first.total;
      this.sections = first.sections;
      this.loaded = 0;
      this.opened = true;
      this.selected = -1;
      this.detail = null;
      for (;;) {
        first.items.forEach((it, k) => {
          this.items[first.offset + k] = it;
          this.aspects[first.offset + k] = it.aspect;
        });
        this.loaded = Math.min(this.total, first.offset + first.items.length);
        this.rev++;
        this.aspectsRev++;
        if (this.selected < 0 && this.total > 0) {
          const keep = keepId === undefined ? -1 : this.items.findIndex((i) => i?.id === keepId);
          if (keep >= 0 || keepId === undefined) this.select(Math.max(0, keep));
        }
        if (this.loaded >= this.total || first.items.length === 0) break;
        first = await this.backend.timelineSlice({ view, ...order, offset: this.loaded, limit: PAGE });
        if (token !== this.loadToken) return;
      }
      if (this.selected < 0 && this.total > 0) this.select(0);
    } catch (e) {
      if (token === this.loadToken) this.error = e instanceof Error ? e.message : String(e);
    }
  }

  private sidebarQueued = false;

  async refreshSidebar(): Promise<void> {
    if (this.sidebarInFlight) {
      this.sidebarQueued = true;
      return;
    }
    this.sidebarInFlight = true;
    try {
      do {
        this.sidebarQueued = false;
        this.sidebar = await this.backend.sidebar();
      } while (this.sidebarQueued);
    } catch (e) {
      this.error = e instanceof Error ? e.message : String(e);
    } finally {
      this.sidebarInFlight = false;
    }
  }

  async refreshStatus(): Promise<void> {
    if (this.statusInFlight) return;
    this.statusInFlight = true;
    const epoch = this.statusEpoch;
    try {
      const next = await this.backend.status();
      if (epoch === this.statusEpoch) {
        this.status = next;
      }
    } catch {
      // Durum çubuğu bir sonraki yoklamada yenilenir.
    } finally {
      this.statusInFlight = false;
    }
  }

  /** Kullanıcı AI duraklatma veya kaynak modunu değiştirdiğinde eski yoklamaların geri ezmesini engeller. */
  applyAiStatus(ai: AiStatusDto): void {
    this.statusEpoch++;
    if (this.status) {
      this.status = {
        ...this.status,
        ai,
        workers: ai.paused ? "paused" : this.status.workers === "paused" ? "running" : this.status.workers,
      };
    }
  }

  openSettings(tab: SettingsTab): void {
    this.settingsTab = tab;
    this.overlay = "settings";
  }

  flash(message: string): void {
    this.error = null;
    this.notice = message;
    clearTimeout(this.noticeTimer);
    this.noticeTimer = setTimeout(() => (this.notice = null), NOTICE_MS);
  }

  fail(e: unknown): void {
    this.error = e instanceof Error ? e.message : String(e);
  }

  select(idx: number): void {
    if (idx < 0 || idx >= this.total) return;
    this.selected = idx;
    this.scheduleDetail();
  }

  /** Karonun sol üstündeki seçim dairesine tıklama (çoklu seçim aç/kapa). */
  toggleMark(idx: number): void {
    const it = this.items[idx];
    if (!it) return;
    const next = new Set(this.marked);
    if (next.has(it.id)) next.delete(it.id);
    else next.add(it.id);
    this.marked = next;
    this.anchor = idx;
    this.select(idx);
  }

  /** Fare tıklaması: Ctrl/⌘ ekler-çıkarır, Shift aralık seçer, düz tık işaretleri temizler. */
  clickSelect(idx: number, mods: { toggle: boolean; range: boolean }): void {
    const it = this.items[idx];
    if (!it) return;
    if (mods.range && this.anchor >= 0) {
      const next = new Set(this.marked);
      const [a, b] = this.anchor < idx ? [this.anchor, idx] : [idx, this.anchor];
      for (let i = a; i <= b; i++) {
        const x = this.items[i];
        if (x) next.add(x.id);
      }
      this.marked = next;
    } else if (mods.toggle) {
      const next = new Set(this.marked);
      if (next.size === 0 && this.selectedItem && this.selectedItem.id !== it.id) next.add(this.selectedItem.id);
      if (next.has(it.id)) next.delete(it.id);
      else next.add(it.id);
      this.marked = next;
      this.anchor = idx;
    } else {
      this.clearMarks();
      this.anchor = idx;
    }
    this.select(idx);
  }

  clearMarks(): void {
    if (this.marked.size > 0) this.marked = new Set();
    this.anchor = -1;
  }

  targetIds(): number[] {
    if (this.marked.size > 0) return [...this.marked];
    const it = this.selectedItem;
    return it ? [it.id] : [];
  }

  private scheduleDetail(): void {
    clearTimeout(this.detailTimer);
    if (!this.inspectorOpen) return;
    this.detailTimer = setTimeout(() => void this.loadDetail(), 60);
  }

  async loadDetail(): Promise<void> {
    const it = this.selectedItem;
    if (!it) {
      this.detail = null;
      return;
    }
    try {
      const d = await this.backend.inspectorDetail(it.id);
      if (this.selectedItem?.id === d.id) this.detail = d;
    } catch (e) {
      this.error = e instanceof Error ? e.message : String(e);
    }
  }

  dispatch(action: Action): boolean {
    switch (action.type) {
      case "move": {
        if (this.total === 0) return true;
        if (this.selected < 0) {
          this.select(0);
          return true;
        }
        if (this.layout && this.layout.rects.length / 4 === this.total) {
          this.select(neighbor(this.layout, this.selected, action.dir));
        } else if (action.dir === "left" || action.dir === "right") {
          this.select(Math.min(this.total - 1, Math.max(0, this.selected + (action.dir === "left" ? -1 : 1))));
        }
        return true;
      }
      case "favorite":
        this.toggleFavorite();
        return true;
      case "archive":
        void this.toggleArchive();
        return true;
      case "slideshow":
        this.startSlideshow();
        return true;
      case "edit":
        this.openEditor();
        return true;
      case "inspector":
        this.inspectorOpen = !this.inspectorOpen;
        if (this.inspectorOpen) this.scheduleDetail();
        return true;
      case "loupe":
        if (this.loupeOpen) this.closeLoupe();
        else if (this.selectedItem) this.loupeOpen = true;
        return true;
      case "loupeZoom":
        if (!this.selectedItem?.video) this.loupeActual = !this.loupeActual;
        return true;
      case "close":
        if (!this.loupeOpen) {
          if (this.marked.size === 0) return false;
          this.clearMarks();
          return true;
        }
        this.closeLoupe();
        return true;
      case "selectAll": {
        const next = new Set<number>();
        for (const it of this.items) if (it) next.add(it.id);
        this.marked = next;
        return true;
      }
      case "trash":
        if (this.targetIds().length > 0) this.overlay = "trash";
        return true;
      case "zoom": {
        const z = Math.min(ROW_HEIGHTS.length - 1, Math.max(0, this.zoom + action.delta)) as ZoomLevel;
        this.zoom = z;
        return true;
      }
      case "palette":
        this.overlay = this.overlay === "palette" ? null : "palette";
        return true;
    }
  }

  toggleFavorite(ids: number[] = this.targetIds()): void {
    if (ids.length === 0) return;
    const want = new Set(ids);
    const all = this.items.every((it) => !it || !want.has(it.id) || it.favorite);
    void this.patchMedia({ ids, favorite: !all });
  }

  allFavorite(ids: number[] = this.targetIds()): boolean {
    void this.rev;
    if (ids.length === 0) return false;
    const want = new Set(ids);
    return this.items.every((it) => !it || !want.has(it.id) || it.favorite);
  }

  allArchived(ids: number[] = this.targetIds()): boolean {
    void this.rev;
    if (ids.length === 0) return false;
    const want = new Set(ids);
    return this.items.every((it) => !it || !want.has(it.id) || it.archived);
  }

  async toggleArchive(ids: number[] = this.targetIds()): Promise<void> {
    if (ids.length === 0) return;
    const nextArchived = !this.allArchived(ids);
    await this.patchMedia({ ids, archived: nextArchived });
    this.clearMarks();
    await this.open(this.view);
    await this.refreshSidebar();
    this.flash(t(nextArchived ? "app.archived" : "app.unarchived", { n: ids.length }));
  }

  async saveDescription(id: number, description: string): Promise<void> {
    await this.patchMedia({ ids: [id], description });
    this.flash(t("insp.descriptionSaved"));
  }

  async softTrash(ids: number[] = this.targetIds()): Promise<void> {
    if (ids.length === 0) return;
    try {
      const n = await this.backend.trashMedia(ids);
      this.clearMarks();
      if (this.loupeOpen && this.total <= n) this.closeLoupe();
      await this.open(this.view);
      await this.refreshSidebar();
      await this.refreshStatus();
      this.flash(t("app.trashed", { n }));
    } catch (e) {
      this.fail(e);
    }
  }

  async restore(ids: number[] = this.targetIds()): Promise<void> {
    if (ids.length === 0) return;
    try {
      const n = await this.backend.restoreMedia(ids);
      this.clearMarks();
      await this.open(this.view);
      await this.refreshSidebar();
      await this.refreshStatus();
      this.flash(t("app.restored", { n }));
    } catch (e) {
      this.fail(e);
    }
  }

  async purge(ids: number[] = this.targetIds()): Promise<void> {
    if (ids.length === 0) return;
    try {
      const r = await this.backend.purgeMedia(ids);
      this.clearMarks();
      if (this.loupeOpen && this.total <= r.trashed) this.closeLoupe();
      await this.open(this.view);
      await this.refreshSidebar();
      await this.refreshStatus();
      const local = r.loupeTrash > 0 ? t("app.trashLocal", { n: r.loupeTrash, dir: r.loupeTrashDir ?? "" }) : "";
      if (r.failed.length > 0) {
        this.error = t("app.trashPartial", { n: r.trashed, failed: r.failed.length, reason: r.failed[0]?.reason ?? "" });
      } else {
        this.flash(t("app.purged", { n: r.trashed }) + local);
      }
    } catch (e) {
      this.fail(e);
    }
  }

  async emptyTrash(): Promise<void> {
    try {
      const r = await this.backend.emptyTrash();
      this.clearMarks();
      this.closeLoupe();
      await this.open(this.view);
      await this.refreshSidebar();
      await this.refreshStatus();
      this.flash(t("app.trashEmptied", { n: r.trashed }));
    } catch (e) {
      this.fail(e);
    }
  }

  async addToAlbum(id: number, ids: number[] = this.targetIds()): Promise<void> {
    if (ids.length === 0) return;
    try {
      const added = await this.backend.addToAlbum(id, ids);
      await this.refreshSidebar();
      await this.loadDetail();
      const name = this.sidebar?.albums.find((a) => a.id === id)?.name ?? t("catalog.album");
      const skipped = ids.length - added;
      this.flash(t("catalog.addedToAlbum", { n: added, name }) + (skipped > 0 ? t("catalog.alreadyIn", { n: skipped }) : ""));
    } catch (e) {
      this.fail(e);
    }
  }

  async removeFromAlbum(ids: number[] = this.targetIds()): Promise<void> {
    const v = this.view;
    if (v.kind !== "album" || ids.length === 0) return;
    try {
      const n = await this.backend.removeFromAlbum(v.id, ids);
      this.clearMarks();
      await this.open(v);
      await this.refreshSidebar();
      this.flash(t("catalog.removedFromAlbum", { n }));
    } catch (e) {
      this.fail(e);
    }
  }

  async reveal(id: number): Promise<void> {
    try {
      const dir = await this.backend.revealMedia(id);
      this.flash(t("catalog.folderOpened", { dir }));
    } catch (e) {
      this.fail(e);
    }
  }

  async openExternal(id: number): Promise<void> {
    try {
      await this.backend.openMedia(id);
    } catch (e) {
      this.fail(e);
    }
  }

  /** Seçili fotoğrafı düzenleme ekranında açar (videolar düzenlenmez). */
  openEditor(): void {
    const it = this.selectedItem;
    if (!it) return;
    this.menu = null;
    if (it.video) {
      this.flash(t("edit.noVideo"));
      return;
    }
    this.editorOpen = true;
  }

  /** Kaydedilen (ya da geri alınan) düzenleme ızgaraya ve Loupe'a yansır. */
  applyEdit(s: EditStateDto): void {
    const k = this.items.findIndex((it) => it?.id === s.id);
    const it = this.items[k];
    if (!it) return;
    it.edit = s.revision;
    if (Math.abs(it.aspect - s.aspect) > 1e-4) {
      it.aspect = s.aspect;
      this.aspects[k] = s.aspect;
      this.aspectsRev++;
    }
    this.rev++;
  }

  async loadEditors(): Promise<void> {
    try {
      this.editors = await this.backend.externalEditors();
    } catch {
      // Bulunamazsa menüde dış düzenleyici gösterilmez.
      this.editors = [];
    }
  }

  /** Orijinal dosyayı Darktable / GIMP'te açar. */
  async openIn(id: number, editor: ExternalEditorDto): Promise<void> {
    try {
      await this.backend.openInEditor(id, editor.id);
      this.flash(t("edit.openingIn", { name: editor.name }));
    } catch (e) {
      this.fail(e);
    }
  }

  /** Gösterinin sırası: işaretliler varsa yalnızca onlar, yoksa görünümün tamamı; `start` ilk sırada. */
  private slideOrder(start: number): number[] {
    let order: number[] = [];
    if (this.marked.size > 1) {
      this.items.forEach((it, k) => {
        if (it && this.marked.has(it.id)) order.push(k);
      });
    } else {
      order = Array.from({ length: this.total }, (_, k) => k);
    }
    const at = Math.max(0, order.indexOf(start));
    order = [...order.slice(at), ...order.slice(0, at)];
    if (this.slide.shuffle) {
      for (let i = order.length - 1; i > 1; i--) {
        const j = 1 + Math.floor(Math.random() * i);
        [order[i], order[j]] = [order[j] as number, order[i] as number];
      }
    }
    return order;
  }

  startSlideshow(): void {
    if (this.total === 0) return;
    this.menu = null;
    const order = this.slideOrder(Math.max(0, this.selected));
    if (order.length === 0) return;
    this.slideshow = { order, pos: 0, paused: false };
    this.select(order[0] as number);
    void this.backend.setFullscreen(true);
  }

  stopSlideshow(): void {
    if (!this.slideshow) return;
    this.slideshow = null;
    void this.backend.setFullscreen(false);
  }

  slideStep(delta: 1 | -1): void {
    const s = this.slideshow;
    if (!s) return;
    const pos = (s.pos + delta + s.order.length) % s.order.length;
    this.slideshow = { ...s, pos };
    this.select(s.order[pos] as number);
  }

  slidePause(paused = !this.slideshow?.paused): void {
    if (this.slideshow) this.slideshow = { ...this.slideshow, paused };
  }

  setSlide(patch: Partial<SlideOptions>): void {
    this.slide = { ...this.slide, ...patch };
    try {
      localStorage.setItem(SLIDE_KEY, JSON.stringify(this.slide));
    } catch {
      // Bu oturumda geçerli kalır.
    }
    const s = this.slideshow;
    if (s && patch.shuffle !== undefined) {
      const current = s.order[s.pos] as number;
      this.slideshow = { ...s, order: this.slideOrder(current), pos: 0 };
    }
  }

  slideKey(key: string): boolean {
    switch (key) {
      case "Escape":
        this.stopSlideshow();
        return true;
      case " ":
        this.slidePause();
        return true;
      case "ArrowRight":
        this.slideStep(1);
        return true;
      case "ArrowLeft":
        this.slideStep(-1);
        return true;
      case "f":
      case "F": {
        const it = this.selectedItem;
        if (it) this.toggleFavorite([it.id]);
        return true;
      }
      default:
        return false;
    }
  }

  closeLoupe(): void {
    this.loupeOpen = false;
    this.loupeActual = false;
  }

  /** İyimser güncelleme (favori, arşiv, açıklama); hata olursa geri alınır. */
  async patchMedia(req: MediaPatchRequest): Promise<void> {
    void patchRequestFor;
    const before = new Map<number, TileItem>();
    const index = new Map<number, number>();
    this.items.forEach((it, k) => {
      if (it && req.ids.includes(it.id)) {
        before.set(it.id, { ...it });
        index.set(it.id, k);
        if (req.favorite !== undefined) it.favorite = req.favorite;
        if (req.archived !== undefined) it.archived = req.archived;
      }
    });
    this.rev++;
    try {
      const results = await this.backend.updateMedia(req);
      for (const r of results) {
        const it = this.items[index.get(r.id) ?? -1];
        if (!it) continue;
        it.favorite = r.favorite;
        it.archived = r.archived;
      }
      if (this.detail && req.ids.includes(this.detail.id)) {
        const r = results.find((x) => x.id === this.detail?.id);
        if (r) {
          this.detail = {
            ...this.detail,
            favorite: r.favorite,
            archived: r.archived,
            description: r.description,
          };
        }
      }
      if (req.favorite !== undefined) void this.refreshSidebar();
    } catch (e) {
      for (const [id, prev] of before) {
        const k = index.get(id);
        if (k !== undefined) this.items[k] = prev;
      }
      this.error = e instanceof Error ? e.message : String(e);
    }
    this.rev++;
  }
}
