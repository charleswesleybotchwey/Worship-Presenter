import { describe, expect, it } from "vitest";
import type { CanvasView } from "./api";
import { DESIGNS, GROUPS, paintOf, paletteOf, recolour } from "./squeeze/designs";
import { COLOURS } from "./titles/look";
import { awayFrom, boxStyle, lengthOf, playsOn, timesOf } from "./live/CanvasPieces";

const v = (x: number, y: number, w: number, h: number, kind = "empty") => ({ id: `${x}-${y}`, name: "", x, y, w, h, content: { kind }, background: null, opacity: 1, border: null, radius: 0 }) as unknown as CanvasView;

describe("squeeze back", () => {
  it("shrinks the picture evenly and never stretches it", () => {
    expect(boxStyle(v(25, 0, 75, 75))).toEqual({ transform: "translate(12.5%, -12.5%) scale(0.75)", clipPath: "inset(0% 0% 0% 0% round 0cqmin)" });
    // a box of another shape: the sides are cut off, the scale stays one number
    expect(boxStyle(v(50, 0, 50, 100))).toEqual({ transform: "translate(25%, 0%) scale(1)", clipPath: "inset(0% 25% 0% 25% round 0cqmin)" });
  });
  it("brings panels in from their nearest edge", () => {
    expect(awayFrom(v(0, 0, 25, 100))).toEqual([-25, 0]); // a tall panel, from the left
    expect(awayFrom(v(0, 80, 100, 20))).toEqual([0, 20]); // a bar, from below
    expect(awayFrom(v(25, 75, 75, 25))).toEqual([0, 25]); // in the corner: a bar is a bar
    expect(awayFrom(v(70, 0, 30, 100))).toEqual([30, 0]);
    expect(awayFrom(v(0, 0, 100, 100))).toEqual([0, 0]); // the design behind stays
  });
  it("carries the words with the panel they stand on", () => {
    const bar = v(25, 75, 75, 25);
    const line = v(27, 77, 71, 11, "text");
    expect(awayFrom(line, [bar, line])).toEqual(awayFrom(bar));
  });
  it("shows only the chosen part when it is enlarged", () => {
    const b = { ...v(25, 0, 50, 50), style: { zoom: 2, focus_x: 0, focus_y: 100 } } as CanvasView;
    // twice as large: half the picture across and down shows, from its lower left
    expect(boxStyle(b)).toEqual({ transform: "translate(25%, -50%) scale(1)", clipPath: "inset(50% 50% 0% 0% round 0cqmin)" });
  });
  it("lets a part have its own movement, and what lies on it follows", () => {
    const bar = { ...v(0, 80, 100, 20), style: { enter: "left", delay: 300, ms: 500 } } as CanvasView;
    const line = v(5, 82, 50, 10, "text");
    const s = { ms: 700, motion: "slide", canvas: { views: [bar, line], background: "#000000" } } as never;
    expect(awayFrom(line, [bar, line])).toEqual([-100, 0]);
    expect(timesOf(line, s)).toEqual({ delay: 300, ms: 500, enter: "left" });
    expect(lengthOf(s)).toBe(800);
  });
  it("every design fits the screen in every colour set, and takes another set's colours", () => {
    const paints = COLOURS.map((c) => paintOf({ ...c, main: c.main.startsWith("brand") ? "#1f4e9c" : c.main, accent: c.accent.startsWith("brand") ? "#f2b705" : c.accent }));
    for (const d of DESIGNS) {
      expect(GROUPS.some(([k]) => k === d.group)).toBe(true);
      for (const p of paints) {
        expect(new Set(paletteOf(p)).size).toBe(6);
        const cv = d.make(p, false);
        expect(cv.views.filter((x) => x.content.kind === "program")).toHaveLength(1);
        expect(new Set(cv.views.map((x) => x.id)).size).toBe(cv.views.length);
        expect(cv.views.length).toBeLessThanOrEqual(24);
        for (const x of cv.views) expect([d.key, x.name, x.x >= 0 && x.y >= 0 && x.w >= 2 && x.h >= 2 && x.x + x.w <= 100.01 && x.y + x.h <= 100.01]).toEqual([d.key, x.name, true]);
        // there and back again: nothing is lost
        expect(recolour(recolour(cv, paints[3]), p)).toEqual(cv);
      }
    }
  });
  it("plays on every full screen, or on those chosen", () => {
    const s = { screens: [] as string[] } as never;
    expect([playsOn(s, "main", "full"), playsOn(s, "alternate", "lower"), playsOn(s, "foldback", "stage")]).toEqual([true, false, false]);
    expect(playsOn({ screens: ["alternate"] } as never, "alternate", "lower")).toBe(true);
  });
});
