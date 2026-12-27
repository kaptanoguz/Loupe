<script lang="ts">
  import ChevronLeft from "@lucide/svelte/icons/chevron-left";
  import ChevronRight from "@lucide/svelte/icons/chevron-right";
  import Heart from "@lucide/svelte/icons/heart";
  import Pause from "@lucide/svelte/icons/pause";
  import Play from "@lucide/svelte/icons/play";
  import Shuffle from "@lucide/svelte/icons/shuffle";
  import X from "@lucide/svelte/icons/x";
  import { onDestroy } from "svelte";
  import { fade } from "svelte/transition";

  import { count } from "../format";
  import { t } from "../i18n";
  import { SLIDE_SECONDS, type Catalog } from "../state/catalog.svelte";

  interface Props {
    catalog: Catalog;
  }

  let { catalog }: Props = $props();

  /** Fare durunca denetimler bu kadar sonra gizlenir (ms). */
  const IDLE_MS = 2500;
  const FADE_MS = 400;

  const show = $derived(catalog.slideshow);
  const item = $derived(catalog.selectedItem);
  const src = $derived(item ? catalog.backend.thumbUrl("lg", item.hash, item.edit) : "");

  // Süre dolunca sonraki; elle geçişte ya da duraklatınca sayaç baştan kurulur.
  $effect(() => {
    const s = show;
    void item?.id;
    if (!s || s.paused) return;
    const t = setTimeout(() => catalog.slideStep(1), catalog.slide.seconds * 1000);
    return () => clearTimeout(t);
  });

  // Sonraki slayt önceden yüklenir; geçişte boş kare görünmez.
  $effect(() => {
    const s = show;
    if (!s) return;
    const next = catalog.items[s.order[(s.pos + 1) % s.order.length] ?? -1];
    if (next) new Image().src = catalog.backend.thumbUrl("lg", next.hash, next.edit);
  });

  let active = $state(true);
  let idle: ReturnType<typeof setTimeout> | undefined;
  function wake(): void {
    active = true;
    clearTimeout(idle);
    idle = setTimeout(() => (active = false), IDLE_MS);
  }
  wake();
  onDestroy(() => clearTimeout(idle));

  const controls = $derived(active || (show?.paused ?? false));
</script>

<div
  class="fixed inset-0 z-40 bg-stage select-none"
  class:cursor-none={!controls}
  role="dialog"
  aria-label={t("slide.label")}
  aria-modal="true"
  tabindex="-1"
  onmousemove={wake}
>
  {#key src}
    <img
      {src}
      alt=""
      draggable="false"
      class="absolute inset-0 h-full w-full object-contain"
      transition:fade={{ duration: FADE_MS }}
    />
  {/key}

  {#if show && controls}
    <div
      class="glass absolute bottom-5 left-1/2 flex -translate-x-1/2 items-center gap-1.5 rounded-full border border-line-strong px-3 py-1.5 text-xs text-ink-2 shadow-lg"
      transition:fade={{ duration: 150 }}
    >
      <button class="btn btn-ghost size-7 justify-center rounded-full p-0" title={t("slide.prevKey")} aria-label={t("slide.prev")} onclick={() => catalog.slideStep(-1)}>
        <ChevronLeft size={16} strokeWidth={1.75} />
      </button>
      <button
        class="btn size-7 justify-center rounded-full p-0"
        title={show.paused ? t("slide.resumeKey") : t("slide.pauseKey")}
        aria-label={show.paused ? t("slide.resume") : t("slide.pause")}
        onclick={() => catalog.slidePause()}
      >
        {#if show.paused}<Play size={15} strokeWidth={1.75} />{:else}<Pause size={15} strokeWidth={1.75} />{/if}
      </button>
      <button class="btn btn-ghost size-7 justify-center rounded-full p-0" title={t("slide.nextKey")} aria-label={t("slide.next")} onclick={() => catalog.slideStep(1)}>
        <ChevronRight size={16} strokeWidth={1.75} />
      </button>
      <span class="data px-2 text-center text-ink">{count(show.pos + 1)} / {count(show.order.length)}</span>
      <span class="h-4 w-px bg-line"></span>
      <span class="label px-1">{t("slide.duration")}</span>
      {#each SLIDE_SECONDS as sec (sec)}
        <button
          class="btn h-7 rounded-full px-2.5 text-xs {catalog.slide.seconds === sec ? 'border-accent bg-accent-soft text-accent' : 'btn-ghost text-ink-2'}"
          aria-pressed={catalog.slide.seconds === sec}
          onclick={() => catalog.setSlide({ seconds: sec })}>{t("slide.seconds", { n: sec })}</button
        >
      {/each}
      <button
        class="btn h-7 rounded-full px-2.5 text-xs {catalog.slide.shuffle ? 'border-accent bg-accent-soft text-accent' : 'btn-ghost text-ink-2'}"
        aria-pressed={catalog.slide.shuffle}
        title={t("slide.shuffleTitle")}
        onclick={() => catalog.setSlide({ shuffle: !catalog.slide.shuffle })}
      >
        <Shuffle size={14} strokeWidth={1.75} />{t("slide.shuffle")}
      </button>
      {#if item}
        <button
          class="btn btn-ghost size-7 justify-center rounded-full p-0 {item.favorite ? 'text-heart' : 'text-ink-2'}"
          title={t("insp.favoriteKey")}
          aria-label={item.favorite ? t("menu.unfavorite") : t("menu.favorite")}
          aria-pressed={item.favorite}
          onclick={() => catalog.toggleFavorite([item.id])}
        >
          <Heart size={15} strokeWidth={1.75} class={item.favorite ? "fill-heart text-heart" : ""} />
        </button>
      {/if}
      <span class="h-4 w-px bg-line"></span>
      <button class="btn btn-ghost size-7 justify-center rounded-full p-0" title={t("slide.closeKey")} aria-label={t("slide.close")} onclick={() => catalog.stopSlideshow()}>
        <X size={15} strokeWidth={1.75} />
      </button>
    </div>
  {/if}
</div>
