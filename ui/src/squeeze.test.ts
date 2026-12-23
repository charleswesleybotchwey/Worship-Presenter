import { describe, expect, it } from "vitest";
import type { CanvasView } from "./api";
import { awayFrom, boxStyle, playsOn } from "./live/CanvasPieces";

const v = (x: number, y: number, w: number, h: number, kind = "empty") => ({ id: `${x}-${y}`, name: "", x, y, w, h, content: { kind }, background: null, opacity: 1, border: null, radius: 0 }) as unknown as CanvasView;

describe("squeeze back", () => {
  it("shrinks the picture evenly and never stretches it", () => {
    expect(boxStyle(v(25, 0, 75, 75))).toEqual({ transform: "translate(12.5%, -12.5%) scale(0.75)", clipPath: "inset(0% 0% round 0cqmin)" });
    // a box of another shape: the sides are cut off, the scale stays one number
    expect(boxStyle(v(50, 0, 50, 100))).toEqual({ transform: "translate(25%, 0%) scale(1)", clipPath: "inset(0% 25% round 0cqmin)" });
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
  it("plays on every full screen, or on those chosen", () => {
    const s = { screens: [] as string[] } as never;
    expect([playsOn(s, "main", "full"), playsOn(s, "alternate", "lower"), playsOn(s, "foldback", "stage")]).toEqual([true, false, false]);
    expect(playsOn({ screens: ["alternate"] } as never, "alternate", "lower")).toBe(true);
  });
});
