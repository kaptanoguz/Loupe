<script lang="ts">
  import Moon from "@lucide/svelte/icons/moon";
  import Sun from "@lucide/svelte/icons/sun";
  import X from "@lucide/svelte/icons/x";
  import { fade, scale } from "svelte/transition";

  import type { PhoneDto } from "../api/types";
  import { LANGS, lang, setLang, t } from "../i18n";
  import type { Catalog, SettingsTab } from "../state/catalog.svelte";
  import AiSettings from "./settings/AiSettings.svelte";
  import CloudSettings from "./settings/CloudSettings.svelte";
  import LibrarySettings from "./settings/LibrarySettings.svelte";
  import PhoneSettings from "./settings/PhoneSettings.svelte";
  import RecoveryKey from "./settings/RecoveryKey.svelte";
  import VerifySettings from "./settings/VerifySettings.svelte";

  interface Props {
    catalog: Catalog;
    onImportPhone?: (phone?: PhoneDto) => void;
  }

  let { catalog, onImportPhone }: Props = $props();

  const TABS: { key: SettingsTab; name: string }[] = [
    { key: "libraries", name: t("settings.libraries") },
    { key: "phone", name: t("settings.phone") },
    { key: "cloud", name: t("settings.cloud") },
    { key: "encryption", name: t("settings.encryption") },
    { key: "verify", name: t("settings.verify") },
    { key: "ai", name: t("settings.ai") },
  ];

  function close(): void {
    catalog.overlay = null;
  }

  function onscrim(e: MouseEvent): void {
    if (e.target === e.currentTarget) close();
  }
</script>

<div
  class="scrim fixed inset-0 z-30 flex items-center justify-center"
  role="presentation"
  onmousedown={onscrim}
  transition:fade={{ duration: 150 }}
>
  <div
    class="flex h-[min(660px,calc(100vh-64px))] w-[860px] max-w-[calc(100vw-32px)] flex-col overflow-hidden rounded-2xl border border-line-strong bg-surface shadow-lg"
    role="dialog"
    aria-label={t("settings.title")}
    aria-modal="true"
    transition:scale={{ start: 0.97, duration: 160 }}
  >
    <header class="flex h-toolbar shrink-0 items-center gap-1 border-b border-line px-4">
      <h1 class="mr-3 text-sm font-semibold text-ink">{t("settings.title")}</h1>
      <div class="flex h-full" role="tablist" aria-label={t("settings.sections")}>
        {#each TABS as tab (tab.key)}
          <button
            class="h-full border-b-2 px-3 text-sm transition-colors {catalog.settingsTab === tab.key
              ? 'border-accent font-medium text-accent'
              : 'border-transparent text-ink-3 hover:text-ink-2'}"
            role="tab"
            aria-selected={catalog.settingsTab === tab.key}
            onclick={() => (catalog.settingsTab = tab.key)}>{tab.name}</button
          >
        {/each}
      </div>
      <span class="flex-1"></span>

      <div class="mr-2 flex items-center gap-1" role="radiogroup" aria-label={t("settings.theme")}>
        <button
          class="btn h-7 px-2 text-xs {catalog.theme === 'dark' ? 'btn-primary' : 'btn-ghost'}"
          role="radio"
          aria-checked={catalog.theme === "dark"}
          onclick={() => catalog.setTheme("dark")}
        >
          <Moon size={12} strokeWidth={1.75} />{t("settings.themeDark")}
        </button>
        <button
          class="btn h-7 px-2 text-xs {catalog.theme === 'light' ? 'btn-primary' : 'btn-ghost'}"
          role="radio"
          aria-checked={catalog.theme === "light"}
          onclick={() => catalog.setTheme("light")}
        >
          <Sun size={12} strokeWidth={1.75} />{t("settings.themeLight")}
        </button>
      </div>

      <div class="mr-2 flex items-center gap-1" role="radiogroup" aria-label={t("settings.language")}>
        {#each LANGS as l (l.key)}
          <button
            class="btn h-7 px-2 text-xs {lang() === l.key ? 'btn-primary' : 'btn-ghost'}"
            role="radio"
            aria-checked={lang() === l.key}
            onclick={() => lang() !== l.key && setLang(l.key)}>{l.name}</button
          >
        {/each}
      </div>
      <button class="btn btn-ghost size-8 justify-center rounded-full p-0" onclick={close} aria-label={t("common.close")}>
        <X size={15} strokeWidth={1.75} />
      </button>
    </header>
    <div class="min-h-0 flex-1 overflow-y-auto" role="tabpanel">
      {#if catalog.settingsTab === "libraries"}
        <LibrarySettings {catalog} />
      {:else if catalog.settingsTab === "phone"}
        <PhoneSettings {catalog} {onImportPhone} />
      {:else if catalog.settingsTab === "cloud"}
        <CloudSettings {catalog} />
      {:else if catalog.settingsTab === "encryption"}
        <RecoveryKey {catalog} />
      {:else if catalog.settingsTab === "verify"}
        <VerifySettings {catalog} />
      {:else}
        <AiSettings {catalog} />
      {/if}
    </div>
  </div>
</div>
