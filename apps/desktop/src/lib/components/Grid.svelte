<script lang="ts" module>
  import type { SyncState } from "../api/types";
  import type { ThumbClass } from "../design/layout";

  export interface Slot {
    idx: number;
    id: number | undefined;
    x: number;
    y: number;
    w: number;
    h: number;
    src: string;
    cls: ThumbClass;
    ready: boolean;
    favorite: boolean;
    video: boolean;
    duration: number | null;
    sync: SyncState;
  }

  const EMPTY: Slot = {
    idx: -1,
    id: undefined,
    x: 0,
    y: -10_000,
    w: 0,
    h: 0,
    src: "",
    cls: "sm",
    ready: false,
    favorite: false,
    video: false,
    duration: null,
    sync: "local",
  };

  /** Karo içeriğinin yatay iç boşluğu (px). */
  export const PAD = 12;
  /** Görünür alan değişince çekirdeğe öncelik bildirimi (ms). */
  export const PRIORITIZE_DEBOUNCE_MS = 50;
</script>

<script lang="ts">
  import RotateCcw from "@lucide/svelte/icons/rotate-ccw";
  import Trash2 from "@lucide/svelte/icons/trash-2";
  import { onDestroy, untrack } from "svelte";

  import { count } from "../format";
  import { coreText, t } from "../i18n";
  import type { JustifiedLayout } from "../layout/justified";
  import type { LayoutEngine } from "../layout/engine";
  import { ScrollSpeed, revealTop, thumbClass, visibleRange } from "../layout/virtual";
  import type { Catalog } from "../state/catalog.svelte";
  import MemoriesStrip from "./MemoriesStrip.svelte";
  import SelectionBar from "./SelectionBar.svelte";
  import Tile from "./Tile.svelte";
  import TimelineScrubber from "./TimelineScrubber.svelte";

  interface Props {
    catalog: Catalog;
    engine: LayoutEngine;
    onAddFolder?: () => void;
  }

  let { catalog, engine, onAddFolder }: Props = $props();

  let scroller = $state<HTMLDivElement>();
  let topHeader = $state<HTMLDivElement>();
  let topOffset = $state(0);
  let width = $state(0);
  let viewportHeight = $state(800);
  let scrollTopState = $state(0);
  let layout = $state.raw<JustifiedLayout | null>(null);
  let slots = $state.raw<Slot[]>([]);
  let headers = $state.raw<number[]>([]);

  const speed = new ScrollSpeed();
  let pool = 0;
  let frame = 0;
  let settleTimer: ReturnType<typeof setTimeout> | undefined;
  let prioTimer: ReturnType<typeof setTimeout> | undefined;
  let lastPrio = "";

  const showMemories = $derived(catalog.view.kind === "all" && catalog.memories.length > 0);
  const inTrash = $derived(catalog.view.kind === "trash" && catalog.total > 0);

  function anchor(): { idx: number; offset: number } | null {
    if (!layout || !scroller) return null;
    const top = Math.max(0, scroller.scrollTop - topOffset);
    const vh = scroller.clientHeight;
    const sel = catalog.selected;
    const ys = layout.rects;
    if (sel >= 0 && sel * 4 < ys.length) {
      const y = ys[sel * 4 + 1] as number;
      if (y >= top && y < top + vh) return { idx: sel, offset: y - top };
    }
    const r = visibleRange(layout, top, vh, 0);
    if (r.end <= r.start) return null;
    return { idx: r.start, offset: (ys[r.start * 4 + 1] as number) - top };
  }

  $effect(() => {
    void catalog.aspectsRev;
    const sections = catalog.sections.map((s) => ({ start: s.start, count: s.count }));
    const w = width - 2 * PAD;
    const ht = catalog.targetRowHeight;
    if (w <= 0) return;
    const keep = untrack(anchor);
    void engine
      .compute({ aspects: catalog.aspects, sections, width: w, targetHeight: ht })
      .then(({ layout: next, ms }) => {
        const geometryChanged = !layout || layout.width !== next.width || untrack(() => catalog.targetRowHeight) !== ht;
        layout = next;
        catalog.layout = next;
        catalog.layoutMs = ms;
        if (keep && geometryChanged && scroller && keep.idx * 4 < next.rects.length) {
          scroller.scrollTop = Math.max(0, (next.rects[keep.idx * 4 + 1] as number) + topOffset - keep.offset);
        }
        schedule();
      });
  });

  $effect(() => {
    void catalog.rev;
    untrack(schedule);
  });

  $effect(() => {
    const sel = catalog.selected;
    untrack(() => {
      if (!layout || !scroller || sel < 0) return;
      const localTop = Math.max(0, scroller.scrollTop - topOffset);
      const nextTop = revealTop(layout, sel, localTop, scroller.clientHeight);
      if (nextTop !== null) scroller.scrollTop = nextTop + topOffset;
      schedule();
    });
  });

  function schedule(): void {
    if (frame) return;
    frame = requestAnimationFrame(update);
  }

  function update(): void {
    frame = 0;
    const lay = layout;
    if (!lay || !scroller) return;
    topOffset = topHeader?.offsetHeight ?? 0;
    const rawTop = scroller.scrollTop;
    scrollTopState = rawTop;
    const vh = scroller.clientHeight;
    viewportHeight = vh;
    const top = Math.max(0, rawTop - topOffset);
    speed.sample(rawTop, performance.now(), vh);
    const fast = speed.fast;
    const range = visibleRange(lay, top, vh);
    const need = range.end - range.start;
    if (need > pool) pool = Math.max(need, Math.ceil(pool * 1.5), 64);
    const dpr = window.devicePixelRatio || 1;
    const prev = slots;
    const next: Slot[] = new Array(pool).fill(EMPTY);
    const rects = lay.rects;
    for (let idx = range.start; idx < range.end; idx++) {
      const k = idx % pool;
      const o = idx * 4;
      const h = rects[o + 3] as number;
      const cls = thumbClass(h, dpr);
      const item = catalog.items[idx];
      const old = prev.length === pool ? prev[k] : undefined;
      let src = "";
      if (item) {
        const url = catalog.backend.thumbUrl(cls, item.hash, item.edit);
        if (old && old.idx === idx && old.src) {
          src = fast ? old.src : url;
        } else {
          src = fast ? "" : url;
        }
      }
      next[k] = {
        idx,
        id: item?.id,
        x: (rects[o] as number) + PAD,
        y: rects[o + 1] as number,
        w: rects[o + 2] as number,
        h,
        src,
        cls,
        ready: item !== undefined,
        favorite: item?.favorite ?? false,
        video: item?.video ?? false,
        duration: item?.durationMs ?? null,
        sync: item?.sync ?? "local",
      };
    }
    slots = next;
    headers = range.headers;

    clearTimeout(settleTimer);
    if (fast) {
      settleTimer = setTimeout(() => {
        speed.reset();
        schedule();
      }, 120);
    }
    clearTimeout(prioTimer);
    prioTimer = setTimeout(() => prioritize(lay), PRIORITIZE_DEBOUNCE_MS);
  }

  function prioritize(lay: JustifiedLayout): void {
    if (!scroller || lay !== layout) return;
    const localTop = Math.max(0, scroller.scrollTop - topOffset);
    const r = visibleRange(lay, localTop, scroller.clientHeight, 0);
    const key = `${r.start}:${r.end}`;
    if (key === lastPrio) return;
    lastPrio = key;
    const ids: number[] = [];
    for (let i = r.start; i < r.end; i++) {
      const it = catalog.items[i];
      if (it) ids.push(it.id);
    }
    if (ids.length > 0) catalog.backend.prioritizeViewport(ids).catch(() => undefined);
  }

  function hit(e: MouseEvent): number {
    const el = (e.target as HTMLElement | null)?.closest<HTMLElement>("[data-idx]");
    return el ? Number(el.dataset.idx) : -1;
  }

  function onclick(e: MouseEvent): void {
    const idx = hit(e);
    if (idx >= 0) catalog.clickSelect(idx, { toggle: e.ctrlKey || e.metaKey, range: e.shiftKey });
  }

  function oncontextmenu(e: MouseEvent): void {
    const idx = hit(e);
    if (idx < 0) return;
    e.preventDefault();
    const it = catalog.items[idx];
    if (it && catalog.marked.has(it.id)) catalog.select(idx);
    else catalog.clickSelect(idx, { toggle: false, range: false });
    catalog.menu = { x: e.clientX, y: e.clientY };
  }

  function ondblclick(e: MouseEvent): void {
    const idx = hit(e);
    if (idx < 0) return;
    catalog.select(idx);
    catalog.loupeOpen = true;
  }

  function handleScrub(nextScrollTop: number): void {
    if (!scroller) return;
    scroller.scrollTop = nextScrollTop;
    schedule();
  }

  onDestroy(() => {
    cancelAnimationFrame(frame);
    clearTimeout(settleTimer);
    clearTimeout(prioTimer);
  });
</script>

<div class="relative flex h-full min-w-0 flex-1">
  <div
    bind:this={scroller}
    bind:clientWidth={width}
    class="relative h-full min-w-0 flex-1 overflow-y-auto bg-canvas"
    onscroll={schedule}
    role="grid"
    aria-label={t("grid.label")}
    aria-rowcount={layout?.rowTops.length ?? 0}
    tabindex="0"
  >
    {#if showMemories || inTrash}
      <div bind:this={topHeader}>
        {#if showMemories}
          <MemoriesStrip {catalog} memories={catalog.memories} />
        {/if}
        {#if inTrash}
          <div class="mx-3 mt-3 mb-1 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface px-4 py-2.5">
            <p class="text-xs text-ink-2">{t("trash.banner")}</p>
            <div class="flex items-center gap-2">
              {#if catalog.targetIds().length > 0}
                <button class="btn h-7 text-xs" onclick={() => void catalog.restore()}>
                  <RotateCcw size={13} strokeWidth={1.75} />{t("trash.restoreAll")}
                </button>
              {/if}
              <button
                class="btn h-7 border-danger/40 text-xs text-danger hover:border-danger hover:bg-danger-soft"
                onclick={() => (catalog.overlay = "empty_trash")}
              >
                <Trash2 size={13} strokeWidth={1.75} />{t("trash.emptyAction")}
              </button>
            </div>
          </div>
        {/if}
      </div>
    {/if}

    {#if catalog.opened && catalog.total === 0 && !catalog.error}
      <div class="flex h-full flex-col items-start justify-center gap-3 px-8">
        <p class="label">{t("grid.empty")}</p>
        <p class="max-w-96 text-sm text-ink-2">
          {t("grid.emptyHint")}
        </p>
        {#if onAddFolder && catalog.view.kind === "all"}
          <button class="btn btn-primary" onclick={onAddFolder}>{t("grid.addFolder")}</button>
        {/if}
      </div>
    {:else if layout}
      <!-- svelte-ignore a11y_click_events_have_key_events (klavye: App.svelte genel kısayolları) -->
      <div class="relative" style:height="{layout.height + PAD}px" {onclick} {ondblclick} {oncontextmenu} role="presentation">
        {#each headers as s (s)}
          {@const sec = catalog.sections[s]}
          {#if sec}
            <div
              class="absolute flex h-section items-end justify-between pb-2"
              style:transform="translate3d({PAD}px, {layout.headerTops[s]}px, 0)"
              style:width="{layout.width}px"
            >
              <span class="flex items-baseline gap-2">
                <span class="text-sm font-semibold text-ink">{coreText(sec.title)}</span>
                {#if sec.subtitle}<span class="text-xs text-ink-3">{coreText(sec.subtitle)}</span>{/if}
              </span>
              <span class="data text-2xs text-ink-3">{count(sec.count)}</span>
            </div>
          {/if}
        {/each}
        {#each slots as s, k (k)}
          {@const isMarked = s.id !== undefined && catalog.marked.has(s.id)}
          <Tile
            idx={s.idx}
            src={s.src}
            x={s.x}
            y={s.y}
            w={s.w}
            h={s.h}
            selected={s.idx >= 0 && (s.idx === catalog.selected || isMarked)}
            marked={isMarked}
            ready={s.ready}
            favorite={s.favorite}
            video={s.video}
            duration={s.duration}
            sync={s.sync}
            onToggleMark={(i) => catalog.toggleMark(i)}
          />
        {/each}
      </div>
    {/if}
  </div>

  {#if layout && catalog.total > 0}
    <TimelineScrubber
      sections={catalog.sections}
      {layout}
      scrollTop={scrollTopState}
      {viewportHeight}
      {topOffset}
      onScrub={handleScrub}
    />
  {/if}

  <SelectionBar {catalog} />
</div>
