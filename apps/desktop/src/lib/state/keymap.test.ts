import { describe, expect, it } from "vitest";

import type { TileItem } from "../api/types";
import { keyToAction, patchRequestFor } from "./keymap";

const grid = { loupeOpen: false };
const loupe = { loupeOpen: true };

const item: TileItem = {
  id: 9,
  hash: "ab".repeat(32),
  aspect: 1.5,
  favorite: false,
  archived: false,
  trashed: false,
  video: false,
  durationMs: null,
  sync: "local",
  takenAtUtc: 0,
  tzOffsetMin: null,
  edit: 0,
};

describe("keyToAction", () => {
  it("oklar", () => {
    expect(keyToAction({ key: "ArrowLeft" }, grid)).toEqual({ type: "move", dir: "left" });
    expect(keyToAction({ key: "ArrowDown" }, grid)).toEqual({ type: "move", dir: "down" });
    expect(keyToAction({ key: "ArrowDown" }, loupe)).toBeNull();
    expect(keyToAction({ key: "ArrowRight" }, loupe)).toEqual({ type: "move", dir: "right" });
  });

  it("sayı tuşları puan/renk vermez (profesyonel kısayollar kaldırıldı)", () => {
    expect(keyToAction({ key: "0" }, grid)).toBeNull();
    expect(keyToAction({ key: "5" }, grid)).toBeNull();
    expect(keyToAction({ key: "6" }, grid)).toBeNull();
  });

  it("F favori, A arşiv, I bilgi, Space, Esc, Z", () => {
    expect(keyToAction({ key: "f" }, grid)).toEqual({ type: "favorite" });
    expect(keyToAction({ key: "a" }, grid)).toEqual({ type: "archive" });
    expect(keyToAction({ key: "A" }, loupe)).toEqual({ type: "archive" });
    expect(keyToAction({ key: "s" }, grid)).toEqual({ type: "slideshow" });
    expect(keyToAction({ key: "I" }, grid)).toEqual({ type: "inspector" });
    expect(keyToAction({ key: " " }, grid)).toEqual({ type: "loupe" });
    expect(keyToAction({ key: " " }, loupe)).toEqual({ type: "loupe" });
    expect(keyToAction({ key: "Enter" }, grid)).toEqual({ type: "loupe" });
    expect(keyToAction({ key: "Escape" }, loupe)).toEqual({ type: "close" });
    expect(keyToAction({ key: "z" }, grid)).toBeNull();
    expect(keyToAction({ key: "z" }, loupe)).toEqual({ type: "loupeZoom" });
  });

  it("Ctrl+=/− yakınlaştırma; Ctrl+A tümünü seç; Ctrl+K palet", () => {
    expect(keyToAction({ key: "=", ctrlKey: true }, grid)).toEqual({ type: "zoom", delta: 1 });
    expect(keyToAction({ key: "-", ctrlKey: true }, grid)).toEqual({ type: "zoom", delta: -1 });
    expect(keyToAction({ key: "a", ctrlKey: true }, grid)).toEqual({ type: "selectAll" });
    expect(keyToAction({ key: "k", ctrlKey: true }, grid)).toEqual({ type: "palette" });
    expect(keyToAction({ key: "k", metaKey: true }, grid)).toEqual({ type: "palette" });
    expect(keyToAction({ key: "k" }, grid)).toBeNull();
    expect(keyToAction({ key: "f", altKey: true }, grid)).toBeNull();
    expect(keyToAction({ key: "q" }, grid)).toBeNull();
  });
});

describe("patchRequestFor", () => {
  it("favori aç/kapa", () => {
    expect(patchRequestFor({ type: "favorite" }, item)).toEqual({ ids: [9], favorite: true });
    expect(patchRequestFor({ type: "favorite" }, { ...item, favorite: true })).toEqual({ ids: [9], favorite: false });
  });
  it("arşiv aç/kapa", () => {
    expect(patchRequestFor({ type: "archive" }, item)).toEqual({ ids: [9], archived: true });
    expect(patchRequestFor({ type: "archive" }, { ...item, archived: true })).toEqual({ ids: [9], archived: false });
  });
  it("diğer eylemler istek üretmez", () => {
    expect(patchRequestFor({ type: "inspector" }, item)).toBeNull();
  });

  it("E düzenleme ekranını açar (ızgarada ve Loupe'da)", () => {
    expect(keyToAction({ key: "e" }, grid)).toEqual({ type: "edit" });
    expect(keyToAction({ key: "E" }, loupe)).toEqual({ type: "edit" });
    expect(keyToAction({ key: "e", ctrlKey: true }, grid)).toBeNull();
  });
});
