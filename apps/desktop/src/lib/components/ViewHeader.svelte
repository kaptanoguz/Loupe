<script lang="ts">
  import ArrowLeft from "@lucide/svelte/icons/arrow-left";
  import Info from "@lucide/svelte/icons/info";
  import LayoutGrid from "@lucide/svelte/icons/layout-grid";
  import MapIcon from "@lucide/svelte/icons/map";
  import Pencil from "@lucide/svelte/icons/pencil";
  import Save from "@lucide/svelte/icons/save";
  import Trash from "@lucide/svelte/icons/trash";
  import { tick } from "svelte";

  import type { View } from "../api/types";
  import { count } from "../format";
  import { t } from "../i18n";
  import type { Catalog } from "../state/catalog.svelte";
  import ArrangeMenu from "./ArrangeMenu.svelte";

  interface Props {
    catalog: Catalog;
  }

  let { catalog }: Props = $props();

  let naming = $state(false);
  let name = $state("");
  let field = $state<HTMLInputElement>();

  const view = $derived(catalog.view);
  const album = $derived(
    view.kind === "smart_album" ? catalog.sidebar?.smartAlbums.find((a) => a.id === view.id) : undefined,
  );
  const root = $derived(["all", "favorites", "videos", "archived", "trash", "library", "album"].includes(view.kind));
  const rootTitle = $derived.by(() => {
    switch (view.kind) {
      case "all":
        return t("view.all");
      case "favorites":
        return t("view.favorites");
      case "videos":
        return t("view.videos");
      case "archived":
        return t("view.archived");
      case "trash":
        return t("view.trash");
      case "library":
        return catalog.sidebar?.libraries.find((l) => l.id === view.id)?.name ?? t("sidebar.folder");
      case "album":
        return catalog.sidebar?.albums.find((a) => a.id === view.id)?.name ?? t("vh.album");
      default:
        return "";
    }
  });
  const title = $derived(root ? rootTitle : (catalog.heading?.title ?? album?.name ?? ""));
  const parent = $derived.by((): { view: View; label: string } => {
    switch (view.kind) {
      case "person":
      case "cluster":
        return { view: { kind: "people" }, label: t("view.people") };
      case "event":
        return { view: { kind: "events" }, label: t("view.events") };
      case "place":
        return { view: { kind: "places" }, label: t("view.places") };
      default:
        return { view: { kind: "all" }, label: t("view.all") };
    }
  });

  async function startSave(): Promise<void> {
    naming = true;
    name = view.kind === "album" ? rootTitle : (catalog.heading?.input ?? "");
    await tick();
    field?.select();
  }

  async function save(): Promise<void> {
    if (view.kind === "album") return renameManual(view.id);
    if (view.kind !== "search" || !name.trim()) return;
    try {
      const a = await catalog.backend.saveSmartAlbum(name.trim(), view.query, true);
      naming = false;
      await catalog.refreshSidebar();
      catalog.flash(t("vh.smartSaved", { name: a.name }));
      void catalog.open({ kind: "smart_album", id: a.id }, catalog.grouping, { title: a.name });
    } catch (e) {
      catalog.fail(e);
    }
  }

  async function removeAlbum(): Promise<void> {
    if (view.kind !== "smart_album") return;
    try {
      await catalog.backend.deleteSmartAlbum(view.id);
      await catalog.refreshSidebar();
      catalog.flash(t("vh.smartDeleted"));
      void catalog.open({ kind: "all" });
    } catch (e) {
      catalog.fail(e);
    }
  }

  async function renameManual(id: number): Promise<void> {
    if (!name.trim()) return;
    try {
      const a = await catalog.backend.renameAlbum(id, name.trim());
      naming = false;
      await catalog.refreshSidebar();
      catalog.flash(t("vh.renamed", { name: a.name }));
    } catch (e) {
      catalog.fail(e);
    }
  }

  let confirmDelete = $state(false);

  async function deleteManual(id: number): Promise<void> {
    try {
      await catalog.backend.deleteAlbum(id);
      confirmDelete = false;
      await catalog.refreshSidebar();
      catalog.flash(t("vh.albumDeleted"));
      void catalog.open({ kind: "all" });
    } catch (e) {
      catalog.fail(e);
    }
  }

  async function exclude(): Promise<void> {
    const it = catalog.selectedItem;
    if (view.kind !== "event" || !it) return;
    try {
      const card = await catalog.backend.excludeFromEvent(view.id, [it.id]);
      catalog.heading = { title: card.title, subtitle: [card.range, card.place].filter(Boolean).join(" · ") };
      catalog.flash(t("vh.excluded"));
      await catalog.open(view);
    } catch (e) {
      catalog.fail(e);
    }
  }

  function onkeydown(e: KeyboardEvent): void {
    if (e.key === "Enter") {
      e.preventDefault();
      void save();
    } else if (e.key === "Escape") {
      e.preventDefault();
      naming = false;
    }
  }
</script>

<header class="flex h-toolbar shrink-0 items-center gap-3 border-b border-line bg-canvas px-4" aria-label={t("vh.label")}>
  {#if !root}
    <button
      class="btn btn-ghost size-8 justify-center rounded-full p-0"
      onclick={() => catalog.open(parent.view)}
      title={parent.label}
      aria-label={t("vh.back", { name: parent.label })}
    >
      <ArrowLeft size={15} strokeWidth={1.75} />
    </button>
  {/if}
  <div class="flex min-w-0 flex-1 items-baseline gap-2.5">
    <h1 class="truncate text-base font-semibold text-ink">{title}</h1>
    {#if catalog.heading?.subtitle}<span class="truncate text-xs text-ink-3">{catalog.heading.subtitle}</span>{/if}
    <span class="data text-2xs text-ink-3">{count(catalog.total)}</span>
  </div>
  {#if view.kind === "search"}
    {#if naming}
      <input
        bind:this={field}
        bind:value={name}
        {onkeydown}
        class="input w-56"
        placeholder={t("sidebar.albumName")}
        aria-label={t("vh.smartName")}
      />
      <button class="btn btn-primary" onclick={save} disabled={!name.trim()}>{t("common.save")}</button>
    {:else}
      <button class="btn" onclick={startSave}><Save size={14} strokeWidth={1.75} />{t("vh.saveSmart")}</button>
    {/if}
  {:else if view.kind === "event"}
    <button class="btn" onclick={exclude} disabled={!catalog.selectedItem}>{t("vh.exclude")}</button>
  {:else if view.kind === "album"}
    {@const id = view.id}
    {#if naming}
      <input bind:this={field} bind:value={name} {onkeydown} class="input w-56" aria-label={t("sidebar.albumName")} />
      <button class="btn btn-primary" onclick={save} disabled={!name.trim()}>{t("common.save")}</button>
    {:else if confirmDelete}
      <span class="text-xs text-ink-2">{t("vh.confirmDelete")}</span>
      <button class="btn" onclick={() => (confirmDelete = false)}>{t("common.cancel")}</button>
      <button class="btn btn-danger" onclick={() => deleteManual(id)}>{t("common.delete")}</button>
    {:else}
      <button class="btn" onclick={startSave}><Pencil size={14} strokeWidth={1.75} />{t("vh.rename")}</button>
      <button class="btn" onclick={() => (confirmDelete = true)}><Trash size={14} strokeWidth={1.75} />{t("vh.deleteAlbum")}</button>
    {/if}
  {:else if view.kind === "smart_album"}
    <button class="btn" onclick={removeAlbum}><Trash size={14} strokeWidth={1.75} />{t("vh.deleteAlbum")}</button>
  {:else if view.kind === "places"}
    {@const map = catalog.mapOptions.map}
    <div class="flex" role="radiogroup" aria-label={t("vh.placesAs")}>
      <button
        class="btn rounded-r-none {map ? 'z-10 border-accent bg-accent-soft text-accent' : 'text-ink-3'}"
        role="radio"
        aria-checked={map}
        onclick={() => catalog.setMap({ map: true })}><MapIcon size={14} strokeWidth={1.75} />{t("vh.map")}</button
      >
      <button
        class="btn -ml-px rounded-l-none {map ? 'text-ink-3' : 'z-10 border-accent bg-accent-soft text-accent'}"
        role="radio"
        aria-checked={!map}
        onclick={() => catalog.setMap({ map: false })}><LayoutGrid size={14} strokeWidth={1.75} />{t("vh.grid")}</button
      >
    </div>
  {/if}
  {#if !(view.kind === "places" && catalog.mapOptions.map)}<ArrangeMenu {catalog} />{/if}
  <button
    class="btn btn-ghost size-8 justify-center rounded-full p-0 {catalog.inspectorOpen ? 'bg-accent-soft text-accent' : 'text-ink-2'}"
    onclick={() => catalog.dispatch({ type: "inspector" })}
    title={t("loupe.info")}
    aria-label={t("loupe.info")}
    aria-pressed={catalog.inspectorOpen}
  >
    <Info size={15} strokeWidth={1.75} />
  </button>
</header>
