<script lang="ts">
  import Archive from "@lucide/svelte/icons/archive";
  import BrushCleaning from "@lucide/svelte/icons/brush-cleaning";
  import ChevronRight from "@lucide/svelte/icons/chevron-right";
  import Copy from "@lucide/svelte/icons/copy";
  import Film from "@lucide/svelte/icons/film";
  import Heart from "@lucide/svelte/icons/heart";
  import MapPin from "@lucide/svelte/icons/map-pin";
  import Play from "@lucide/svelte/icons/play";
  import Sparkles from "@lucide/svelte/icons/sparkles";
  import Trash2 from "@lucide/svelte/icons/trash-2";
  import { onMount } from "svelte";

  import type { EventCard, MemoryCardDto, PersonCard, PlacePinDto, ThemeGroupDto, ViewKey } from "../api/types";
  import { count } from "../format";
  import { coreText, t, themeLabel, themePriority } from "../i18n";
  import type { Catalog } from "../state/catalog.svelte";
  import FaceThumb from "./FaceThumb.svelte";
  import MemoriesStrip from "./MemoriesStrip.svelte";

  interface Props {
    catalog: Catalog;
  }

  let { catalog }: Props = $props();

  let memories = $state.raw<MemoryCardDto[]>([]);
  let themes = $state.raw<ThemeGroupDto[]>([]);
  let people = $state.raw<PersonCard[]>([]);
  let places = $state.raw<PlacePinDto[]>([]);
  let events = $state.raw<EventCard[]>([]);

  onMount(() => {
    void load();
  });

  async function load(): Promise<void> {
    try {
      const [m, th, p, pl, ev] = await Promise.all([
        catalog.backend.listMemories(),
        catalog.backend.listThemes(),
        catalog.backend.listPeople(),
        catalog.backend.listPlaces(),
        catalog.backend.listEvents(),
      ]);
      memories = m;
      themes = th;
      people = [...p.named, ...p.unnamed].slice(0, 12);
      places = pl.slice(0, 8);
      events = [...ev]
        .sort((a, b) => themePriority(b.category) - themePriority(a.category) || b.startUtc - a.startUtc)
        .slice(0, 8);
    } catch (e) {
      catalog.fail(e);
    }
  }

  function openTheme(group: ThemeGroupDto, autoplay = false): void {
    const label = themeLabel(group.key, group.titleTr);
    void catalog
      .open(
        { kind: "memory", ids: group.mediaIds },
        catalog.grouping,
        {
          title: label,
          subtitle: t("status.photos", { n: count(group.count) }),
        },
      )
      .then(() => {
        if (autoplay && catalog.total > 0) catalog.startSlideshow();
      });
  }

  function openPerson(c: PersonCard): void {
    const view =
      c.personId !== null ? { kind: "person" as const, id: c.personId } : { kind: "cluster" as const, id: c.clusterId ?? 0 };
    void catalog.open(view, catalog.grouping, {
      title: c.name ?? t("people.unnamedPerson"),
      subtitle: t("status.photos", { n: count(c.photoCount) }),
    });
  }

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

  function openEvent(e: EventCard): void {
    const title = e.locked ? e.title : (coreText(e.title) ?? e.title);
    void catalog.open({ kind: "event", id: e.id }, catalog.grouping, {
      title,
      subtitle: [coreText(e.range), e.place].filter(Boolean).join(" · "),
    });
  }

  const counts = $derived(new Map(catalog.sidebar?.views.map((v) => [v.key, v.count]) ?? []));

  const CATEGORIES: { key: ViewKey; label: string; icon: typeof Heart }[] = [
    { key: "favorites", label: t("view.favorites"), icon: Heart },
    { key: "videos", label: t("view.videos"), icon: Film },
    { key: "duplicates", label: t("view.duplicates"), icon: Copy },
    { key: "cleanup", label: t("view.cleanup"), icon: BrushCleaning },
    { key: "archived", label: t("view.archived"), icon: Archive },
    { key: "trash", label: t("view.trash"), icon: Trash2 },
  ];
</script>

<section class="flex h-full min-w-0 flex-1 flex-col bg-canvas" aria-label={t("view.explore")}>
  <header class="flex h-toolbar shrink-0 items-center gap-3 border-b border-line px-5">
    <h1 class="text-base font-semibold text-ink">{t("view.explore")}</h1>
    <span class="text-xs text-ink-3">{t("explore.subtitle")}</span>
  </header>

  <div class="flex min-h-0 flex-1 flex-col gap-7 overflow-y-auto px-5 py-5">
    <!-- 1. Yıllar Önce Bugün -->
    <div>
      <div class="mb-2.5 flex items-center justify-between">
        <h2 class="text-sm font-semibold text-ink">{t("explore.memories")}</h2>
      </div>
      {#if memories.length > 0}
        <MemoriesStrip {catalog} {memories} compact />
      {:else}
        <p class="rounded-lg border border-line bg-surface px-4 py-3 text-xs text-ink-3">{t("explore.noMemories")}</p>
      {/if}
    </div>

    <!-- 2. Yapay Zekâ Temaları (Doğum Günü, Kamp, Tatil, Yıldönümü, Gezi, Mutlu Gün vb.) -->
    <div>
      <div class="mb-3 flex items-center justify-between gap-2">
        <div class="flex items-center gap-2">
          <Sparkles size={15} strokeWidth={1.75} class="text-accent" />
          <h2 class="text-sm font-semibold text-ink">{t("explore.themes")}</h2>
          <span class="hidden text-xs text-ink-3 sm:inline">{t("explore.themesHint")}</span>
        </div>
        {#if events.length > 0}
          <button
            class="btn btn-ghost h-7 px-2 text-xs text-accent"
            onclick={() => catalog.open({ kind: "events" })}
          >
            {t("view.events")}<ChevronRight size={14} strokeWidth={1.75} />
          </button>
        {/if}
      </div>
      {#if themes.length > 0}
        <div class="grid grid-cols-[repeat(auto-fill,minmax(188px,1fr))] gap-3">
          {#each themes as th (th.key)}
            {@const label = themeLabel(th.key, th.titleTr)}
            <div class="group relative h-32 overflow-hidden rounded-xl border border-line bg-raised shadow-sm transition-colors hover:border-line-strong">
              <button
                class="block h-full w-full text-left"
                onclick={() => openTheme(th, false)}
                aria-label={label}
              >
                {#if th.coverHash}
                  <img
                    src={catalog.backend.thumbUrl("md", th.coverHash)}
                    alt=""
                    loading="lazy"
                    draggable="false"
                    class="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                  />
                {/if}
                <div class="media-badge absolute inset-x-2 bottom-2 flex items-center gap-1.5 rounded-md px-2.5 py-1.5">
                  <Sparkles size={12} strokeWidth={2} class="shrink-0 text-accent" />
                  <span class="min-w-0 flex-1 truncate text-xs font-semibold">{label}</span>
                  <span class="data text-2xs opacity-80">{count(th.count)}</span>
                </div>
              </button>
              <button
                class="media-badge absolute top-2 right-2 flex size-7 items-center justify-center rounded-full opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
                onclick={(ev) => {
                  ev.stopPropagation();
                  openTheme(th, true);
                }}
                title={t("mem.play")}
                aria-label={t("mem.play")}
              >
                <Play size={12} strokeWidth={2} />
              </button>
            </div>
          {/each}
        </div>
      {:else}
        <p class="rounded-lg border border-line bg-surface px-4 py-3 text-xs text-ink-3">{t("explore.noThemes")}</p>
      {/if}
    </div>

    <!-- 3. Kişiler (Yuvarlak avatarlar) -->
    {#if people.length > 0}
      <div>
        <div class="mb-3 flex items-center justify-between">
          <h2 class="text-sm font-semibold text-ink">{t("explore.people")}</h2>
          <button
            class="btn btn-ghost h-7 px-2 text-xs text-accent"
            onclick={() => catalog.open({ kind: "people" })}
          >
            {t("explore.seeAll")}<ChevronRight size={14} strokeWidth={1.75} />
          </button>
        </div>
        <div class="flex gap-4 overflow-x-auto pb-2">
          {#each people as c (c.personId !== null ? `p${c.personId}` : `c${c.clusterId}`)}
            <button
              class="group flex w-20 shrink-0 flex-col items-center gap-1.5 text-center"
              onclick={() => openPerson(c)}
            >
              <div class="rounded-full p-0.5 ring-2 ring-transparent transition-all group-hover:ring-accent">
                <FaceThumb {catalog} face={c.cover} width={68} height={68} circle />
              </div>
              <span class="w-full truncate text-xs font-medium {c.name ? 'text-ink' : 'text-ink-3'}">
                {c.name ?? t("people.unnamed")}
              </span>
            </button>
          {/each}
        </div>
      </div>
    {/if}

    <!-- 4. Yerler -->
    {#if places.length > 0}
      <div>
        <div class="mb-3 flex items-center justify-between">
          <h2 class="text-sm font-semibold text-ink">{t("explore.places")}</h2>
          <button
            class="btn btn-ghost h-7 px-2 text-xs text-accent"
            onclick={() => catalog.open({ kind: "places" })}
          >
            {t("explore.seeAll")}<ChevronRight size={14} strokeWidth={1.75} />
          </button>
        </div>
        <div class="grid grid-cols-[repeat(auto-fill,minmax(176px,1fr))] gap-3">
          {#each places as p (`${p.name}:${p.lat}`)}
            <button
              class="group relative h-28 overflow-hidden rounded-lg border border-line bg-raised text-left shadow-sm"
              onclick={() => openPlace(p)}
            >
              {#if p.coverHash}
                <img
                  src={catalog.backend.thumbUrl("md", p.coverHash)}
                  alt=""
                  loading="lazy"
                  draggable="false"
                  class="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                />
              {/if}
              <div class="media-badge absolute inset-x-2 bottom-2 flex items-center gap-1.5 rounded-md px-2.5 py-1.5">
                <MapPin size={12} strokeWidth={2} class="shrink-0" />
                <span class="min-w-0 flex-1 truncate text-xs font-medium">{p.name}</span>
                <span class="data text-2xs opacity-80">{count(p.count)}</span>
              </div>
            </button>
          {/each}
        </div>
      </div>
    {/if}

    <!-- 5. Son Etkinlikler -->
    {#if events.length > 0}
      <div>
        <div class="mb-3 flex items-center justify-between">
          <h2 class="text-sm font-semibold text-ink">{t("explore.recentEvents")}</h2>
          <button
            class="btn btn-ghost h-7 px-2 text-xs text-accent"
            onclick={() => catalog.open({ kind: "events" })}
          >
            {t("explore.seeAll")}<ChevronRight size={14} strokeWidth={1.75} />
          </button>
        </div>
        <div class="grid grid-cols-[repeat(auto-fill,minmax(210px,1fr))] gap-3">
          {#each events as e (e.id)}
            <button
              class="group flex flex-col overflow-hidden rounded-lg border border-line bg-surface text-left shadow-sm transition-colors hover:border-line-strong"
              onclick={() => openEvent(e)}
            >
              <div class="relative aspect-[16/10] w-full overflow-hidden bg-raised">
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
              </div>
              <div class="flex flex-col gap-0.5 p-2.5">
                <span class="truncate text-sm font-medium text-ink">
                  {e.locked ? e.title : coreText(e.title)}
                </span>
                <span class="data truncate text-2xs text-ink-3">
                  {coreText(e.range)} · {count(e.count)}
                </span>
              </div>
            </button>
          {/each}
        </div>
      </div>
    {/if}

    <!-- 6. Hızlı Kategoriler -->
    <div>
      <h2 class="mb-3 text-sm font-semibold text-ink">{t("explore.categories")}</h2>
      <div class="flex flex-wrap gap-2.5">
        {#each CATEGORIES as cat (cat.key)}
          <button
            class="flex items-center gap-2.5 rounded-xl border border-line bg-surface px-4 py-2.5 text-sm font-medium text-ink shadow-sm transition-colors hover:border-line-strong hover:bg-raised"
            onclick={() => catalog.open({ kind: cat.key })}
          >
            <cat.icon size={15} strokeWidth={1.75} class={cat.key === "favorites" ? "text-heart" : "text-accent"} />
            <span>{cat.label}</span>
            <span class="data rounded-full bg-raised px-2 py-0.5 text-2xs text-ink-2">
              {count(counts.get(cat.key) ?? 0)}
            </span>
          </button>
        {/each}
      </div>
    </div>
  </div>
</section>
