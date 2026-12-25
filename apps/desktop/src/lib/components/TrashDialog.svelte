<script lang="ts">
  import Trash2 from "@lucide/svelte/icons/trash-2";
  import { onMount } from "svelte";
  import { fade, scale } from "svelte/transition";

  import { count } from "../format";
  import { t } from "../i18n";
  import type { Catalog } from "../state/catalog.svelte";

  interface Props {
    catalog: Catalog;
    ids: number[];
    mode: "soft" | "purge" | "empty";
  }

  let { catalog, ids, mode }: Props = $props();
  let busy = $state(false);
  let cancelButton: HTMLButtonElement | undefined = $state();

  onMount(() => cancelButton?.focus());

  const title = $derived(
    mode === "empty"
      ? t("trash.emptyTitle")
      : mode === "purge"
        ? t("trash.purgeTitle", { n: count(ids.length) })
        : t("trash.title", { n: count(ids.length) }),
  );

  const body = $derived(
    mode === "empty"
      ? t("trash.emptyBody", { n: count(catalog.total) })
      : mode === "purge"
        ? t("trash.purgeBody")
        : t("trash.body"),
  );

  const confirmText = $derived(
    mode === "empty"
      ? t("trash.emptyConfirm")
      : mode === "purge"
        ? t("trash.purgeConfirm")
        : t("trash.confirm"),
  );

  function close(): void {
    if (!busy) catalog.overlay = null;
  }

  async function confirm(): Promise<void> {
    busy = true;
    try {
      if (mode === "empty") await catalog.emptyTrash();
      else if (mode === "purge") await catalog.purge(ids);
      else await catalog.softTrash(ids);
    } finally {
      busy = false;
      catalog.overlay = null;
    }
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
    class="flex w-[430px] max-w-[calc(100vw-32px)] flex-col gap-3.5 rounded-2xl border border-line bg-surface p-5 shadow-lg"
    role="alertdialog"
    aria-label={t("trash.label")}
    aria-modal="true"
    transition:scale={{ start: 0.96, duration: 160 }}
  >
    <h1 class="flex items-center gap-2 text-base font-semibold text-ink">
      <Trash2 size={16} strokeWidth={1.75} class="text-danger" />{title}
    </h1>
    <p class="text-sm leading-relaxed text-ink-2">
      {body}
    </p>
    <div class="flex justify-end gap-2">
      <button class="btn" bind:this={cancelButton} disabled={busy} onclick={close}>{t("common.cancel")}</button>
      <button
        class="btn {mode === 'soft' ? 'btn-primary' : 'border-danger bg-danger text-danger-ink hover:opacity-90'}"
        disabled={busy}
        onclick={confirm}
      >
        {busy ? t("trash.moving") : confirmText}
      </button>
    </div>
  </div>
</div>
