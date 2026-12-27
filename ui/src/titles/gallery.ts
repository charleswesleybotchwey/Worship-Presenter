import type { Title, TitleLayer } from "../api";
import type { Design } from "./designs";

// The rest of the gallery: our own designs, drawn from the same parts the editor offers.
// No strong greens: over NDI they would turn partly see-through.

const SERIF = "Noto Serif";
const NARROW = "Fira Sans Condensed";

const GO: Record<string, string> = { "open-left": "close-left", "open-right": "close-right", "open-middle": "close-middle", "open-up": "close-down", "open-down": "close-up", "open-slant": "close-slant", rise: "sink", drop: "lift", "slide-up": "slide-down", "slide-down": "slide-up", grow: "shrink", pop: "pop", widen: "narrow", raise: "flatten" };
type More = Partial<TitleLayer> & { goes?: string; len?: number; by?: number };
/** `at`: when it comes in (ms); boxes leave after the words. */
const move = (how: string, at: number, word: boolean, o: More) => ({
  in: { how, start: at, len: o.len ?? 540, ...(o.by ? { by: o.by } : {}) },
  out: { how: o.goes ?? (word ? "fade" : GO[how] ?? how), start: word ? 0 : Math.max(60, 260 - Math.round(at / 3)), len: word ? 220 : 380, ...(o.by ? { by: o.by } : {}) },
});
const clean = ({ goes: _g, len: _l, by: _b, ...o }: More): Partial<TitleLayer> => o;
let id = 0;
const box = (name: string, [x, y, w, h]: number[], fill: string, how: string, at: number, o: More = {}): TitleLayer => ({ id: `g${++id}`, name, kind: "box", x, y, w, h, fill, round: 0, opacity: 1, ...move(how, at, false, o), ...clean(o) });
const pic = (name: string, field: number | null, [x, y, w, h]: number[], how: string, at: number, o: More = {}): TitleLayer => ({ id: `g${++id}`, name, kind: "image", field, src: "", fit: "cover", x, y, w, h, opacity: 1, ...move(how, at, false, o), ...clean(o) });
/** `says`: which field, or words that stay. */
const txt = (name: string, says: number | string, [x, y, w, h]: number[], size: number, weight: number, color: string, how: string, at: number, o: More = {}): TitleLayer => ({
  id: `g${++id}`, name, kind: "text", field: typeof says === "number" ? says : null, text: typeof says === "string" ? says : "", x, y, w, h, size, weight, color, font: "Noto Sans", align: "left", opacity: 1, ...move(how, at, true, o), ...clean(o),
});
const on = (fields: number[], pad: number, middle = false) => ({ grow: { fields, pad, middle } });
const mid = { align: "center" };
const SHADE = { shade: { x: 0, y: 8, blur: 30, color: "#00000066" } };
const DARK = { shade: { x: 0, y: 3, blur: 16, color: "#000000c0" } };
const FIVE = { live: { kind: "countdown" as const, to: "minutes" as const, minutes: 5, at: "09:00" } };

const PERSON = ["Name", "Role"];
const WHO = ["Ama Boateng", "Worship leader"];
const LOW: Design["look"] = [2.1, 6, 100];
const WIDE: Design["look"] = [1, 0, 0];
const STAYS: Partial<Title> = { stay: null };
const MAIN: Partial<Title> = { stay: null, screens: ["main"] };
const PHOTO = "sample:person";

export const MORE: Design[] = [
  // ---------- names ----------
  {
    key: "slanted-pair", group: "people", name: "Slanted pair", fields: PERSON, sample: WHO, look: LOW,
    layers: [
      box("Role bar", [142, 926, 520, 60], "#f2b705", "slide-left", 220, { shape: "slant", cut: 24, by: 700, ...on([1], 110) }),
      box("Name bar", [104, 816, 760, 112], "#1b2b52", "slide-left", 0, { shape: "slant", cut: 44, by: 900, ...on([0], 150) }),
      txt("Name", 0, [178, 816, 1400, 112], 64, 800, "#ffffff", "slide-left", 300, { font: NARROW }),
      txt("Role", 1, [196, 926, 1400, 60], 36, 700, "#1a1405", "slide-left", 440, { font: NARROW }),
    ],
  },
  {
    key: "round-photo", group: "people", name: "Round photo", fields: ["Name", "Role", "Photo"], pictures: [2], sample: [...WHO, PHOTO], look: LOW,
    layers: [
      box("Bar", [200, 846, 760, 132], "#ffffff", "open-left", 220, { corners: [0, 66, 66, 0], ...SHADE, ...on([0, 1], 210) }),
      pic("Photo", 2, [108, 808, 208, 208], "pop", 0, { shape: "oval", edge: { width: 9, color: "#c8402f" } }),
      txt("Name", 0, [344, 858, 1300, 70], 54, 700, "#1c2333", "rise", 480),
      txt("Role", 1, [344, 922, 1300, 46], 32, 600, "#c8402f", "rise", 600),
    ],
  },
  {
    key: "photo-card", group: "people", name: "Photo card", fields: ["Name", "Role", "Photo"], pictures: [2], sample: [...WHO, PHOTO], look: LOW,
    layers: [
      box("Card", [110, 806, 820, 196], "#12182b", "rise", 0, { round: 16, ...SHADE, ...on([0, 1], 290) }),
      pic("Photo", 2, [126, 822, 164, 164], "fade", 320, { round: 10 }),
      box("Mark", [322, 940, 76, 6], "#f2a541", "open-left", 620, { round: 3 }),
      txt("Name", 0, [322, 826, 1300, 72], 56, 700, "#ffffff", "blur", 420),
      txt("Role", 1, [322, 888, 1300, 46], 32, 400, "#c9d2ea", "blur", 540),
    ],
  },
  {
    key: "kente-edge", group: "people", name: "Kente edge", fields: PERSON, sample: WHO, look: LOW,
    layers: [
      box("Bar", [186, 826, 720, 160], "#15110c", "open-left", 180, on([0, 1], 110)),
      box("Woven edge", [106, 806, 80, 200], "#d9992b", "open-up", 0, { strips: ["#e0a126", "#8f1f1b", "#15110c", "#d9992b"], strip_way: "weave", strip: 40 }),
      txt("Name", 0, [226, 838, 1400, 84], 60, 700, "#fff6e2", "rise", 460),
      txt("Role", 1, [226, 914, 1400, 54], 34, 600, "#e8b54a", "rise", 580),
    ],
  },
  {
    key: "kente-band", group: "people", name: "Kente band", fields: PERSON, sample: WHO, look: [1.6, 0, 100],
    layers: [
      box("Shade", [0, 760, 1920, 270], "#0a080500", "fade", 0, { fill2: "#0a0805e8", angle: 180 }),
      box("Woven band", [0, 1024, 1920, 56], "#d9992b", "open-left", 120, { strips: ["#e0a126", "#8f1f1b", "#0f3d66", "#15110c"], strip_way: "weave", strip: 28, len: 800 }),
      txt("Name", 0, [110, 868, 1500, 88], 68, 700, "#ffffff", "slide-up", 420, { font: SERIF }),
      txt("Role", 1, [110, 952, 1500, 54], 36, 400, "#f3cf7e", "slide-up", 540, { font: SERIF, italic: true }),
    ],
  },
  {
    key: "bright-edge", group: "people", name: "Bright edge", fields: PERSON, sample: WHO, look: LOW,
    layers: [
      box("Panel", [110, 832, 700, 156], "#0b1020e6", "open-middle", 0, { round: 22, edge: { width: 4, color: "#57b8ff" }, shade: { x: 0, y: 0, blur: 34, color: "#2f9bffb0" }, ...on([0, 1], 120) }),
      txt("Name", 0, [170, 846, 1400, 80], 58, 700, "#ffffff", "fade", 420),
      txt("Role", 1, [170, 918, 1400, 50], 34, 600, "#8fd0ff", "fade", 540),
    ],
  },
  {
    key: "serif-line", group: "people", name: "Fine line", fields: PERSON, sample: WHO, look: LOW,
    layers: [
      box("Line", [114, 930, 700, 3], "#e7c98a", "widen", 120, on([0], 0)),
      txt("Name", 0, [112, 830, 1500, 96], 76, 400, "#ffffff", "slide-up", 0, { font: SERIF, ...DARK }),
      txt("Role", 1, [114, 940, 1500, 56], 34, 600, "#f3e3c0", "slide-down", 260, { capitals: true, spacing: 7, ...DARK }),
    ],
  },
  {
    key: "arrow-role", group: "people", name: "Arrow", fields: PERSON, sample: WHO, look: LOW,
    layers: [
      box("Role arrow", [110, 920, 560, 72], "#d8432f", "open-left", 0, { shape: "arrow", cut: 34, ...on([1], 110) }),
      txt("Name", 0, [112, 826, 1500, 92], 74, 800, "#ffffff", "rise", 300, { font: NARROW, capitals: true, ...DARK }),
      txt("Role", 1, [142, 920, 1400, 72], 40, 700, "#ffffff", "slide-left", 380, { font: NARROW }),
    ],
  },
  {
    key: "two-tone", group: "people", name: "Two tones", fields: PERSON, sample: WHO, look: LOW,
    layers: [
      box("Under", [110, 868, 760, 122], "#0f4c5c", "open-down", 200, { shape: "slope", cut: 40, ...on([0, 1], 150) }),
      box("Over", [110, 808, 700, 62], "#e36414", "open-left", 0, { shape: "slope", cut: 24, ...on([1], 100) }),
      txt("Name", 0, [146, 870, 1400, 118], 66, 700, "#ffffff", "rise", 420),
      txt("Role", 1, [146, 808, 1400, 62], 34, 700, "#1e0d02", "fade", 340),
    ],
  },
  {
    key: "ribbon-name", group: "people", name: "Ribbon", fields: PERSON, sample: WHO, look: [1.7, 50, 100],
    layers: [
      box("Ribbon", [560, 836, 800, 104], "#7a1f3d", "open-middle", 0, { shape: "ribbon", cut: 40, ...SHADE, ...on([0], 200, true) }),
      box("Role plate", [700, 932, 520, 58], "#f6e7c8", "open-down", 320, { round: 6, ...on([1], 80, true) }),
      txt("Name", 0, [260, 836, 1400, 104], 58, 700, "#ffffff", "grow", 340, { font: SERIF, ...mid }),
      txt("Role", 1, [260, 932, 1400, 58], 32, 600, "#5b142c", "fade", 560, mid),
    ],
  },
  {
    key: "cut-corners", group: "people", name: "Cut corners", fields: PERSON, sample: WHO, look: LOW,
    layers: [
      box("Panel", [110, 824, 740, 168], "#101820f0", "open-left", 0, { shape: "cut", cut: 28, edge: { width: 4, color: "#e0b04a" }, ...on([0, 1], 130) }),
      txt("Name", 0, [174, 838, 1400, 86], 60, 700, "#ffffff", "letters", 380, { len: 700, font: SERIF }),
      txt("Role", 1, [174, 914, 1400, 54], 32, 600, "#e8c06a", "fade", 760, { spacing: 3 }),
    ],
  },
  {
    key: "typed-name", group: "people", name: "Typed", fields: PERSON, sample: WHO, look: LOW,
    layers: [
      box("Name back", [110, 832, 700, 94], "#ffffff", "open-left", 0, on([0], 56)),
      box("Role back", [110, 926, 520, 60], "#111827", "open-left", 160, on([1], 56)),
      txt("Name", 0, [138, 832, 1400, 94], 58, 700, "#111827", "type", 380, { len: 700, goes: "type" }),
      txt("Role", 1, [138, 926, 1400, 60], 34, 400, "#ffffff", "type", 700, { len: 700, goes: "type" }),
    ],
  },
  {
    key: "pill", group: "people", name: "Pill", fields: PERSON, sample: WHO, look: LOW,
    layers: [
      box("Pill", [110, 868, 760, 100], "#4b2aad", "widen", 0, { round: 50, fill2: "#8a3fd1", angle: 90, ...SHADE, ...on([0], 110) }),
      box("Role pill", [146, 812, 460, 54], "#ffffff", "pop", 380, { round: 27, ...on([1], 62) }),
      txt("Name", 0, [164, 868, 1400, 100], 54, 700, "#ffffff", "fade", 320),
      txt("Role", 1, [176, 812, 1400, 54], 30, 700, "#4b2aad", "fade", 520),
    ],
  },
  {
    key: "right-side", group: "people", name: "On the right", fields: PERSON, sample: WHO, look: [2.1, 96, 100],
    layers: [
      box("Edge", [1794, 828, 16, 164], "#ffcf56", "open-up", 0),
      box("Panel", [1090, 828, 690, 164], "#233047e6", "slide-right", 160, { shape: "slope-start", cut: 60 }),
      txt("Name", 0, [1150, 842, 596, 82], 58, 700, "#ffffff", "slide-right", 380, { align: "right" }),
      txt("Role", 1, [1150, 916, 596, 54], 34, 400, "#ffdf90", "slide-right", 500, { align: "right" }),
    ],
  },
  {
    key: "speaking-now", group: "people", name: "Speaking now", fields: PERSON, sample: WHO, look: LOW,
    layers: [
      box("Label back", [110, 792, 292, 46], "#e2352b", "open-left", 0),
      box("Panel", [110, 838, 760, 156], "#f7f7f5", "open-down", 220, on([0, 1], 84)),
      txt("Label", "Speaking now", [110, 792, 292, 46], 28, 700, "#ffffff", "fade", 260, { font: NARROW, capitals: true, spacing: 3, ...mid }),
      txt("Name", 0, [150, 850, 1400, 82], 60, 700, "#17191f", "rise", 460),
      txt("Role", 1, [150, 924, 1400, 54], 34, 400, "#565b67", "rise", 570),
    ],
  },
  {
    key: "two-people", group: "people", name: "Two people", fields: ["Name 1", "Role 1", "Name 2", "Role 2"], sample: ["Kwame Asare", "Host", "Efua Mensah", "Guest"], look: WIDE,
    layers: [
      box("Left bar", [110, 850, 640, 134], "#143642", "slide-left", 0, { round: 12, ...on([0, 1], 90) }),
      box("Right bar", [1170, 850, 640, 134], "#143642", "slide-right", 0, { round: 12 }),
      box("Left mark", [110, 850, 12, 134], "#ec9a29", "open-up", 300, { corners: [12, 0, 0, 12] }),
      box("Right mark", [1798, 850, 12, 134], "#ec9a29", "open-up", 300, { corners: [0, 12, 12, 0] }),
      txt("Name 1", 0, [152, 858, 620, 74], 48, 700, "#ffffff", "rise", 380),
      txt("Role 1", 1, [152, 920, 620, 48], 30, 400, "#f3c98a", "rise", 480),
      txt("Name 2", 2, [1200, 858, 568, 74], 48, 700, "#ffffff", "rise", 440, { align: "right" }),
      txt("Role 2", 3, [1200, 920, 568, 48], 30, 400, "#f3c98a", "rise", 540, { align: "right" }),
    ],
  },
  {
    key: "side-shine", group: "people", name: "Shine", fields: PERSON, sample: WHO, look: [1.7, 0, 100],
    layers: [
      box("Band", [0, 838, 1500, 150], "#0d2b6b", "open-left", 0, { fill2: "#0d2b6b00", angle: 90, round_way: { how: "shine", every: 5000 } }),
      box("Edge", [0, 838, 1100, 6], "#6fb1ff", "open-left", 200, { fill2: "#6fb1ff00", angle: 90 }),
      txt("Name", 0, [112, 850, 1300, 80], 62, 700, "#ffffff", "blur", 340, { goes: "blur" }),
      txt("Role", 1, [112, 924, 1300, 50], 34, 600, "#a9cfff", "blur", 460, { goes: "blur" }),
    ],
  },
  {
    key: "clergy", group: "people", name: "Clergy", fields: PERSON, sample: ["Rev. Samuel Ofori", "Head Pastor"], look: LOW,
    layers: [
      box("Panel", [110, 824, 780, 168], "#2a1a3e", "open-left", 120, { corners: [84, 12, 12, 84], ...SHADE, ...on([0, 1], 270) }),
      box("Disc", [122, 836, 144, 144], "#e7c77a", "pop", 0, { shape: "oval" }),
      box("Cross", [164, 856, 60, 104], "#2a1a3e", "fade", 380, { shape: "cross", cut: 16 }),
      txt("Name", 0, [296, 838, 1300, 84], 58, 700, "#ffffff", "slide-left", 420, { font: SERIF }),
      txt("Role", 1, [296, 914, 1300, 52], 34, 400, "#ecd598", "slide-left", 540),
    ],
  },

  // ---------- scripture ----------
  {
    key: "verse-card", group: "scripture", name: "Verse card", fields: ["Verse", "Reference"], sample: ["The Lord is my shepherd; I shall not want. He maketh me to lie down in green pastures.", "Psalm 23:1-2"], look: [1.25, 50, 100], also: STAYS,
    layers: [
      box("Card", [210, 760, 1500, 232], "#ffffff", "rise", 0, { round: 22, ...SHADE }),
      box("Tag", [270, 726, 420, 64], "#1f3f8f", "pop", 420, { round: 32, ...on([1], 76) }),
      txt("Verse", 0, [270, 796, 1380, 182], 46, 400, "#1b2338", "fade", 380, { font: SERIF, lines: true, line_height: 1.35 }),
      txt("Reference", 1, [308, 726, 900, 64], 34, 700, "#ffffff", "fade", 560),
    ],
  },
  {
    key: "verse-band", group: "scripture", name: "Verse band", fields: ["Verse", "Reference"], sample: ["Thy word is a lamp unto my feet, and a light unto my path.", "Psalm 119:105"], look: WIDE, also: STAYS,
    layers: [
      box("Band", [0, 800, 1920, 220], "#170f26f2", "open-left", 0, { len: 700 }),
      box("Top line", [0, 796, 1920, 5], "#d9b35b", "open-left", 200, { len: 700 }),
      txt("Verse", 0, [110, 814, 1380, 192], 50, 400, "#ffffff", "words", 420, { font: SERIF, italic: true, lines: true, line_height: 1.35, len: 900 }),
      txt("Reference", 1, [1520, 814, 290, 192], 40, 700, "#ecc97a", "fade", 900, { align: "right" }),
    ],
  },
  {
    key: "verse-first", group: "scripture", name: "Reference first", fields: ["Book", "Chapter and verse", "Verse"], sample: ["John", "3:16", "For God so loved the world, that he gave his only begotten Son."], look: WIDE, also: STAYS,
    layers: [
      box("Text back", [430, 808, 1380, 190], "#f5f1e8", "open-left", 260, { corners: [0, 14, 14, 0] }),
      box("Book back", [110, 808, 320, 190], "#8c2f1d", "rise", 0, { corners: [14, 0, 0, 14] }),
      txt("Book", 0, [126, 826, 288, 66], 44, 600, "#ffd9b8", "fade", 320, mid),
      txt("Chapter and verse", 1, [126, 882, 288, 104], 84, 800, "#ffffff", "rise", 420, { font: NARROW, ...mid }),
      txt("Verse", 2, [480, 820, 1290, 166], 46, 400, "#2b1a12", "fade", 560, { font: SERIF, lines: true, line_height: 1.35 }),
    ],
  },
  {
    key: "verse-full", group: "scripture", name: "Verse, whole screen", fields: ["Verse", "Reference"], sample: ["Be still, and know that I am God.", "Psalm 46:10"], look: WIDE, also: MAIN,
    layers: [
      box("Background", [0, 0, 1920, 1080], "#13294b", "fade", 0, { fill2: "#3a1f5c", angle: 145, goes: "fade" }),
      box("Upper line", [810, 250, 300, 3], "#e8c98a", "widen", 260),
      box("Lower line", [810, 830, 300, 3], "#e8c98a", "widen", 260),
      txt("Verse", 0, [220, 290, 1480, 440], 100, 400, "#ffffff", "words", 420, { font: SERIF, lines: true, line_height: 1.3, len: 1100, ...mid }),
      txt("Reference", 1, [220, 740, 1480, 70], 42, 600, "#f0d59d", "fade", 1100, { spacing: 5, ...mid }),
    ],
  },

  // ---------- sermon ----------
  {
    key: "sermon-title", group: "sermon", name: "Sermon title", fields: ["Series", "Title", "Preacher"], sample: ["Walking in faith", "When the waters rise", "Rev. Samuel Ofori"], look: LOW, also: { stay: 12 },
    layers: [
      box("Panel", [110, 762, 900, 232], "#0e1a2b", "open-left", 0, { ...on([0, 1, 2], 120) }),
      box("Edge", [110, 762, 14, 232], "#ff7a3d", "open-up", 0),
      txt("Series", 0, [168, 782, 1400, 48], 30, 700, "#ff9a68", "fade", 380, { capitals: true, spacing: 5 }),
      txt("Title", 1, [168, 824, 1500, 96], 72, 700, "#ffffff", "rise", 460, { font: SERIF }),
      txt("Preacher", 2, [168, 920, 1400, 54], 34, 400, "#c4d1e6", "rise", 580),
    ],
  },
  {
    key: "point", group: "sermon", name: "Point", fields: ["Number", "Point"], sample: ["1", "Prayer changes the one who prays"], look: LOW, also: { stay: null, swap: false },
    layers: [
      box("Bar", [190, 846, 900, 132], "#ffffff", "open-left", 220, { corners: [0, 18, 18, 0], ...SHADE, ...on([1], 190) }),
      box("Disc", [106, 822, 180, 180], "#1d5b79", "pop", 0, { shape: "oval" }),
      txt("Number", 0, [106, 822, 180, 180], 110, 800, "#ffffff", "pop", 260, { font: NARROW, ...mid }),
      txt("Point", 1, [324, 846, 1440, 132], 54, 700, "#12303f", "slide-left", 480),
    ],
  },
  {
    key: "key-thought", group: "sermon", name: "Key thought", fields: ["Thought", "Who said it"], sample: ["Grace is not where you begin; it is how you go on.", "Rev. Samuel Ofori"], look: [1.25, 50, 100], also: STAYS,
    layers: [
      box("Panel", [210, 736, 1500, 260], "#221c35f2", "open-middle", 0, { round: 20 }),
      txt("Mark", "\u201c", [250, 748, 160, 200], 220, 700, "#f0a53a", "pop", 300, { font: SERIF, valign: "top", line_height: 1 }),
      txt("Thought", 0, [410, 756, 1240, 156], 54, 400, "#ffffff", "words", 420, { font: SERIF, lines: true, line_height: 1.3, len: 900 }),
      txt("Who said it", 1, [410, 916, 1240, 54], 32, 600, "#f3c37c", "fade", 900),
    ],
  },
  {
    key: "sermon-full", group: "sermon", name: "Sermon, whole screen", fields: ["Series", "Title", "Preacher"], sample: ["Walking in faith", "When the waters rise", "Rev. Samuel Ofori"], look: WIDE, also: MAIN,
    layers: [
      box("Background", [0, 0, 1920, 1080], "#0f2027", "fade", 0, { fill2: "#2c5364", angle: 160, goes: "fade" }),
      box("Wave behind", [0, 700, 1920, 380], "#ffffff14", "slide-up", 100, { shape: "wave", cut: 120 }),
      box("Wave", [0, 780, 1920, 300], "#f2a54130", "slide-up", 220, { shape: "wave", cut: 90 }),
      txt("Series", 0, [160, 300, 1600, 60], 40, 700, "#f2b765", "fade", 380, { capitals: true, spacing: 12, ...mid }),
      txt("Title", 1, [160, 380, 1600, 300], 150, 800, "#ffffff", "blur", 480, { font: NARROW, lines: true, line_height: 1.05, ...mid }),
      txt("Preacher", 2, [160, 700, 1600, 70], 46, 400, "#d4e4ea", "rise", 760, mid),
    ],
  },

  // ---------- songs and choir ----------
  {
    key: "song-title", group: "song", name: "Song title", fields: ["Song", "Writer"], sample: ["Great is Thy faithfulness", "T. O. Chisholm"], look: LOW,
    layers: [
      box("Disc", [110, 850, 128, 128], "#ef476f", "turn", 0, { shape: "oval", round_way: { how: "spin", every: 14000 }, strips: [] }),
      box("Hole", [156, 896, 36, 36], "#14213d", "fade", 300, { shape: "oval" }),
      box("Bar", [262, 850, 720, 128], "#14213d", "open-left", 200, { round: 12, ...on([0, 1], 80) }),
      txt("Song", 0, [300, 858, 1400, 72], 50, 700, "#ffffff", "rise", 440),
      txt("Writer", 1, [300, 918, 1400, 48], 30, 400, "#ff9db3", "rise", 550),
    ],
  },
  {
    key: "choir", group: "song", name: "Choir ministration", fields: ["Group", "Song"], sample: ["Church Choir", "Hallelujah Chorus"], look: [1.7, 50, 100],
    layers: [
      box("Top line", [610, 838, 700, 3], "#f2d08a", "open-middle", 0, on([0, 1], 160, true)),
      box("Bottom line", [610, 994, 700, 3], "#f2d08a", "open-middle", 0, on([0, 1], 160, true)),
      box("Shade", [610, 842, 700, 152], "#3b0f1ee0", "open-middle", 160, on([0, 1], 160, true)),
      txt("Group", 0, [210, 852, 1500, 84], 60, 700, "#ffffff", "grow", 400, { font: SERIF, ...mid }),
      txt("Song", 1, [210, 930, 1500, 52], 34, 400, "#f6dfae", "fade", 620, { italic: true, font: SERIF, ...mid }),
    ],
  },
  {
    key: "hymn-number", group: "song", name: "Hymn number", fields: ["Book", "Number", "First line"], sample: ["MHB", "427", "Now thank we all our God"], look: LOW, also: { stay: 15 },
    layers: [
      box("Line back", [398, 868, 760, 100], "#eef1f7", "open-left", 280, { corners: [0, 10, 10, 0], ...on([2], 96) }),
      box("Number back", [110, 820, 288, 176], "#1d3557", "rise", 0, { round: 12 }),
      txt("Book", 0, [110, 832, 288, 50], 34, 700, "#a8c5ea", "fade", 320, { spacing: 6, ...mid }),
      txt("Number", 1, [110, 868, 288, 124], 104, 800, "#ffffff", "rise", 380, { font: NARROW, ...mid }),
      txt("First line", 2, [442, 868, 1360, 100], 46, 600, "#1d3557", "slide-left", 480),
    ],
  },

  // ---------- announcements ----------
  {
    key: "event-date", group: "news", name: "Event with a date", fields: ["Day", "Month", "Event", "Details"], sample: ["24", "Jan", "Youth camp meeting", "Cape Coast, 6:00 pm"], look: LOW, also: { stay: 15 },
    layers: [
      box("Text back", [300, 816, 860, 180], "#ffffff", "open-left", 260, { corners: [0, 16, 16, 0], ...on([2, 3], 100) }),
      box("Date back", [110, 816, 190, 180], "#d62839", "flip", 0, { corners: [16, 0, 0, 16] }),
      txt("Month", 1, [110, 826, 190, 50], 36, 700, "#ffd7db", "fade", 340, { capitals: true, spacing: 3, ...mid }),
      txt("Day", 0, [110, 864, 190, 126], 112, 800, "#ffffff", "rise", 380, { font: NARROW, ...mid }),
      txt("Event", 2, [346, 834, 1440, 84], 58, 700, "#1c1f26", "rise", 480),
      txt("Details", 3, [346, 914, 1440, 56], 36, 400, "#5a606e", "rise", 590),
    ],
  },
  {
    key: "side-notice", group: "news", name: "Side notice", fields: ["Heading", "Notice"], sample: ["Midweek service", "Every Wednesday at 6:30 pm in the main chapel. Come with your Bible and a friend."], look: WIDE, also: { stay: 20 },
    layers: [
      box("Panel", [1240, 150, 570, 640], "#12355b", "slide-right", 0, { round: 24, by: 700, ...SHADE }),
      box("Strip", [1240, 150, 570, 14], "#ffb703", "open-left", 420, { corners: [24, 24, 0, 0] }),
      txt("Heading", 0, [1290, 196, 470, 134], 60, 800, "#ffffff", "rise", 420, { font: NARROW, lines: true, line_height: 1.05, valign: "top" }),
      txt("Notice", 1, [1290, 340, 470, 410], 38, 400, "#dbe7f5", "fade", 600, { lines: true, line_height: 1.4, valign: "top" }),
    ],
  },
  {
    key: "running-line", group: "news", name: "Running line", fields: ["Label", "News"], sample: ["Notices", "All-night prayer this Friday at 9 pm   |   Choir practice moves to Saturday   |   Harvest is on the last Sunday"], look: WIDE, also: STAYS,
    layers: [
      box("Band", [0, 976, 1920, 74], "#111827", "slide-up", 0, { by: 160 }),
      txt("News", 1, [330, 976, 1590, 74], 38, 600, "#ffffff", "none", 300, { round_way: { how: "scroll", every: 24000 }, goes: "fade" }),
      box("Label back", [0, 976, 340, 74], "#e11d2e", "open-left", 200, { shape: "slope", cut: 30 }),
      txt("Label", 0, [20, 976, 280, 74], 38, 800, "#ffffff", "fade", 420, { font: NARROW, capitals: true, ...mid }),
    ],
  },
  {
    key: "three-notices", group: "news", name: "Three notices", fields: ["Heading", "First", "Second", "Third"], sample: ["This week", "Tuesday: Bible study, 6 pm", "Friday: all-night prayer, 9 pm", "Sunday: thanksgiving, 8 am"], look: WIDE, also: MAIN,
    layers: [
      box("Background", [0, 0, 1920, 1080], "#f4f1ea", "fade", 0, { goes: "fade" }),
      box("Side", [0, 0, 560, 1080], "#234e70", "open-left", 120, { shape: "slope", cut: 90, len: 700 }),
      txt("Heading", 0, [90, 330, 370, 420], 92, 800, "#ffffff", "rise", 460, { font: NARROW, lines: true, line_height: 1.05 }),
      ...[1, 2, 3].flatMap((f, i) => [
        box(`Dot ${f}`, [670, 322 + i * 170, 36, 36], "#fb8b24", "pop", 520 + i * 160, { shape: "diamond" }),
        txt(["First", "Second", "Third"][i], f, [750, 290 + i * 170, 1060, 100], 54, 600, "#1d2b38", "slide-left", 560 + i * 160),
      ]),
    ],
  },
  {
    key: "visitors", group: "news", name: "Welcome, visitors", fields: ["Words"], sample: ["Please fill a card at the information desk"], look: LOW, also: { stay: 12 },
    layers: [
      box("Panel", [110, 814, 900, 182], "#fdf6ec", "rise", 0, { round: 91, ...SHADE, ...on([0], 250) }),
      box("Heart back", [128, 832, 146, 146], "#e07a5f", "pop", 300, { shape: "oval" }),
      txt("Hello", "Hi", [128, 832, 146, 146], 74, 800, "#ffffff", "grow", 460, { font: NARROW, ...mid }),
      txt("Welcome", "Welcome to church", [312, 834, 1300, 76], 54, 700, "#3d2c2e", "rise", 460),
      txt("Words", 0, [312, 906, 1400, 54], 34, 400, "#8a5a4c", "rise", 570),
    ],
  },

  // ---------- giving ----------
  {
    key: "momo", group: "giving", name: "Give by phone", fields: ["Network", "Number", "Account name"], sample: ["MTN MoMo", "024 555 0100", "Church account"], look: LOW, also: { stay: null, screens: [] },
    layers: [
      box("Panel", [110, 806, 860, 190], "#141414", "open-left", 0, { round: 18, ...on([1, 2], 330) }),
      box("Phone", [150, 826, 92, 150], "#ffcc00", "rise", 260, { round: 16 }),
      box("Phone screen", [160, 842, 72, 108], "#141414", "fade", 480, { round: 6 }),
      txt("Give", "Give", [160, 842, 72, 108], 30, 800, "#ffcc00", "fade", 640, { font: NARROW, ...mid }),
      txt("Network", 0, [282, 820, 1200, 46], 32, 700, "#ffcc00", "fade", 440),
      txt("Number", 1, [282, 856, 1300, 86], 72, 800, "#ffffff", "letters", 520, { font: NARROW, spacing: 2, len: 800 }),
      txt("Account name", 2, [282, 936, 1300, 48], 32, 400, "#d6d6d6", "fade", 760),
    ],
  },
  {
    key: "offering-panel", group: "giving", name: "Offering panel", fields: ["Number", "Account name", "Bank", "Account number"], sample: ["024 555 0100", "Church account", "Bank branch", "0000 0000 0000"], look: WIDE, also: STAYS,
    layers: [
      box("Panel", [1180, 0, 740, 1080], "#1b1238f2", "slide-right", 0, { by: 800, len: 700 }),
      box("Edge", [1172, 0, 8, 1080], "#e9b949", "open-down", 300, { len: 700 }),
      txt("Heading", "Offering", [1250, 130, 600, 120], 100, 700, "#ffffff", "rise", 420, { font: SERIF }),
      txt("Mobile money", "Mobile money", [1250, 330, 600, 50], 34, 700, "#e9b949", "fade", 520),
      txt("Number", 0, [1250, 376, 600, 100], 76, 800, "#ffffff", "rise", 560, { font: NARROW }),
      txt("Account name", 1, [1250, 468, 600, 50], 34, 400, "#cfc6ea", "fade", 640),
      box("Line", [1250, 580, 600, 2], "#ffffff40", "open-left", 660),
      txt("Bank", 2, [1250, 630, 600, 50], 34, 700, "#e9b949", "fade", 720),
      txt("Account number", 3, [1250, 676, 600, 90], 60, 800, "#ffffff", "rise", 760, { font: NARROW }),
      txt("Thanks", "God loves a cheerful giver", [1250, 890, 600, 60], 34, 400, "#e6def7", "fade", 900, { font: SERIF, italic: true }),
    ],
  },
  {
    key: "thank-you-giving", group: "giving", name: "Thank you for giving", fields: [], sample: [], look: [1.7, 50, 100], also: { stay: 10 },
    layers: [
      box("Band", [460, 840, 1000, 140], "#6b2d5c", "open-middle", 0, { shape: "hexagon", cut: 60, edge: { width: 5, color: "#f0c987" } }),
      txt("Words", "Thank you for giving", [540, 840, 840, 140], 62, 700, "#ffffff", "words", 380, { font: SERIF, len: 800, ...mid }),
    ],
  },

  // ---------- countdowns ----------
  {
    key: "ring-countdown", group: "count", name: "Ring", fields: [], sample: [], look: [1.35, 50, 50], also: { ...MAIN, ends: true },
    layers: [
      box("Ring", [640, 220, 640, 640], "#0b132bd9", "grow", 0, { shape: "oval", edge: { width: 14, color: "#5bc0ff" }, shade: { x: 0, y: 0, blur: 70, color: "#3aa0ff90" }, round_way: { how: "pulse", every: 2000 } }),
      txt("Words", "We begin in", [700, 360, 520, 70], 46, 600, "#b8dcff", "fade", 420, mid),
      txt("Countdown", "", [700, 420, 520, 220], 180, 800, "#ffffff", "blur", 480, { font: NARROW, ...FIVE, ...mid }),
      txt("Below", "Find your seat", [700, 660, 520, 60], 38, 400, "#b8dcff", "fade", 640, mid),
    ],
  },
  {
    key: "countdown-full", group: "count", name: "Countdown, whole screen", fields: ["Church"], sample: ["Your church"], look: WIDE, also: { ...MAIN, ends: true },
    layers: [
      box("Background", [0, 0, 1920, 1080], "#1f1147", "fade", 0, { fill2: "#c0395a", angle: 155, goes: "fade" }),
      box("Woven top", [0, 0, 1920, 40], "#e0a126", "open-left", 200, { strips: ["#e0a126", "#8f1f1b", "#0f3d66", "#15110c"], strip_way: "weave", strip: 20, len: 900 }),
      box("Woven foot", [0, 1040, 1920, 40], "#e0a126", "open-right", 200, { strips: ["#e0a126", "#8f1f1b", "#0f3d66", "#15110c"], strip_way: "weave", strip: 20, len: 900 }),
      txt("Church", 0, [160, 170, 1600, 90], 58, 600, "#ffe1b0", "rise", 420, { font: SERIF, ...mid }),
      txt("Countdown", "", [160, 280, 1600, 460], 420, 800, "#ffffff", "big", 480, { font: NARROW, ...FIVE, ...mid }),
      txt("Words", "until we worship together", [160, 780, 1600, 80], 52, 400, "#ffdfe4", "fade", 800, mid),
    ],
  },
  {
    key: "corner-countdown", group: "count", name: "Corner countdown", fields: [], sample: [], look: [2, 96, 0], also: { stay: null, ends: true, screens: [] },
    layers: [
      box("Panel", [1470, 70, 340, 150], "#0d1524e6", "slide-down", 0, { round: 20 }),
      txt("Words", "Starts in", [1470, 84, 340, 44], 28, 600, "#9fb6dc", "fade", 340, mid),
      txt("Countdown", "", [1470, 116, 340, 96], 80, 800, "#ffffff", "fade", 420, { font: NARROW, ...FIVE, ...mid }),
    ],
  },
  {
    key: "bar-countdown", group: "count", name: "Bar countdown", fields: ["Words"], sample: ["Sunday service"], look: WIDE, also: { stay: null, ends: true, screens: [] },
    layers: [
      box("Band", [0, 940, 1920, 100], "#0c3b2e00", "fade", 0, { fill: "#16213e" }),
      box("Count back", [1500, 920, 420, 140], "#e94560", "slide-right", 200, { shape: "slope-start", cut: 50 }),
      txt("Words", 0, [110, 940, 1340, 100], 50, 700, "#ffffff", "slide-left", 320),
      txt("Countdown", "", [1550, 920, 330, 140], 96, 800, "#ffffff", "rise", 420, { font: NARROW, ...FIVE, ...mid }),
    ],
  },
  {
    key: "clock", group: "count", name: "The time now", fields: [], sample: [], look: [2, 96, 0], also: { stay: null, screens: [] },
    layers: [
      box("Panel", [1580, 70, 230, 84], "#00000099", "fade", 0, { round: 42, edge: { width: 3, color: "#ffffff59" } }),
      txt("Clock", "", [1580, 70, 230, 84], 50, 600, "#ffffff", "fade", 200, { live: { kind: "clock", seconds: false }, ...mid }),
    ],
  },

  // ---------- scores ----------
  {
    key: "quiz", group: "score", name: "Quiz", fields: ["Team 1", "Score 1", "Team 2", "Score 2"], numbers: [1, 3], sample: ["Youth", "20", "Women", "15"], look: WIDE, also: STAYS,
    layers: [
      box("Left bar", [250, 880, 600, 110], "#1d4ed8", "slide-left", 0, { shape: "slant", cut: 40 }),
      box("Right bar", [1070, 880, 600, 110], "#b91c1c", "slide-right", 0, { shape: "slant", cut: 40 }),
      box("Middle", [790, 862, 340, 146], "#0b0f1a", "open-middle", 260, { shape: "slant", cut: 50 }),
      txt("Team 1", 0, [310, 880, 450, 110], 50, 800, "#ffffff", "fade", 420, { font: NARROW, capitals: true }),
      txt("Team 2", 2, [1170, 880, 440, 110], 50, 800, "#ffffff", "fade", 420, { font: NARROW, capitals: true, align: "right" }),
      txt("Score 1", 1, [830, 862, 120, 146], 84, 800, "#ffffff", "drop", 520, { font: NARROW, ...mid }),
      txt("Between", "-", [935, 862, 50, 146], 60, 700, "#94a3b8", "fade", 520, mid),
      txt("Score 2", 3, [970, 862, 120, 146], 84, 800, "#ffffff", "drop", 520, { font: NARROW, ...mid }),
    ],
  },
  {
    key: "three-teams", group: "score", name: "Three teams", fields: ["Team 1", "Score 1", "Team 2", "Score 2", "Team 3", "Score 3"], numbers: [1, 3, 5], sample: ["Youth", "20", "Women", "15", "Men", "10"], look: [1.5, 0, 0], also: STAYS,
    layers: [
      box("Heading back", [90, 80, 470, 62], "#f59e0b", "open-left", 0, { corners: [14, 14, 0, 0] }),
      txt("Heading", "Scores", [116, 80, 420, 62], 36, 800, "#1c1303", "fade", 280, { font: NARROW, capitals: true, spacing: 3 }),
      ...[0, 1, 2].flatMap((i) => [
        box(`Row ${i + 1}`, [90, 142 + i * 84, 470, 80], i % 2 ? "#1e293b" : "#0f172a", "open-down", 180 + i * 120, i === 2 ? { corners: [0, 0, 14, 14] } : {}),
        txt(`Team ${i + 1}`, i * 2, [116, 142 + i * 84, 310, 80], 42, 600, "#ffffff", "slide-left", 360 + i * 120),
        txt(`Score ${i + 1}`, i * 2 + 1, [430, 142 + i * 84, 110, 80], 54, 800, "#fcd34d", "rise", 420 + i * 120, { font: NARROW, align: "right" }),
      ]),
    ],
  },
  {
    key: "points", group: "score", name: "Points", fields: ["Name", "Points"], numbers: [1], sample: ["Kojo Appiah", "12"], look: LOW, also: STAYS,
    layers: [
      box("Bar", [250, 868, 620, 104], "#312e81", "open-left", 220, { corners: [0, 52, 52, 0], ...on([0], 150) }),
      box("Badge", [106, 824, 192, 192], "#facc15", "turn", 0, { shape: "hexagon", cut: 48 }),
      txt("Points", 1, [106, 824, 192, 192], 100, 800, "#1e1b4b", "pop", 320, { font: NARROW, ...mid }),
      txt("Name", 0, [330, 868, 1400, 104], 56, 700, "#ffffff", "slide-left", 440),
    ],
  },

  // ---------- corners ----------
  {
    key: "live-dot", group: "corner", name: "Live", fields: [], sample: [], look: [2.6, 4, 3], also: STAYS,
    layers: [
      box("Panel", [90, 70, 190, 70], "#0b0d12d9", "fade", 0, { round: 12 }),
      box("Dot", [116, 94, 22, 22], "#ff3b30", "pop", 260, { shape: "oval", round_way: { how: "blink", every: 1600 } }),
      txt("Words", "Live", [150, 70, 120, 70], 40, 800, "#ffffff", "fade", 320, { font: NARROW, capitals: true, spacing: 2 }),
    ],
  },
  {
    key: "church-corner", group: "corner", name: "Church name", fields: ["Church"], sample: ["Your church"], look: [2, 96, 0], also: STAYS,
    layers: [
      txt("Church", 0, [1210, 66, 600, 64], 38, 700, "#ffffff", "fade", 200, { align: "right", opacity: 0.85, shade: { x: 0, y: 2, blur: 10, color: "#000000b0" } }),
      box("Line", [1690, 132, 120, 5], "#f2b705", "open-right", 0, { opacity: 0.9 }),
    ],
  },
  {
    key: "follow-us", group: "corner", name: "Follow us", fields: ["Handle"], sample: ["yourchurch"], look: [2.1, 96, 100], also: { stay: 15 },
    layers: [
      box("Pill", [1330, 900, 480, 84], "#ffffff", "slide-right", 0, { round: 42, ...SHADE }),
      box("Badge", [1330, 900, 84, 84], "#7c3aed", "turn", 300, { shape: "oval", fill2: "#ec4899", angle: 135 }),
      txt("At", "@", [1330, 898, 84, 84], 48, 800, "#ffffff", "fade", 460, mid),
      txt("Handle", 0, [1436, 900, 350, 84], 38, 700, "#2e1065", "slide-right", 420),
    ],
  },
  {
    key: "place-clock", group: "corner", name: "Place and time", fields: ["Place"], sample: ["Takoradi"], look: [2, 4, 0], also: STAYS,
    layers: [
      box("Time back", [90, 70, 190, 76], "#0ea5e9", "open-left", 0, { shape: "slope", cut: 22 }),
      box("Place back", [262, 70, 420, 76], "#0b1424e6", "open-left", 200, { shape: "slant", cut: 22, ...on([0], 100) }),
      txt("Clock", "", [96, 70, 164, 76], 44, 800, "#04121c", "fade", 260, { live: { kind: "clock", seconds: false }, font: NARROW, ...mid }),
      txt("Place", 0, [308, 70, 700, 76], 40, 700, "#ffffff", "slide-left", 420, { font: NARROW }),
    ],
  },

  // ---------- whole screen ----------
  {
    key: "welcome-full", group: "full", name: "Welcome", fields: ["Church"], sample: ["Your church"], look: WIDE, also: MAIN,
    layers: [
      box("Background", [0, 0, 1920, 1080], "#2b1055", "fade", 0, { fill2: "#d9682f", angle: 150, goes: "fade" }),
      box("Large circle", [1180, -260, 900, 900], "#ffffff12", "grow", 200, { shape: "oval", len: 900, round_way: { how: "float", every: 7000 } }),
      box("Small circle", [-160, 620, 620, 620], "#ffffff12", "grow", 320, { shape: "oval", len: 900, round_way: { how: "float", every: 9000 } }),
      txt("Welcome", "Welcome", [160, 330, 1600, 270], 230, 700, "#ffffff", "letters", 420, { font: SERIF, len: 1000, ...mid }),
      txt("Church", 0, [160, 620, 1600, 90], 62, 600, "#ffd9b0", "rise", 1000, { ...mid }),
    ],
  },
  {
    key: "programme-full", group: "full", name: "Programme", fields: ["Occasion", "Theme", "When"], sample: ["Annual convention", "Arise and shine", "14 to 18 April"], look: WIDE, also: MAIN,
    layers: [
      box("Background", [0, 0, 1920, 1080], "#0a0a0c", "fade", 0, { goes: "fade" }),
      box("Slant 1", [1080, 0, 520, 1080], "#e63946", "open-down", 100, { shape: "slant", cut: 260, len: 700 }),
      box("Slant 2", [1420, 0, 520, 1080], "#f1a208", "open-up", 220, { shape: "slant", cut: 260, len: 700 }),
      txt("Occasion", 0, [110, 250, 960, 70], 46, 700, "#f1a208", "fade", 420, { capitals: true, spacing: 6 }),
      txt("Theme", 1, [110, 330, 960, 400], 170, 800, "#ffffff", "slide-left", 500, { font: NARROW, capitals: true, lines: true, line_height: 0.98 }),
      txt("When", 2, [110, 760, 960, 80], 54, 600, "#e5e7eb", "slide-left", 680),
    ],
  },
  {
    key: "in-memory", group: "full", name: "In loving memory", fields: ["Name", "Years", "Photo"], pictures: [2], sample: ["Agnes Mensah", "1941 to 2026", PHOTO], look: WIDE, also: MAIN,
    layers: [
      box("Background", [0, 0, 1920, 1080], "#16161a", "fade", 0, { fill2: "#3a3340", angle: 170, goes: "fade" }),
      pic("Photo", 2, [230, 190, 560, 700], "fade", 260, { round: 280, edge: { width: 10, color: "#d8bd85" }, len: 900 }),
      txt("Words", "In loving memory", [890, 320, 920, 70], 46, 400, "#d8bd85", "fade", 600, { font: SERIF, italic: true, len: 800 }),
      txt("Name", 0, [890, 400, 920, 240], 108, 700, "#ffffff", "fade", 760, { font: SERIF, lines: true, line_height: 1.1, len: 800 }),
      box("Line", [890, 660, 220, 4], "#d8bd85", "open-left", 900),
      txt("Years", 1, [890, 690, 920, 80], 54, 400, "#e7e1d6", "fade", 1000, { len: 800 }),
    ],
  },
  {
    key: "wedding", group: "full", name: "Wedding", fields: ["Her name", "His name", "Date"], sample: ["Abena", "Kwesi", "12 December"], look: WIDE, also: MAIN,
    layers: [
      box("Background", [0, 0, 1920, 1080], "#fbf7f2", "fade", 0, { goes: "fade" }),
      box("Frame", [70, 70, 1780, 940], "#ffffff00", "grow", 160, { edge: { width: 4, color: "#c9a24b" }, len: 800 }),
      txt("Her name", 0, [160, 260, 1600, 220], 190, 400, "#3b2f2f", "blur", 460, { font: SERIF, italic: true, len: 800, ...mid }),
      txt("And", "and", [160, 480, 1600, 80], 56, 400, "#b98a2f", "fade", 760, { font: SERIF, italic: true, ...mid }),
      txt("His name", 1, [160, 560, 1600, 220], 190, 400, "#3b2f2f", "blur", 640, { font: SERIF, italic: true, len: 800, ...mid }),
      txt("Date", 2, [160, 830, 1600, 70], 44, 600, "#8d6b22", "fade", 1000, { spacing: 8, ...mid }),
    ],
  },
  {
    key: "well-done", group: "full", name: "Congratulations", fields: ["Name", "For what", "Photo"], pictures: [2], sample: ["Yaw Darko", "Baptised today", PHOTO], look: WIDE, also: MAIN,
    layers: [
      box("Background", [0, 0, 1920, 1080], "#0b3c5d", "fade", 0, { fill2: "#1a7fa0", angle: 180, goes: "fade" }),
      box("Halo", [690, 90, 540, 540], "#ffd16640", "grow", 240, { shape: "oval", round_way: { how: "pulse", every: 2600 } }),
      pic("Photo", 2, [750, 150, 420, 420], "pop", 320, { shape: "oval", edge: { width: 12, color: "#ffd166" } }),
      box("Ribbon", [460, 640, 1000, 130], "#ffd166", "open-middle", 480, { shape: "ribbon", cut: 50 }),
      txt("Words", "Congratulations", [560, 640, 800, 130], 76, 800, "#0b3c5d", "words", 640, { font: NARROW, ...mid }),
      txt("Name", 0, [160, 790, 1600, 120], 88, 700, "#ffffff", "rise", 760, mid),
      txt("For what", 1, [160, 900, 1600, 70], 44, 400, "#d6eef6", "rise", 880, mid),
    ],
  },
  {
    key: "goodbye-full", group: "full", name: "Go in peace", fields: ["Next time"], sample: ["Bible study, Wednesday at 6 pm"], look: WIDE, also: MAIN,
    layers: [
      box("Background", [0, 0, 1920, 1080], "#10243e", "fade", 0, { fill2: "#0a1424", angle: 180, goes: "fade" }),
      box("Cross", [870, 170, 180, 270], "#e8c36a", "blur", 300, { shape: "cross", cut: 44, shade: { x: 0, y: 0, blur: 60, color: "#e8c36a80" }, len: 900 }),
      txt("Words", "Go in peace", [160, 490, 1600, 190], 150, 400, "#ffffff", "words", 480, { font: SERIF, len: 900, ...mid }),
      txt("See you", "See you next time", [160, 700, 1600, 60], 40, 600, "#e8c36a", "fade", 900, mid),
      txt("Next time", 0, [160, 760, 1600, 80], 54, 400, "#d5e0ef", "rise", 1000, mid),
    ],
  },
];
