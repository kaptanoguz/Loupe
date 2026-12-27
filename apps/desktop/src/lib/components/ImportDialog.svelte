<script lang="ts" module>
  import type { PhoneDto } from "../api/types";

  /** İçe aktarma kaynağı: seçilen klasör ya da USB ile bağlı Android / iPhone. */
  export type ImportSource =
    | { kind: "folder"; path: string }
    | { kind: "phone"; phone: PhoneDto; path: string };
</script>

<script lang="ts">
  import FolderOpen from "@lucide/svelte/icons/folder-open";
  import Import from "@lucide/svelte/icons/import";
  import Smartphone from "@lucide/svelte/icons/smartphone";
  import { onMount } from "svelte";
  import { fade, scale } from "svelte/transition";

  import type { ImportMode, ImportRequest, LibraryDto } from "../api/types";
  import { t } from "../i18n";
  import { DATE_PATTERNS, joinLayout, layoutError, previewPath, splitLayout } from "../importLayout";
  import type { Catalog } from "../state/catalog.svelte";

  interface Props {
    catalog: Catalog;
    source: ImportSource;
    onPickSource: () => Promise<string | null>;
    onStart: (req: ImportRequest) => Promise<void>;
  }

  let { catalog, source, onPickSource, onStart }: Props = $props();

  const SUB_KEY = "loupe.import.sub";
  const MODES: { key: ImportMode; name: string; hint: string }[] = [
    { key: "copy", name: t("import.copy"), hint: t("import.copyHint") },
    { key: "move", name: t("import.move"), hint: t("import.moveHint") },
    { key: "hardlink", name: t("import.link"), hint: t("import.linkHint") },
  ];

  const targets = $derived<LibraryDto[]>(
    (catalog.sidebar?.libraries ?? []).filter((l) => l.managed && l.state === "online" && l.root),
  );
  let path = $state("");
  let libraryId = $state<number | null>(null);
  let sub = $state("");
  let date = $state("{yyyy}/{mm}/{dd}");
  let mode = $state<ImportMode>("copy");
  let busy = $state(false);

  const isPhone = $derived(source.kind === "phone");
  const phone = $derived(source.kind === "phone" ? source.phone : null);
  const defaultPhoneSub = $derived(phone ? (phone.kind === "iphone" ? "iPhone" : "Android") : "");
  const storageKey = $derived(phone ? `phone:${phone.kind}` : "folder");
  const target = $derived(targets.find((l) => l.id === libraryId));
  const layout = $derived(joinLayout(sub, date));
  const problem = $derived(layoutError(layout));
  const sample = $derived(
    phone ? (phone.kind === "iphone" ? "IMG_1234.HEIC" : "PXL_20250814.JPG") : "DSC_0412.JPG",
  );

  function loadSub(): string {
    try {
      const all = JSON.parse(localStorage.getItem(SUB_KEY) ?? "{}") as Record<string, string>;
      return all[storageKey] ?? defaultPhoneSub;
    } catch {
      return defaultPhoneSub;
    }
  }

  function saveSub(): void {
    try {
      const all = JSON.parse(localStorage.getItem(SUB_KEY) ?? "{}") as Record<string, string>;
      all[storageKey] = sub.trim();
      localStorage.setItem(SUB_KEY, JSON.stringify(all));
    } catch {
      // Bir sonraki pencerede varsayılan gelir.
    }
  }

  function pickLibrary(id: number): void {
    libraryId = id;
    const lib = targets.find((l) => l.id === id);
    if (!lib) return;
    date = splitLayout(lib.layoutTemplate).date || "{yyyy}/{mm}/{dd}";
    // Telefondan taşıma yok: telefondaki fotoğraflara dokunulmaz.
    mode = isPhone ? "copy" : lib.defaultImportMode;
  }

  onMount(() => {
    path = source.path;
    sub = loadSub();
    const first = targets.find((l) => l.primary) ?? targets[0];
    if (first) pickLibrary(first.id);
  });

  async function changeSource(): Promise<void> {
    const p = await onPickSource();
    if (p) path = p;
  }

  function close(): void {
    if (!busy) catalog.overlay = null;
  }

  async function start(): Promise<void> {
    if (libraryId === null || problem || !path) return;
    busy = true;
    saveSub();
    try {
      await onStart({ libraryId, source: path, mode, layout });
    } finally {
      busy = false;
      catalog.overlay = null;
    }
  }

  function onscrim(e: MouseEvent): void {
    if (e.target === e.currentTarget) close();
  }

  function onkeydown(e: KeyboardEvent): void {
    if (e.key === "Escape") {
      e.preventDefault();
      close();
    }
  }
</script>

<div
  class="scrim fixed inset-0 z-30 flex items-center justify-center"
  role="presentation"
  onmousedown={onscrim}
  transition:fade={{ duration: 150 }}
>
  <div
    class="flex w-[560px] max-w-[calc(100vw-32px)] flex-col gap-4 rounded-2xl border border-line-strong bg-surface p-5 shadow-lg"
    role="dialog"
    aria-label={t("import.label")}
    aria-modal="true"
    tabindex="-1"
    {onkeydown}
    transition:scale={{ start: 0.96, duration: 160 }}
  >
    <h1 class="flex items-center gap-2 text-base font-semibold text-ink">
      {#if phone}
        <Smartphone size={16} strokeWidth={1.75} class="text-accent" />
        {t("import.fromPhone", { name: phone.name })}
      {:else}
        <Import size={16} strokeWidth={1.75} class="text-accent" />
        {t("import.fromFolder")}
      {/if}
    </h1>

    {#if phone && phone.folders.length > 1}
      <section class="flex flex-col gap-1.5">
        <span class="label">{t("import.folderPick")}</span>
        <div class="flex flex-wrap gap-1.5">
          {#each phone.folders as f (f.path)}
            <button
              class="btn h-7 rounded-full px-3 text-xs {path === f.path ? 'border-accent bg-accent-soft text-accent' : 'text-ink-2'}"
              aria-pressed={path === f.path}
              onclick={() => (path = f.path)}
            >
              {f.label}
            </button>
          {/each}
        </div>
      </section>
    {/if}

    <section class="flex flex-col gap-1">
      <span class="label">{t("insp.source")}</span>
      <div class="flex items-center gap-2">
        <span class="data min-w-0 flex-1 truncate text-xs text-ink-2" title={path}>{path || t("import.notChosen")}</span>
        {#if !isPhone}
          <button class="btn h-7 text-xs" onclick={changeSource}><FolderOpen size={12} strokeWidth={1.75} />{t("import.change")}</button>
        {/if}
      </div>
      {#if isPhone}
        <p class="text-2xs text-ink-3">
          {t("import.phoneHint")}
        </p>
      {/if}
    </section>

    <section class="flex flex-col gap-1">
      <label class="label" for="import-target">{t("import.target")}</label>
      {#if targets.length === 0}
        <p class="text-sm text-danger">{t("import.noTarget")}</p>
      {:else}
        <select
          id="import-target"
          class="input"
          value={libraryId}
          onchange={(e) => pickLibrary(Number((e.currentTarget as HTMLSelectElement).value))}
        >
          {#each targets as l (l.id)}
            <option value={l.id}>{l.name} · {l.root}{l.primary ? ` (${t("import.primary")})` : ""}</option>
          {/each}
        </select>
      {/if}
    </section>

    <section class="flex flex-col gap-1">
      <label class="label" for="import-sub">{t("import.sub")}</label>
      <input
        id="import-sub"
        class="input"
        bind:value={sub}
        placeholder={isPhone ? defaultPhoneSub : t("import.subPlaceholder")}
      />
    </section>

    <section class="flex flex-col gap-1.5">
      <span class="label">{t("import.layout")}</span>
      <div class="flex gap-1.5">
        {#each DATE_PATTERNS as p (p.value)}
          <button
            class="btn h-7 flex-1 justify-center px-2 text-xs {date === p.value ? 'border-accent bg-accent-soft text-accent' : 'text-ink-2'}"
            aria-pressed={date === p.value}
            onclick={() => (date = p.value)}>{p.label}</button
          >
        {/each}
      </div>
    </section>

    <section class="flex flex-col gap-1.5">
      <span class="label">{t("import.mode")}</span>
      {#if isPhone}
        <p class="text-xs text-ink-2">{t("import.phoneMode")}</p>
      {:else}
        <div class="flex gap-1.5">
          {#each MODES as m (m.key)}
            <button
              class="btn h-7 flex-1 justify-center text-xs {mode === m.key ? 'border-accent bg-accent-soft text-accent' : 'text-ink-2'}"
              aria-pressed={mode === m.key}
              title={m.hint}
              onclick={() => (mode = m.key)}>{m.name}</button
            >
          {/each}
        </div>
        <p class="text-2xs text-ink-3">{MODES.find((m) => m.key === mode)?.hint}</p>
      {/if}
    </section>

    <section class="flex flex-col gap-1 border-t border-line pt-3">
      <span class="label">{t("import.example")}</span>
      {#if problem}
        <p class="text-xs text-danger">{problem}</p>
      {:else if target?.root}
        <p class="data text-xs break-all text-ink" aria-label={t("import.examplePath")}>{previewPath(target.root, layout, sample)}</p>
      {/if}
      <p class="text-2xs text-ink-3">{t("import.dupHint")}</p>
    </section>

    <div class="flex justify-end gap-2">
      <button class="btn" disabled={busy} onclick={close}>{t("common.cancel")}</button>
      <button class="btn btn-primary" disabled={busy || !target || !!problem || !path} onclick={start}>
        {busy ? t("import.starting") : t("import.label")}
      </button>
    </div>
  </div>
</div>
