<script lang="ts">
  import { t } from "./lib/i18n";
  import { onDestroy, onMount } from "svelte";

  import { type Backend, createBackend } from "./lib/api/backend";
  import type { ImportRequest, ImportSessionDto, PhoneDto } from "./lib/api/types";
  import AlbumPicker from "./lib/components/AlbumPicker.svelte";
  import Cleanup from "./lib/components/Cleanup.svelte";
  import ContextMenu from "./lib/components/ContextMenu.svelte";
  import Duplicates from "./lib/components/Duplicates.svelte";
  import Editor from "./lib/components/Editor.svelte";
  import Events from "./lib/components/Events.svelte";
  import Explore from "./lib/components/Explore.svelte";
  import Grid from "./lib/components/Grid.svelte";
  import ImportDialog, { type ImportSource } from "./lib/components/ImportDialog.svelte";
  import Inspector from "./lib/components/Inspector.svelte";
  import Loupe from "./lib/components/Loupe.svelte";
  import Palette, { type CommandId, type PaletteCommand } from "./lib/components/Palette.svelte";
  import People from "./lib/components/People.svelte";
  import PlacesMap from "./lib/components/PlacesMap.svelte";
  import Settings from "./lib/components/Settings.svelte";
  import Sidebar from "./lib/components/Sidebar.svelte";
  import Slideshow from "./lib/components/Slideshow.svelte";
  import StatusBar from "./lib/components/StatusBar.svelte";
  import TrashDialog from "./lib/components/TrashDialog.svelte";
  import ViewHeader from "./lib/components/ViewHeader.svelte";
  import WifiModal from "./lib/components/WifiModal.svelte";
  import { LayoutEngine } from "./lib/layout/engine";
  import { Catalog, isPageView } from "./lib/state/catalog.svelte";
  import { isTypingTarget, keyToAction } from "./lib/state/keymap";

  interface Props {
    backend?: Backend;
    engine?: LayoutEngine;
  }

  let { backend = createBackend(), engine = new LayoutEngine() }: Props = $props();

  // svelte-ignore state_referenced_locally
  const catalog = new Catalog(backend);
  // svelte-ignore state_referenced_locally
  const layoutEngine = engine;
  let importing = $state<ImportSessionDto | null>(null);
  let statusTimer: ReturnType<typeof setInterval> | undefined;
  let importTimer: ReturnType<typeof setTimeout> | undefined;

  const STATUS_POLL_MS = 2000;
  const IMPORT_POLL_MS = 400;
  const IMPORT_REFRESH_MS = 3000;

  onMount(() => {
    void catalog.refreshSidebar();
    void catalog.open({ kind: "all" });
    void catalog.refreshStatus();
    void catalog.loadEditors();
    statusTimer = setInterval(() => void catalog.refreshStatus(), STATUS_POLL_MS);
  });

  onDestroy(() => {
    clearInterval(statusTimer);
    clearTimeout(importTimer);
    layoutEngine.dispose();
  });

  function fail(e: unknown): void {
    catalog.error = e instanceof Error ? e.message : String(e);
  }

  function track(session: ImportSessionDto): void {
    importing = session;
    let lastRefresh = performance.now();
    const poll = async () => {
      try {
        const s = await backend.importStatus(session.id);
        importing = s;
        const running = s.state === "running" || s.state === "scanning";
        if (!running || performance.now() - lastRefresh > IMPORT_REFRESH_MS) {
          lastRefresh = performance.now();
          void catalog.open(catalog.view);
          void catalog.refreshSidebar();
        }
        if (running) importTimer = setTimeout(poll, IMPORT_POLL_MS);
        else if (s.lastError) catalog.error = s.lastError;
      } catch (e) {
        fail(e);
      }
    };
    importTimer = setTimeout(poll, IMPORT_POLL_MS);
  }

  async function addFolder(): Promise<void> {
    try {
      const added = await backend.pickOrAddLibraryRoot();
      if (!added) return;
      await catalog.refreshSidebar();
      if (added.scan) track(added.scan);
    } catch (e) {
      fail(e);
    }
  }

  function importTarget(): number | null {
    const libs = catalog.sidebar?.libraries ?? [];
    const target = libs.find((l) => l.primary && l.managed && l.state === "online") ?? libs.find((l) => l.managed && l.state === "online");
    if (!target) catalog.error = t("app.needLibrary");
    return target?.id ?? null;
  }

  let importSource = $state<ImportSource | null>(null);

  async function startImport(): Promise<void> {
    if (importTarget() === null) return;
    try {
      const path = await backend.pickImportSource();
      if (!path) return;
      importSource = { kind: "folder", path };
      catalog.overlay = "import";
    } catch (e) {
      fail(e);
    }
  }

  async function runImport(req: ImportRequest): Promise<void> {
    try {
      const s = await backend.startImport(req);
      track(s);
      const lib = catalog.sidebar?.libraries.find((l) => l.id === req.libraryId);
      catalog.flash(t("app.importStarted", { name: `${lib?.name ?? t("app.library")}${req.layout ? ` / ${req.layout}` : ""}` }));
    } catch (e) {
      fail(e);
    }
  }

  async function removeLibrary(id: number): Promise<void> {
    try {
      const removed = await backend.removeLibrary(id);
      if (catalog.view.kind === "library" && catalog.view.id === id) void catalog.open({ kind: "all" });
      else void catalog.open(catalog.view);
      await catalog.refreshSidebar();
      catalog.flash(t("app.folderRemoved", { n: removed }));
    } catch (e) {
      fail(e);
    }
  }

  let searchingPhone = $state(false);

  /** USB ile bağlı Android (MTP/PTP/USB depolama) ya da iPhone (AFC) fotoğraflarını içe aktarır. */
  async function importPhone(preselected?: PhoneDto): Promise<void> {
    if (importTarget() === null || searchingPhone) return;
    if (preselected) {
      importSource = { kind: "phone", phone: preselected, path: preselected.dcim };
      catalog.overlay = "import";
      return;
    }
    searchingPhone = true;
    try {
      const [phone] = await backend.findPhones();
      if (!phone) {
        catalog.error = t("app.phoneMissing");
        return;
      }
      importSource = { kind: "phone", phone, path: phone.dcim };
      catalog.overlay = "import";
    } catch (e) {
      fail(e);
    } finally {
      searchingPhone = false;
    }
  }

  const commands = $derived.by((): PaletteCommand[] => [
    { id: "explore", label: t("cmd.explore"), hint: t("cmd.exploreHint") },
    { id: "duplicates", label: t("cmd.duplicates"), hint: t("cmd.duplicatesHint") },
    { id: "phone", label: t("cmd.phone"), hint: t("cmd.phoneHint") },
    { id: "wifi", label: t("cmd.wifi"), hint: t("cmd.wifiHint") },
    { id: "theme", label: t("cmd.theme"), hint: t("cmd.themeHint") },
    { id: "verify", label: t("cmd.verify"), hint: t("cmd.verifyHint") },
    { id: "cloud", label: t("cmd.cloud"), hint: t("cmd.cloudHint") },
    {
      id: "ai-pause",
      label: catalog.status?.ai.paused ? t("cmd.aiResume") : t("cmd.aiPause"),
      hint: t("cmd.aiHint"),
    },
    { id: "edit", label: t("cmd.edit"), hint: t("cmd.editHint") },
    { id: "slideshow", label: t("cmd.slideshow"), hint: t("cmd.slideshowHint") },
    { id: "people", label: t("cmd.people"), hint: t("cmd.peopleHint") },
    { id: "events", label: t("cmd.events"), hint: t("cmd.eventsHint") },
    { id: "settings", label: t("cmd.settings"), hint: t("cmd.settingsHint") },
  ]);

  async function runCommand(id: CommandId): Promise<void> {
    try {
      switch (id) {
        case "explore":
        case "duplicates":
        case "people":
        case "events":
          void catalog.open({ kind: id });
          break;
        case "theme":
          catalog.toggleTheme();
          break;
        case "verify": {
          const started = await backend.verifyLibrary();
          catalog.flash(
            started.length ? t("app.verifyStarted", { n: started.length }) : t("app.verifyNone"),
          );
          catalog.openSettings("verify");
          break;
        }
        case "wifi":
          catalog.overlay = "wifi";
          break;
        case "phone":
          await importPhone();
          break;
        case "cloud": {
          const st = await backend.startCloudSync();
          const setup = st.filter((t) => t.state === "needs_setup");
          if (st.length === 0) catalog.openSettings("cloud");
          else if (setup.length > 0) catalog.openSettings("encryption");
          catalog.flash(
            st.length === 0
              ? t("app.cloudNoTarget")
              : setup.length > 0
                ? t("app.cloudNeedsKey")
                : t("app.cloudStarted", { n: st.reduce((n, x) => n + x.pending, 0) }),
          );
          break;
        }
        case "ai-pause": {
          const ai = await backend.setPaused(!(catalog.status?.ai.paused ?? false));
          catalog.flash(ai.paused ? t("app.aiPaused") : t("app.aiRunning"));
          break;
        }
        case "slideshow":
          catalog.overlay = null;
          catalog.startSlideshow();
          break;
        case "edit":
          catalog.overlay = null;
          catalog.openEditor();
          break;
        case "settings":
          catalog.openSettings("libraries");
          break;
      }
      void catalog.refreshStatus();
    } catch (e) {
      fail(e);
    }
  }

  function onkeydown(e: KeyboardEvent): void {
    if (e.defaultPrevented) return;
    // Düzenleme ekranı kendi tuşlarını işler.
    if (catalog.editorOpen) return;
    if (catalog.slideshow) {
      if (catalog.slideKey(e.key)) e.preventDefault();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && (e.key === "k" || e.key === "K")) {
      e.preventDefault();
      catalog.dispatch({ type: "palette" });
      return;
    }
    if (catalog.menu) {
      if (e.key === "Escape") {
        e.preventDefault();
        catalog.menu = null;
      }
      return;
    }
    if (catalog.overlay) {
      if (e.key === "Escape" && catalog.overlay !== "palette") {
        e.preventDefault();
        catalog.overlay = null;
      }
      return;
    }
    if (isTypingTarget(e.target)) return;
    const action = keyToAction(e, { loupeOpen: catalog.loupeOpen });
    if (action && catalog.dispatch(action)) e.preventDefault();
  }

  const page = $derived(isPageView(catalog.view));
</script>

<svelte:window {onkeydown} />

<div class="flex h-full flex-col bg-canvas text-ink">
  <div class="relative flex min-h-0 flex-1">
    <div class="relative flex min-w-0 flex-1">
      <Sidebar
        {catalog}
        onAddFolder={addFolder}
        onImport={startImport}
        onImportPhone={(p) => void importPhone(p)}
        onRemoveLibrary={removeLibrary}
        {searchingPhone}
        {importing}
      />
      {#if catalog.view.kind === "explore"}
        <Explore {catalog} />
      {:else if catalog.view.kind === "people"}
        <People {catalog} />
      {:else if catalog.view.kind === "events"}
        <Events {catalog} />
      {:else if catalog.view.kind === "duplicates"}
        <Duplicates {catalog} />
      {:else if catalog.view.kind === "cleanup"}
        <Cleanup {catalog} />
      {:else}
        <div class="flex min-w-0 flex-1 flex-col">
          <ViewHeader {catalog} />
          <div class="flex min-h-0 flex-1">
            {#if catalog.view.kind === "places" && catalog.mapOptions.map}
              <PlacesMap {catalog} />
            {:else}
              <Grid {catalog} engine={layoutEngine} onAddFolder={addFolder} />
            {/if}
          </div>
        </div>
      {/if}
      {#if catalog.loupeOpen}
        <Loupe {catalog} />
      {/if}
    </div>
    {#if catalog.inspectorOpen && !page}
      <Inspector
        {catalog}
        detail={catalog.detail}
        onFavorite={(id) => catalog.toggleFavorite([id])}
        onReveal={(id) => void catalog.reveal(id)}
      />
    {/if}
  </div>
  <StatusBar {catalog} />
</div>

{#if catalog.slideshow}
  <Slideshow {catalog} />
{/if}
{#if catalog.editorOpen && catalog.selectedItem}
  <Editor {catalog} />
{/if}
{#if catalog.menu}
  <ContextMenu {catalog} x={catalog.menu.x} y={catalog.menu.y} />
{/if}

{#if catalog.overlay === "palette"}
  <Palette {catalog} {commands} onCommand={runCommand} />
{:else if catalog.overlay === "wifi"}
  <WifiModal {catalog} />
{:else if catalog.overlay === "settings"}
  <Settings {catalog} onImportPhone={(p) => void importPhone(p)} />
{:else if catalog.overlay === "import" && importSource}
  <ImportDialog {catalog} source={importSource} onPickSource={() => backend.pickImportSource()} onStart={runImport} />
{:else if catalog.overlay === "album"}
  <AlbumPicker {catalog} ids={catalog.targetIds()} />
{:else if catalog.overlay === "trash"}
  <TrashDialog {catalog} ids={catalog.targetIds()} mode={catalog.view.kind === "trash" ? "purge" : "soft"} />
{:else if catalog.overlay === "empty_trash"}
  <TrashDialog {catalog} ids={[]} mode="empty" />
{/if}
