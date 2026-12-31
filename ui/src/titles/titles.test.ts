import { fromSheet, guessSheet, sheetName } from "./sheet";
import { describe, expect, it } from "vitest";
import type { Title } from "../api";
import { DESIGNS, GROUPS, titleFrom } from "./designs";
import { COLOURS, bounds, coloursOf, contrast, dress, lineUp, pace, placeAll, resizeAll, restyle, STYLES, swapColour, giveLook, takeLook } from "./look";
import { SHAPES, corners } from "./shapes";
import { brandColor, BRAND_DEFAULT } from "../theme/brand";
import { intoDesign, removeLayer, setPictured, saysOf, setChanging, setGrowing, setSays, snap } from "./edit";
import { COMES, GOES, ROUNDS, initials, linesOf, anchor, changed, frames, lineName, onlyScores, greenPart, isEmpty, lasts, placeOf, rowsFromText, textFromRows } from "./motion";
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
    expect(DESIGNS.slice(0, 10).map((d) => anchor(d))).toEqual(["bottom", "bottom", "bottom", "bottom", "bottom", "bottom", "bottom", "top", "top", "middle"]);
  });

  it("every ready design moves by known movements, within its time, without a strong green", () => {
    for (const d of DESIGNS) {
      expect(greenPart(d), d.name).toBeNull();
      expect(lasts(d, "in"), d.name).toBeLessThan(2000);
      expect(lasts(d, "out"), d.name).toBeLessThan(1000);
      expect(new Set(d.layers.map((l) => l.id)).size).toBe(d.layers.length);
      expect(GROUPS.map(([k]) => k)).toContain(d.group);
      for (const l of d.layers) {
        expect(SHAPES.map(([k]) => k)).toContain(l.shape ?? "rect");
        expect(ROUNDS.map(([k]) => k)).toContain(l.round_way?.how ?? "pulse");
        if (l.field != null) expect(!!d.pictures?.includes(l.field), `${d.name}: ${l.name}`).toBe(l.kind === "image");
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
  it("shows on Main, or on the screens chosen: the lower third, or both", () => {
    const all = [{ role: "main", look: "full" }, { role: "alternate", look: "lower" }, { role: "foldback", look: "stage" }];
    expect(titleScreens({ screens: [] }, all)).toEqual(["main"]);
    expect(titleScreens({ screens: ["alternate"] }, all)).toEqual(["alternate"]);
    expect(titleScreens({ screens: ["alternate", "main"] }, all)).toEqual(["main", "alternate"]);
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

  it("each ready design has its own name and key", () => {
    expect(DESIGNS.length).toBeGreaterThanOrEqual(60);
    expect(new Set(DESIGNS.map((d) => d.key)).size).toBe(DESIGNS.length);
    expect(new Set(DESIGNS.map((d) => d.name)).size).toBe(DESIGNS.length);
    for (const [g] of GROUPS) expect(DESIGNS.filter((d) => d.group === g).length, g).toBeGreaterThan(1);
  });
  it("every colour set leaves words that can be read on every design, and no strong green", () => {
    const real = (c: string) => brandColor(c, BRAND_DEFAULT);
    for (const d of DESIGNS)
      for (const set of COLOURS) {
        const x = dress(titleFrom(d), set, real);
        expect(greenPart(x), `${d.name}, ${set.name}`).toBeNull();
        x.layers.forEach((l, i) => {
          if (l.kind !== "text" || l.round_way?.how === "scroll") return;
          const at = [l.align === "center" ? l.x + l.w / 2 : l.align === "right" ? l.x + l.w - 60 : l.x + 60, l.y + l.h / 2];
          const under = x.layers.slice(0, i).reverse().find((b) => b.kind === "box" && !b.strips?.length && real(b.fill!).length === 7 && at[0] >= b.x && at[0] <= b.x + b.w && at[1] >= b.y && at[1] <= b.y + b.h);
          if (under) expect(contrast(real(l.color!).slice(0, 7), real(under.fill!)), `${d.name}, ${set.name}: ${l.name}`).toBeGreaterThan(2.9);
        });
      }
  });
  it("a colour changes everywhere it is used and keeps each opacity", () => {
    const x = titleFrom(DESIGNS[0]);
    x.layers[0].fill = "#14233f80";
    const y = swapColour(x, "#14233f", "#ff0000");
    expect([y.layers[0].fill, y.layers[1].fill]).toEqual(["#ff000080", "#ff0000"]);
    expect(coloursOf(y)).toContain("#ff0000");
    expect(coloursOf(y)).not.toContain("#14233f");
  });
  it("a whole title moves in any style, quicker, larger and to a corner", () => {
    const row = ["Ama Boateng", "Leader"];
    for (const s of STYLES) {
      const x = restyle(t(), s.key);
      expect(lasts(x, "in"), s.name).toBeLessThan(2400);
      for (const l of x.layers) expect([COMES.some(([k]) => k === l.in.how), GOES.some(([k]) => k === l.out.how)]).toEqual([true, true]);
    }
    expect(lasts(pace(t(), 0.5), "in")).toBeLessThan(lasts(t(), "in"));
    const [a, b] = [bounds(t(), row), bounds(resizeAll(t(), 1.5, row), row)];
    expect(b.h / a.h).toBeCloseTo(1.5, 1);
    expect(b.y + b.h).toBeCloseTo(a.y + a.h, 0);
    const c = bounds(placeAll(t(), 1, -1, row), row);
    expect(c.x + c.w).toBeCloseTo(1810, 0);
    expect(c.y).toBeCloseTo(76, 0);
    // a background for the whole screen stays where it is
    const full = titleFrom(DESIGNS.find((d) => d.key === "welcome-full")!);
    expect(placeAll(full, 1, 1, ["Church"]).layers[0]).toMatchObject({ x: 0, y: 0, w: 1920, h: 1080 });
  });
  it("parts line up with each other, or one with the picture", () => {
    const row = ["Ama", "Leader"];
    const x = lineUp(t(), ["edge"], "center", row);
    expect(x.layers[2].x).toBe(960 - 11);
    const y = lineUp(t(), ["name-bar", "role-bar"], "top", row);
    expect(y.layers[0].y).toBe(y.layers[1].y);
  });
  it("another design keeps the names and photos in their own places", () => {
    const from = { ...titleFrom(DESIGNS.find((d) => d.key === "round-photo")!), rows: [["Ama", "Leader", "media:images/ama.jpg"]] };
    const score = intoDesign(from, DESIGNS.find((d) => d.key === "points")!);
    expect(score.rows[0]).toEqual(["Ama", "0"]);
    const three = intoDesign(from, DESIGNS.find((d) => d.key === "in-memory")!);
    expect(three.rows[0]).toEqual(["Ama", "Leader", "media:images/ama.jpg"]);
    expect(three.pictures).toEqual([2]);
    expect(lineName(three, three.rows[0])).toBe("Ama, Leader");
  });
  it("a picture can be another for every name, and the same again", () => {
    let x: Title = { ...t(), layers: [...t().layers, { id: "p", name: "Photo", kind: "image", x: 0, y: 0, w: 100, h: 100, in: { how: "fade", start: 0, len: 300 }, out: { how: "fade", start: 0, len: 300 } }] };
    x = setPictured(x, "p", true);
    expect([x.fields, x.pictures, x.rows[0]]).toEqual([["Name", "Role", "Photo"], [2], ["Ama", "Leader", ""]]);
    // taking the first words away moves the photo's place too
    expect(removeLayer(x, "name").pictures).toEqual([1]);
    x = setPictured(x, "p", false);
    expect([x.fields.length, x.pictures]).toEqual([2, []]);
  });
  it("someone without a photo has their initials, without the Reverend", () => {
    expect(initials(["Rev. Samuel Ofori", "Head Pastor", ""], 2)).toBe("SO");
    expect(initials(["Ɛsi", "", ""], 2)).toBe("Ɛ");
    expect(initials(["", "", ""], 2)).toBe("");
  });
  it("long words in several lines get smaller until they fit their space", () => {
    const l = { ...DESIGNS.find((d) => d.key === "verse-card")!.layers.find((x) => x.name === "Verse")! };
    const p = (n: number) => placeOf({ layers: [l] }, l, ["word ".repeat(n).trim(), ""], (s, x) => s.length * (x.size ?? 40) * 0.5).size;
    expect(p(8)).toBe(46);
    expect(p(60)).toBeLessThan(40);
    expect(linesOf("one two three", 9, (s) => s.length)).toBe(2);
  });
  it("shapes stay inside their part, however deep", () => {
    for (const [k] of SHAPES) for (const [x, y] of corners(k, 200, 80, 900) ?? []) expect([x >= -0.01 && x <= 200.01, y >= -0.01 && y <= 80.01], k).toEqual([true, true]);
  });
  it("a look is copied from one part to another", () => {
    const x = t();
    const l = giveLook(x.layers[4], takeLook({ ...x.layers[3], edge: { width: 3, color: "#000000" }, spacing: 5 }));
    expect(l).toMatchObject({ size: 62, color: "#ffffff", spacing: 5, edge: { width: 3 }, id: "role", x: 166 });
    expect(giveLook(x.layers[0], takeLook(x.layers[3])).size).toBeUndefined();
  });
});

describe("a list from a spreadsheet", () => {
  const t = { fields: ["Name", "Role", "Photo"], pictures: [2], numbers: [], rows: [["Ama Boateng", "Choir", "media:ama.jpg"]] };
  it("finds the columns by their headings, and keeps each person's photo", () => {
    const cells = [["Dept", "Full name", "Position"], ["Music", "Ama Boateng", "Worship leader"], ["", "", ""], ["Clergy", "Kofi Ofori", ""]];
    const s = guessSheet("x.xlsx", cells, t);
    expect(s).toEqual({ at: "x.xlsx", heads: true, columns: [1, 2, null] });
    expect(fromSheet(t, cells, s)).toEqual([["Ama Boateng", "Worship leader", "media:ama.jpg"], ["Kofi Ofori", "", ""]]);
  });
  it("without headings takes the columns in their order; scores are numbers", () => {
    const cells = [["Reds", "3 goals"], ["Blues", ""]];
    const g = { fields: ["Team", "Goals"], numbers: [1], rows: [] };
    const s = guessSheet("https://docs.google.com/spreadsheets/d/x", cells, g);
    expect(s.heads).toBe(false);
    expect(fromSheet(g, cells, s)).toEqual([["Reds", "3"], ["Blues", "0"]]);
    expect(sheetName(s)).toBe("Google Sheets");
  });
});
