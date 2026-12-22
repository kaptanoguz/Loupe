<script lang="ts">
  import { fade } from "svelte/transition";

  import type { Section } from "../api/types";
  import { coreText, t } from "../i18n";
  import type { JustifiedLayout } from "../layout/justified";

  interface Props {
    sections: Section[];
    layout: JustifiedLayout;
    scrollTop: number;
    viewportHeight: number;
    topOffset?: number;
    onScrub: (scrollTop: number) => void;
  }

  let { sections, layout, scrollTop, viewportHeight, topOffset = 0, onScrub }: Props = $props();

  let track = $state<HTMLDivElement>();
  let dragging = $state(false);
  let hovering = $state(false);
  let pointerRatio = $state(0);

  const totalHeight = $derived(Math.max(1, layout.height + topOffset));
  const maxScroll = $derived(Math.max(1, totalHeight - viewportHeight));

  interface YearTick {
    year: string;
    ratio: number;
  }

  /** Sağ kenardaki yıl işaretleri: kalabalık olmasın diye en çok 12 adet örneklenir. */
  const yearTicks = $derived.by((): YearTick[] => {
    const seen = new Set<string>();
    const raw: YearTick[] = [];
    sections.forEach((sec, idx) => {
      const m = /^(\d{4})/.exec(sec.key);
      const year = m?.[1];
      if (!year || seen.has(year)) return;
      seen.add(year);
      const y = (layout.headerTops[idx] ?? 0) + topOffset;
      raw.push({ year, ratio: Math.min(0.96, Math.max(0.03, y / totalHeight)) });
    });
    if (raw.length <= 12) return raw;
    const step = Math.ceil(raw.length / 12);
    return raw.filter((_, i) => i % step === 0);
  });

  const activeRatio = $derived(dragging || hovering ? pointerRatio : Math.min(1, Math.max(0, scrollTop / maxScroll)));

  const activeLabel = $derived.by((): string | null => {
    if (sections.length === 0) return null;
    const targetY = Math.max(0, activeRatio * maxScroll - topOffset + 24);
    let idx = 0;
    for (let i = 0; i < layout.headerTops.length; i++) {
      if ((layout.headerTops[i] ?? 0) <= targetY) idx = i;
      else break;
    }
    return coreText(sections[idx]?.title ?? null);
  });

  function ratioFromEvent(e: PointerEvent | MouseEvent): number {
    if (!track) return 0;
    const rect = track.getBoundingClientRect();
    if (rect.height <= 0) return 0;
    return Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height));
  }

  function scrubTo(e: PointerEvent): void {
    const r = ratioFromEvent(e);
    pointerRatio = r;
    onScrub(Math.round(r * maxScroll));
  }

  function onpointerdown(e: PointerEvent): void {
    e.preventDefault();
    e.stopPropagation();
    dragging = true;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    scrubTo(e);
  }

  function onpointermove(e: PointerEvent): void {
    pointerRatio = ratioFromEvent(e);
    if (dragging) scrubTo(e);
  }

  function onpointerup(): void {
    dragging = false;
  }
</script>

{#if sections.length > 1 && totalHeight > viewportHeight * 1.2}
  <div
    bind:this={track}
    class="group absolute top-3 right-1.5 bottom-3 z-10 flex w-7 select-none flex-col items-end justify-between py-2"
    role="slider"
    tabindex="-1"
    aria-label={t("scrub.label")}
    aria-valuemin={0}
    aria-valuemax={100}
    aria-valuenow={Math.round(activeRatio * 100)}
    onpointerenter={() => (hovering = true)}
    onpointerleave={() => {
      if (!dragging) hovering = false;
    }}
    {onpointerdown}
    {onpointermove}
    {onpointerup}
  >
    {#each yearTicks as tick (tick.year)}
      <span
        class="data pointer-events-none absolute right-1.5 -translate-y-1/2 rounded-full px-1.5 py-0.5 text-2xs text-ink-3 opacity-65 transition-opacity group-hover:bg-surface/80 group-hover:text-ink-2 group-hover:opacity-100"
        style:top="{tick.ratio * 100}%"
      >
        {tick.year}
      </span>
    {/each}

    <span
      class="pointer-events-none absolute right-1 h-5 w-1.5 -translate-y-1/2 rounded-full bg-accent shadow-sm transition-transform group-hover:scale-y-125"
      style:top="{activeRatio * 100}%"
    ></span>

    {#if (dragging || hovering) && activeLabel}
      <div
        class="glass pointer-events-none absolute right-9 -translate-y-1/2 rounded-full border border-line px-3 py-1 text-xs font-medium whitespace-nowrap text-ink shadow-md"
        style:top="{Math.min(94, Math.max(6, activeRatio * 100))}%"
        transition:fade={{ duration: 120 }}
      >
        {activeLabel}
      </div>
    {/if}
  </div>
{/if}
