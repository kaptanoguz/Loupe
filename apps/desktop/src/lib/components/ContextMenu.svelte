<script lang="ts">
  import Archive from "@lucide/svelte/icons/archive";
  import ArchiveRestore from "@lucide/svelte/icons/archive-restore";
  import BookmarkPlus from "@lucide/svelte/icons/bookmark-plus";
  import SlidersHorizontal from "@lucide/svelte/icons/sliders-horizontal";
  import ExternalLink from "@lucide/svelte/icons/external-link";
  import FolderOpen from "@lucide/svelte/icons/folder-open";
  import Heart from "@lucide/svelte/icons/heart";
  import Maximize from "@lucide/svelte/icons/maximize";
  import Minus from "@lucide/svelte/icons/minus";
  import Play from "@lucide/svelte/icons/play";
  import Presentation from "@lucide/svelte/icons/presentation";
  import RotateCcw from "@lucide/svelte/icons/rotate-ccw";
  import Trash2 from "@lucide/svelte/icons/trash-2";
  import { onMount, type Component } from "svelte";
  import { fade, scale } from "svelte/transition";

  import { count } from "../format";
  import { t } from "../i18n";
  import type { Catalog } from "../state/catalog.svelte";

  interface Props {
    catalog: Catalog;
    x: number;
    y: number;
  }

  let { catalog, x, y }: Props = $props();

  interface Entry {
    label: string;
    key?: string;
    icon: Component;
    run: () => void | Promise<void>;
    danger?: boolean;
  }

  const item = $derived(catalog.selectedItem);
  const ids = $derived(catalog.targetIds());
  const many = $derived(ids.length > 1);
  const fav = $derived(catalog.allFavorite(ids));
  const arch = $derived(catalog.allArchived(ids));
  const album = $derived(catalog.view.kind === "album");
  const inTrash = $derived(catalog.view.kind === "trash");

  const entries = $derived.by((): Entry[][] => {
    if (!item) return [];
    const it = item;
    if (inTrash) {
      return [
        [
          {
            label: many ? t("menu.restoreMany", { n: count(ids.length) }) : t("menu.restore"),
            icon: RotateCcw,
            run: () => catalog.restore(ids),
          },
          {
            label: many ? t("menu.purgeMany", { n: count(ids.length) }) : t("menu.purge"),
            key: "Delete",
            icon: Trash2,
            danger: true,
            run: () => {
              catalog.overlay = "trash";
            },
          },
        ],
      ];
    }

    const view: Entry[] = [];
    if (!catalog.loupeOpen) {
      view.push({
        label: t("menu.preview"),
        key: t("menu.space"),
        icon: Maximize,
        run: () => {
          catalog.loupeOpen = true;
        },
      });
    }
    view.push({
      label: many ? t("menu.slideshowMarked", { n: count(ids.length) }) : t("menu.slideshowHere"),
      key: "S",
      icon: Presentation,
      run: () => catalog.startSlideshow(),
    });
    return [
      view,
      [
        {
          label: fav ? t("menu.unfavorite") : t("menu.favorite"),
          key: "F",
          icon: Heart,
          run: () => catalog.toggleFavorite(ids),
        },
        {
          label: t("menu.addToAlbum"),
          icon: BookmarkPlus,
          run: () => {
            catalog.overlay = "album";
          },
        },
        ...(album
          ? [
              {
                label: many ? t("menu.removeManyFromAlbum", { n: count(ids.length) }) : t("menu.removeFromAlbum"),
                icon: Minus,
                run: () => catalog.removeFromAlbum(ids),
              },
            ]
          : []),
        {
          label: arch
            ? many
              ? t("menu.unarchiveMany", { n: count(ids.length) })
              : t("menu.unarchive")
            : many
              ? t("menu.archiveMany", { n: count(ids.length) })
              : t("menu.archive"),
          key: "A",
          icon: arch ? ArchiveRestore : Archive,
          run: () => catalog.toggleArchive(ids),
        },
      ],
      [
        ...(it.video ? [] : [{ label: t("menu.edit"), key: "E", icon: SlidersHorizontal, run: () => catalog.openEditor() }]),
        { label: t("menu.reveal"), icon: FolderOpen, run: () => catalog.reveal(it.id) },
        it.video
          ? { label: t("menu.play"), icon: Play, run: () => catalog.openExternal(it.id) }
          : { label: t("menu.openDefault"), icon: ExternalLink, run: () => catalog.openExternal(it.id) },
        ...(it.video
          ? []
          : catalog.editors.map((ed) => ({
              label: t("edit.openIn", { name: ed.name }),
              icon: ExternalLink,
              run: () => catalog.openIn(it.id, ed),
            }))),
      ],
      [
        {
          label: many ? t("menu.trashMany", { n: count(ids.length) }) : t("menu.trash"),
          key: "Delete",
          icon: Trash2,
          danger: true,
          run: () => catalog.softTrash(ids),
        },
      ],
    ];
  });

  let el = $state<HTMLDivElement>();
  let pos = $state({ left: 0, top: 0 });

  onMount(() => {
    const w = el?.offsetWidth ?? 0;
    const h = el?.offsetHeight ?? 0;
    pos = {
      left: x + w > window.innerWidth ? Math.max(0, x - w) : x,
      top: y + h > window.innerHeight ? Math.max(0, y - h) : y,
    };
    el?.querySelector<HTMLButtonElement>("button")?.focus();
  });

  function close(): void {
    catalog.menu = null;
  }

  async function choose(e: Entry): Promise<void> {
    close();
    await e.run();
  }

  function onkeydown(e: KeyboardEvent): void {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const buttons = [...(el?.querySelectorAll<HTMLButtonElement>("button") ?? [])];
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const next = (at + (e.key === "ArrowDown" ? 1 : -1) + buttons.length) % buttons.length;
    buttons[next]?.focus();
  }
</script>

<div
  class="fixed inset-0 z-40"
  role="presentation"
  onmousedown={(e) => e.target === e.currentTarget && close()}
  oncontextmenu={(e) => {
    e.preventDefault();
    close();
  }}
  transition:fade={{ duration: 100 }}
>
  <div
    bind:this={el}
    class="glass fixed flex min-w-56 flex-col rounded-xl border border-line-strong p-1.5 text-sm shadow-lg"
    style:left="{pos.left}px"
    style:top="{pos.top}px"
    role="menu"
    aria-label={t("menu.label")}
    tabindex="-1"
    {onkeydown}
    transition:scale={{ start: 0.96, duration: 120 }}
  >
    {#if many}
      <p class="px-2.5 py-1 text-2xs font-medium text-ink-3">{t("menu.selected", { n: count(ids.length) })}</p>
    {/if}
    {#each entries as group, g (g)}
      {#if g > 0}<div class="my-1 border-t border-line"></div>{/if}
      {#each group as e (e.label)}
        <button
          class="flex h-8 items-center gap-2.5 rounded-lg px-2.5 text-left transition-colors focus-visible:outline-none {e.danger
            ? 'text-danger hover:bg-danger-soft focus-visible:bg-danger-soft'
            : 'text-ink hover:bg-raised focus-visible:bg-raised'}"
          role="menuitem"
          onclick={() => choose(e)}
        >
          <e.icon size={14} strokeWidth={1.75} class={e.icon === Heart && fav ? "fill-heart text-heart" : ""} />
          <span class="flex-1">{e.label}</span>
          {#if e.key}<span class="data text-2xs text-ink-3">{e.key}</span>{/if}
        </button>
      {/each}
    {/each}
  </div>
</div>
