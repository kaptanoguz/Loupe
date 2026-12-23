/**
 * Klavye haritası. Saf: tuş olayı → eylem. Durum değişikliği
 * `Catalog.dispatch`'tedir; böylece kısayollar DOM'suz test edilir.
 */
import type { MediaPatchRequest, TileItem } from "../api/types";
import type { Direction } from "../layout/virtual";

export type Action =
  | { type: "move"; dir: Direction }
  | { type: "favorite" }
  | { type: "archive" }
  | { type: "inspector" }
  | { type: "loupe" }
  | { type: "loupeZoom" }
  | { type: "close" }
  | { type: "zoom"; delta: 1 | -1 }
  | { type: "palette" }
  | { type: "selectAll" }
  | { type: "trash" }
  | { type: "slideshow" }
  | { type: "edit" };

export interface KeyLike {
  key: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
}

export interface KeyContext {
  loupeOpen: boolean;
}

const ARROWS: Record<string, Direction> = { ArrowLeft: "left", ArrowRight: "right", ArrowUp: "up", ArrowDown: "down" };

export function keyToAction(e: KeyLike, ctx: KeyContext): Action | null {
  const mod = e.ctrlKey || e.metaKey;
  if (mod) {
    if (e.key === "=" || e.key === "+") return { type: "zoom", delta: 1 };
    if (e.key === "-") return { type: "zoom", delta: -1 };
    if (e.key === "k" || e.key === "K") return { type: "palette" };
    if (e.key === "a" || e.key === "A") return ctx.loupeOpen ? null : { type: "selectAll" };
    if (e.key === "Backspace") return { type: "trash" };
    return null;
  }
  if (e.altKey) return null;
  const dir = ARROWS[e.key];
  if (dir) {
    // Loupe'da yalnızca önceki/sonraki.
    if (ctx.loupeOpen && (dir === "up" || dir === "down")) return null;
    return { type: "move", dir };
  }
  switch (e.key) {
    case " ":
      return { type: "loupe" };
    case "Enter":
      return ctx.loupeOpen ? null : { type: "loupe" };
    case "Escape":
      return { type: "close" };
    case "Delete":
      return { type: "trash" };
    case "f":
    case "F":
      return { type: "favorite" };
    case "a":
    case "A":
      return { type: "archive" };
    case "s":
    case "S":
      return { type: "slideshow" };
    case "e":
    case "E":
      return { type: "edit" };
    case "i":
    case "I":
      return { type: "inspector" };
    case "z":
    case "Z":
      return ctx.loupeOpen ? { type: "loupeZoom" } : null;
    default:
      return null;
  }
}

/** Kişisel düzenleme kısayolunu seçili öğe için çekirdek isteğine çevirir (favori ve arşiv aç/kapa). */
export function patchRequestFor(action: Action, item: TileItem): MediaPatchRequest | null {
  switch (action.type) {
    case "favorite":
      return { ids: [item.id], favorite: !item.favorite };
    case "archive":
      return { ids: [item.id], archived: !item.archived };
    default:
      return null;
  }
}

/** Odak bir metin alanındaysa kısayollar devre dışı. */
export function isTypingTarget(t: EventTarget | null): boolean {
  if (typeof HTMLElement === "undefined" || !(t instanceof HTMLElement)) return false;
  return t.isContentEditable || t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT";
}
