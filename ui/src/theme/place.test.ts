import { expect, test } from "vitest";
import { asDrawn, blankTheme, placeOf, setPlace, type TextLayer, type Theme } from "./types";

const rect = { x: 1, y: 2, w: 3, h: 4 };
const make = (twoLanguages: Theme["twoLanguages"], solo: TextLayer["solo"]): Theme => {
  const t = blankTheme("scripture");
  const words = t.layers.find((l): l is TextLayer => l.kind === "text" && l.field === "lyrics")!;
  const first = { ...words, id: "a", x: 10, y: 10, w: 80, h: 30, solo };
  return { ...t, twoLanguages, layers: [first, { ...first, id: "b", field: "second", y: 50, solo: null }] };
};

test("what is moved is what is drawn, in every kind of theme", () => {
  for (const two of ["boxes", "together", "lines"] as const)
    for (const solo of [null, { x: 5, y: 5, w: 90, h: 90 }])
      for (const hasSecond of [true, false]) {
        const t = setPlace(make(two, solo), "a", rect, hasSecond);
        expect(placeOf(t, t.layers[0], hasSecond, true).rect).toEqual(rect);
        // one box: the screens show it at the same place, with one language and with two
        if (two !== "boxes") for (const s of [true, false]) expect(placeOf(t, t.layers[0], s, false).rect).toEqual(rect);
      }
});

test("one box that was never set takes the room of both, in the editor as on the screens", () => {
  const t = make("together", null);
  for (const editing of [true, false]) expect(placeOf(t, t.layers[0], true, editing).rect).toEqual({ x: 10, y: 10, w: 80, h: 70 });
  // moving it through the second language's row is the same; the two boxes wait as they were
  const m = setPlace(t, "b", { x: 20 }, true);
  expect(asDrawn(m, true).layers.map((l) => l.x)).toEqual([20, 20]);
  expect(m.layers.map((l) => [l.x, l.y])).toEqual([[10, 10], [10, 50]]);
});
