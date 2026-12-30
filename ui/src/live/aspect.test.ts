import { describe, expect, it } from "vitest";
import { shapeOf, shapeStyle } from "./aspect";

const displays = [
  { index: 0, width: 1920, height: 1080 },
  { index: 1, width: 1024, height: 768 },
];
describe("a screen's shape", () => {
  it("is its NDI size, its own place on the display, or the display", () => {
    expect(shapeOf({ role: "a", display_index: 1 }, displays)).toEqual([1024, 768]);
    expect(shapeOf({ role: "a", display_index: 1, custom: { x: 0, y: 0, w: 1000, h: 250 } }, displays)).toEqual([1000, 250]);
    expect(shapeOf({ role: "a", display_index: 1, ndi: { width: 1080, height: 1920, fps: 30 } }, displays)).toEqual([1080, 1920]);
    expect(shapeOf({ role: "a", display_index: 7 }, displays)).toBeNull();
    expect(shapeOf(undefined, displays)).toBeNull();
  });
  it("keeps its real shape inside a box of a size that can be seen", () => {
    expect(shapeStyle([1024, 768])).toEqual({ "--wp-aspect": "1024 / 768", "--shape": "1.333" });
    expect(shapeStyle([5000, 500])).toEqual({ "--wp-aspect": "5000 / 500", "--shape": "3" });
    expect(shapeStyle([1080, 1920])).toEqual({ "--wp-aspect": "1080 / 1920", "--shape": "0.75" });
  });
});
