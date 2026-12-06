import { describe, expect, it } from "vitest";
import { find, rank } from "./match";

describe("forgiving list search", () => {
  it("takes words in any order, half typed, with slips, Ghanaian letters typed plainly", () => {
    expect(rank("Go live", "go live")).toBe(0);
    expect(rank("Import songs from EasyWorship", "songs import")).toBe(2);
    expect(rank("Import songs", "imprt")).toBe(3);
    expect(rank("Twerɛ Kronkron", "twere kron")).toBe(0);
    expect(rank("Blank the screens", "christmas")).toBeNull();
  });
  it("puts the best first", () => {
    const items = ["Show the logo", "Logo settings", "Blank"];
    expect(find(items, "logo", (x) => x)).toEqual(["Logo settings", "Show the logo"]);
    expect(find(items, "", (x) => x)).toEqual(items);
  });
});
