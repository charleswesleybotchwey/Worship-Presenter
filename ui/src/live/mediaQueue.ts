import type { MediaItem } from "../api";

// The media list the operator picked from (a collection, a search): ProPresenter's media
// playlist, played through one after another when "Then the next" is on.

let queue: MediaItem[] = [];
export const setMediaQueue = (list: MediaItem[]) => void (queue = list.filter((m) => !m.missing && m.kind !== "image"));
export function nextMedia(id: number): MediaItem | null {
  const i = queue.findIndex((m) => m.id === id);
  return i >= 0 ? queue[i + 1] ?? null : null;
}

const KEY = "wp-media-through";
export function playThrough(): boolean {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}
export function setPlayThrough(on: boolean) {
  try {
    localStorage.setItem(KEY, on ? "1" : "0");
  } catch {
    /* fine */
  }
}
