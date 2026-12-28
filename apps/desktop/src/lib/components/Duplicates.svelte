<script lang="ts">
  import Check from "@lucide/svelte/icons/check";
  import Copy from "@lucide/svelte/icons/copy";
  import Heart from "@lucide/svelte/icons/heart";
  import LoaderCircle from "@lucide/svelte/icons/loader-circle";
  import Sparkles from "@lucide/svelte/icons/sparkles";
  import { onMount } from "svelte";

  import type { DuplicateGroupDto } from "../api/types";
  import { bytes, count, resolution } from "../format";
  import { t } from "../i18n";
  import type { Catalog } from "../state/catalog.svelte";

  interface Props {
    catalog: Catalog;
  }

  const PAGE_GROUPS = 30;

  let { catalog }: Props = $props();

  let groups = $state.raw<DuplicateGroupDto[]>([]);
  let loading = $state(true);
  let busy = $state(false);
  let visibleLimit = $state(PAGE_GROUPS);

  const visibleGroups = $derived(groups.slice(0, visibleLimit));
  const remainingGroups = $derived(Math.max(0, groups.length - visibleLimit));

  onMount(() => {
    void load();
  });

  async function load(): Promise<void> {
    loading = true;
    try {
      groups = await catalog.backend.listDuplicates();
      visibleLimit = PAGE_GROUPS;
    } catch (e) {
      catalog.fail(e);
    } finally {
      loading = false;
    }
  }

  function pruneLocally(trashedIds: ReadonlySet<number>): void {
    const next: DuplicateGroupDto[] = [];
    for (const g of groups) {
      const kept = g.items.filter((it) => !trashedIds.has(it.id));
      const first = kept[0];
      if (kept.length >= 2 && first) {
        const rec = kept.some((it) => it.id === g.recommendedId) ? g.recommendedId : first.id;
        next.push({ ...g, id: next.length + 1, recommendedId: rec, items: kept });
      }
    }
    groups = next;
  }

  async function keepOne(group: DuplicateGroupDto, keepId: number): Promise<void> {
    if (loading || busy) return;
    const toTrash = group.items.filter((x) => x.id !== keepId).map((x) => x.id);
    if (toTrash.length === 0) return;
    busy = true;
    try {
      const n = await catalog.backend.trashMedia(toTrash);
      pruneLocally(new Set(toTrash));
      catalog.flash(t("dup.cleaned", { n }));
      void catalog.refreshSidebar();
      void catalog.refreshStatus();
    } catch (e) {
      catalog.fail(e);
    } finally {
      busy = false;
    }
  }

  async function keepAllBest(): Promise<void> {
    if (loading || busy || groups.length === 0) return;
    const toTrash = groups.flatMap((g) => g.items.filter((x) => x.id !== g.recommendedId).map((x) => x.id));
    if (toTrash.length === 0) return;
    busy = true;
    try {
      const n = await catalog.backend.trashMedia(toTrash);
      pruneLocally(new Set(toTrash));
      catalog.flash(t("dup.cleaned", { n }));
      void catalog.refreshSidebar();
      void catalog.refreshStatus();
    } catch (e) {
      catalog.fail(e);
    } finally {
      busy = false;
    }
  }
</script>

<section class="flex h-full min-w-0 flex-1 flex-col bg-canvas" aria-label={t("view.duplicates")}>
  <header class="flex h-toolbar shrink-0 items-center gap-3 border-b border-line px-5">
    <h1 class="text-base font-semibold text-ink">{t("view.duplicates")}</h1>
    <span class="data text-xs text-ink-3">
      {loading ? t("dup.preparing") : t("dup.groups", { n: count(groups.length) })}
    </span>
    <span class="flex-1"></span>
    {#if loading}
      <button class="btn btn-primary" disabled aria-busy="true">
        <LoaderCircle size={14} strokeWidth={1.75} class="animate-spin" />{t("dup.preparing")}
      </button>
    {:else if groups.length > 1}
      <button class="btn btn-primary" disabled={busy} aria-busy={busy} onclick={keepAllBest}>
        {#if busy}
          <LoaderCircle size={14} strokeWidth={1.75} class="animate-spin" />{t("dup.cleaning")}
        {:else}
          <Sparkles size={14} strokeWidth={1.75} />{t("dup.cleanAll")}
        {/if}
      </button>
    {/if}
  </header>

  {#if loading}
    <div class="flex flex-1 flex-col items-center justify-center gap-2.5 px-6 text-center" aria-live="polite">
      <LoaderCircle size={26} strokeWidth={1.75} class="animate-spin text-accent" />
      <p class="text-sm font-medium text-ink">{t("dup.preparing")}</p>
      <p class="max-w-md text-xs text-ink-3">{t("dup.loadingHint")}</p>
    </div>
  {:else if groups.length === 0}
    <div class="flex flex-1 flex-col items-center justify-center gap-2 px-6 text-center">
      <Copy size={28} strokeWidth={1.5} class="text-ink-3" />
      <p class="text-sm font-medium text-ink">{t("dup.empty")}</p>
      <p class="max-w-md text-xs text-ink-3">{t("dup.emptyHint")}</p>
    </div>
  {:else}
    <div class="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-5">
      {#each visibleGroups as g (g.id)}
        <article class="flex flex-col gap-3 rounded-xl border border-line bg-surface p-4 shadow-sm">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <span class="data text-xs text-ink-2">
              #{g.id} · {t("status.photos", { n: g.items.length })}
            </span>
            <button
              class="btn btn-primary h-7 text-xs"
              disabled={busy}
              onclick={() => keepOne(g, g.recommendedId)}
            >
              <Check size={13} strokeWidth={2} />{busy ? t("dup.cleaning") : t("dup.cleanGroup")}
            </button>
          </div>

          <div class="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-3">
            {#each g.items as it (it.id)}
              {@const best = it.id === g.recommendedId}
              <div
                class="flex flex-col overflow-hidden rounded-lg border {best
                  ? 'border-accent bg-raised/60'
                  : 'border-line bg-canvas'}"
              >
                <div class="relative aspect-[4/3] w-full overflow-hidden bg-raised">
                  <img
                    src={catalog.backend.thumbUrl("md", it.hash)}
                    alt=""
                    loading="lazy"
                    decoding="async"
                    draggable="false"
                    class="h-full w-full object-cover"
                  />
                  {#if best}
                    <span class="absolute top-2 left-2 rounded-full bg-accent px-2.5 py-0.5 text-2xs font-semibold text-accent-ink shadow-sm">
                      {t("dup.recommended")}
                    </span>
                  {:else}
                    <span class="media-badge data absolute top-2 left-2 rounded-full px-2 py-0.5 text-2xs">
                      {it.distance === 0 ? t("dup.distanceExact") : t("dup.distanceNear", { n: it.distance })}
                    </span>
                  {/if}
                  {#if it.favorite}
                    <span class="media-badge absolute top-2 right-2 flex size-6 items-center justify-center rounded-full">
                      <Heart size={12} strokeWidth={2} class="fill-heart text-heart" />
                    </span>
                  {/if}
                </div>
                <div class="flex items-center justify-between gap-2 p-2.5">
                  <div class="min-w-0 flex-1">
                    <p class="truncate text-xs font-medium text-ink" title={it.fileName}>{it.fileName}</p>
                    <p class="data text-2xs text-ink-3">
                      {resolution(it.width, it.height)} · {bytes(it.sizeBytes)}
                    </p>
                  </div>
                  <button
                    class="btn h-7 px-2.5 text-xs"
                    disabled={busy}
                    onclick={() => keepOne(g, it.id)}
                  >
                    {t("dup.keepThis")}
                  </button>
                </div>
              </div>
            {/each}
          </div>
        </article>
      {/each}

      {#if remainingGroups > 0}
        <div class="flex justify-center py-2">
          <button class="btn" onclick={() => (visibleLimit += PAGE_GROUPS)}>
            {t("dup.showMore", { n: count(remainingGroups) })}
          </button>
        </div>
      {/if}
    </div>
  {/if}
</section>
