<script lang="ts">
  import BrushCleaning from "@lucide/svelte/icons/brush-cleaning";
  import Check from "@lucide/svelte/icons/check";
  import FileText from "@lucide/svelte/icons/file-text";
  import ImageOff from "@lucide/svelte/icons/image-off";
  import Smartphone from "@lucide/svelte/icons/smartphone";
  import Trash2 from "@lucide/svelte/icons/trash-2";
  import { onMount } from "svelte";

  import type { CleanupGroupDto } from "../api/types";
  import { bytes, count, resolution } from "../format";
  import { type Key, t } from "../i18n";
  import type { Catalog } from "../state/catalog.svelte";

  interface Props {
    catalog: Catalog;
  }

  let { catalog }: Props = $props();

  let groups = $state.raw<CleanupGroupDto[]>([]);
  let activeCategory = $state<string | null>(null);
  let selected = $state<Set<number>>(new Set());
  let busy = $state(false);

  onMount(() => {
    void load();
  });

  async function load(): Promise<void> {
    try {
      groups = await catalog.backend.listCleanup();
      const valid = new Set(groups.flatMap((g) => g.items.map((i) => i.id)));
      selected = new Set([...selected].filter((id) => valid.has(id)));
    } catch (e) {
      catalog.fail(e);
    }
  }

  const totalItems = $derived(groups.reduce((acc, g) => acc + g.count, 0));
  const totalBytes = $derived(groups.reduce((acc, g) => acc + g.totalBytes, 0));
  const visibleGroups = $derived(
    activeCategory ? groups.filter((g) => g.key === activeCategory) : groups,
  );

  function catTitle(key: string, fallback: string): string {
    const k = `cleanup.cat.${key}` as Key;
    return key === "screenshots" || key === "utility_clutter" || key === "low_quality" ? t(k) : fallback;
  }

  function catHint(key: string): string {
    if (key === "screenshots") return t("cleanup.cat.screenshotsHint");
    if (key === "utility_clutter") return t("cleanup.cat.utility_clutterHint");
    if (key === "low_quality") return t("cleanup.cat.low_qualityHint");
    return "";
  }

  function reasonLabel(reason: string): string {
    if (reason === "screenshot_name") return t("cleanup.reason.screenshot_name");
    if (reason === "png_no_exif") return t("cleanup.reason.png_no_exif");
    if (reason === "utility_keyword") return t("cleanup.reason.utility_keyword");
    if (reason === "low_resolution") return t("cleanup.reason.low_resolution");
    return t("cleanup.reason.ai_visual");
  }

  function toggleItem(id: number): void {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    selected = next;
  }

  function selectGroup(group: CleanupGroupDto): void {
    const next = new Set(selected);
    for (const it of group.items) next.add(it.id);
    selected = next;
  }

  async function moveToTrash(ids: number[]): Promise<void> {
    if (busy || ids.length === 0) return;
    busy = true;
    try {
      const n = await catalog.backend.trashMedia(ids);
      const next = new Set(selected);
      for (const id of ids) next.delete(id);
      selected = next;
      await load();
      await catalog.refreshSidebar();
      await catalog.refreshStatus();
      catalog.flash(t("cleanup.movedToTrash", { n }));
    } catch (e) {
      catalog.fail(e);
    } finally {
      busy = false;
    }
  }
</script>

<section class="flex h-full min-w-0 flex-1 flex-col bg-canvas" aria-label={t("view.cleanup")}>
  <header class="flex h-toolbar shrink-0 items-center gap-3 border-b border-line px-5">
    <h1 class="text-base font-semibold text-ink">{t("view.cleanup")}</h1>
    <span class="data text-xs text-ink-3">
      {t("cleanup.summary", { n: count(totalItems), size: bytes(totalBytes) })}
    </span>
    <span class="flex-1"></span>
    {#if selected.size > 0}
      <button class="btn btn-ghost h-7 px-2.5 text-xs" disabled={busy} onclick={() => (selected = new Set())}>
        {t("cleanup.clearSelection")}
      </button>
      <button
        class="btn btn-danger h-7 gap-1.5 px-3 text-xs"
        disabled={busy}
        onclick={() => void moveToTrash([...selected])}
      >
        <Trash2 size={13} strokeWidth={1.75} />
        <span>{t("cleanup.trashSelected", { n: count(selected.size) })}</span>
      </button>
    {:else}
      <span class="hidden text-xs text-ink-3 lg:inline">{t("cleanup.hint")}</span>
    {/if}
  </header>

  {#if groups.length > 0}
    <div class="flex shrink-0 items-center gap-1.5 overflow-x-auto border-b border-line bg-surface px-5 py-2">
      <button
        class="shrink-0 rounded-full border px-3 py-1 text-xs font-medium transition-colors {activeCategory === null
          ? 'border-accent bg-accent-soft text-accent'
          : 'border-line bg-raised text-ink-2 hover:border-line-strong hover:text-ink'}"
        onclick={() => (activeCategory = null)}
      >
        {t("cleanup.all")} <span class="data opacity-75">· {count(totalItems)}</span>
      </button>
      {#each groups as g (g.key)}
        <button
          class="shrink-0 rounded-full border px-3 py-1 text-xs font-medium transition-colors {activeCategory === g.key
            ? 'border-accent bg-accent-soft text-accent'
            : 'border-line bg-raised text-ink-2 hover:border-line-strong hover:text-ink'}"
          onclick={() => (activeCategory = activeCategory === g.key ? null : g.key)}
        >
          {catTitle(g.key, g.titleTr)} <span class="data opacity-75">· {count(g.count)}</span>
        </button>
      {/each}
    </div>
  {/if}

  {#if groups.length === 0}
    <div class="flex flex-1 flex-col items-center justify-center gap-2 px-6 text-center">
      <BrushCleaning size={28} strokeWidth={1.5} class="text-ink-3" />
      <p class="text-sm font-medium text-ink">{t("cleanup.empty")}</p>
      <p class="max-w-md text-xs text-ink-3">{t("cleanup.emptyHint")}</p>
    </div>
  {:else}
    <div class="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto p-5">
      {#each visibleGroups as g (g.key)}
        <article class="flex flex-col gap-3 rounded-xl border border-line bg-surface p-4 shadow-sm">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex items-center gap-2.5">
              {#if g.key === "screenshots"}
                <Smartphone size={16} strokeWidth={1.75} class="text-accent" />
              {:else if g.key === "utility_clutter"}
                <FileText size={16} strokeWidth={1.75} class="text-accent" />
              {:else}
                <ImageOff size={16} strokeWidth={1.75} class="text-accent" />
              {/if}
              <div>
                <h2 class="text-sm font-semibold text-ink">
                  {catTitle(g.key, g.titleTr)}
                  <span class="data ml-1.5 text-xs font-normal text-ink-3">
                    {count(g.count)} · {bytes(g.totalBytes)}
                  </span>
                </h2>
                <p class="text-xs text-ink-3">{catHint(g.key)}</p>
              </div>
            </div>
            <div class="flex items-center gap-2">
              <button class="btn btn-secondary h-7 px-2.5 text-xs" disabled={busy} onclick={() => selectGroup(g)}>
                {t("cleanup.selectAll")}
              </button>
              <button
                class="btn btn-danger h-7 gap-1.5 px-2.5 text-xs"
                disabled={busy}
                onclick={() => void moveToTrash(g.items.map((i) => i.id))}
              >
                <Trash2 size={12} strokeWidth={2} />
                <span>{t("cleanup.trashCategory", { n: count(g.count) })}</span>
              </button>
            </div>
          </div>

          <div class="grid grid-cols-[repeat(auto-fill,minmax(190px,1fr))] gap-3">
            {#each g.items as it (it.id)}
              {@const checked = selected.has(it.id)}
              <button
                class="group flex flex-col overflow-hidden rounded-lg border text-left transition-colors {checked
                  ? 'border-accent bg-accent-soft'
                  : 'border-line bg-canvas hover:border-line-strong'}"
                onclick={() => toggleItem(it.id)}
                aria-pressed={checked}
              >
                <div class="relative aspect-[4/3] w-full overflow-hidden bg-raised">
                  <img
                    src={catalog.backend.thumbUrl("md", it.hash)}
                    alt=""
                    loading="lazy"
                    draggable="false"
                    class="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                  />
                  <span
                    class="absolute top-2 left-2 flex size-5 items-center justify-center rounded-md border transition-colors {checked
                      ? 'border-accent bg-accent text-accent-ink'
                      : 'media-badge border-line-strong'}"
                  >
                    {#if checked}
                      <Check size={12} strokeWidth={2.5} />
                    {/if}
                  </span>
                  <span class="media-badge absolute right-2 bottom-2 rounded-full px-2 py-0.5 text-2xs">
                    {reasonLabel(it.reason)}
                  </span>
                </div>
                <div class="flex flex-col gap-0.5 p-2.5">
                  <p class="truncate text-xs font-medium text-ink" title={it.fileName}>{it.fileName}</p>
                  <p class="data text-2xs text-ink-3">
                    {resolution(it.width, it.height)} · {bytes(it.sizeBytes)}
                  </p>
                </div>
              </button>
            {/each}
          </div>
        </article>
      {/each}
    </div>
  {/if}
</section>
