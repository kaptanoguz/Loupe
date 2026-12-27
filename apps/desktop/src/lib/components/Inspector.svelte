<script lang="ts">
  import Archive from "@lucide/svelte/icons/archive";
  import ArchiveRestore from "@lucide/svelte/icons/archive-restore";
  import Calendar from "@lucide/svelte/icons/calendar";
  import Check from "@lucide/svelte/icons/check";
  import Copy from "@lucide/svelte/icons/copy";
  import FolderOpen from "@lucide/svelte/icons/folder-open";
  import Heart from "@lucide/svelte/icons/heart";
  import MapPin from "@lucide/svelte/icons/map-pin";
  import Plus from "@lucide/svelte/icons/plus";
  import Smartphone from "@lucide/svelte/icons/smartphone";
  import SquareLibrary from "@lucide/svelte/icons/square-library";

  import type { InspectorDetail, InspectorPersonDto } from "../api/types";
  import { bytes, clock, dateTimeMs, resolution, shortHash } from "../format";
  import { t } from "../i18n";
  import type { Catalog } from "../state/catalog.svelte";
  import FaceThumb from "./FaceThumb.svelte";

  interface Props {
    catalog: Catalog;
    detail: InspectorDetail | null;
    onFavorite?: (id: number) => void;
    onReveal?: (id: number) => void;
  }

  let { catalog, detail, onFavorite, onReveal }: Props = $props();
  let copied = $state(false);
  let draft = $state("");
  let lastId = $state<number | null>(null);

  $effect(() => {
    const id = detail?.id ?? null;
    if (id !== lastId) {
      lastId = id;
      draft = detail?.description ?? "";
    }
  });

  const SYNC_TEXT: Record<string, string> = {
    local_only: t("sync.local_only"),
    queued: t("sync.queued"),
    uploading: t("sync.uploading"),
    synced: t("sync.synced"),
    conflict: t("sync.conflict"),
    error: t("sync.error"),
    remote_deleted: t("sync.remote_deleted"),
  };

  function commitDescription(): void {
    if (!detail) return;
    const trimmed = draft.trim();
    if (trimmed === detail.description) return;
    void catalog.saveDescription(detail.id, trimmed);
  }

  function onNoteKey(e: KeyboardEvent): void {
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
      e.preventDefault();
      commitDescription();
      (e.currentTarget as HTMLTextAreaElement).blur();
    }
  }

  function openPerson(p: InspectorPersonDto): void {
    const view =
      p.personId !== null ? { kind: "person" as const, id: p.personId } : { kind: "cluster" as const, id: p.clusterId ?? 0 };
    void catalog.open(view, catalog.grouping, {
      title: p.name ?? t("people.unnamedPerson"),
    });
  }

  async function copyHash(): Promise<void> {
    if (!detail) return;
    try {
      await navigator.clipboard.writeText(detail.hash);
      copied = true;
      setTimeout(() => (copied = false), 1200);
    } catch {
      copied = false;
    }
  }
</script>

<aside
  class="flex h-full w-inspector shrink-0 flex-col overflow-y-auto border-l border-line bg-surface"
  aria-label={t("insp.label")}
>
  <header class="flex h-toolbar shrink-0 items-center justify-between border-b border-line px-4">
    <h2 class="text-sm font-semibold text-ink">{t("insp.infoTitle")}</h2>
    {#if detail}
      {@const id = detail.id}
      <div class="flex items-center gap-1">
        {#if onFavorite}
          <button
            class="btn btn-ghost size-7 justify-center rounded-full p-0 {detail.favorite ? 'text-heart' : 'text-ink-2'}"
            title={t("insp.favoriteKey")}
            aria-label={detail.favorite ? t("menu.unfavorite") : t("menu.favorite")}
            aria-pressed={detail.favorite}
            onclick={() => onFavorite(id)}
          >
            <Heart size={15} strokeWidth={1.75} class={detail.favorite ? "fill-heart text-heart" : ""} />
          </button>
        {/if}
        <button
          class="btn btn-ghost size-7 justify-center rounded-full p-0 {detail.archived ? 'text-accent' : 'text-ink-2'}"
          title={t("insp.archiveKey")}
          aria-label={detail.archived ? t("insp.unarchive") : t("insp.archive")}
          aria-pressed={detail.archived}
          onclick={() => void catalog.toggleArchive([id])}
        >
          {#if detail.archived}
            <ArchiveRestore size={15} strokeWidth={1.75} />
          {:else}
            <Archive size={15} strokeWidth={1.75} />
          {/if}
        </button>
      </div>
    {/if}
  </header>

  {#if detail}
    <!-- 1. Açıklama / Not -->
    <section class="border-b border-line px-4 py-3.5">
      <label class="label mb-1.5 block" for="insp-note">{t("insp.description")}</label>
      <textarea
        id="insp-note"
        rows={2}
        bind:value={draft}
        onblur={commitDescription}
        onkeydown={onNoteKey}
        placeholder={t("insp.descriptionPlaceholder")}
        class="input h-auto w-full resize-none py-2 text-xs leading-relaxed"
      ></textarea>
    </section>

    <!-- 2. Tarih ve Cihaz -->
    <section class="flex flex-col gap-2.5 border-b border-line px-4 py-3.5">
      <div class="flex items-start gap-2.5">
        <Calendar size={15} strokeWidth={1.75} class="mt-0.5 shrink-0 text-ink-3" />
        <div class="min-w-0 flex-1">
          <p class="data text-xs font-medium text-ink">{detail.takenLocal}</p>
          {#if detail.archived}
            <span class="mt-1 inline-block rounded-full bg-raised px-2 py-0.5 text-2xs font-medium text-accent">
              {t("insp.archivedBadge")}
            </span>
          {/if}
        </div>
      </div>

      {#if detail.device}
        <div class="flex items-center gap-2.5">
          <Smartphone size={15} strokeWidth={1.75} class="shrink-0 text-ink-3" />
          <p class="truncate text-xs text-ink-2" title={detail.device}>{detail.device}</p>
        </div>
      {/if}
    </section>

    <!-- 3. Fotoğraftaki Kişiler -->
    {#if detail.people.length > 0}
      <section class="border-b border-line px-4 py-3.5">
        <h3 class="label mb-2">{t("insp.people")}</h3>
        <div class="flex flex-wrap gap-2">
          {#each detail.people as p (p.face.faceId)}
            <button
              class="flex items-center gap-2 rounded-full border border-line bg-raised/70 py-1 pr-3 pl-1 text-left text-xs transition-colors hover:border-line-strong hover:bg-raised"
              onclick={() => openPerson(p)}
            >
              <FaceThumb {catalog} face={p.face} width={26} height={26} size="sm" circle />
              <span class="max-w-32 truncate font-medium text-ink">{p.name ?? t("people.unnamed")}</span>
            </button>
          {/each}
        </div>
      </section>
    {/if}

    <!-- 4. Albümler -->
    <section class="border-b border-line px-4 py-3.5">
      <div class="mb-2 flex items-center justify-between">
        <h3 class="label">{t("insp.albums")}</h3>
        <button
          class="btn btn-ghost h-6 rounded-full px-2 text-2xs text-accent"
          onclick={() => (catalog.overlay = "album")}
        >
          <Plus size={12} strokeWidth={2} />{t("insp.addAlbum")}
        </button>
      </div>
      {#if detail.albums.length === 0}
        <p class="text-xs text-ink-3">{t("insp.noAlbums")}</p>
      {:else}
        <div class="flex flex-wrap gap-1.5">
          {#each detail.albums as a (a.id)}
            <button
              class="inline-flex items-center gap-1.5 rounded-full border border-line bg-raised px-2.5 py-1 text-xs text-ink transition-colors hover:border-line-strong"
              onclick={() => catalog.open({ kind: "album", id: a.id })}
            >
              <SquareLibrary size={12} strokeWidth={1.75} class="text-accent" />
              <span class="max-w-36 truncate">{a.name}</span>
            </button>
          {/each}
        </div>
      {/if}
    </section>

    <!-- 5. Konum -->
    <section class="border-b border-line px-4 py-3.5">
      <h3 class="label mb-2">{t("insp.location")}</h3>
      {#if detail.place || detail.gps}
        <div class="flex flex-col gap-1.5 rounded-xl border border-line bg-raised/60 p-2.5">
          <div class="flex items-start gap-2">
            <MapPin size={14} strokeWidth={1.75} class="mt-0.5 shrink-0 text-accent" />
            <div class="min-w-0 flex-1">
              <p class="text-xs font-medium text-ink">{detail.place?.display ?? t("insp.noPlace")}</p>
              {#if detail.gps}
                <p class="data mt-0.5 text-2xs text-ink-3">{detail.gps.dms}</p>
              {/if}
            </div>
          </div>
          <button
            class="btn h-6 self-start rounded-full px-2.5 text-2xs"
            onclick={() => catalog.open({ kind: "places" })}
          >
            {t("insp.openOnMap")}
          </button>
        </div>
      {:else}
        <p class="text-xs text-ink-3">{t("insp.noGps")}</p>
      {/if}
    </section>

    <!-- 6. Dosya Özeti -->
    <section class="border-b border-line px-4 py-3.5">
      <h3 class="label mb-2">{t("insp.details")}</h3>
      <p class="truncate text-xs font-medium text-ink" title={detail.fileName}>{detail.fileName}</p>
      <p class="data truncate text-2xs text-ink-3" title={detail.path ?? detail.relPath}>
        {detail.path ?? detail.relPath}
      </p>
      {#if onReveal}
        {@const id = detail.id}
        <button class="btn mt-2 h-7 text-xs" onclick={() => onReveal(id)}>
          <FolderOpen size={12} strokeWidth={1.75} />{t("menu.reveal")}
        </button>
      {/if}
      <dl class="kv mt-2.5 gap-y-1">
        <dt>{t("insp.size")}</dt>
        <dd>{bytes(detail.sizeBytes)}</dd>
        <dt>{t("insp.resolution")}</dt>
        <dd>{resolution(detail.width, detail.height)}</dd>
        {#if detail.durationMs !== null}
          <dt>{t("insp.duration")}</dt>
          <dd>{clock(detail.durationMs / 1000)}</dd>
        {/if}
        <dt>{t("insp.type")}</dt>
        <dd>{detail.mime}</dd>
        <dt>{t("insp.library")}</dt>
        <dd>{detail.libraryName}{detail.libraryOnline ? "" : ` (${t("sidebar.offline")})`}</dd>
        <dt>BLAKE3</dt>
        <dd class="flex items-center justify-end gap-1">
          <span title={detail.hash}>{shortHash(detail.hash)}</span>
          <button
            class="btn btn-ghost h-5 px-1"
            onclick={copyHash}
            aria-label={t("insp.copyHash")}
            title={t("insp.copyFull")}
          >
            {#if copied}<Check size={12} strokeWidth={1.75} />{:else}<Copy size={12} strokeWidth={1.75} />{/if}
          </button>
        </dd>
      </dl>
    </section>

    <!-- 7. Bulut Yedekleme Durumu -->
    <section class="px-4 py-3.5">
      <h3 class="label mb-2">{t("insp.backup")}</h3>
      {#if detail.sync.length === 0}
        <p class="text-xs text-ink-3">{t("insp.noCloud")}</p>
      {:else}
        <ul class="flex flex-col gap-2">
          {#each detail.sync as s (s.target)}
            <li class="rounded-lg border border-line bg-raised/50 p-2 text-xs">
              <div class="flex items-center justify-between">
                <span class="font-medium text-ink">{s.target}</span>
                <span class="data {s.state === 'error' || s.state === 'conflict' ? 'text-danger' : s.state === 'synced' ? 'text-emerald' : 'text-ink-2'}">
                  {SYNC_TEXT[s.state] ?? s.state}
                </span>
              </div>
              <div class="data mt-0.5 flex items-center justify-between text-2xs text-ink-3">
                <span>{s.provider}</span>
                <span>
                  {s.encryption === "age"
                    ? `age · ${s.keyFingerprint ? shortHash(s.keyFingerprint) : t("insp.keyUnknown")}`
                    : t("insp.unencrypted")}
                </span>
              </div>
              {#if s.uploadedAt}
                <div class="data mt-0.5 text-2xs text-ink-3">{dateTimeMs(s.uploadedAt)}</div>
              {/if}
            </li>
          {/each}
        </ul>
      {/if}
    </section>
  {:else}
    <p class="px-4 py-4 text-xs text-ink-3">{t("insp.noSelection")}</p>
  {/if}
</aside>
