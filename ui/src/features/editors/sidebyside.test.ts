import { describe, expect, it } from "vitest";
import { rowLabels, setPart, splitParts } from "./SideBySide";

describe("side-by-side lyrics", () => {
  const en = "[V1]\nO for a thousand tongues to sing\nMy great Redeemer's praise\n\n[C]\nGlory\n";
  const fa = "[V1]\nO, m'ano apem nnwom\n\n[V2]\nMo Wura nye Nyankopɔn\n";
  it("splits into parts", () => {
    expect(splitParts(en)).toEqual([
      { label: "V1", text: "O for a thousand tongues to sing\nMy great Redeemer's praise" },
      { label: "C", text: "Glory" },
    ]);
  });
  it("rows follow the first language, then the others' extra parts", () => {
    expect(rowLabels([en, fa])).toEqual(["V1", "C", "V2"]);
  });
  it("edits one part and adds a missing one", () => {
    expect(setPart(fa, "V2", "Changed")).toBe("[V1]\nO, m'ano apem nnwom\n\n[V2]\nChanged\n");
    expect(setPart(fa, "C", "Anyimnyam")).toBe("[V1]\nO, m'ano apem nnwom\n\n[V2]\nMo Wura nye Nyankopɔn\n\n[C]\nAnyimnyam\n");
  });
});
