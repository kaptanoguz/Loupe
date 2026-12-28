import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/svelte";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import App from "./App.svelte";
import { MockBackend } from "./lib/api/mock";
import { useLang } from "./lib/i18n";
import { LayoutEngine } from "./lib/layout/engine";

beforeAll(() => {
  Element.prototype.animate ??= function (this: Element) {
    const a = { onfinish: null as (() => void) | null, cancel: () => {}, finished: Promise.resolve(), currentTime: 0 };
    queueMicrotask(() => a.onfinish?.());
    return a as unknown as Animation;
  };
  Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get: () => 1200 });
  Object.defineProperty(HTMLElement.prototype, "clientHeight", { configurable: true, get: () => 800 });
  vi.stubGlobal(
    "ResizeObserver",
    class {
      private cb: ResizeObserverCallback;
      constructor(cb: ResizeObserverCallback) {
        this.cb = cb;
      }
      observe(target: Element): void {
        this.cb([{ target, contentRect: { width: 1200, height: 800 } } as unknown as ResizeObserverEntry], this as never);
      }
      unobserve(): void {}
      disconnect(): void {}
    },
  );
});

afterEach(() => {
  cleanup();
  localStorage.removeItem("loupe.theme");
});

function setup(n = 400) {
  const backend = new MockBackend(n);
  const prioritize = vi.spyOn(backend, "prioritizeViewport");
  const utils = render(App, { backend, engine: new LayoutEngine(false) });
  return { backend, prioritize, ...utils };
}

describe("App", () => {
  it("İngilizce arayüz ve Açık/Koyu tema seçimi", async () => {
    useLang("en");
    try {
      setup(40);
      await waitFor(() => expect(screen.getByRole("heading", { name: "All Photos" })).toBeTruthy());
      expect(screen.getByRole("navigation", { name: "Sidebar" })).toBeTruthy();
      await waitFor(() => expect(screen.getByRole("contentinfo", { name: "Status" }).textContent).toContain("40 photos"));
      await fireEvent.click(screen.getByRole("button", { name: "Settings" }));
      const langs = screen.getByRole("radiogroup", { name: "Language" });
      expect(within(langs).getByRole("radio", { name: "English" }).getAttribute("aria-checked")).toBe("true");
      const themes = screen.getByRole("radiogroup", { name: "Theme" });
      await fireEvent.click(within(themes).getByRole("radio", { name: "Light" }));
      expect(document.documentElement.dataset.theme).toBe("light");
    } finally {
      useLang("tr");
      document.documentElement.dataset.theme = "dark";
    }
  });

  it("doğrudan zaman çizelgesi ve Yıllar Önce Bugün anılarıyla açılır", async () => {
    const { container } = setup();
    await waitFor(() => expect(container.querySelectorAll(".tile[data-idx]:not([style*='display: none'])").length).toBeGreaterThan(10));
    expect(screen.getByRole("navigation", { name: "Kenar çubuğu" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Tüm Fotoğraflar" })).toBeTruthy();
    expect(screen.getByRole("region", { name: "Yıllar Önce Bugün" })).toBeTruthy();
    expect(screen.getByRole("complementary", { name: "Bilgi paneli" })).toBeTruthy();
    expect(screen.getByRole("contentinfo", { name: "Durum" }).textContent).toContain("400 fotoğraf");
    expect(container.textContent?.toLowerCase()).not.toContain(["hoş", "geldiniz"].join(" "));
    expect(container.querySelectorAll(".tile").length).toBeLessThan(400);
  });

  it("görünüm seçenekleri sıralamayı ve gruplamayı değiştirir, seçimi saklar", async () => {
    const { backend, container } = setup();
    const slice = vi.spyOn(backend, "timelineSlice");
    await waitFor(() => expect(container.querySelectorAll(".tile[data-idx]").length).toBeGreaterThan(10));
    await fireEvent.click(screen.getByRole("button", { name: "Çekim tarihi" }));
    const menu = screen.getByRole("dialog", { name: "Görünüm seçenekleri" });
    expect(within(menu).queryByRole("button", { name: "Puan" })).toBeNull();
    await fireEvent.click(within(menu).getByRole("button", { name: "Yıl" }));
    await waitFor(() => expect(slice).toHaveBeenLastCalledWith(expect.objectContaining({ sort: "taken", grouping: "year" })));
    await fireEvent.click(within(menu).getByRole("button", { name: "Dosya boyutu" }));
    await waitFor(() => expect(slice).toHaveBeenLastCalledWith(expect.objectContaining({ sort: "size", dir: "desc" })));
    expect(within(menu).getByRole("button", { name: "Gün" }).closest("fieldset")?.disabled).toBe(true);
    expect(JSON.parse(localStorage.getItem("loupe.arrange") ?? "{}")).toMatchObject({ sort: "size", grouping: "year" });
    await fireEvent.click(within(menu).getByRole("button", { name: "Büyük" }));
    expect(within(menu).getByRole("button", { name: "Büyük" }).getAttribute("aria-pressed")).toBe("true");
    localStorage.removeItem("loupe.arrange");
  });

  it("görünür alanı çekirdeğe önceliklendirir", async () => {
    const { prioritize } = setup();
    await waitFor(() => expect(prioritize).toHaveBeenCalled());
    const ids = prioritize.mock.calls[0]?.[0] ?? [];
    expect(ids.length).toBeGreaterThan(0);
    expect(ids[0]).toBe(1);
  });

  it("klavye: I bilgi panelini gizler, Space Loupe'u açar, Esc kapatır, A arşivler", async () => {
    const { container } = setup(40);
    await waitFor(() => expect(container.querySelector(".tile.selected")).toBeTruthy());
    await fireEvent.keyDown(window, { key: "i" });
    expect(screen.queryByRole("complementary", { name: "Bilgi paneli" })).toBeNull();
    await fireEvent.keyDown(window, { key: " " });
    expect(screen.getByRole("dialog", { name: "Loupe" })).toBeTruthy();
    await fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "Loupe" })).toBeNull();
    await fireEvent.keyDown(window, { key: "a" });
    await waitFor(() => expect(screen.getByRole("contentinfo", { name: "Durum" }).textContent).toContain("arşivlendi"));
  });

  it("karo seçim kutusu yüzen çoklu seçim çubuğunu açar ve Çöp Kutusu geri yüklemeyi destekler", async () => {
    const { container } = setup(40);
    await waitFor(() => expect(container.querySelector(".tile[data-idx='1']")).toBeTruthy());
    const check = container.querySelector(".tile[data-idx='1'] button[aria-label='Fotoğrafı seç']") as HTMLElement;
    await fireEvent.click(check);
    const bar = await screen.findByRole("toolbar", { name: "Çoklu seçim işlemleri" });
    expect(bar.textContent).toContain("1 seçili");
    await fireEvent.click(within(bar).getByRole("button", { name: /Çöpe Taşı/ }));
    await waitFor(() => expect(screen.queryByRole("toolbar", { name: "Çoklu seçim işlemleri" })).toBeNull());

    const nav = screen.getByRole("navigation", { name: "Kenar çubuğu" });
    await fireEvent.click(within(nav).getByRole("button", { name: /^Çöp Kutusu/ }));
    await waitFor(() => expect(screen.getByRole("heading", { name: "Çöp Kutusu" })).toBeTruthy());
    await fireEvent.click(screen.getByRole("button", { name: /Seçilenleri Geri Yükle/ }));
    await waitFor(() => expect(screen.getByText("Bu görünüm boş")).toBeTruthy());
  });

  it("Keşfet, Yerler haritası ve Benzer Fotoğraflar görünümleri çalışır", async () => {
    const { container } = setup(60);
    await waitFor(() => expect(container.querySelector(".tile.selected")).toBeTruthy());
    const nav = screen.getByRole("navigation", { name: "Kenar çubuğu" });

    await fireEvent.click(within(nav).getByRole("button", { name: /^Keşfet/ }));
    const explore = await screen.findByRole("region", { name: "Keşfet" });
    expect(within(explore).getByText("Yıllar Önce Bugün")).toBeTruthy();
    expect(await within(explore).findByText("Yapay Zekâ Temaları")).toBeTruthy();
    const bdayCard = await within(explore).findByRole("button", { name: "Doğum Günü" });
    await fireEvent.click(bdayCard);
    expect(await screen.findByRole("heading", { name: "Doğum Günü" })).toBeTruthy();

    await fireEvent.click(within(nav).getByRole("button", { name: /^Yerler/ }));
    expect(await screen.findByRole("application", { name: "Yerler haritası" })).toBeTruthy();

    await fireEvent.click(within(nav).getByRole("button", { name: /^Benzer Fotoğraflar/ }));
    const dups = await screen.findByRole("region", { name: "Benzer Fotoğraflar" });
    await waitFor(() => expect(within(dups).getAllByText("Önerilen").length).toBe(2));
    const cleanBtns = within(dups).getAllByRole("button", { name: /^En İyisini Tut/ });
    await fireEvent.click(cleanBtns[0] as HTMLElement);
    await waitFor(() => expect(within(dups).getAllByText("Önerilen").length).toBe(1));

    await fireEvent.click(within(nav).getByRole("button", { name: /^Silmek İsteyebilirsin/ }));
    const cleanup = await screen.findByRole("region", { name: "Silmek İsteyebilirsin" });
    expect(await within(cleanup).findByRole("heading", { name: /^Ekran Görüntüleri/ })).toBeTruthy();
    expect(within(cleanup).getByRole("heading", { name: /^Belge, Malzeme ve Kayıtlar/ })).toBeTruthy();
    const trashAllBtns = within(cleanup).getAllByRole("button", { name: /^Tümünü Çöpe At/ });
    await fireEvent.click(trashAllBtns[0] as HTMLElement);
    await waitFor(() => expect(within(cleanup).queryByRole("heading", { name: /^Ekran Görüntüleri/ })).toBeNull());
  });

  it("çift tıklama Loupe'u açar; videolarda uygulama içi video oynatıcı görünür", async () => {
    const { container } = setup(40);
    await waitFor(() => expect(container.querySelector(".tile[data-idx='2']")).toBeTruthy());
    const tile = container.querySelector(".tile[data-idx='2']") as HTMLElement;
    await fireEvent.dblClick(tile);
    expect(screen.getByRole("dialog", { name: "Loupe" })).toBeTruthy();
    await fireEvent.keyDown(window, { key: "Escape" });

    await fireEvent.click(screen.getByRole("button", { name: /^Videolar/ }));
    await waitFor(() => expect(screen.getByRole("heading", { name: "Videolar" })).toBeTruthy());
    await waitFor(() => expect(container.querySelector(".tile[data-idx='0']")).toBeTruthy());
    await fireEvent.dblClick(container.querySelector(".tile[data-idx='0']") as HTMLElement);
    const loupe = screen.getByRole("dialog", { name: "Loupe" });
    expect(loupe.querySelector("video[aria-label='Uygulama içi video oynatıcı']")).toBeTruthy();
  });

  it("sağ tık menüsü: favoriye ekler, bulunduğu klasörü açar; çoklu seçimde hepsine uygular", async () => {
    const { backend, container } = setup();
    await waitFor(() => expect(container.querySelector(".tile[data-idx='4']")).toBeTruthy());
    const tile = (i: number) => container.querySelector(`.tile[data-idx='${i}']`) as HTMLElement;
    const before = backend.items[4]?.favorite;
    await fireEvent.contextMenu(tile(4), { clientX: 100, clientY: 100 });
    expect(tile(4).classList.contains("selected")).toBe(true);
    let menu = screen.getByRole("menu", { name: "Fotoğraf menüsü" });
    await fireEvent.click(within(menu).getByRole("menuitem", { name: /Bulunduğu klasörü aç/ }));
    expect(screen.queryByRole("menu")).toBeNull();
    await waitFor(() => expect(backend.revealed).toEqual([backend.items[4]?.id]));

    await fireEvent.contextMenu(tile(4), { clientX: 100, clientY: 100 });
    menu = screen.getByRole("menu");
    await fireEvent.click(within(menu).getByRole("menuitem", { name: before ? /Favorilerden çıkar/ : /Favorilere ekle/ }));
    await waitFor(() => expect(backend.items[4]?.favorite).toBe(!before));

    await fireEvent.click(tile(1));
    await fireEvent.click(tile(2), { ctrlKey: true });
    await fireEvent.contextMenu(tile(2), { clientX: 100, clientY: 100 });
    menu = screen.getByRole("menu");
    expect(menu.textContent).toContain("2 öğe seçili");
    const on = !(backend.items[1]?.favorite && backend.items[2]?.favorite);
    await fireEvent.click(within(menu).getByRole("menuitem", { name: on ? /Favorilere ekle/ : /Favorilerden çıkar/ }));
    await waitFor(() => expect([backend.items[1]?.favorite, backend.items[2]?.favorite]).toEqual([on, on]));
    await fireEvent.contextMenu(tile(2), { clientX: 100, clientY: 100 });
    await fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("F tuşu ve Loupe'taki kalp düğmesi favoriyi değiştirir", async () => {
    const { backend, container } = setup();
    await waitFor(() => expect(container.querySelector(".tile.selected")).toBeTruthy());
    const idx = Number(container.querySelector(".tile.selected")?.getAttribute("data-idx"));
    const first = backend.items[idx]?.favorite ?? false;
    await fireEvent.keyDown(window, { key: "f" });
    await waitFor(() => expect(backend.items[idx]?.favorite).toBe(!first));
    await fireEvent.keyDown(window, { key: " " });
    const loupe = screen.getByRole("dialog", { name: "Loupe" });
    await fireEvent.click(within(loupe).getByRole("button", { name: first ? "Favorilere ekle" : "Favorilerden çıkar" }));
    await waitFor(() => expect(backend.items[idx]?.favorite).toBe(first));
  });

  it("slayt gösterisi: S başlatır, tam ekran olur, süre dolunca ilerler, oklar ve Esc", async () => {
    const { backend, container } = setup();
    const full = vi.spyOn(backend, "setFullscreen");
    await waitFor(() => expect(container.querySelector(".tile.selected")).toBeTruthy());
    const selected = () => container.querySelector(".tile.selected")?.getAttribute("data-idx");
    const start = selected();
    vi.useFakeTimers();
    try {
      await fireEvent.keyDown(window, { key: "s" });
      const show = screen.getByRole("dialog", { name: "Slayt gösterisi" });
      expect(full).toHaveBeenLastCalledWith(true);
      expect(show.textContent).toContain("1 / 400");
      await vi.advanceTimersByTimeAsync(5_100);
      expect(within(show).queryByRole("button", { name: "Duraklat" })).toBeNull();
      await fireEvent.mouseMove(show);
      expect(show.textContent).toContain("2 / 400");
      await fireEvent.keyDown(window, { key: " " });
      await vi.advanceTimersByTimeAsync(20_000);
      expect(show.textContent).toContain("2 / 400");
      await fireEvent.keyDown(window, { key: "ArrowLeft" });
      await fireEvent.keyDown(window, { key: "ArrowLeft" });
      expect(show.textContent).toContain("400 / 400");
      await fireEvent.click(within(show).getByRole("button", { name: "3 sn" }));
      expect(JSON.parse(localStorage.getItem("loupe.slideshow") ?? "{}").seconds).toBe(3);
      await fireEvent.keyDown(window, { key: "Escape" });
      expect(screen.queryByRole("dialog", { name: "Slayt gösterisi" })).toBeNull();
      expect(full).toHaveBeenLastCalledWith(false);
      expect(selected()).not.toBe(start);
    } finally {
      vi.useRealTimers();
      localStorage.removeItem("loupe.slideshow");
    }
  });

  it("albüm: sağ tıkla yeni albüm oluşturur, ekler, albümden çıkarır, siler", async () => {
    const { backend, container } = setup();
    await waitFor(() => expect(container.querySelector(".tile[data-idx='3']")).toBeTruthy());
    const tile = (i: number) => container.querySelector(`.tile[data-idx='${i}']`) as HTMLElement;
    await fireEvent.click(tile(2));
    await fireEvent.click(tile(3), { ctrlKey: true });
    await fireEvent.contextMenu(tile(3), { clientX: 50, clientY: 50 });
    await fireEvent.click(within(screen.getByRole("menu")).getByRole("menuitem", { name: /Albüme ekle/ }));
    const picker = screen.getByRole("dialog", { name: "Albüme ekle" });
    expect(picker.textContent).toContain("2 öğeyi albüme ekle");
    await fireEvent.input(within(picker).getByRole("textbox", { name: "Albüm adı" }), { target: { value: "Aile" } });
    await fireEvent.keyDown(within(picker).getByRole("textbox", { name: "Albüm adı" }), { key: "Enter" });
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Albüme ekle" })).toBeNull());
    const side = await backend.sidebar();
    const aile = side.albums.find((a) => a.name === "Aile");
    expect(aile?.mediaCount).toBe(2);

    const nav = screen.getByRole("navigation", { name: "Kenar çubuğu" });
    await waitFor(() => expect(within(nav).getByRole("button", { name: /^Aile/ })).toBeTruthy());
    await fireEvent.click(within(nav).getByRole("button", { name: /^Aile/ }));
    await waitFor(() => expect(screen.getByRole("heading", { name: "Aile" })).toBeTruthy());
    await waitFor(() => expect(container.querySelectorAll(".tile[data-idx]:not([style*='display: none'])").length).toBe(2));
    await fireEvent.contextMenu(tile(0), { clientX: 50, clientY: 50 });
    await fireEvent.click(within(screen.getByRole("menu")).getByRole("menuitem", { name: "Albümden çıkar" }));
    await waitFor(async () => expect((await backend.sidebar()).albums[0]?.mediaCount).toBe(1));

    await fireEvent.click(screen.getByRole("button", { name: "Yeniden adlandır" }));
    const field = screen.getByRole("textbox", { name: "Albüm adı" });
    await fireEvent.input(field, { target: { value: "Ailem" } });
    await fireEvent.keyDown(field, { key: "Enter" });
    await waitFor(() => expect(screen.getByRole("heading", { name: "Ailem" })).toBeTruthy());
    await fireEvent.click(screen.getByRole("button", { name: "Albümü sil" }));
    await fireEvent.click(screen.getByRole("button", { name: "Sil" }));
    await waitFor(async () => expect((await backend.sidebar()).albums).toEqual([]));
    expect(backend.items.length).toBe(400);
  });
});
