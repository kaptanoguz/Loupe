<script lang="ts">
  import Lock from "@lucide/svelte/icons/lock";
  import LockOpen from "@lucide/svelte/icons/lock-open";
  import Pencil from "@lucide/svelte/icons/pencil";
  import Sparkles from "@lucide/svelte/icons/sparkles";
  import { onMount, tick } from "svelte";

  import type { EventCard } from "../api/types";
  import { count } from "../format";
  import { coreText, t, themeLabel, themePriority } from "../i18n";
  import type { Catalog } from "../state/catalog.svelte";

  interface Props {
    catalog: Catalog;
  }

  let { catalog }: Props = $props();

  let events = $state.raw<EventCard[] | null>(null);
  let editing = $state<number | null>(null);
  let draft = $state("");
  let field = $state<HTMLInputElement>();
  let activeCategory = $state<string | null>(null);
  let sortMode = $state<"featured" | "newest">("featured");
  let regrouping = $state(false);

  onMount(() => void load());

  async function load(): Promise<void> {
    try {
      events = await catalog.backend.listEvents();
    } catch (e) {
      catalog.fail(e);
    }
  }

  async function regroup(): Promise<void> {
    if (regrouping) return;
    regrouping = true;
    try {
      events = await catalog.backend.reclusterEvents();
      catalog.flash(t("events.regrouped"));
      void catalog.refreshSidebar();
    } catch (e) {
      catalog.fail(e);
    } finally {
      regrouping = false;
    }
  }

  function replace(card: EventCard): void {
    events = (events ?? []).map((e) => (e.id === card.id ? card : e));
  }

  const titleOf = (e: EventCard): string => (e.locked ? e.title : (coreText(e.title) ?? e.title));

  function open(e: EventCard): void {
    void catalog.open({ kind: "event", id: e.id }, catalog.grouping, {
      title: titleOf(e),
      subtitle: [coreText(e.range), e.place].filter(Boolean).join(" · "),
    });
  }

  async function edit(e: EventCard): Promise<void> {
    editing = e.id;
    draft = e.title;
    await tick();
    field?.select();
  }

  async function commit(): Promise<void> {
    const id = editing;
    const title = draft.trim();
    editing = null;
    const current = events?.find((e) => e.id === id);
    if (id === null || !title || !current || title === current.title) return;
    try {
      replace(await catalog.backend.renameEvent(id, title));
      catalog.flash(t("events.renamed"));
    } catch (e) {
      catalog.fail(e);
    }
  }

  async function toggleLock(e: EventCard): Promise<void> {
    try {
      replace(await catalog.backend.setEventLocked(e.id, !e.locked));
    } catch (err) {
      catalog.fail(err);
    }
  }

  function onkeydown(e: KeyboardEvent): void {
    if (e.key === "Enter") {
      e.preventDefault();
      void commit();
    } else if (e.key === "Escape") {
      e.preventDefault();
      editing = null;
    }
  }

  const locked = $derived(events?.filter((e) => e.locked).length ?? 0);

  const categories = $derived.by(() => {
    const map = new Map<string, number>();
    for (const e of events ?? []) {
      if (e.category) map.set(e.category, (map.get(e.category) ?? 0) + 1);
    }
    return [...map.entries()].sort(
      (a, b) => themePriority(b[0]) - themePriority(a[0]) || b[1] - a[1] || a[0].localeCompare(b[0]),
    );
  });

  const visibleEvents = $derived.by(() => {
    const filtered = activeCategory ? (events ?? []).filter((e) => e.category === activeCategory) : [...(events ?? [])];
    if (sortMode === "featured") {
      return filtered.sort((a, b) => themePriority(b.category) - themePriority(a.category) || b.startUtc - a.startUtc);
    }
    return filtered.sort((a, b) => b.startUtc - a.startUtc);
  });
</script>

<section class="flex h-full min-w-0 flex-1 flex-col" aria-label={t("view.events")}>
  <header class="flex h-toolbar shrink-0 items-center gap-3 border-b border-line px-5">
    <h1 class="text-base font-semibold text-ink">{t("view.events")}</h1>
    <span class="data text-2xs text-ink-3">{t("events.summary", { n: count(events?.length ?? 0), locked: count(locked) })}</span>
    <span class="flex-1"></span>
    <div class="flex items-center rounded-lg border border-line bg-surface p-0.5 text-xs">
      <button
        class="rounded-md px-2.5 py-1 font-medium transition-colors {sortMode === 'featured'
          ? 'bg-accent-soft text-accent'
          : 'text-ink-3 hover:text-ink'}"
        onclick={() => (sortMode = "featured")}
      >
        {t("events.sortFeatured")}
      </button>
      <button
        class="rounded-md px-2.5 py-1 font-medium transition-colors {sortMode === 'newest'
          ? 'bg-accent-soft text-accent'
          : 'text-ink-3 hover:text-ink'}"
        onclick={() => (sortMode = "newest")}
      >
        {t("events.sortNewest")}
      </button>
    </div>
    <button
      class="btn btn-secondary h-7 gap-1.5 px-2.5 text-xs"
      onclick={() => void regroup()}
      disabled={regrouping}
    >
      <Sparkles size={13} strokeWidth={1.75} class="text-accent" />
      <span>{t("events.regroup")}</span>
    </button>
  </header>

  {#if categories.length > 0}
    <div class="flex shrink-0 items-center gap-1.5 overflow-x-auto border-b border-line bg-surface px-5 py-2">
      <button
        class="shrink-0 rounded-full border px-3 py-1 text-xs font-medium transition-colors {activeCategory === null
          ? 'border-accent bg-accent-soft text-accent'
          : 'border-line bg-raised text-ink-2 hover:border-line-strong hover:text-ink'}"
        onclick={() => (activeCategory = null)}
      >
        {t("events.allCategories")} <span class="data opacity-75">· {count(events?.length ?? 0)}</span>
      </button>
      {#each categories as [cat, n] (cat)}
        <button
          class="shrink-0 rounded-full border px-3 py-1 text-xs font-medium transition-colors {activeCategory === cat
            ? 'border-accent bg-accent-soft text-accent'
            : 'border-line bg-raised text-ink-2 hover:border-line-strong hover:text-ink'}"
          onclick={() => (activeCategory = activeCategory === cat ? null : cat)}
        >
          {themeLabel(cat)} <span class="data opacity-75">· {count(n)}</span>
        </button>
      {/each}
    </div>
  {/if}

  <div class="min-h-0 flex-1 overflow-y-auto px-5 py-4">
    {#if events && events.length === 0}
      <p class="label pt-6">{t("events.none")}</p>
    {:else if events && visibleEvents.length === 0}
      <p class="label pt-6">{t("events.categoryEmpty")}</p>
    {/if}
    <ul class="grid grid-cols-[repeat(auto-fill,minmax(228px,1fr))] gap-3.5">
      {#each visibleEvents as e (e.id)}
        <li class="group flex flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-sm transition-colors hover:border-line-strong">
          <button
            class="relative block aspect-[3/2] w-full overflow-hidden bg-raised"
            onclick={() => open(e)}
            aria-label={t("events.open", { name: titleOf(e) })}
          >
            {#if e.coverHash}
              <img
                src={catalog.backend.thumbUrl("md", e.coverHash)}
                alt=""
                loading="lazy"
                draggable="false"
                class="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
              />
            {/if}
            {#if e.category}
              <span class="media-badge absolute top-2 left-2 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-2xs font-medium">
                <Sparkles size={10} strokeWidth={2} class="text-accent" />
                {themeLabel(e.category)}
              </span>
            {/if}
          </button>
          <div class="flex flex-col gap-1 p-3">
            <div class="flex items-center gap-1">
              {#if editing === e.id}
                <input
                  bind:this={field}
                  bind:value={draft}
                  {onkeydown}
                  onblur={commit}
                  class="input h-7 min-w-0 flex-1"
                  aria-label={t("events.titleLabel")}
                />
              {:else}
                <button class="min-w-0 flex-1 truncate text-left text-sm font-medium text-ink" ondblclick={() => edit(e)} onclick={() => open(e)}>
                  {titleOf(e)}
                </button>
                <button class="btn btn-ghost h-6 px-1" onclick={() => edit(e)} aria-label={t("vh.rename")}>
                  <Pencil size={12} strokeWidth={1.75} />
                </button>
              {/if}
              <button
                class="btn btn-ghost h-6 px-1 {e.locked ? 'text-accent' : 'text-ink-3'}"
                onclick={() => toggleLock(e)}
                aria-label={e.locked ? t("events.unlock") : t("events.lock")}
                aria-pressed={e.locked}
                title={e.locked ? t("events.lockedTitle") : t("events.autoTitle")}
              >
                {#if e.locked}<Lock size={12} strokeWidth={1.75} />{:else}<LockOpen size={12} strokeWidth={1.75} />{/if}
              </button>
            </div>
            <div class="data flex justify-between gap-2 text-2xs text-ink-3">
              <span class="truncate">{coreText(e.range)}</span>
              <span>{count(e.count)}</span>
            </div>
            {#if e.place}<span class="truncate text-xs text-ink-2">{e.place}</span>{/if}
          </div>
        </li>
      {/each}
    </ul>
  </div>
</section>
