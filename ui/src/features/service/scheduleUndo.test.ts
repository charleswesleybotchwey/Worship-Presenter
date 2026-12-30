import { describe, expect, it } from "vitest";
import type { ProgramItem } from "../../api";
import { changeName } from "./scheduleUndo";

const h = (title: string): ProgramItem => ({ kind: "header", title });
describe("what an undo says", () => {
  const [a, b, c] = [h("a"), h("b"), h("c")];
  it("names the change", () => {
    expect(changeName([a, b], [b, a])).toBe("a move");
    expect(changeName([a, b, c], [a])).toBe("2 items taken out");
    expect(changeName([a], [a, b])).toBe("an item added");
    expect(changeName([a, b], [a, c])).toBe("a change");
  });
});
