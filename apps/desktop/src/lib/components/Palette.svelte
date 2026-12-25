<script lang="ts" module>
  import { locale, t } from "../i18n";

  /** Paletten çalıştırılan uygulama komutları (App yürütür). */
  export type CommandId =
    | "explore"
    | "duplicates"
    | "phone"
    | "wifi"
    | "theme"
    | "verify"
    | "cloud"
    | "settings"
    | "people"
    | "events"
    | "ai-pause"
    | "slideshow"
    | "edit";

  export interface PaletteCommand {
    id: CommandId;
    label: string;
    hint: string;
  }

  export function matchCommand(cmd: PaletteCommand, input: string): boolean {
    const words = input.toLocaleLowerCase(locale()).split(/\s+/).filter(Boolean);
    const hay = `${cmd.label} ${cmd.hint}`.toLocaleLowerCase(locale());
    return words.every((w) => hay.includes(w));
  }

  export const SEARCH_DEBOUNCE_MS = 120;
  export const PREVIEW = 12;
</script>

<script lang="ts">
  import CommandIcon from "@lucide/svelte/icons/command";
  import CornerDownLeft from "@lucide/svelte/icons/corner-down-left";
  import Save from "@lucide/svelte/icons/save";
  import { onDestroy, onMount, tick } from "svelte";
  import { fade, scale } from "svelte/transition";

  import type { ChipKind, PaletteResult, Suggestion } from "../api/types";
  import { count } from "../format";
  import type { Catalog } from "../state/catalog.svelte";

  interface Props {
    catalog: Catalog;
    commands: PaletteCommand[];
    onCommand: (id: CommandId) => void;
  }

  let { catalog, commands, onCommand }: Props = $props();

  const KIND_NAME: Record<ChipKind, string> = {
    person: t("chip.person"),
    place: t("chip.place"),
    event: t("chip.event"),
    camera: t("chip.camera"),
    year: t("chip.year"),
    favorite: t("chip.favorite"),
    archived: t("chip.archived"),
    video: t("chip.video"),
  };

  type Entry =
    | { type: "suggestion"; s: Suggestion }
    | { type: "open" }
    | { type: "save" }
    | { type: "command"; cmd: PaletteCommand };

  let input = $state("");
  let result = $state.raw<PaletteResult | null>(null);
  let active = $state(0);
  let saving = $state(false);
  let albumName = $state("");
  let busy = $state(false);
  let field = $state<HTMLInputElement>();
  let nameField = $state<HTMLInputElement>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let token = 0;

  const searchable = $derived(Boolean(result?.searched && result.chips.every((c) => c.ok)));
  const entries = $derived.by((): Entry[] => {
    const out: Entry[] = (result?.suggestions ?? []).map((s) => ({ type: "suggestion", s }));
    if (searchable && result && result.total > 0) out.push({ type: "open" }, { type: "save" });
    for (const cmd of commands) if (matchCommand(cmd, input)) out.push({ type: "command", cmd });
    return out;
  });

  onMount(() => {
    field?.focus();
    void run("");
  });

  onDestroy(() => clearTimeout(timer));

  async function run(text: string): Promise<void> {
    const mine = ++token;
    busy = true;
    try {
      const r = await catalog.backend.searchPalette({ input: text, preview: PREVIEW });
      if (mine !== token) return;
      result = r;
      active = 0;
    } catch (e) {
      if (mine === token) catalog.fail(e);
    } finally {
      if (mine === token) busy = false;
    }
  }

  function oninput(): void {
    clearTimeout(timer);
    timer = setTimeout(() => void run(input), SEARCH_DEBOUNCE_MS);
  }

  function close(): void {
    catalog.overlay = null;
  }

  function accept(s: Suggestion): void {
    const m = /(?:[^\s"]+:"[^"]*"?|\S+)$/.exec(input);
    const head = m && !input.endsWith(" ") ? input.slice(0, m.index) : input;
    input = `${head}${s.insert} `;
    clearTimeout(timer);
    void run(input);
    field?.focus();
  }

  function openResults(): void {
    if (!result) return;
    const title = result.text ? `“${result.text}”` : t("pal.search");
    const subtitle = result.chips.map((c) => c.label).join(" · ") || null;
    void catalog.open({ kind: "search", query: result.query }, catalog.grouping, { title, subtitle, input: input.trim() });
    close();
  }

  async function startSave(): Promise<void> {
    saving = true;
    albumName = result?.text ?? result?.chips.map((c) => c.label).join(", ") ?? "";
    await tick();
    nameField?.select();
  }

  async function save(): Promise<void> {
    if (!result || !albumName.trim()) return;
    try {
      const album = await catalog.backend.saveSmartAlbum(albumName.trim(), result.query, true);
      await catalog.refreshSidebar();
      void catalog.open({ kind: "smart_album", id: album.id }, catalog.grouping, { title: album.name });
      catalog.flash(t("vh.smartSaved", { name: album.name }));
      close();
    } catch (e) {
      catalog.fail(e);
    }
  }

  function execute(e: Entry | undefined): void {
    if (!e) {
      if (searchable && result && result.total > 0) openResults();
      return;
    }
    switch (e.type) {
      case "suggestion":
        accept(e.s);
        return;
      case "open":
        openResults();
        return;
      case "save":
        void startSave();
        return;
      case "command":
        close();
        onCommand(e.cmd.id);
        return;
    }
  }

  function onkeydown(e: KeyboardEvent): void {
    if (saving) {
      if (e.key === "Escape") {
        e.preventDefault();
        saving = false;
        field?.focus();
      } else if (e.key === "Enter") {
        e.preventDefault();
        void save();
      }
      return;
    }
    switch (e.key) {
      case "Escape":
        e.preventDefault();
        close();
        return;
      case "ArrowDown":
        e.preventDefault();
        active = entries.length ? (active + 1) % entries.length : 0;
        return;
      case "ArrowUp":
        e.preventDefault();
        active = entries.length ? (active - 1 + entries.length) % entries.length : 0;
        return;
      case "Tab": {
        const first = entries.find((x) => x.type === "suggestion");
        if (first && first.type === "suggestion") {
          e.preventDefault();
          accept(first.s);
        }
        return;
      }
      case "Enter":
        e.preventDefault();
        if (e.ctrlKey || e.metaKey) {
          if (searchable) void startSave();
          return;
        }
        execute(entries[active]);
        return;
      case "k":
      case "K":
        if (e.ctrlKey || e.metaKey) {
          e.preventDefault();
          close();
        }
        return;
    }
  }

  function onscrim(e: MouseEvent): void {
    if (e.target === e.currentTarget) close();
  }
</script>

<div
  class="scrim fixed inset-0 z-30 flex items-start justify-center"
  role="presentation"
  onmousedown={onscrim}
  transition:fade={{ duration: 140 }}
>
  <div
    class="palette flex max-h-[70vh] flex-col overflow-hidden"
    role="dialog"
    aria-label={t("sidebar.palette")}
    aria-modal="true"
    transition:scale={{ start: 0.97, duration: 150 }}
  >
    {#if saving}
      <div class="flex h-12 shrink-0 items-center gap-2.5 border-b border-line px-4">
        <Save size={15} strokeWidth={1.75} class="text-ink-3" />
        <input
          bind:this={nameField}
          bind:value={albumName}
          {onkeydown}
          class="min-w-0 flex-1 bg-transparent text-base text-ink outline-none placeholder:text-ink-3"
          placeholder={t("vh.smartName")}
          aria-label={t("vh.smartName")}
        />
        <button class="btn btn-primary" onclick={save} disabled={!albumName.trim()}>{t("common.save")}</button>
      </div>
      <p class="px-4 py-2.5 text-xs text-ink-3">
        {t("pal.saveHint")}
      </p>
    {:else}
      <div class="flex h-12 shrink-0 items-center gap-2.5 border-b border-line px-4">
        <CommandIcon size={15} strokeWidth={1.75} class="text-accent" />
        <input
          bind:this={field}
          bind:value={input}
          {oninput}
          {onkeydown}
          class="min-w-0 flex-1 bg-transparent text-base text-ink outline-none placeholder:text-ink-3"
          placeholder={t("pal.placeholder")}
          aria-label={t("pal.inputLabel")}
          role="combobox"
          aria-expanded={entries.length > 0}
          aria-controls="palette-list"
          spellcheck="false"
          autocomplete="off"
        />
        {#if busy}<span class="data text-2xs text-ink-3">…</span>{/if}
      </div>

      {#if result && result.chips.length > 0}
        <div class="flex flex-wrap gap-1.5 border-b border-line px-4 py-2" aria-label={t("pal.filters")}>
          {#each result.chips as chip, i (i)}
            <span
              class="data inline-flex h-6 items-center gap-1 rounded-full border px-2.5 text-2xs {chip.ok
                ? 'border-line-strong bg-raised text-ink'
                : 'border-danger/60 bg-danger-soft text-danger'}"
              title={chip.error ?? chip.raw}
            >
              <span class="text-ink-3">{KIND_NAME[chip.kind]}</span>{chip.label}{#if chip.error}<span>· {chip.error}</span>{/if}
            </span>
          {/each}
        </div>
      {/if}

      {#if searchable && result}
        <div class="border-b border-line px-4 py-2.5">
          <div class="data mb-2 flex justify-between text-2xs text-ink-3">
            <span>{t("pal.results", { n: count(result.total) })}</span>
            <span>{result.text ? (result.semantic ? t("pal.semantic") : t("pal.wordOnly")) : t("pal.filter")} · {result.elapsedMs} ms</span>
          </div>
          {#if result.items.length > 0}
            <div class="flex h-14 gap-1 overflow-hidden">
              {#each result.items as it (it.id)}
                <img
                  src={catalog.backend.thumbUrl("sm", it.hash)}
                  alt=""
                  class="h-14 shrink-0 rounded-md bg-raised object-cover"
                  style:width="{Math.round(56 * Math.min(Math.max(it.aspect, 0.5), 2))}px"
                  loading="lazy"
                />
              {/each}
            </div>
          {:else}
            <p class="text-xs text-ink-3">{t("pal.noPhotos")}</p>
          {/if}
        </div>
      {/if}

      <ul id="palette-list" class="min-h-0 flex-1 overflow-y-auto p-1.5" role="listbox" aria-label={t("pal.options")}>
        {#each entries as e, i (i)}
          <li role="option" aria-selected={i === active}>
            <button
              class="flex h-8 w-full items-center gap-2.5 rounded-lg px-3 text-left text-sm transition-colors {i === active
                ? 'bg-accent-soft text-ink'
                : 'text-ink-2'}"
              onmousemove={() => (active = i)}
              onclick={() => execute(e)}
            >
              {#if e.type === "suggestion"}
                <span class="label w-16 shrink-0">{KIND_NAME[e.s.kind]}</span>
                <span class="flex-1 truncate text-ink">{e.s.label}</span>
                {#if e.s.detail}<span class="data text-2xs text-ink-3">{e.s.detail}</span>{/if}
              {:else if e.type === "open"}
                <span class="label w-16 shrink-0">{t("pal.result")}</span>
                <span class="flex-1">{t("pal.openAll")}</span>
                <span class="data text-2xs text-ink-3">{count(result?.total ?? 0)}</span>
              {:else if e.type === "save"}
                <span class="label w-16 shrink-0">{t("catalog.album")}</span>
                <span class="flex-1">{t("vh.saveSmart")}</span>
                <span class="data text-2xs text-ink-3">Ctrl+↵</span>
              {:else}
                <span class="label w-16 shrink-0">{t("pal.command")}</span>
                <span class="flex-1 truncate">{e.cmd.label}</span>
                <span class="truncate text-xs text-ink-3">{e.cmd.hint}</span>
              {/if}
              {#if i === active}<CornerDownLeft size={12} strokeWidth={1.75} class="shrink-0 text-accent" />{/if}
            </button>
          </li>
        {:else}
          <li class="px-3 py-2 text-xs text-ink-3">{t("pal.noCommand")}</li>
        {/each}
      </ul>

      <div class="data flex h-7 shrink-0 items-center gap-3 border-t border-line px-4 text-2xs text-ink-3">
        <span>{t("pal.keySelect")}</span><span>{t("pal.keyRun")}</span><span>{t("pal.keyTab")}</span><span>{t("pal.keyEsc")}</span>
        {#if result?.semantic === false && result.text}
          <span class="ml-auto text-amber">{t("pal.noClip")}</span>
        {/if}
      </div>
    {/if}
  </div>
</div>
