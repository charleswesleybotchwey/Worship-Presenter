import { api, type OutputConfig } from "../api";
import { defaultLook, type Layers } from "./outputs";

// ProPresenter's Looks: a named set of what every screen shows — "Normal", "Stream the
// video", "Sermon" — switched in one click from Live or by a macro. A look remembers
// each screen's look (full, lower third…) and its layers.

export type ScreenLook = { look: string; layers: Layers | null };
export type LookPreset = { name: string; screens: Record<string, ScreenLook> };

export const LOOKS_KEY = "screen_looks";
export const ACTIVE_KEY = "active_look";

export function parseLooks(json: string | undefined): LookPreset[] {
  try {
    const v = JSON.parse(json || "[]");
    return Array.isArray(v) ? v.filter((x) => x && typeof x.name === "string" && x.screens && typeof x.screens === "object") : [];
  } catch {
    return [];
  }
}

/** Every screen as it is now, as a look. */
export function lookOf(name: string, screens: OutputConfig[]): LookPreset {
  return { name: name.trim(), screens: Object.fromEntries(screens.map((s) => [s.role, { look: s.look ?? defaultLook(s.role), layers: s.layers ?? null }])) };
}

/** Saves a look (a look with the same name is replaced). */
export async function saveLook(p: LookPreset): Promise<LookPreset[]> {
  const all = parseLooks((await api.getSettings())[LOOKS_KEY]);
  const next = [...all.filter((x) => x.name.toLowerCase() !== p.name.toLowerCase()), p];
  await api.setSetting(LOOKS_KEY, JSON.stringify(next));
  return next;
}

export async function deleteLook(name: string): Promise<LookPreset[]> {
  const s = await api.getSettings();
  const next = parseLooks(s[LOOKS_KEY]).filter((x) => x.name !== name);
  await api.setSetting(LOOKS_KEY, JSON.stringify(next));
  if (s[ACTIVE_KEY] === name) await api.setSetting(ACTIVE_KEY, "");
  return next;
}

/** Puts a look on every screen it knows (screens added since keep what they show). */
export async function applyLook(name: string): Promise<void> {
  const all = parseLooks((await api.getSettings())[LOOKS_KEY]);
  // by name, or by number from 1 (button boxes set up for ProPresenter)
  const p = all.find((x) => x.name.toLowerCase() === name.trim().toLowerCase()) ?? (/^\d+$/.test(name.trim()) ? all[Number(name) - 1] : undefined);
  if (!p) throw new Error(`There is no screen setup called “${name}”.`);
  for (const c of await api.outputConfigs()) {
    const want = p.screens[c.role];
    if (!want) continue;
    if ((c.look ?? defaultLook(c.role)) === want.look && JSON.stringify(c.layers ?? null) === JSON.stringify(want.layers)) continue;
    await api.saveOutputConfig({ ...c, look: want.look, layers: want.layers });
  }
  await api.setSetting(ACTIVE_KEY, p.name);
}
