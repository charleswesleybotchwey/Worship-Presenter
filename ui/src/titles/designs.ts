import type { Title, TitleLayer } from "../api";
import { MORE } from "./gallery";

// Ready titles to start from: our own designs. No strong greens: over NDI they would turn
// partly see-through.

const move = (inn: [string, number, number], out: [string, number, number]) => ({ in: { how: inn[0], start: inn[1], len: inn[2] }, out: { how: out[0], start: out[1], len: out[2] } });
type Moves = ReturnType<typeof move>;
const box = (id: string, name: string, [x, y, w, h]: number[], fill: string, m: Moves, o: Partial<TitleLayer> = {}): TitleLayer => ({ id, name, kind: "box", x, y, w, h, fill, round: 0, opacity: 1, ...m, ...o });
const words = (id: string, name: string, field: number, [x, y, h]: number[], size: number, weight: number, color: string, m: Moves, o: Partial<TitleLayer> = {}): TitleLayer => ({ id, name, kind: "text", field, text: "", x, y, w: 1500, h, size, weight, color, font: "Noto Sans", align: "left", opacity: 1, ...m, ...o });
const grow = (fields: number[], pad: number, middle = false) => ({ grow: { fields, pad, middle } });

/** The gallery's groups. */
export const GROUPS: [string, string][] = [
  ["people", "Names"],
  ["scripture", "Scripture"],
  ["sermon", "Sermon"],
  ["song", "Songs and choir"],
  ["news", "Announcements"],
  ["giving", "Giving"],
  ["count", "Countdowns"],
  ["score", "Scores"],
  ["corner", "Corners"],
  ["full", "Whole screen"],
];

export interface Design {
  key: string;
  group: string;
  name: string;
  fields: string[];
  layers: TitleLayer[];
  numbers?: number[];
  pictures?: number[];
  /** set when a title is made from it */
  also?: Partial<Title>;
  /** what its small picture shows */
  sample: string[];
  /** the part of the picture to show small: [zoom, from the left %, from the top %] */
  look: [number, number, number];
}

const PERSON = ["Name", "Role"];
const WHO = ["Ama Boateng", "Worship leader"];
const LOW: Design["look"] = [2.1, 6, 100];

const FIRST: Design[] = [
  {
    key: "gold-edge", group: "people", name: "Gold edge", fields: PERSON, sample: WHO, look: LOW,
    layers: [
      box("role-bar", "Role bar", [132, 936, 560, 58], "#e2a62b", move(["open-left", 300, 500], ["close-left", 0, 350]), grow([1], 70)),
      box("name-bar", "Name bar", [132, 826, 760, 110], "#14233f", move(["open-left", 120, 600], ["close-left", 200, 450]), grow([0], 84)),
      box("edge", "Edge", [110, 826, 22, 168], "#f6d27a", move(["open-up", 0, 350], ["close-down", 450, 300])),
      words("name", "Name", 0, [172, 826, 110], 62, 700, "#ffffff", move(["rise", 420, 520], ["fade", 100, 250])),
      words("role", "Role", 1, [166, 936, 58], 34, 600, "#1a1405", move(["rise", 640, 480], ["fade", 0, 200])),
    ],
  },
  {
    key: "white-card", group: "people", name: "White card", fields: PERSON, sample: WHO, look: LOW,
    layers: [
      box("card", "Card", [110, 830, 700, 164], "#ffffff", move(["rise", 0, 600], ["sink", 200, 450]), { round: 18, ...grow([0, 1], 110) }),
      box("mark", "Side mark", [142, 866, 10, 92], "#2c62d4", move(["open-up", 420, 380], ["fade", 0, 250]), { round: 5 }),
      words("name", "Name", 0, [180, 846, 78], 56, 700, "#14203a", move(["slide-left", 380, 480], ["fade", 60, 250])),
      words("role", "Role", 1, [180, 918, 52], 34, 400, "#2c56b4", move(["slide-left", 500, 480], ["fade", 0, 250])),
    ],
  },
  {
    key: "woven-strip", group: "people", name: "Woven strip", fields: PERSON, sample: WHO, look: LOW,
    layers: [
      box("bar", "Dark bar", [110, 822, 820, 152], "#17130f", move(["open-left", 0, 620], ["close-left", 250, 450]), grow([0, 1], 92)),
      box("strip", "Woven strip", [110, 974, 820, 22], "#d9992b", move(["open-left", 260, 800], ["close-left", 0, 450]), { strips: ["#d9992b", "#1c6b78", "#b3342b", "#17130f"], ...grow([0, 1], 92) }),
      words("name", "Name", 0, [152, 834, 78], 58, 700, "#fff8ea", move(["rise", 420, 500], ["fade", 80, 250])),
      words("role", "Role", 1, [152, 906, 52], 34, 400, "#f0c46a", move(["rise", 560, 500], ["fade", 0, 250])),
    ],
  },
  {
    key: "middle-line", group: "people", name: "Middle line", fields: PERSON, sample: WHO, look: [2, 50, 100],
    layers: [
      box("shade", "Shade", [0, 740, 1920, 340], "#04081200", move(["fade", 0, 500], ["fade", 250, 450]), { fill2: "#040812db", angle: 180 }),
      box("line", "Line", [610, 924, 700, 5], "#7fb2ff", move(["open-middle", 100, 600], ["close-middle", 200, 400]), grow([0, 1], 60, true)),
      words("name", "Name", 0, [210, 834, 86], 62, 700, "#ffffff", move(["rise", 400, 520], ["fade", 80, 250]), { align: "center" }),
      words("role", "Role", 1, [210, 938, 56], 36, 400, "#cfe0ff", move(["drop", 480, 500], ["fade", 0, 250]), { align: "center" }),
    ],
  },
  {
    key: "tag-on-top", group: "people", name: "Tag on top", fields: PERSON, sample: WHO, look: LOW,
    layers: [
      box("bar", "Name bar", [110, 876, 760, 118], "#17456b", move(["open-left", 0, 560], ["close-left", 200, 420]), { round: 10, ...grow([0], 88) }),
      box("tag", "Tag", [138, 830, 420, 58], "#f3efe4", move(["grow", 360, 420], ["fade", 0, 250]), { round: 29, ...grow([1], 60) }),
      words("name", "Name", 0, [152, 884, 106], 60, 700, "#ffffff", move(["slide-left", 280, 520], ["fade", 80, 250])),
      words("role", "Role", 1, [168, 830, 58], 32, 600, "#12344f", move(["fade", 560, 350], ["fade", 0, 200])),
    ],
  },
  {
    key: "words-only", group: "people", name: "Words only", fields: PERSON, sample: WHO, look: LOW,
    layers: [
      box("line", "Line", [110, 838, 8, 150], "#ff9d5c", move(["open-up", 0, 450], ["close-down", 250, 350])),
      words("name", "Name", 0, [148, 834, 92], 70, 700, "#ffffff", move(["slide-left", 220, 560], ["slide-left", 80, 380]), { shadow: true }),
      words("role", "Role", 1, [148, 924, 60], 40, 400, "#ffd3b0", move(["slide-left", 360, 560], ["slide-left", 0, 380]), { shadow: true }),
    ],
  },
  {
    key: "topic-band", group: "sermon", name: "Topic band", fields: ["Topic", "Text"], sample: ["Grace for every morning", "Lamentations 3:22-23"], look: [1, 0, 100],
    layers: [
      box("band", "Band", [0, 860, 1920, 150], "#3c1f55", move(["open-left", 0, 700], ["close-left", 250, 500])),
      box("side", "Text box", [1390, 860, 530, 150], "#5f3585", move(["slide-right", 300, 560], ["slide-right", 100, 400])),
      words("name", "Topic", 0, [110, 860, 150], 64, 700, "#ffffff", move(["rise", 480, 520], ["fade", 80, 250]), { w: 1240 }),
      words("role", "Text", 1, [1430, 860, 150], 42, 600, "#f0dcff", move(["fade", 700, 400], ["fade", 0, 200]), { w: 450, align: "center" }),
    ],
  },
  {
    key: "corner-note", group: "corner", name: "Corner note", fields: ["Place", "Note"], sample: ["Cape Coast", "Harvest service"], look: [2, 96, 0],
    layers: [
      box("box", "Box", [1300, 80, 510, 132], "#091020db", move(["slide-right", 0, 560], ["slide-right", 150, 420]), { round: 14 }),
      box("dot", "Dot", [1334, 114, 20, 20], "#ff5a4d", move(["grow", 420, 300], ["fade", 0, 200]), { round: 10 }),
      words("name", "Place", 0, [1374, 92, 64], 40, 700, "#ffffff", move(["fade", 400, 380], ["fade", 0, 220]), { w: 410 }),
      words("role", "Note", 1, [1334, 150, 48], 30, 400, "#c5d3ee", move(["fade", 520, 380], ["fade", 0, 220]), { w: 450 }),
    ],
  },
  {
    key: "scoreboard", group: "score", name: "Scoreboard", fields: ["Team 1", "Score 1", "Team 2", "Score 2"], numbers: [1, 3], sample: ["Youth", "2", "Choir", "1"], look: [2, 50, 0], also: { stay: null },
    layers: [
      box("left", "Left bar", [540, 64, 340, 76], "#14233f", move(["slide-left", 0, 520], ["slide-left", 0, 350])),
      box("right", "Right bar", [1040, 64, 340, 76], "#14233f", move(["slide-right", 0, 520], ["slide-right", 0, 350])),
      box("middle", "Score box", [880, 56, 160, 92], "#e2a62b", move(["open-middle", 260, 420], ["close-middle", 120, 320])),
      words("team1", "Team 1", 0, [560, 64, 76], 38, 600, "#ffffff", move(["fade", 420, 350], ["fade", 0, 180]), { w: 300, align: "center" }),
      words("score1", "Score 1", 1, [880, 56, 92], 58, 700, "#1a1405", move(["drop", 520, 400], ["fade", 0, 180]), { w: 80, align: "center" }),
      words("score2", "Score 2", 3, [960, 56, 92], 58, 700, "#1a1405", move(["drop", 520, 400], ["fade", 0, 180]), { w: 80, align: "center" }),
      words("team2", "Team 2", 2, [1060, 64, 76], 38, 600, "#ffffff", move(["fade", 420, 350], ["fade", 0, 180]), { w: 300, align: "center" }),
    ],
  },
  {
    key: "starting-soon", group: "count", name: "Starting soon", fields: [], sample: [], look: [1.5, 50, 48], also: { stay: null, ends: true, screens: ["main"] },
    layers: [
      box("card", "Card", [560, 340, 800, 370], "#091020e0", move(["grow", 0, 500], ["fade", 100, 400]), { round: 28 }),
      { ...words("says", "Words", 0, [560, 385, 80], 44, 600, "#c5d3ee", move(["rise", 320, 480], ["fade", 0, 220]), { w: 800, align: "center" }), field: null, text: "The service begins in" },
      { ...words("count", "Countdown", 0, [560, 460, 200], 170, 700, "#ffffff", move(["fade", 480, 450], ["fade", 0, 220]), { w: 800, align: "center" }), field: null, live: { kind: "countdown", to: "minutes", minutes: 5, at: "09:00" } },
    ],
  },
];

/** Every ready design: the first ten, and the rest of the gallery. */
export const DESIGNS: Design[] = [...FIRST, ...MORE];

export const titleFrom = (d: Design, name = "Speaker name"): Title => ({ id: null, name, fields: d.fields.slice(), numbers: d.numbers?.slice() ?? [], pictures: d.pictures?.slice() ?? [], ends: false, layers: structuredClone(d.layers), rows: [], stay: 8, swap: true, aside: true, screens: [], ...d.also });
