import { describe, expect, it } from "vitest";
import { screenSectionName, sectionName } from "./SlideList";

describe("part names", () => {
  it("a plain part is not called a verse, and has no name on the screens", () => {
    expect(sectionName("V2")).toBe("Verse 2");
    expect(sectionName("P1")).toBe("Part 1");
    expect(screenSectionName("P1")).toBe("");
    expect(screenSectionName("C")).toBe("Chorus");
    expect(screenSectionName("PC")).toBe("Pre-chorus");
  });
});
