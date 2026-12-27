<script lang="ts">
  import Archive from "@lucide/svelte/icons/archive";
  import ArchiveRestore from "@lucide/svelte/icons/archive-restore";
  import ChevronLeft from "@lucide/svelte/icons/chevron-left";
  import ChevronRight from "@lucide/svelte/icons/chevron-right";
  import ExternalLink from "@lucide/svelte/icons/external-link";
  import Heart from "@lucide/svelte/icons/heart";
  import Info from "@lucide/svelte/icons/info";
  import RotateCcw from "@lucide/svelte/icons/rotate-ccw";
  import Trash2 from "@lucide/svelte/icons/trash-2";
  import X from "@lucide/svelte/icons/x";
  import { fade } from "svelte/transition";

  import { THUMB_RETRIES, THUMB_RETRY_MS } from "../design/layout";
  import { count } from "../format";
  import { t } from "../i18n";
  import type { Catalog } from "../state/catalog.svelte";

  interface Props {
    catalog: Catalog;
  }

  let { catalog }: Props = $props();

  const item = $derived(catalog.selectedItem);
  const inTrash = $derived(catalog.view.kind === "trash");

  function openExternalVideo(): void {
    if (item) void catalog.openExternal(item.id);
  }

  // Izgarada zaten yüklenmiş küçük boyut anında görünür; lg gelince üstüne geçer.
  const low = $derived(item ? catalog.backend.thumbUrl("sm", item.hash, item.edit) : "");
  const highBase = $derived(item ? catalog.backend.thumbUrl("lg", item.hash, item.edit) : "");
  const videoSrc = $derived(item?.video ? catalog.backend.thumbUrl("orig", item.hash) : "");
  // lg henüz üretilmediyse (404) çekirdek onu öne alır; kısa aralıkla yeniden denenir.
  let attempt = $state(0);
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  const high = $derived(attempt > 0 && highBase ? `${highBase}${highBase.includes("?") ? "&" : "?"}r=${attempt}` : highBase);

  function onerror(): void {
    if (attempt >= THUMB_RETRIES) return;
    clearTimeout(retryTimer);
    retryTimer = setTimeout(() => (attempt += 1), THUMB_RETRY_MS * 2 ** attempt);
  }

  let orig = $state.raw<{ id: number; src: string; w: number; h: number } | null>(null);
  let origFailed = $state(false);

  let stage = $state<HTMLDivElement>();
  let stageW = $state(0);
  let stageH = $state(0);
  let natural = $state({ w: 0, h: 0 });
  let loadedSrc = $state("");
  let pan = $state({ x: 0, y: 0 });
  let drag: { x: number; y: number; px: number; py: number; moved: boolean } | null = null;

  const dpr = typeof window === "undefined" ? 1 : window.devicePixelRatio || 1;
  // Düzenleme kaydedilince adres (revizyon) değişir; eski tam çözünürlük kullanılmaz.
  const origUrl = $derived(item ? catalog.backend.thumbUrl("orig", item.hash, item.edit) : "");
  const full = $derived(orig && orig.id === item?.id && orig.src === origUrl ? orig : null);
  /** 1:1 = görüntünün her pikseli bir ekran pikseli (tam çözünürlük geldiyse onun). */
  const actual = $derived(full ? { w: full.w / dpr, h: full.h / dpr } : { w: natural.w / dpr, h: natural.h / dpr });
  const fitScale = $derived(
    natural.w > 0 && stageW > 0 ? Math.min((stageW * dpr) / natural.w, (stageH * dpr) / natural.h) : 1,
  );
  const percent = $derived(
    Math.round((catalog.loupeActual ? 1 : full ? (fitScale * natural.w) / full.w : fitScale) * 100),
  );

  $effect(() => {
    void item?.id;
    pan = { x: 0, y: 0 };
    attempt = 0;
    origFailed = false;
    return () => clearTimeout(retryTimer);
  });

  $effect(() => {
    const it = item;
    const src = origUrl;
    if (!catalog.loupeActual || !it || it.video || natural.w === 0 || (orig && orig.id === it.id && orig.src === src)) return;
    const img = new Image();
    img.decoding = "async";
    img.onload = () => {
      if (catalog.selectedItem?.id !== it.id) return;
      const k = img.naturalWidth / Math.max(1, natural.w);
      orig = { id: it.id, src, w: img.naturalWidth, h: img.naturalHeight };
      pan = clampPan(pan.x * k, pan.y * k);
    };
    img.onerror = () => (origFailed = true);
    img.src = src;
    return () => {
      img.onload = null;
      img.onerror = null;
    };
  });

  function clampPan(x: number, y: number): { x: number; y: number } {
    const mx = Math.max(0, (actual.w - stageW) / 2);
    const my = Math.max(0, (actual.h - stageH) / 2);
    return { x: Math.min(mx, Math.max(-mx, x)), y: Math.min(my, Math.max(-my, y)) };
  }

  function onload(e: Event): void {
    const img = e.currentTarget as HTMLImageElement;
    natural = { w: img.naturalWidth, h: img.naturalHeight };
    loadedSrc = img.src;
  }

  function onpointerdown(e: PointerEvent): void {
    if (item?.video) return;
    drag = { x: e.clientX, y: e.clientY, px: pan.x, py: pan.y, moved: false };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  }

  function onpointermove(e: PointerEvent): void {
    if (!drag) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true;
    if (catalog.loupeActual && drag.moved) pan = clampPan(drag.px + dx, drag.py + dy);
  }

  function onpointerup(e: PointerEvent): void {
    const d = drag;
    drag = null;
    if (!d || d.moved || !stage || item?.video) return;
    if (!catalog.loupeActual && natural.w > 0) {
      const r = stage.getBoundingClientRect();
      const cx = e.clientX - r.left - r.width / 2;
      const cy = e.clientY - r.top - r.height / 2;
      const k = actual.w / ((natural.w / dpr) * fitScale);
      catalog.loupeActual = true;
      pan = clampPan(-cx * k + cx, -cy * k + cy);
    } else {
      catalog.loupeActual = false;
      pan = { x: 0, y: 0 };
    }
  }

  function onwheel(e: WheelEvent): void {
    if (!catalog.loupeActual || item?.video) return;
    e.preventDefault();
    pan = clampPan(pan.x - e.deltaX, pan.y - e.deltaY);
  }
</script>

<div
  class="absolute inset-0 z-10 flex flex-col bg-stage"
  role="dialog"
  aria-label="Loupe"
  aria-modal="true"
  transition:fade={{ duration: 160 }}
>
  <!-- Üst Cam Kontrol Çubuğu -->
  <header class="glass z-20 flex h-toolbar shrink-0 items-center justify-between border-b border-line px-3">
    <div class="flex items-center gap-2">
      <button
        class="btn btn-ghost size-8 justify-center rounded-full p-0"
        onclick={() => catalog.closeLoupe()}
        title={t("loupe.close")}
        aria-label={t("common.close")}
      >
        <X size={16} strokeWidth={1.75} />
      </button>
      {#if item}
        <span class="data text-xs text-ink-2">
          {count(catalog.selected + 1)} / {count(catalog.total)}
        </span>
      {/if}
    </div>

    {#if item}
      <div class="flex items-center gap-1">
        {#if item.video}
          <button
            class="btn btn-ghost h-8 rounded-full px-3 text-xs text-ink-2"
            onclick={openExternalVideo}
            title={t("loupe.playTitle")}
          >
            <ExternalLink size={14} strokeWidth={1.75} />{t("loupe.externalVideo")}
          </button>
        {/if}

        {#if inTrash}
          <button
            class="btn h-8 rounded-full px-3 text-xs"
            onclick={() => void catalog.restore([item.id])}
          >
            <RotateCcw size={14} strokeWidth={1.75} />{t("sel.restore")}
          </button>
          <button
            class="btn h-8 rounded-full border-danger/40 px-3 text-xs text-danger hover:border-danger hover:bg-danger-soft"
            onclick={() => (catalog.overlay = "trash")}
          >
            <Trash2 size={14} strokeWidth={1.75} />{t("sel.purge")}
          </button>
        {:else}
          <button
            class="btn btn-ghost size-8 justify-center rounded-full p-0 {item.favorite ? 'text-heart' : 'text-ink-2'}"
            title={t("insp.favoriteKey")}
            aria-label={item.favorite ? t("menu.unfavorite") : t("menu.favorite")}
            aria-pressed={item.favorite}
            onclick={() => catalog.toggleFavorite([item.id])}
          >
            <Heart size={16} strokeWidth={1.75} class={item.favorite ? "fill-heart text-heart" : ""} />
          </button>
          <button
            class="btn btn-ghost size-8 justify-center rounded-full p-0 text-ink-2"
            title={t("loupe.archive")}
            aria-label={item.archived ? t("menu.unarchive") : t("menu.archive")}
            onclick={() => void catalog.toggleArchive([item.id])}
          >
            {#if item.archived}
              <ArchiveRestore size={16} strokeWidth={1.75} />
            {:else}
              <Archive size={16} strokeWidth={1.75} />
            {/if}
          </button>
          <button
            class="btn btn-ghost size-8 justify-center rounded-full p-0 text-ink-2 hover:text-danger"
            title={t("menu.trash")}
            aria-label={t("menu.trash")}
            onclick={() => void catalog.softTrash([item.id])}
          >
            <Trash2 size={16} strokeWidth={1.75} />
          </button>
        {/if}

        <button
          class="btn btn-ghost size-8 justify-center rounded-full p-0 {catalog.inspectorOpen ? 'bg-accent-soft text-accent' : 'text-ink-2'}"
          title={t("loupe.info")}
          aria-label={t("loupe.info")}
          aria-pressed={catalog.inspectorOpen}
          onclick={() => catalog.dispatch({ type: "inspector" })}
        >
          <Info size={16} strokeWidth={1.75} />
        </button>
      </div>
    {/if}
  </header>

  <!-- Sahne: Fotoğraf ya da Uygulama İçi Video Oynatıcı -->
  <div
    bind:this={stage}
    bind:clientWidth={stageW}
    bind:clientHeight={stageH}
    class="relative min-h-0 flex-1 overflow-hidden select-none {item?.video
      ? ''
      : catalog.loupeActual
        ? 'cursor-grab'
        : 'cursor-zoom-in'}"
    {onpointerdown}
    {onpointermove}
    {onpointerup}
    {onwheel}
    oncontextmenu={(e) => {
      e.preventDefault();
      catalog.menu = { x: e.clientX, y: e.clientY };
    }}
    role="presentation"
  >
    {#if item}
      {#if item.video}
        {#key item.id}
          <div class="flex h-full w-full items-center justify-center p-4">
            <!-- svelte-ignore a11y_media_has_caption -->
            <video
              src={videoSrc}
              poster={high}
              controls
              autoplay
              playsinline
              class="max-h-full max-w-full rounded-xl bg-surface shadow-lg outline-none"
              aria-label={t("loupe.videoStream")}
            ></video>
          </div>
        {/key}
      {:else}
        {#if loadedSrc !== high}
          <img src={low} alt="" class="absolute inset-0 h-full w-full object-contain" draggable="false" />
        {/if}
        {#if catalog.loupeActual && natural.w > 0}
          <img
            src={full ? full.src : high}
            alt=""
            onload={full ? undefined : onload}
            onerror={full ? undefined : onerror}
            draggable="false"
            class="absolute top-1/2 left-1/2 max-w-none"
            style:width="{actual.w}px"
            style:height="{actual.h}px"
            style:transform="translate3d(calc(-50% + {pan.x}px), calc(-50% + {pan.y}px), 0)"
          />
        {:else}
          <img
            src={high}
            alt=""
            {onload}
            {onerror}
            draggable="false"
            class="absolute inset-0 h-full w-full object-contain"
            class:invisible={loadedSrc !== high}
          />
        {/if}
      {/if}

      {#if catalog.selected > 0}
        <button
          class="glass absolute top-1/2 left-3 flex size-9 -translate-y-1/2 items-center justify-center rounded-full border border-line text-ink opacity-75 shadow-md transition-opacity hover:opacity-100"
          onpointerdown={(e) => e.stopPropagation()}
          onclick={() => catalog.dispatch({ type: "move", dir: "left" })}
          aria-label={t("loupe.prev")}
        >
          <ChevronLeft size={18} strokeWidth={1.75} />
        </button>
      {/if}
      {#if catalog.selected + 1 < catalog.total}
        <button
          class="glass absolute top-1/2 right-3 flex size-9 -translate-y-1/2 items-center justify-center rounded-full border border-line text-ink opacity-75 shadow-md transition-opacity hover:opacity-100"
          onpointerdown={(e) => e.stopPropagation()}
          onclick={() => catalog.dispatch({ type: "move", dir: "right" })}
          aria-label={t("loupe.next")}
        >
          <ChevronRight size={18} strokeWidth={1.75} />
        </button>
      {/if}
    {/if}
  </div>

  <!-- Alt Durum Şeridi -->
  <div class="data flex h-7 shrink-0 items-center justify-between border-t border-line bg-surface px-3.5 text-xs text-ink-2">
    <span>
      {#if item}
        {item.favorite ? `♥ ${t("tile.favorite")}` : t("loupe.fFavorite")}
      {/if}
    </span>
    {#if item && !item.video}
      <span>
        <span class={catalog.loupeActual ? "font-semibold text-accent" : ""}>{catalog.loupeActual ? "1:1" : t("loupe.fit")}</span>
        {#if catalog.loupeActual}
          · {full ? `${full.w}×${full.h}` : origFailed ? t("loupe.origFailed") : t("loupe.origLoading")}
        {/if}
        · {percent}% · {t("loupe.keys")}
      </span>
    {:else}
      <span>{t("loupe.keys")}</span>
    {/if}
  </div>
</div>
