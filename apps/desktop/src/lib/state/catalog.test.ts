import { describe, expect, it, vi } from "vitest";

import { MockBackend } from "../api/mock";
import { ROW_HEIGHTS } from "../design/layout";
import { justify } from "../layout/justified";
import { Catalog, FIRST_PAGE } from "./catalog.svelte";

async function opened(n = 1500): Promise<{ catalog: Catalog; backend: MockBackend }> {
  const backend = new MockBackend(n);
  const catalog = new Catalog(backend);
  await catalog.open({ kind: "all" });
  return { catalog, backend };
}

describe("Catalog", () => {
  it("tüm sayfaları sırayla yükler ve ilk öğeyi seçer", async () => {
    const backend = new MockBackend(FIRST_PAGE * 2 + 17);
    const spy = vi.spyOn(backend, "timelineSlice");
    const catalog = new Catalog(backend);
    await catalog.open({ kind: "all" });
    expect(catalog.total).toBe(FIRST_PAGE * 2 + 17);
    expect(catalog.loaded).toBe(catalog.total);
    expect(catalog.items.every((i) => i !== undefined)).toBe(true);
    expect(spy.mock.calls[0]?.[0]).toMatchObject({ offset: 0, limit: FIRST_PAGE });
    expect(spy.mock.calls[1]?.[0]).toMatchObject({ offset: FIRST_PAGE });
    expect(catalog.selected).toBe(0);
    expect(catalog.aspects[5]).toBeCloseTo(catalog.items[5]?.aspect ?? 0);
  });

  it("yeni görünüm eski yüklemeyi geçersiz kılar", async () => {
    const { catalog } = await opened();
    const a = catalog.open({ kind: "favorites" });
    const b = catalog.open({ kind: "all" });
    await Promise.all([a, b]);
    expect(catalog.view).toEqual({ kind: "all" });
    expect(catalog.total).toBe(1500);
  });

  it("favori, arşiv ve açıklama güncellenir; arşivlenen öğe ana akıştan gizlenir", async () => {
    const { catalog, backend } = await opened(40);
    const spy = vi.spyOn(backend, "updateMedia");
    const id = catalog.selectedItem?.id ?? -1;
    const fav = catalog.selectedItem?.favorite ?? false;
    catalog.dispatch({ type: "favorite" });
    expect(catalog.selectedItem?.favorite).toBe(!fav);
    await vi.waitFor(() => expect(spy).toHaveBeenCalledWith({ ids: [id], favorite: !fav }));

    await catalog.saveDescription(id, "Kapadokya balon turu");
    const detail = await backend.inspectorDetail(id);
    expect(detail.description).toBe("Kapadokya balon turu");

    await catalog.toggleArchive([id]);
    expect(catalog.total).toBe(39);
    await catalog.open({ kind: "archived" });
    expect(catalog.total).toBe(1);
    expect(catalog.items[0]?.id).toBe(id);
  });

  it("iki aşamalı Çöp Kutusu: sil, geri yükle ve boşalt", async () => {
    const { catalog } = await opened(30);
    const id = catalog.selectedItem?.id ?? -1;
    await catalog.softTrash([id]);
    expect(catalog.total).toBe(29);

    await catalog.open({ kind: "trash" });
    expect(catalog.total).toBe(1);
    await catalog.restore([id]);
    expect(catalog.total).toBe(0);

    await catalog.open({ kind: "all" });
    expect(catalog.total).toBe(30);
    await catalog.softTrash([id]);
    await catalog.open({ kind: "trash" });
    await catalog.emptyTrash();
    expect(catalog.total).toBe(0);
  });

  it("açık ve koyu tema değiştirilir ve saklanır", async () => {
    const { catalog } = await opened(10);
    expect(catalog.theme).toBe("dark");
    catalog.toggleTheme();
    expect(catalog.theme).toBe("light");
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(localStorage.getItem("loupe.theme")).toBe("light");
    catalog.setTheme("dark");
    localStorage.removeItem("loupe.theme");
  });

  it("çekirdek hatasında değer geri alınır ve hata gösterilir", async () => {
    const { catalog, backend } = await opened(20);
    vi.spyOn(backend, "updateMedia").mockRejectedValue(new Error("disk salt okunur"));
    const old = catalog.selectedItem?.favorite;
    await catalog.patchMedia({ ids: [catalog.selectedItem?.id ?? -1], favorite: !old });
    expect(catalog.selectedItem?.favorite).toBe(old);
    expect(catalog.error).toBe("disk salt okunur");
  });

  it("ok tuşları düzeni kullanır; düzen yoksa ←/→ sıra", async () => {
    const { catalog } = await opened(200);
    catalog.dispatch({ type: "move", dir: "right" });
    expect(catalog.selected).toBe(1);
    catalog.dispatch({ type: "move", dir: "down" });
    expect(catalog.selected).toBe(1);
    catalog.layout = justify({
      aspects: catalog.aspects,
      sections: catalog.sections,
      width: 1000,
      targetHeight: catalog.targetRowHeight,
    });
    catalog.dispatch({ type: "move", dir: "down" });
    expect(catalog.selected).toBeGreaterThan(1);
    catalog.dispatch({ type: "move", dir: "left" });
    catalog.dispatch({ type: "move", dir: "up" });
    expect(catalog.selected).toBeLessThan(catalog.layout.rowFirst[1] as number);
  });

  it("I bilgi panelini, Space Loupe'u açıp kapatır; Esc yalnızca Loupe veya seçimde yutulur", async () => {
    const { catalog } = await opened(50);
    expect(catalog.inspectorOpen).toBe(true);
    catalog.dispatch({ type: "inspector" });
    expect(catalog.inspectorOpen).toBe(false);
    expect(catalog.dispatch({ type: "close" })).toBe(false);
    catalog.dispatch({ type: "loupe" });
    expect(catalog.loupeOpen).toBe(true);
    catalog.dispatch({ type: "loupeZoom" });
    expect(catalog.loupeActual).toBe(true);
    expect(catalog.dispatch({ type: "close" })).toBe(true);
    expect(catalog.loupeOpen).toBe(false);
    expect(catalog.loupeActual).toBe(false);
  });

  it("yakınlaştırma sınırlarda durur", async () => {
    const { catalog } = await opened(10);
    for (let i = 0; i < 10; i++) catalog.dispatch({ type: "zoom", delta: 1 });
    expect(catalog.targetRowHeight).toBe(ROW_HEIGHTS[ROW_HEIGHTS.length - 1]);
    for (let i = 0; i < 10; i++) catalog.dispatch({ type: "zoom", delta: -1 });
    expect(catalog.targetRowHeight).toBe(ROW_HEIGHTS[0]);
  });

  it("bilgi paneli ayrıntısı seçimi izler", async () => {
    const { catalog } = await opened(30);
    catalog.select(4);
    await vi.waitFor(() => expect(catalog.detail?.id).toBe(catalog.items[4]?.id));
    expect(catalog.detail?.device).toBeTruthy();
  });

  it("boş görünüm", async () => {
    const backend = new MockBackend(0);
    const catalog = new Catalog(backend);
    await catalog.open({ kind: "all" });
    expect(catalog.opened).toBe(true);
    expect(catalog.total).toBe(0);
    expect(catalog.selected).toBe(-1);
    catalog.dispatch({ type: "loupe" });
    expect(catalog.loupeOpen).toBe(false);
  });
});
