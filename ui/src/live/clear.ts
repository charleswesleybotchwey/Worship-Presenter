import { api } from "../api";

// ProPresenter's clear buttons: one layer at a time (the words, media, props, messages,
// audio), or a clear group — several layers under one name ("End of worship": words and
// audio).

export type ClearLayer = "slide" | "media" | "props" | "messages" | "audio";
export const CLEAR_LAYERS: [ClearLayer, string, string][] = [
  ["slide", "Words", "Hide the words, keep the background (Clear)"],
  ["media", "Media", "Hide the backgrounds, pictures and video, keep the words"],
  ["props", "Props", "Take every prop and title off"],
  ["messages", "Messages", "Take the alert and subtitles off"],
  ["audio", "Audio", "Stop the background music"],
];
export type ClearGroup = { name: string; layers: ClearLayer[] };
export const GROUPS_KEY = "clear_groups";

export function parseGroups(json: string | undefined): ClearGroup[] {
  try {
    const v = JSON.parse(json || "[]");
    return Array.isArray(v) ? v.filter((g) => g && typeof g.name === "string" && Array.isArray(g.layers)) : [];
  } catch {
    return [];
  }
}

export async function clearLayers(layers: ClearLayer[]): Promise<void> {
  for (const l of layers) {
    if (l === "slide") await api.setMode("clear");
    if (l === "media") await api.setMediaOff(true);
    if (l === "props") {
      await api.setProps([]);
      await api.setTitle(null).catch(() => {});
    }
    if (l === "messages") {
      await api.alertClear().catch(() => {});
      await api.setSubtitles(null).catch(() => {});
    }
    if (l === "audio") await api.musicStop().catch(() => {});
  }
}

export async function saveGroups(groups: ClearGroup[]): Promise<void> {
  await api.setSetting(GROUPS_KEY, JSON.stringify(groups));
}

export async function runClearGroup(name: string): Promise<void> {
  const all = parseGroups((await api.getSettings())[GROUPS_KEY]);
  // by name, or by number from 1 (button boxes set up for ProPresenter)
  const g = all.find((x) => x.name.toLowerCase() === name.trim().toLowerCase()) ?? (/^\d+$/.test(name.trim()) ? all[Number(name) - 1] : undefined);
  if (!g) throw new Error(`There is no clear group called “${name}”.`);
  await clearLayers(g.layers);
}
