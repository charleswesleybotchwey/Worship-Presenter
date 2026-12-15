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

import { markParts } from "./match";

describe("marking what the search found", () => {
  const found = (text: string, typed: string) => markParts(text, typed).filter((_, i) => i % 2).map((p) => p.normalize("NFC"));
  it("marks Ghanaian letters and accents typed plainly", () => {
    expect(found("Na Nyankopɔn dɔɔ wiadze", "nyankopon")).toEqual(["Nyankopɔn"]);
    expect(found("Yesú ne me hené", "yesu hene")).toEqual(["Yesú", "hené"]);
    expect(found("ƆDƆ A ONYANKOPƆN", "odo")).toEqual(["ƆDƆ"]);
  });
  it("leaves the text as it was", () => {
    expect(markParts("Nyamɛ yɛ ɔdɔ", "nyame").join("").normalize("NFC")).toBe("Nyamɛ yɛ ɔdɔ");
  });
});
