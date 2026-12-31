import { describe, expect, it } from "vitest";
import { DESIGNS, LOWS, designTheme, lowTheme, recolour, paletteOf } from "./designs";
import { SAMPLE } from "./samples";
import { same, withColoursOf } from "./same";
import { STYLE_NAMES, styleTheme, wear } from "./styles";
import { blankTheme, type TextLayer } from "./types";

describe("the theme editor's bookkeeping", () => {
  it("sees a change, and not one that says the same", () => {
    const t = blankTheme("song");
    expect(same(t, structuredClone(t))).toBe(true);
    expect(same(t, { ...t, languageGap: undefined })).toBe(true);
    expect(same(t, { ...t, languageGap: 5 })).toBe(false);
    expect(same({ ...t, layers: t.layers.slice(1) }, t)).toBe(false);
    expect(same(null, undefined)).toBe(true);
    expect(same(0, undefined)).toBe(false);
  });
  it("colours are put back without moving anything", () => {
    const t = designTheme(DESIGNS[0], "song");
    const other = recolour(t, paletteOf("wine"))!;
    const moved = { ...other, layers: other.layers.map((l) => ({ ...l, x: l.x + 3 })) };
    const back = withColoursOf(moved, t);
    expect(back.layers.map((l) => l.x)).toEqual(moved.layers.map((l) => l.x));
    expect((back.layers.find((l) => l.kind === "text") as TextLayer).style.color).toBe((t.layers.find((l) => l.kind === "text") as TextLayer).style.color);
    expect(back.palette).toEqual(t.palette);
  });
});

describe("ready themes for songs", () => {
  it("no song shows a reference, a number or a title unless the church adds it", () => {
    for (const d of DESIGNS) expect(designTheme(d, "song").layers.filter((l) => l.kind === "text" && ["reference", "title"].includes(l.field)), d.name).toEqual([]);
    expect(SAMPLE.lower_third.reference ?? null).toBeNull();
    // a reading still has its reference
    for (const d of LOWS) expect(lowTheme(d, "scripture").layers.some((l) => l.kind === "text" && l.field === "reference"), d.name).toBe(true);
    for (const d of DESIGNS) expect(designTheme(d, "scripture").layers.some((l) => l.kind === "text" && l.field === "reference"), d.name).toBe(true);
  });
  it("a style put on with everything leaves nothing of the one before", () => {
    const lines = designTheme(DESIGNS.find((d) => d.languages)!, "song");
    const next = wear(lines, styleTheme(0, "song"), "all");
    expect(next.twoLanguages).toBe(styleTheme(0, "song").twoLanguages);
    expect(next.sections).toEqual(styleTheme(0, "song").sections);
    expect(STYLE_NAMES.length).toBeGreaterThan(0);
  });
});
