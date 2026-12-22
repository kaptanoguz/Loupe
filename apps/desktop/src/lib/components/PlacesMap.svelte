<script lang="ts">
  import MapPin from "@lucide/svelte/icons/map-pin";
  import Minus from "@lucide/svelte/icons/minus";
  import Plus from "@lucide/svelte/icons/plus";
  import RotateCcw from "@lucide/svelte/icons/rotate-ccw";
  import { onMount } from "svelte";

  import type { PlacePinDto } from "../api/types";
  import { count } from "../format";
  import { t } from "../i18n";
  import type { Catalog } from "../state/catalog.svelte";

  interface Props {
    catalog: Catalog;
  }

  let { catalog }: Props = $props();

  let places = $state.raw<PlacePinDto[]>([]);
  let hovered = $state<PlacePinDto | null>(null);

  // Harita görünümü: 1000×500 equirectangular koordinat düzlemi.
  const MAP_W = 1000;
  const MAP_H = 500;
  let zoom = $state(1);
  let center = $state({ x: 500, y: 210 });
  let drag: { x: number; y: number; cx: number; cy: number } | null = null;
  let mapEl = $state<SVGSVGElement>();

  // Basitleştirilmiş çevrimdışı kıta silüetleri (1000×500 koordinatlarında).
  const CONTINENTS = [
    // Kuzey Amerika
    "M85,82 L175,68 L265,86 L305,130 L268,184 L232,218 L212,248 L188,225 L154,182 L112,140 Z",
    // Güney Amerika
    "M245,258 L308,274 L344,325 L322,402 L286,455 L266,412 L254,328 Z",
    // Avrupa & Anadolu / Akdeniz çevresi
    "M448,96 L518,78 L585,92 L592,142 L565,166 L535,162 L505,156 L462,152 L444,126 Z",
    // Afrika
    "M452,174 L535,172 L584,212 L596,282 L562,378 L522,394 L496,326 L454,254 L438,208 Z",
    // Asya
    "M586,84 L742,72 L878,96 L906,154 L852,218 L786,252 L734,232 L685,248 L636,204 L592,162 Z",
    // Avustralya
    "M776,326 L868,318 L894,366 L858,408 L786,396 Z",
  ];

  function project(lat: number, lon: number): { x: number; y: number } {
    return {
      x: ((lon + 180) / 360) * MAP_W,
      y: ((90 - lat) / 180) * MAP_H,
    };
  }

  function fitPins(pins: PlacePinDto[]): void {
    if (pins.length === 0) {
      zoom = 1.2;
      center = { x: 540, y: 185 };
      return;
    }
    const pts = pins.map((p) => project(p.lat, p.lon));
    const xs = pts.map((p) => p.x);
    const ys = pts.map((p) => p.y);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);
    const spanX = Math.max(28, (maxX - minX) * 1.8);
    const spanY = Math.max(18, (maxY - minY) * 1.8);
    zoom = Math.min(8, Math.max(1.4, Math.min(MAP_W / spanX, MAP_H / spanY)));
    center = { x: (minX + maxX) / 2, y: (minY + maxY) / 2 };
  }

  onMount(() => {
    void catalog.backend
      .listPlaces()
      .then((res) => {
        places = res;
        fitPins(res);
      })
      .catch((e: unknown) => catalog.fail(e));
  });

  const viewBox = $derived.by(() => {
    const vw = MAP_W / zoom;
    const vh = MAP_H / zoom;
    const cx = Math.min(MAP_W - vw / 2, Math.max(vw / 2, center.x));
    const cy = Math.min(MAP_H - vh / 2, Math.max(vh / 2, center.y));
    return `${(cx - vw / 2).toFixed(2)} ${(cy - vh / 2).toFixed(2)} ${vw.toFixed(2)} ${vh.toFixed(2)}`;
  });

  const totalPhotos = $derived(places.reduce((acc, p) => acc + p.count, 0));

  function openPlace(p: PlacePinDto): void {
    const locality = p.name.split(",")[0]?.trim() || p.name;
    void catalog.open(
      { kind: "search", query: { place: { locality } } },
      catalog.grouping,
      {
        title: p.name,
        subtitle: p.country || null,
        input: `place:"${locality}"`,
      },
    );
  }

  function stepZoom(factor: number): void {
    zoom = Math.min(12, Math.max(1, zoom * factor));
  }

  function onpointerdown(e: PointerEvent): void {
    if ((e.target as Element | null)?.closest("[data-pin]")) return;
    drag = { x: e.clientX, y: e.clientY, cx: center.x, cy: center.y };
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
  }

  function onpointermove(e: PointerEvent): void {
    if (!drag || !mapEl) return;
    const rect = mapEl.getBoundingClientRect();
    const scaleX = MAP_W / zoom / Math.max(1, rect.width);
    const scaleY = MAP_H / zoom / Math.max(1, rect.height);
    center = {
      x: drag.cx - (e.clientX - drag.x) * scaleX,
      y: drag.cy - (e.clientY - drag.y) * scaleY,
    };
  }

  function onpointerup(): void {
    drag = null;
  }

  function onwheel(e: WheelEvent): void {
    e.preventDefault();
    stepZoom(e.deltaY < 0 ? 1.25 : 0.8);
  }
</script>

<section class="flex h-full min-w-0 flex-1 flex-col bg-canvas" aria-label={t("view.places")}>
  <header class="flex h-toolbar shrink-0 items-center gap-3 border-b border-line px-5">
    <h1 class="text-base font-semibold text-ink">{t("view.places")}</h1>
    <span class="data text-xs text-ink-3">
      {t("places.summary", { places: count(places.length), photos: count(totalPhotos) })}
    </span>
  </header>

  {#if places.length === 0}
    <div class="flex flex-1 flex-col items-center justify-center gap-2 px-6 text-center">
      <MapPin size={28} strokeWidth={1.5} class="text-ink-3" />
      <p class="text-sm font-medium text-ink">{t("places.empty")}</p>
      <p class="max-w-md text-xs text-ink-3">{t("places.emptyHint")}</p>
    </div>
  {:else}
    <div class="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto p-5">
      <!-- İnteraktif Çevrimdışı Harita -->
      <div class="relative h-80 shrink-0 overflow-hidden rounded-xl border border-line bg-surface shadow-sm">
        <svg
          bind:this={mapEl}
          {viewBox}
          class="h-full w-full cursor-grab select-none active:cursor-grabbing"
          role="img"
          aria-label={t("places.mapLabel")}
          {onpointerdown}
          {onpointermove}
          {onpointerup}
          {onwheel}
        >
          <!-- Enlem / boylam kılavuz çizgileri -->
          {#each [125, 250, 375] as gy (gy)}
            <line x1="0" y1={gy} x2={MAP_W} y2={gy} stroke="var(--color-line)" stroke-width={0.6 / zoom} />
          {/each}
          {#each [250, 500, 750] as gx (gx)}
            <line x1={gx} y1="0" x2={gx} y2={MAP_H} stroke="var(--color-line)" stroke-width={0.6 / zoom} />
          {/each}

          <!-- Kıta silüetleri -->
          {#each CONTINENTS as d, idx (idx)}
            <path
              {d}
              fill="var(--color-raised)"
              stroke="var(--color-line-strong)"
              stroke-width={1 / zoom}
              stroke-linejoin="round"
            />
          {/each}

          <!-- Yer iğneleri -->
          {#each places as p (`${p.name}:${p.lat}:${p.lon}`)}
            {@const pt = project(p.lat, p.lon)}
            {@const r = 11 / zoom}
            <g
              data-pin
              transform="translate({pt.x}, {pt.y})"
              class="cursor-pointer"
              role="button"
              tabindex="0"
              aria-label={t("places.openPlace", { name: p.name })}
              onmouseenter={() => (hovered = p)}
              onmouseleave={() => {
                if (hovered === p) hovered = null;
              }}
              onclick={() => openPlace(p)}
              onkeydown={(e) => e.key === "Enter" && openPlace(p)}
            >
              <circle r={r * 1.45} fill="var(--color-accent)" opacity="0.22" />
              <circle r={r} fill="var(--color-accent)" stroke="var(--color-surface)" stroke-width={2 / zoom} />
              <text
                y={3.5 / zoom}
                text-anchor="middle"
                fill="var(--color-accent-ink)"
                font-size={9.5 / zoom}
                font-weight="600"
                font-family="var(--font-mono)"
              >
                {p.count}
              </text>
            </g>
          {/each}
        </svg>

        <!-- Harita Kontrolleri -->
        <div class="glass absolute top-3 right-3 flex flex-col gap-1 rounded-xl border border-line p-1 shadow-sm">
          <button
            class="btn btn-ghost size-7 justify-center p-0"
            onclick={() => stepZoom(1.4)}
            title={t("places.zoomIn")}
            aria-label={t("places.zoomIn")}
          >
            <Plus size={14} strokeWidth={1.75} />
          </button>
          <button
            class="btn btn-ghost size-7 justify-center p-0"
            onclick={() => stepZoom(0.7)}
            title={t("places.zoomOut")}
            aria-label={t("places.zoomOut")}
          >
            <Minus size={14} strokeWidth={1.75} />
          </button>
          <button
            class="btn btn-ghost size-7 justify-center p-0"
            onclick={() => fitPins(places)}
            title={t("places.resetView")}
            aria-label={t("places.resetView")}
          >
            <RotateCcw size={13} strokeWidth={1.75} />
          </button>
        </div>

        {#if hovered}
          <div class="glass pointer-events-none absolute bottom-3 left-3 flex items-center gap-2.5 rounded-xl border border-line px-3 py-2 shadow-md">
            {#if hovered.coverHash}
              <img src={catalog.backend.thumbUrl("sm", hovered.coverHash)} alt="" class="size-9 rounded-md object-cover" />
            {/if}
            <div>
              <p class="text-xs font-semibold text-ink">{hovered.name}</p>
              <p class="data text-2xs text-ink-2">{t("status.photos", { n: count(hovered.count) })}</p>
            </div>
          </div>
        {/if}
      </div>

      <!-- Yer Kartları -->
      <div class="grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-3.5">
        {#each places as p (`card:${p.name}:${p.lat}`)}
          <button
            class="group flex items-center gap-3 rounded-xl border border-line bg-surface p-2.5 text-left shadow-sm transition-colors hover:border-line-strong hover:bg-raised"
            onclick={() => openPlace(p)}
          >
            <div class="size-14 shrink-0 overflow-hidden rounded-lg bg-raised">
              {#if p.coverHash}
                <img
                  src={catalog.backend.thumbUrl("sm", p.coverHash)}
                  alt=""
                  loading="lazy"
                  draggable="false"
                  class="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                />
              {/if}
            </div>
            <div class="min-w-0 flex-1">
              <p class="truncate text-sm font-medium text-ink">{p.name}</p>
              {#if p.country}<p class="truncate text-xs text-ink-3">{p.country}</p>{/if}
              <p class="data mt-0.5 text-2xs text-accent">{t("status.photos", { n: count(p.count) })}</p>
            </div>
          </button>
        {/each}
      </div>
    </div>
  {/if}
</section>
