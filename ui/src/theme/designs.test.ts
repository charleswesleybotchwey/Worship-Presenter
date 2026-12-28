import { describe, expect, it } from "vitest";
import { ART, lightness, mix } from "./art";
import { DESIGNS, GROUPS, LOWS, PALETTES, designTheme, inksOf, keyable, lowTheme, paletteOf, recolour, swapThemeColour, themeColours } from "./designs";
import { BUILT_IN, type TextLayer, type Theme } from "./types";

const contrast = (a: string, b: string) => {
  const [x, y] = [lightness(a.slice(0, 7)), lightness(b.slice(0, 7))].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};
const words = (t: Theme) => t.layers.filter((l): l is TextLayer => l.kind === "text");
const sets = PALETTES.filter((p) => p.key !== "brand");

describe("designed themes", () => {
  it("have names, keys, drawings and groups that exist, once each", () => {
    const all = [...DESIGNS, ...LOWS];
    expect(new Set(all.map((d) => d.key)).size).toBe(all.length);
    expect(new Set(all.map((d) => d.name)).size).toBe(all.length);
    for (const d of DESIGNS) {
      expect(GROUPS.some(([g]) => g === d.group), d.key).toBe(true);
      expect(d.art === "plain" || ART.some((a) => a.key === d.art), d.art).toBe(true);
    }
  });
  it("words can be read on every part of the drawing, in every colour set", () => {
    for (const p of sets) {
      const k = inksOf(p.c);
      const [deep, mid, glow] = p.c;
      for (const back of [deep, mid, mix(deep, mid, 0.5), mix(mid, glow, k.light ? 0.5 : 0.2)]) {
        expect(contrast(k.ink, back), `${p.key} words on ${back}`).toBeGreaterThan(4.5);
        expect(contrast(k.second, back), `${p.key} second on ${back}`).toBeGreaterThan(3.5);
      }
      expect(contrast(k.onAccent, k.accent), `${p.key} on accent`).toBeGreaterThan(4.5);
    }
  });
  it("use only letters that come with the app, inside the screen, with ids of their own", () => {
    const made = [
      ...DESIGNS.flatMap((d) => (["song", "scripture", "announcement"] as const).map((k) => designTheme(d, k))),
      ...LOWS.flatMap((d) => (["lower_third", "scripture"] as const).map((k) => lowTheme(d, k))),
    ];
    for (const t of made) {
      expect(new Set(t.layers.map((l) => l.id)).size, t.name).toBe(t.layers.length);
      for (const l of words(t)) {
        expect(BUILT_IN, t.name).toContain(l.style.font);
        expect(l.y + l.h, `${t.name} ${l.id}`).toBeLessThanOrEqual(100);
        expect(l.x + l.w, `${t.name} ${l.id}`).toBeLessThanOrEqual(100);
        if (l.solo) expect(l.solo.y + l.solo.h, `${t.name} ${l.id} alone`).toBeLessThanOrEqual(100);
      }
    }
  });
  it("lower thirds hold no strong green, which a key would cut out", () => {
    for (const p of sets.filter(keyable))
      for (const d of LOWS)
        for (const c of themeColours(lowTheme(d, "lower_third", p))) {
          const [r, g, b] = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
          expect(g - Math.max(r, b), `${d.key} ${p.key} ${c}`).toBeLessThanOrEqual(8);
        }
    expect(sets.filter((p) => !keyable(p)).map((p) => p.key)).toEqual(["forest", "sage"]);
  });
  it("in another set are the same as if made in it", () => {
    for (const d of DESIGNS) for (const p of [paletteOf("sage"), paletteOf("wine"), paletteOf("brand")]) for (const k of ["song", "scripture", "announcement"] as const) {
      const was = recolour(designTheme(d, k), p)!;
      const now = designTheme(d, k, p);
      expect(was.background, d.key).toMatchObject(now.background);
      const inks = (t: Theme) => words(t).filter((l) => !l.style.gradient && !d.shine).map((l) => `${l.id} ${l.style.color}`);
      expect(inks(was), `${d.key} ${p.key} ${k}`).toEqual(inks(now));
    }
  });
  it("one colour changes everywhere and keeps each place's opacity; the rest stays", () => {
    const t = lowTheme(LOWS[0], "lower_third");
    const accent = paletteOf("navy").c[3];
    const n = swapThemeColour(t, accent, "#123456");
    expect(JSON.stringify(n.layers)).not.toContain(accent);
    expect(n.layers.find((l) => l.id === "line")).toMatchObject({ fill: "#123456" });
    expect(n.layers.find((l) => l.id === "band")).toEqual(t.layers.find((l) => l.id === "band"));
    expect(recolour({ ...t, palette: undefined }, paletteOf("wine"))).toBeNull();
  });
});
