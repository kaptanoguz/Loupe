<script lang="ts">
  import Play from "@lucide/svelte/icons/play";
  import Sparkles from "@lucide/svelte/icons/sparkles";

  import type { MemoryCardDto } from "../api/types";
  import { count } from "../format";
  import { t } from "../i18n";
  import type { Catalog } from "../state/catalog.svelte";

  interface Props {
    catalog: Catalog;
    memories: MemoryCardDto[];
    compact?: boolean;
  }

  let { catalog, memories, compact = false }: Props = $props();

  function openMemory(m: MemoryCardDto, autoplay = false): void {
    void catalog
      .open(
        { kind: "memory", ids: m.mediaIds },
        "none",
        {
          title: t("mem.title"),
          subtitle: `${m.year} · ${t("mem.yearsAgo", { n: m.yearsAgo })}`,
        },
      )
      .then(() => {
        if (autoplay && catalog.total > 0) catalog.startSlideshow();
      });
  }
</script>

{#if memories.length > 0}
  <section class={compact ? "" : "px-3 pt-3 pb-1"} aria-label={t("mem.title")}>
    {#if !compact}
      <div class="mb-2 flex items-center gap-1.5 px-1">
        <Sparkles size={14} strokeWidth={1.75} class="text-accent" />
        <h2 class="text-xs font-semibold tracking-wide text-ink-2">{t("mem.title")}</h2>
      </div>
    {/if}
    <div class="flex gap-3 overflow-x-auto pb-2">
      {#each memories as m (m.year)}
        <div class="group relative h-40 w-32 shrink-0 overflow-hidden rounded-lg border border-line bg-raised shadow-sm">
          <button
            class="block h-full w-full text-left"
            onclick={() => openMemory(m, false)}
            aria-label={t("mem.open", { year: m.year })}
          >
            <img
              src={catalog.backend.thumbUrl("md", m.coverHash)}
              alt=""
              loading="lazy"
              draggable="false"
              class="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
            />
            <div class="media-badge absolute inset-x-1.5 bottom-1.5 flex flex-col rounded-md px-2 py-1.5">
              <span class="text-xs font-semibold leading-tight">{t("mem.yearsAgo", { n: m.yearsAgo })}</span>
              <span class="data text-2xs opacity-80">{m.year} · {t("mem.photos", { n: count(m.count) })}</span>
            </div>
          </button>
          <button
            class="media-badge absolute top-2 right-2 flex size-7 items-center justify-center rounded-full opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
            onclick={(e) => {
              e.stopPropagation();
              openMemory(m, true);
            }}
            title={t("mem.play")}
            aria-label={t("mem.play")}
          >
            <Play size={12} strokeWidth={2} />
          </button>
        </div>
      {/each}
    </div>
  </section>
{/if}
