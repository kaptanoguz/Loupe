<script lang="ts">
  import Smartphone from "@lucide/svelte/icons/smartphone";
  import Wifi from "@lucide/svelte/icons/wifi";

  import type { PhoneDto } from "../../api/types";
  import { t } from "../../i18n";
  import type { Catalog } from "../../state/catalog.svelte";

  interface Props {
    catalog: Catalog;
    onImportPhone?: (phone?: PhoneDto) => void;
  }

  let { catalog, onImportPhone }: Props = $props();

  const lan = $derived(catalog.status?.lan);
  const phones = $derived(catalog.status?.phones ?? []);
  const target = $derived(catalog.sidebar?.libraries.find((l) => l.primary));
  const STATE = { off: t("phone.off"), listening: t("phone.on"), no_library: t("phone.noLibrary"), error: t("sync.error") } as const;
</script>

<div class="flex flex-col gap-6 p-5">
  <section class="flex flex-col gap-2.5 rounded-xl border border-line bg-raised/40 p-4">
    <h2 class="label">{t("phone.cableUnifiedTitle")}</h2>
    <p class="text-xs leading-relaxed text-ink-2">
      {@html t("phone.androidCableHint")}
    </p>
    <div class="mt-1 flex flex-col gap-2">
      <span class="text-2xs font-medium text-ink-3">{t("phone.connectedDevices")}</span>
      {#if phones.length > 0}
        <ul class="flex flex-col gap-2">
          {#each phones as p (p.id)}
            <li class="flex items-center justify-between gap-3 rounded-lg border border-line bg-surface px-3 py-2">
              <div class="flex min-w-0 items-center gap-2.5">
                <Smartphone size={16} strokeWidth={1.75} class="shrink-0 text-accent" />
                <div class="min-w-0">
                  <p class="truncate text-sm font-medium text-ink">{p.name}</p>
                  <p class="data truncate text-2xs text-ink-3">{p.folders.map((f) => f.label).join(" · ")}</p>
                </div>
              </div>
              {#if onImportPhone}
                <button
                  class="btn btn-primary h-7 text-xs"
                  onclick={() => {
                    catalog.overlay = null;
                    onImportPhone(p);
                  }}
                >
                  {t("phone.importNow")}
                </button>
              {/if}
            </li>
          {/each}
        </ul>
      {:else}
        <div class="flex items-center justify-between gap-3 rounded-lg border border-line bg-surface px-3 py-2">
          <span class="text-xs text-ink-3">{t("phone.noUsbPhone")}</span>
          {#if onImportPhone}
            <button
              class="btn h-7 text-xs"
              onclick={() => {
                catalog.overlay = null;
                onImportPhone();
              }}
            >
              <Smartphone size={13} strokeWidth={1.75} />{t("cmd.phone")}
            </button>
          {/if}
        </div>
      {/if}
    </div>
  </section>

  <section class="flex flex-col gap-2.5 rounded-xl border border-line bg-raised/40 p-4">
    <h2 class="label">{t("phone.wifiTitle")}</h2>
    <dl class="kv data text-2xs">
      <dt>{t("phone.server")}</dt>
      <dd class={lan?.state === "listening" ? "text-emerald" : lan?.state === "error" ? "text-danger" : "text-amber"}>
        {lan ? STATE[lan.state] : "—"}{lan?.port ? ` · ${t("phone.port", { n: lan.port })}` : ""}
      </dd>
      <dt>{t("phone.target")}</dt>
      <dd class="break-all">{target ? `${target.name} · ${target.root ?? t("sidebar.notMounted")}` : t("phone.noPrimary")}</dd>
    </dl>
    <p class="text-xs leading-relaxed text-ink-2">
      {t("phone.wifiHint")}
    </p>
    <div>
      <button class="btn" onclick={() => (catalog.overlay = "wifi")}>
        <Wifi size={14} strokeWidth={1.75} />{t("phone.qrButton")}
      </button>
    </div>
  </section>

  <section class="flex flex-col gap-2 rounded-xl border border-line bg-raised/40 p-4">
    <h2 class="label">{t("phone.shortcutTitle")}</h2>
    <p class="text-xs leading-relaxed text-ink-2">
      {@html t("phone.shortcutHint")}
    </p>
  </section>
</div>
