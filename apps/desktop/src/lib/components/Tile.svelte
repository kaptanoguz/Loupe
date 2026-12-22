<script lang="ts">
  import Check from "@lucide/svelte/icons/check";
  import Heart from "@lucide/svelte/icons/heart";
  import Play from "@lucide/svelte/icons/play";

  import type { SyncState } from "../api/types";
  import { THUMB_RETRIES, THUMB_RETRY_MS } from "../design/layout";
  import { clock } from "../format";
  import { t } from "../i18n";

  interface Props {
    idx: number;
    src: string;
    x: number;
    y: number;
    w: number;
    h: number;
    selected: boolean;
    marked: boolean;
    ready: boolean;
    favorite: boolean;
    video: boolean;
    duration: number | null;
    sync: SyncState;
    onToggleMark?: (idx: number) => void;
  }

  let {
    idx,
    src,
    x,
    y,
    w,
    h,
    selected,
    marked,
    ready,
    favorite,
    video,
    duration,
    sync,
    onToggleMark,
  }: Props = $props();

  const compact = $derived(h < 96 || w < 86);

  let attempt = $state(0);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const url = $derived(attempt > 0 && src ? `${src}?r=${attempt}` : src);

  $effect(() => {
    void src;
    attempt = 0;
    return () => clearTimeout(timer);
  });

  function onerror(): void {
    if (attempt >= THUMB_RETRIES) return;
    clearTimeout(timer);
    timer = setTimeout(() => (attempt += 1), THUMB_RETRY_MS * 2 ** attempt);
  }
</script>

<div
  class="tile group"
  class:selected
  data-marked={marked ? "true" : undefined}
  style:transform="translate3d({x}px, {y}px, 0)"
  style:width="{w}px"
  style:height="{h}px"
  style:display={idx < 0 ? "none" : null}
  data-idx={idx}
  role="gridcell"
  aria-selected={selected}
  tabindex="-1"
>
  {#if src}
    <img src={url} alt="" decoding="async" draggable="false" {onerror} />
  {/if}
  {#if ready}
    {#if !compact && onToggleMark}
      <button
        type="button"
        class="absolute top-1.5 left-1.5 flex size-5 items-center justify-center rounded-full border transition-opacity {marked
          ? 'border-accent bg-accent text-accent-ink opacity-100 shadow-sm'
          : 'media-badge border-line-strong/80 opacity-0 group-hover:opacity-100 focus-visible:opacity-100'}"
        aria-label={t("tile.select")}
        aria-pressed={marked}
        onclick={(e) => {
          e.stopPropagation();
          onToggleMark(idx);
        }}
      >
        <Check size={12} strokeWidth={2.5} />
      </button>
    {/if}

    {#if favorite}
      <span
        class="media-badge pointer-events-none absolute bottom-1.5 left-1.5 flex size-5 items-center justify-center rounded-full"
        aria-label={t("tile.favorite")}
      >
        <Heart size={11} strokeWidth={2} class="fill-heart text-heart" />
      </span>
    {/if}

    {#if video && !compact}
      <span class="media-badge data pointer-events-none absolute top-1.5 right-1.5 flex h-5 items-center gap-1 rounded-full px-2 text-2xs">
        <Play size={9} strokeWidth={2.2} class="fill-current" />
        {duration ? clock(duration / 1000) : "VID"}
      </span>
    {/if}

    <span class="sync-dot" data-sync={sync}></span>
  {/if}
</div>
