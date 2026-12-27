import { describe, expect, it } from "vitest";
import type { Title } from "../api";
import { DESIGNS, titleFrom } from "./designs";
import { removeLayer, saysOf, setChanging, setGrowing, setSays, snap } from "./edit";
import { COMES, GOES, anchor, changed, frames, lineName, onlyScores, greenPart, isEmpty, lasts, placeOf, rowsFromText, textFromRows } from "./motion";
import { titleScreens } from "./TitleView";

const t = (): Title => ({ ...titleFrom(DESIGNS[0]), rows: [["Ama", "Leader"], ["Yaw", "Keyboard"]] });
const by = (n: number) => (s: string) => s.length * n;

describe("titles", () => {
  it("reads a pasted list: commas, Excel's tabs, dashes; a name alone", () => {
    expect(rowsFromText("Rev. Mensah, Head Pastor\n\n Ama Boateng\tWorship leader\nYaw Darko - Keyboard\nKofi", 2)).toEqual([
      ["Rev. Mensah", "Head Pastor"],
      ["Ama Boateng", "Worship leader"],
      ["Yaw Darko", "Keyboard"],
      ["Kofi", ""],
    ]);
    // only the first comma divides: the role keeps its own; a hyphenated name stays whole
    expect(rowsFromText("Grace Asante-Boateng, President, Women's Fellowship", 2)).toEqual([["Grace Asante-Boateng", "President, Women's Fellowship"]]);
    expect(rowsFromText("a, b, c", 3)).toEqual([["a", "b", "c"]]);
  });
  it("shows the list as text and reads the same back", () => {
    const rows = [["Ama", "Leader"], ["Mensah, Rev.", "Head Pastor"], ["Kofi", ""], ["", "Choir"]];
    expect(rowsFromText(textFromRows(rows), 2)).toEqual(rows);
  });

  it("a bar grows with its words, about its middle too; words too long get smaller", () => {
    const x = t();
    const bar = x.layers.find((l) => l.id === "name-bar")!;
    expect(placeOf(x, bar, ["1234567890", ""], by(30))).toMatchObject({ x: 132, w: 300 + 84 });
    const mid = titleFrom(DESIGNS.find((d) => d.key === "middle-line")!);
    const line = placeOf(mid, mid.layers.find((l) => l.id === "line")!, ["1234567890", ""], by(30));
    expect(line.x + line.w / 2).toBe(960);
    const name = placeOf(x, x.layers.find((l) => l.id === "name")!, ["x".repeat(100), ""], by(30));
    expect(name.size).toBeCloseTo(62 * (1500 / 3000));
  });
  it("a speaker without a role has no role bar", () => {
    const x = t();
    const hidden = x.layers.filter((l) => isEmpty(l, ["Ama", ""])).map((l) => l.id);
    expect(hidden).toEqual(["role-bar", "role"]);
  });
  it("keeps to the bottom, the top or the middle by where its words are", () => {
    expect(DESIGNS.map((d) => anchor(d))).toEqual(["bottom", "bottom", "bottom", "bottom", "bottom", "bottom", "bottom", "top", "top", "middle"]);
  });

  it("every ready design moves by known movements, within its time, without a strong green", () => {
    for (const d of DESIGNS) {
      expect(greenPart(d), d.name).toBeNull();
      expect(lasts(d, "in")).toBeLessThan(1600);
      for (const l of d.layers) {
        expect(COMES.map(([k]) => k)).toContain(l.in.how);
        expect(GOES.map(([k]) => k)).toContain(l.out.how);
        expect(frames(l.in.how, l.kind === "text").outer).toBeTruthy();
      }
      expect(d.sample.length).toBe(d.fields.length);
    }
    expect(greenPart({ layers: [{ ...DESIGNS[0].layers[0], fill: "#00aa33" }] })).toBe("Role bar");
  });

  it("fixed words can start to change, and stop again: the list follows", () => {
    let x = t();
    x = { ...x, layers: [...x.layers, { ...x.layers[4], id: "new", name: "Church", field: null, text: "PMC" }] };
    x = setChanging(x, "new", true, ["Ama", "Leader"]);
    expect(x.fields).toEqual(["Name", "Role", "Text 3"]);
    expect(x.rows[1]).toEqual(["Yaw", "Keyboard", "PMC"]);
    // the role stops changing: its column goes, the third text and the bars point to theirs
    x = setChanging(x, "role", false, ["Ama", "Leader", "PMC"]);
    expect(x.fields).toEqual(["Name", "Text 3"]);
    expect(x.rows[0]).toEqual(["Ama", "PMC"]);
    expect(x.layers.find((l) => l.id === "role")).toMatchObject({ field: null, text: "Leader" });
    expect(x.layers.find((l) => l.id === "new")!.field).toBe(1);
    expect(x.layers.find((l) => l.id === "role-bar")!.grow!.fields).toEqual([]);
  });
  it("deleting a part takes its field only when nothing else shows it", () => {
    const x = t();
    const two = { ...x, layers: [...x.layers, { ...x.layers[3], id: "again" }] };
    expect(removeLayer(two, "name").fields).toEqual(["Name", "Role"]);
    expect(removeLayer(x, "name").fields).toEqual(["Role"]);
    expect(removeLayer(x, "name").rows[0]).toEqual(["Leader"]);
  });
  it("a bar told to stop growing keeps its size; told to grow, it finds the words on it", () => {
    const row = ["Ama Boateng", "Leader"];
    const off = setGrowing(t(), "name-bar", false, row);
    expect(off.layers[1].grow).toBeNull();
    expect(off.layers[1].w).toBeGreaterThan(84);
    expect(setGrowing(off, "name-bar", true, row).layers[1].grow).toMatchObject({ fields: [0], pad: 80 });
  });
  it("catches on marks within 8, by an edge or the middle", () => {
    expect(snap(103, 50, [100])).toEqual({ at: 100, line: 100 });
    expect(snap(938, 50, [960])).toEqual({ at: 935, line: 960 });
    expect(snap(500, 50, [960])).toEqual({ at: 500, line: null });
  });
  it("shows on the lower thirds, or the main screen when there is none", () => {
    const all = [{ role: "main", look: "full" }, { role: "alternate", look: "lower" }, { role: "foldback", look: "stage" }];
    expect(titleScreens({ screens: [] }, all)).toEqual(["alternate"]);
    expect(titleScreens({ screens: [] }, all.slice(0, 1))).toEqual(["main"]);
    expect(titleScreens({ screens: ["main", "foldback"] }, all)).toEqual(["main"]);
  });

  it("a score keeps apart from the words: only it moves, and it does not name the line", () => {
    const x = titleFrom(DESIGNS.find((d) => d.key === "scoreboard")!);
    const [a, b] = [["Youth", "2", "Choir", "1"], ["Youth", "3", "Choir", "1"]];
    expect(changed(x, a, b).map((l) => l.id)).toEqual(["score1"]);
    expect(onlyScores(x, a, b)).toBe(true);
    expect(onlyScores(x, a, ["Men", "3", "Choir", "1"])).toBe(false);
    expect(lineName(x, a)).toBe("Youth, Choir");
    expect(x.stay).toBeNull();
  });
  it("a part can say a score, a countdown, the clock, and words again", () => {
    let x = setSays(t(), "role", "score", ["Ama", "Leader"]);
    expect(x.numbers).toEqual([1]);
    expect(x.rows.map((r) => r[1])).toEqual(["0", "0"]);
    x = setSays(x, "role", "countdown", x.rows[0]);
    expect(x.fields).toEqual(["Name"]);
    expect(x.numbers).toEqual([]);
    const role = () => x.layers.find((l) => l.id === "role")!;
    expect(role().live).toMatchObject({ kind: "countdown", to: "minutes" });
    expect(isEmpty(role(), [])).toBe(false);
    x = setSays(x, "role", "changes", ["Ama"]);
    expect([saysOf(x, role()), role().live, x.fields.length]).toEqual(["changes", null, 2]);
    // taking the first field away moves the score's place too
    const y = removeLayer(setSays(t(), "role", "score", ["Ama", ""]), "name");
    expect([y.fields, y.numbers]).toEqual([["Role"], [0]]);
  });
});
