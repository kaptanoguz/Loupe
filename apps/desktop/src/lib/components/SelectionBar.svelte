<script lang="ts">
  import Archive from "@lucide/svelte/icons/archive";
  import ArchiveRestore from "@lucide/svelte/icons/archive-restore";
  import BookmarkPlus from "@lucide/svelte/icons/bookmark-plus";
  import Heart from "@lucide/svelte/icons/heart";
  import RotateCcw from "@lucide/svelte/icons/rotate-ccw";
  import Trash2 from "@lucide/svelte/icons/trash-2";
  import X from "@lucide/svelte/icons/x";
  import { fly } from "svelte/transition";

  import { count } from "../format";
  import { t } from "../i18n";
  import type { Catalog } from "../state/catalog.svelte";

  interface Props {
    catalog: Catalog;
  }

  let { catalog }: Props = $props();

  const ids = $derived([...catalog.marked]);
  const inTrash = $derived(catalog.view.kind === "trash");
  const allFav = $derived(catalog.allFavorite(ids));
  const allArch = $derived(catalog.allArchived(ids));
</script>

{#if ids.length > 0}
  <div
    class="glass fixed bottom-10 left-1/2 z-20 flex -translate-x-1/2 items-center gap-1.5 rounded-full border border-line-strong px-3 py-1.5 shadow-lg"
    role="toolbar"
    aria-label={t("sel.label")}
    transition:fly={{ y: 16, duration: 180 }}
  >
    <button
      class="btn btn-ghost h-7 rounded-full px-2 text-ink-2"
      onclick={() => catalog.clearMarks()}
      title={t("sel.clear")}
      aria-label={t("sel.clear")}
    >
      <X size={14} strokeWidth={1.75} />
    </button>
    <span class="data pr-2 text-xs font-medium text-ink">{t("sel.count", { n: count(ids.length) })}</span>
    <span class="h-4 w-px bg-line"></span>

    {#if inTrash}
      <button class="btn h-7 rounded-full px-3 text-xs" onclick={() => void catalog.restore(ids)}>
        <RotateCcw size={13} strokeWidth={1.75} />{t("sel.restore")}
      </button>
      <button
        class="btn h-7 rounded-full border-danger/40 px-3 text-xs text-danger hover:border-danger hover:bg-danger-soft"
        onclick={() => (catalog.overlay = "trash")}
      >
        <Trash2 size={13} strokeWidth={1.75} />{t("sel.purge")}
      </button>
    {:else}
      <button
        class="btn btn-ghost h-7 rounded-full px-2.5 text-xs"
        onclick={() => catalog.toggleFavorite(ids)}
        aria-pressed={allFav}
      >
        <Heart size={14} strokeWidth={1.75} class={allFav ? "fill-heart text-heart" : ""} />{t("sel.favorite")}
      </button>
      <button
        class="btn btn-ghost h-7 rounded-full px-2.5 text-xs"
        onclick={() => (catalog.overlay = "album")}
      >
        <BookmarkPlus size={14} strokeWidth={1.75} />{t("sel.addToAlbum")}
      </button>
      <button
        class="btn btn-ghost h-7 rounded-full px-2.5 text-xs"
        onclick={() => void catalog.toggleArchive(ids)}
      >
        {#if allArch}
          <ArchiveRestore size={14} strokeWidth={1.75} />{t("sel.unarchive")}
        {:else}
          <Archive size={14} strokeWidth={1.75} />{t("sel.archive")}
        {/if}
      </button>
      <button
        class="btn btn-ghost h-7 rounded-full px-2.5 text-xs text-danger hover:bg-danger-soft"
        onclick={() => void catalog.softTrash(ids)}
      >
        <Trash2 size={14} strokeWidth={1.75} />{t("sel.trash")}
      </button>
    {/if}
  </div>
{/if}
