<script lang="ts">
  import Archive from "@lucide/svelte/icons/archive";
  import BrushCleaning from "@lucide/svelte/icons/brush-cleaning";
  import Calendar from "@lucide/svelte/icons/calendar";
  import CommandIcon from "@lucide/svelte/icons/command";
  import Compass from "@lucide/svelte/icons/compass";
  import Copy from "@lucide/svelte/icons/copy";
  import Film from "@lucide/svelte/icons/film";
  import FolderMinus from "@lucide/svelte/icons/folder-minus";
  import FolderPlus from "@lucide/svelte/icons/folder-plus";
  import GalleryVerticalEnd from "@lucide/svelte/icons/gallery-vertical-end";
  import Heart from "@lucide/svelte/icons/heart";
  import MapIcon from "@lucide/svelte/icons/map";
  import Moon from "@lucide/svelte/icons/moon";
  import Plus from "@lucide/svelte/icons/plus";
  import ScanFace from "@lucide/svelte/icons/scan-face";
  import SlidersHorizontal from "@lucide/svelte/icons/sliders-horizontal";
  import Smartphone from "@lucide/svelte/icons/smartphone";
  import SquareLibrary from "@lucide/svelte/icons/square-library";
  import Sun from "@lucide/svelte/icons/sun";
  import Trash2 from "@lucide/svelte/icons/trash-2";
  import WandSparkles from "@lucide/svelte/icons/wand-sparkles";
  import Wifi from "@lucide/svelte/icons/wifi";
  import type { Component } from "svelte";

  import type { ImportSessionDto, LibraryDto, PhoneDto, View, ViewKey } from "../api/types";
  import { bytes, count, shortUuid } from "../format";
  import { t } from "../i18n";
  import { type Catalog, sameView } from "../state/catalog.svelte";

  interface Props {
    catalog: Catalog;
    onAddFolder: () => void;
    onImport: () => void;
    onImportPhone: (phone?: PhoneDto) => void;
    onRemoveLibrary: (id: number) => Promise<void>;
    searchingPhone: boolean;
    importing: ImportSessionDto | null;
  }

  let { catalog, onAddFolder, onImport, onImportPhone, onRemoveLibrary, searchingPhone, importing }: Props =
    $props();

  let confirming = $state<number | null>(null);
  let removing = $state(false);

  async function remove(id: number): Promise<void> {
    removing = true;
    try {
      await onRemoveLibrary(id);
    } finally {
      removing = false;
      confirming = null;
    }
  }

  const VIEWS: { key: ViewKey; name: string; icon: Component; showCount?: boolean }[] = [
    { key: "all", name: t("view.all"), icon: GalleryVerticalEnd, showCount: true },
    { key: "explore", name: t("view.explore"), icon: Compass, showCount: false },
    { key: "favorites", name: t("view.favorites"), icon: Heart, showCount: true },
    { key: "videos", name: t("view.videos"), icon: Film, showCount: true },
    { key: "events", name: t("view.events"), icon: Calendar, showCount: true },
    { key: "people", name: t("view.people"), icon: ScanFace, showCount: true },
    { key: "places", name: t("view.places"), icon: MapIcon, showCount: true },
  ];

  const UTILITIES: { key: ViewKey; name: string; icon: Component }[] = [
    { key: "duplicates", name: t("view.duplicates"), icon: Copy },
    { key: "cleanup", name: t("view.cleanup"), icon: BrushCleaning },
    { key: "archived", name: t("view.archived"), icon: Archive },
    { key: "trash", name: t("view.trash"), icon: Trash2 },
  ];

  const counts = $derived(new Map(catalog.sidebar?.views.map((v) => [v.key, v.count]) ?? []));
  const phones = $derived(catalog.status?.phones ?? []);

  const libraryView = (id: number): View => ({ kind: "library", id });
  const albumView = (id: number): View => ({ kind: "smart_album", id });
  const manualView = (id: number): View => ({ kind: "album", id });
  const simpleView = (kind: ViewKey): View => ({ kind });

  let naming = $state(false);
  let newName = $state("");

  async function createAlbum(): Promise<void> {
    const name = newName.trim();
    if (!name) {
      naming = false;
      return;
    }
    try {
      const a = await catalog.backend.createAlbum(name);
      naming = false;
      newName = "";
      await catalog.refreshSidebar();
      void catalog.open(manualView(a.id));
    } catch (e) {
      catalog.fail(e);
    }
  }

  function onNameKey(e: KeyboardEvent): void {
    if (e.key === "Enter") {
      e.preventDefault();
      void createAlbum();
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      naming = false;
      newName = "";
    }
  }

  function active(v: View): boolean {
    const cur = catalog.view;
    if (v.kind === "people" && (cur.kind === "person" || cur.kind === "cluster")) return true;
    if (v.kind === "events" && cur.kind === "event") return true;
    return sameView(v, cur);
  }

  const lan = $derived(catalog.status?.lan);
  const mac = typeof navigator !== "undefined" && /Mac/.test(navigator.platform);

  function libTitle(l: LibraryDto): string {
    const parts = [l.root ?? t("sidebar.notMounted"), `${t("sidebar.disk")} ${l.volumeUuid ?? "?"}`, `${t("app.library")} ${l.uuid}`];
    if (l.stateReason) parts.push(l.stateReason);
    return parts.join("\n");
  }

  const progress = $derived(
    importing && importing.totalFiles > 0 ? `${count(importing.doneFiles)}/${count(importing.totalFiles)}` : null,
  );
</script>

<nav class="flex h-full w-sidebar shrink-0 flex-col border-r border-line bg-surface" aria-label={t("sidebar.label")}>
  <div class="flex-1 overflow-y-auto py-2.5">
    <h2 class="label px-3.5 pt-1 pb-1.5">{t("settings.libraries")}</h2>
    <ul class="px-2">
      {#each catalog.sidebar?.libraries ?? [] as lib (lib.id)}
        {@const view = libraryView(lib.id)}
        {@const isAct = active(view)}
        <li class="group relative">
          <button
            class="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition-colors {isAct
              ? 'bg-accent-soft text-accent'
              : 'hover:bg-raised'}"
            onclick={() => catalog.open(view)}
            title={libTitle(lib)}
          >
            <span
              class="size-2 shrink-0 rounded-full {lib.state === 'online'
                ? 'bg-emerald'
                : lib.state === 'error'
                  ? 'bg-danger'
                  : 'border border-ink-3'}"
              aria-label={lib.state}
            ></span>
            <span class="min-w-0 flex-1">
              <span class="block truncate text-sm font-medium {isAct ? 'text-accent' : lib.state === 'online' ? 'text-ink' : 'text-ink-3'}">{lib.name}</span>
              <span class="data block truncate text-2xs text-ink-3">
                {shortUuid(lib.volumeUuid ?? lib.uuid)} · {lib.state === "online"
                  ? t("sidebar.free", { size: bytes(lib.freeBytes) })
                  : t("sidebar.offline")}
              </span>
            </span>
            <span class="data text-2xs text-ink-3 group-hover:invisible">{count(lib.mediaCount)}</span>
          </button>
          <button
            class="absolute top-1.5 right-2 hidden rounded-md p-1 text-ink-3 group-hover:block hover:text-ink"
            onclick={() => (confirming = lib.id)}
            title={t("sidebar.removeTitle")}
            aria-label={t("sidebar.removeLabel", { name: lib.name })}
          >
            <FolderMinus size={14} strokeWidth={1.5} />
          </button>
          {#if confirming === lib.id}
            <div class="my-1 rounded-lg border border-line bg-raised px-3 py-2 text-xs" role="alertdialog" aria-label={t("sidebar.removeFolder")}>
              <p class="text-ink">
                {t("sidebar.removeBody", { n: count(lib.mediaCount) })}
              </p>
              <div class="mt-2 flex gap-2">
                <button class="btn btn-danger" disabled={removing} onclick={() => remove(lib.id)}>
                  {removing ? t("sidebar.removing") : t("common.remove")}
                </button>
                <button class="btn" disabled={removing} onclick={() => (confirming = null)}>{t("common.cancel")}</button>
              </div>
            </div>
          {/if}
        </li>
      {:else}
        <li class="px-2 py-1 text-xs text-ink-3">{t("sidebar.noLibrary")}</li>
      {/each}
    </ul>

    <h2 class="label px-3.5 pt-4 pb-1">{t("sidebar.views")}</h2>
    <ul class="flex flex-col gap-0.5 px-2">
      {#each VIEWS as v (v.key)}
        {@const view = simpleView(v.key)}
        {@const isAct = active(view)}
        <li>
          <button
            class="flex h-8 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-sm transition-colors {isAct
              ? 'bg-accent-soft font-medium text-accent'
              : 'text-ink-2 hover:bg-raised hover:text-ink'}"
            onclick={() => catalog.open(view)}
          >
            <v.icon size={15} strokeWidth={1.75} />
            <span class="flex-1 truncate">{v.name}</span>
            {#if v.showCount}
              <span class="data text-2xs text-ink-3">{count(counts.get(v.key) ?? 0)}</span>
            {/if}
          </button>
        </li>
      {/each}
    </ul>

    <h2 class="label px-3.5 pt-4 pb-1">{t("sidebar.utilities")}</h2>
    <ul class="flex flex-col gap-0.5 px-2">
      {#each UTILITIES as u (u.key)}
        {@const view = simpleView(u.key)}
        {@const isAct = active(view)}
        <li>
          <button
            class="flex h-8 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-sm transition-colors {isAct
              ? 'bg-accent-soft font-medium text-accent'
              : 'text-ink-2 hover:bg-raised hover:text-ink'}"
            onclick={() => catalog.open(view)}
          >
            <u.icon size={15} strokeWidth={1.75} />
            <span class="flex-1 truncate">{u.name}</span>
            <span class="data text-2xs text-ink-3">{count(counts.get(u.key) ?? 0)}</span>
          </button>
        </li>
      {/each}
    </ul>

    <div class="flex items-center justify-between pt-4 pr-2.5 pb-1 pl-3.5">
      <h2 class="label">{t("sidebar.albums")}</h2>
      <button
        class="rounded-md p-1 text-ink-3 hover:bg-raised hover:text-ink"
        onclick={() => (naming = true)}
        title={t("sidebar.newAlbum")}
        aria-label={t("sidebar.newAlbum")}
      >
        <Plus size={14} strokeWidth={1.75} />
      </button>
    </div>
    <ul class="flex flex-col gap-0.5 px-2">
      {#if naming}
        <li class="px-1 py-1">
          <!-- svelte-ignore a11y_autofocus -->
          <input
            class="input h-7 w-full text-sm"
            bind:value={newName}
            onkeydown={onNameKey}
            onblur={() => void createAlbum()}
            placeholder={t("sidebar.albumName")}
            aria-label={t("sidebar.newAlbumName")}
            autofocus
          />
        </li>
      {/if}
      {#each catalog.sidebar?.albums ?? [] as a (a.id)}
        {@const view = manualView(a.id)}
        {@const isAct = active(view)}
        <li>
          <button
            class="flex h-8 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-sm transition-colors {isAct
              ? 'bg-accent-soft font-medium text-accent'
              : 'text-ink-2 hover:bg-raised hover:text-ink'}"
            onclick={() => catalog.open(view)}
          >
            <SquareLibrary size={15} strokeWidth={1.75} />
            <span class="flex-1 truncate">{a.name}</span>
            <span class="data text-2xs text-ink-3">{count(a.mediaCount)}</span>
          </button>
        </li>
      {:else}
        {#if !naming}
          <li class="px-2 py-1 text-xs text-ink-3">{t("sidebar.noAlbum")}</li>
        {/if}
      {/each}
    </ul>

    <h2 class="label px-3.5 pt-4 pb-1">{t("sidebar.smartAlbums")}</h2>
    <ul class="flex flex-col gap-0.5 px-2">
      {#each catalog.sidebar?.smartAlbums ?? [] as a (a.id)}
        {@const view = albumView(a.id)}
        {@const isAct = active(view)}
        <li>
          <button
            class="flex h-8 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-sm transition-colors {isAct
              ? 'bg-accent-soft font-medium text-accent'
              : 'text-ink-2 hover:bg-raised hover:text-ink'}"
            onclick={() => catalog.open(view)}
          >
            <WandSparkles size={15} strokeWidth={1.75} />
            <span class="truncate">{a.name}</span>
          </button>
        </li>
      {:else}
        <li class="px-2 py-1 text-xs text-ink-3">{t("sidebar.noSmartAlbum")}</li>
      {/each}
    </ul>
  </div>

  <div class="flex flex-col gap-2 border-t border-line p-3">
    {#if importing && (importing.state === "running" || importing.state === "scanning")}
      <div class="data text-2xs text-ink-2" aria-live="polite">
        <div class="flex justify-between">
          <span>{t("sidebar.importing")}</span><span>{progress ?? t("sidebar.scanning")}</span>
        </div>
        <div class="mt-1 h-1 w-full overflow-hidden rounded-full bg-line">
          <div
            class="h-full rounded-full bg-accent transition-all"
            style:width="{importing.totalFiles > 0 ? (100 * importing.doneFiles) / importing.totalFiles : 0}%"
          ></div>
        </div>
        <div class="mt-1 flex justify-between text-ink-3">
          <span>{bytes(importing.doneBytes)}</span><span>{t("sidebar.dupSkipped", { n: count(importing.skippedDup) })}</span>
        </div>
      </div>
    {/if}
    <div class="flex gap-2">
      <button class="btn flex-1 justify-center" onclick={onAddFolder} title={t("sidebar.addRoot")}>
        <FolderPlus size={14} strokeWidth={1.75} />{t("sidebar.folder")}
      </button>
      <button class="btn btn-primary flex-1 justify-center" onclick={onImport} title={t("sidebar.importTitle")}>{t("sidebar.import")}</button>
    </div>

    {#if phones.length > 0}
      {#each phones as p (p.id)}
        <button
          class="btn w-full justify-center border-accent/40 bg-accent-soft text-accent"
          onclick={() => onImportPhone(p)}
          title={t("sidebar.phoneConnected", { name: p.name })}
        >
          <Smartphone size={14} strokeWidth={1.75} />
          <span class="truncate">{t("sidebar.phoneImport", { name: p.name })}</span>
        </button>
      {/each}
    {:else}
      <button
        class="btn w-full justify-center"
        onclick={() => onImportPhone()}
        disabled={searchingPhone}
        title={t("sidebar.phoneTitle")}
      >
        <Smartphone size={14} strokeWidth={1.75} />{searchingPhone ? t("sidebar.phoneSearching") : t("cmd.phone")}
      </button>
    {/if}
  </div>

  <div class="flex h-9 shrink-0 items-stretch border-t border-line text-xs" aria-label={t("sidebar.quick")}>
    <button
      class="flex flex-1 items-center gap-1.5 px-2.5 text-ink-2 transition-colors hover:bg-raised hover:text-ink"
      onclick={() => (catalog.overlay = "wifi")}
      title={t("cmd.wifi")}
    >
      <Wifi size={14} strokeWidth={1.75} />
      <span class="truncate">{t("settings.phone")}</span>
      <span class="data text-2xs {lan && lan.activeUploads > 0 ? 'text-accent' : 'text-ink-3'}">
        {lan ? (lan.activeUploads > 0 ? `↓${lan.activeUploads}` : lan.pairedDevices) : ""}
      </span>
    </button>
    <button
      class="flex items-center border-l border-line px-2.5 text-ink-2 transition-colors hover:bg-raised hover:text-ink"
      onclick={() => catalog.toggleTheme()}
      title={t("sidebar.themeToggle")}
      aria-label={t("sidebar.themeToggle")}
    >
      {#if catalog.theme === "dark"}
        <Sun size={14} strokeWidth={1.75} />
      {:else}
        <Moon size={14} strokeWidth={1.75} />
      {/if}
    </button>
    <button
      class="flex items-center border-l border-line px-2.5 text-ink-2 transition-colors hover:bg-raised hover:text-ink"
      onclick={() => catalog.openSettings("libraries")}
      title={t("settings.title")}
      aria-label={t("settings.title")}
    >
      <SlidersHorizontal size={14} strokeWidth={1.75} />
    </button>
    <button
      class="data flex items-center gap-1 border-l border-line px-2.5 text-2xs whitespace-nowrap text-ink-3 transition-colors hover:bg-raised hover:text-ink"
      onclick={() => (catalog.overlay = "palette")}
      title={t("sidebar.palette")}
      aria-label={t("sidebar.palette")}
    >
      <CommandIcon size={12} strokeWidth={1.75} />{mac ? "⌘K" : "Ctrl+K"}
    </button>
  </div>
</nav>
