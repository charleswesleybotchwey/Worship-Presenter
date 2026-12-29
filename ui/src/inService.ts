import type { ProgramItem } from "./api";

// What the open service uses, so that deleting something from the library can say so first.

let used = new Set<string>();

export function setInService(items: ProgramItem[]) {
  used = new Set(items.flatMap((it) => (it.kind === "song" && it.song_id && !it.lyrics?.length ? [`song:${it.song_id}`] : it.kind === "media" ? [`media:${it.media_id}`] : it.kind === "announcement" ? [`deck:${it.presentation_id}`] : [])));
}

/** A sentence for the question before deleting; empty when the open service uses none of them. */
export function inServiceNote(kind: "song" | "media" | "deck", ids: number[]): string {
  const n = ids.filter((id) => used.has(`${kind}:${id}`)).length;
  if (!n) return "";
  return ids.length === 1 ? " It is in the service that is open now, and will not open there." : ` ${n} of them ${n === 1 ? "is" : "are"} in the service that is open now, and will not open there.`;
}
