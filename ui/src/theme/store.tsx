import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { api, onLive, onSettingsChanged } from "../api";
import { BUILTIN, setFontFallback, type ActiveThemes, type Theme } from "./types";

// The default theme of each kind, shared by every window. Refetched only when the
// core's theme revision changes (themes can hold images, so they are not sent
// with every slide change).

const Ctx = createContext<ActiveThemes>({ rev: 0, ...BUILTIN });

export function ThemesProvider({ children }: { children: ReactNode }) {
  const [themes, setThemes] = useState<ActiveThemes>({ rev: 0, ...BUILTIN });
  const rev = useRef(-1);
  useEffect(() => {
    // one at a time, and again when they changed meanwhile: two saves close together must
    // never leave the older one on the screens
    let busy = false;
    let again = false;
    const load = async (): Promise<void> => {
      if (busy) return void (again = true);
      busy = true;
      try {
        do {
          again = false;
          const t = await api.activeThemes();
          rev.current = t.rev;
          for (const k of [...cache.keys()]) if (!k.endsWith(`@${t.rev}`)) cache.delete(k);
          setThemes(t);
        } while (again && !stopGone);
      } catch {
        /* the next change asks again */
      } finally {
        busy = false;
      }
    };
    let stopGone = false;
    void load();
    let stop = () => {};
    onLive((b) => void (b.theme_rev !== rev.current && load())).then((u) => (stopGone ? u() : (stop = u)));
    // font fallback list from Settings; redraw everything when it changes
    const fonts = () =>
      api
        .getSettings()
        .then((x) => {
          setFontFallback((x.font_fallback ?? "").split(","));
          setThemes((t) => ({ ...t }));
        })
        .catch(() => {});
    fonts();
    let stop2 = () => {};
    onSettingsChanged(fonts).then((u) => (stopGone ? u() : (stop2 = u)));
    return () => ((stopGone = true), stop(), stop2());
  }, []);
  return <Ctx.Provider value={themes}>{children}</Ctx.Provider>;
}

export const useThemes = () => useContext(Ctx);

// Per-item looks: fetched by id and cached until any theme changes.
const cache = new Map<string, Promise<Theme | null>>();

const fetchTheme = (id: number, rev: number) => {
  const key = `${id}@${rev}`;
  if (!cache.has(key)) cache.set(key, api.getTheme(id).catch(() => null));
  return cache.get(key)!;
};

/** The theme a slide is drawn with. `themeId`: the item's own (or the rules'), which wins.
 *  `screenThemeId`: the screen's one theme; for a reading, its scripture layout (a lower
 *  third without one shows readings as it shows songs). Else the service's theme. */
export function useTheme(kind: "song" | "scripture" | "lower_third" | "announcement", themeId?: number | null, screenThemeId?: number | null, reading = false): Theme {
  const themes = useThemes();
  // the service's lower third shows readings by its own scripture layout
  const base = kind === "lower_third" && reading ? themes.lower_reading ?? themes.lower_third : themes[kind];
  const [override, setOverride] = useState<Theme | null>(null);
  useEffect(() => {
    if (kind === "announcement" || (themeId == null && screenThemeId == null)) return setOverride(null);
    let alive = true;
    void (async () => {
      if (themeId != null) return alive && setOverride(await fetchTheme(themeId, themes.rev));
      const screen = await fetchTheme(screenThemeId!, themes.rev);
      if (!screen) return alive && setOverride(null);
      const companion = (screen as Theme & { scripture_theme_id?: number | null }).scripture_theme_id;
      if (kind !== "scripture") return alive && setOverride(screen);
      if (companion != null) return alive && setOverride((await fetchTheme(companion, themes.rev)) ?? themes.scripture);
      alive && setOverride(screen.kind === "lower_third" ? screen : null);
    })();
    return () => {
      alive = false;
    };
  }, [kind, themeId, screenThemeId, themes.rev]);
  return override ?? base;
}
