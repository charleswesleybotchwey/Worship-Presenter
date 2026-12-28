import { lightness, mix } from "./art";
import { BOX_DEFAULT, type AnimKind, type ArtSpec, type Field, type Gradient, type Layer, type Rect, type SectionStyle, type ShapeLayer, type TextLayer, type TextStyle, type Theme } from "./types";

// The app's designed themes, our own work. A design is one idea: a drawn background, a set
// of letters, a place for the words. From it come a songs layout, a readings layout and an
// announcements layout that belong together, in any of the colour sets. Lower thirds are
// designs of their own, further down.

// ---------- colours ----------

export type Four = ArtSpec["colors"];
export interface Palette {
  key: string;
  name: string;
  /** deep, middle, light, accent */
  c: Four;
}
export const PALETTES: Palette[] = [
  { key: "brand", name: "Your brand", c: ["brand:4", "brand:1", "brand:1", "brand:2"] },
  { key: "navy", name: "Navy and gold", c: ["#0b1530", "#1d3a78", "#5b8de0", "#f2c14e"] },
  { key: "wine", name: "Wine", c: ["#2a0b1a", "#7a1f3d", "#d8785a", "#f6c26b"] },
  { key: "purple", name: "Royal purple", c: ["#1a0f33", "#46287f", "#9a6fe0", "#f4c659"] },
  { key: "forest", name: "Forest", c: ["#08221c", "#195243", "#64b696", "#f0d27a"] },
  { key: "sea", name: "Deep sea", c: ["#04202b", "#0e5265", "#53b9ca", "#ffbd66"] },
  { key: "earth", name: "Earth", c: ["#22120a", "#65371b", "#cf854a", "#f4c55e"] },
  { key: "ember", name: "Ember", c: ["#230a0a", "#842017", "#ea6d3c", "#ffd36b"] },
  { key: "rose", name: "Rose", c: ["#2e0a20", "#873057", "#e583a9", "#ffdcae"] },
  { key: "slate", name: "Grey", c: ["#0f1318", "#333e4c", "#8294aa", "#dfe7f1"] },
  { key: "night", name: "Black and gold", c: ["#050507", "#1d1d22", "#77716a", "#f0b93f"] },
  { key: "paper", name: "Cream", c: ["#f6efe0", "#e6d6b4", "#fffaf0", "#8f3519"] },
  { key: "white", name: "White and blue", c: ["#f6f9fd", "#cfdef2", "#ffffff", "#1c4a9e"] },
  { key: "sage", name: "Sage", c: ["#f0f5ec", "#cbdec5", "#ffffff", "#245c3b"] },
  { key: "blush", name: "Blush", c: ["#fcf2ef", "#f1d2cb", "#ffffff", "#8f2848"] },
];
export const paletteOf = (key: string) => PALETTES.find((p) => p.key === key)!;

interface Inks {
  ink: string;
  second: string;
  small: string;
  /** behind the words, see-through */
  panel: string;
  /** a solid piece in the deep colour, and one in the middle colour */
  deep: string;
  mid: string;
  accent: string;
  /** words on a piece of the accent */
  onAccent: string;
  light: boolean;
}
/** What the four colours are used for. */
export function inksOf(c: Four): Inks {
  const [deep, mid, , accent] = c;
  if (deep.startsWith("brand:")) return { ink: "brand:3", second: "brand:2", small: "brand:3/cc", panel: "brand:4/c7", deep, mid, accent, onAccent: "brand:4", light: false };
  if (lightness(deep) > 0.45) return { ink: mix(accent, "#0c0f16", 0.78), second: accent, small: mix(accent, "#23262e", 0.45), panel: "#ffffffd9", deep, mid, accent, onAccent: "#ffffff", light: true };
  return { ink: "#ffffff", second: mix(accent, "#ffffff", 0.18), small: "#ffffffcc", panel: `${mix(deep, "#000000", 0.25)}c7`, deep, mid, accent, onAccent: mix(deep, "#000000", 0.3), light: false };
}

// ---------- letters ----------

interface Letters {
  font: string;
  weight: number;
  size: number;
  lineHeight: number;
  uppercase?: boolean;
  spacing?: number;
  /** the second language */
  font2?: string;
  weight2?: number;
  italic2?: boolean;
  /** headings of announcements and references */
  head?: string;
  headWeight?: number;
  /** compared with the words */
  headScale?: number;
}
const LETTERS = {
  modern: { font: "Montserrat", weight: 700, size: 7.6, lineHeight: 1.26, weight2: 500 },
  soft: { font: "Montserrat", weight: 500, size: 7.4, lineHeight: 1.32, weight2: 500, italic2: true },
  loud: { font: "Montserrat", weight: 800, size: 8.4, lineHeight: 1.16, uppercase: true, spacing: -0.01, weight2: 700 },
  book: { font: "EB Garamond", weight: 500, size: 9, lineHeight: 1.2, italic2: true },
  bold: { font: "EB Garamond", weight: 700, size: 9, lineHeight: 1.18, italic2: true },
  poster: { font: "Anton", weight: 400, size: 9.6, lineHeight: 1.24, uppercase: true, spacing: 0.01, font2: "Montserrat", weight2: 700 },
  clear: { font: "Noto Sans", weight: 600, size: 7.6, lineHeight: 1.3, weight2: 600 },
  narrow: { font: "Fira Sans Condensed", weight: 700, size: 8.8, lineHeight: 1.18, weight2: 500 },
  wedding: { font: "EB Garamond", weight: 500, size: 8.8, lineHeight: 1.22, italic2: true, head: "Great Vibes", headWeight: 400, headScale: 1.5 },
} satisfies Record<string, Letters>;

// ---------- places ----------

const R = (x: number, y: number, w: number, h: number): Rect => ({ x, y, w, h });
interface Place {
  words: Rect;
  second: Rect;
  /** one language only (none: both boxes together) */
  alone?: Rect;
  align: "left" | "center" | "right";
  valign: "top" | "middle" | "bottom";
  /** where small lines may go: the number and title above, the copyright below */
  top?: Rect;
  foot?: Rect;
}
const PLACES = {
  middle: { words: R(7, 12, 86, 44), second: R(7, 59, 86, 28), alone: R(7, 13, 86, 74), align: "center", valign: "middle", top: R(7, 4.5, 86, 5), foot: R(7, 91.5, 86, 4.5) },
  /** above hills, crosses or a cloth band along the foot */
  high: { words: R(7, 10, 86, 36), second: R(7, 48, 86, 24), alone: R(7, 10, 86, 60), align: "center", valign: "middle", top: R(7, 4, 86, 4.5), foot: R(7, 91.5, 86, 4.5) },
  /** the same, with the small line above the band instead of on it */
  band: { words: R(7, 10, 86, 34), second: R(7, 46, 86, 24), alone: R(7, 10, 86, 60), align: "center", valign: "middle", top: R(7, 4, 86, 4.5), foot: R(7, 80.5, 86, 4.5) },
  left: { words: R(7, 13, 76, 43), second: R(7, 59, 76, 27), alone: R(7, 13, 76, 73), align: "left", valign: "middle", top: R(7, 4.5, 60, 5), foot: R(7, 91.5, 76, 4.5) },
  /** clear of a cloth edge on the left */
  inset: { words: R(16, 13, 77, 43), second: R(16, 59, 77, 27), alone: R(16, 13, 77, 73), align: "left", valign: "middle", top: R(16, 4.5, 60, 5), foot: R(16, 91.5, 77, 4.5) },
  /** clear of what is drawn on the right */
  narrow: { words: R(6, 13, 58, 43), second: R(6, 59, 58, 27), alone: R(6, 13, 58, 73), align: "left", valign: "middle", top: R(6, 4.5, 50, 5), foot: R(6, 91.5, 58, 4.5) },
  low: { words: R(6, 40, 86, 28), second: R(6, 70, 86, 19), alone: R(6, 36, 86, 53), align: "left", valign: "bottom", top: R(6, 5, 50, 5), foot: R(6, 92, 86, 4.5) },
  columns: { words: R(5, 13, 42.5, 74), second: R(52.5, 13, 42.5, 74), alone: R(9, 13, 82, 74), align: "left", valign: "middle", top: R(5, 4.5, 60, 5), foot: R(5, 91.5, 90, 4.5) },
  /** inside a frame or on a panel */
  card: { words: R(13, 15, 74, 40), second: R(13, 58, 74, 26), alone: R(13, 16, 74, 68), align: "center", valign: "middle", top: R(13, 10.2, 74, 4.5), foot: R(13, 85.5, 74, 4) },
} satisfies Record<string, Place>;

// ---------- the designs ----------

type Extra = "frame" | "double-frame" | "panel" | "side-line" | "rule";
export interface Design {
  key: string;
  group: string;
  name: string;
  /** a drawing, or a plain blend ("plain") */
  art: string;
  colours: string;
  letters: keyof typeof LETTERS;
  place: keyof typeof PLACES;
  extra?: Extra[];
  /** how a chorus is told from the verses */
  chorus?: "accent" | "italic" | "indent" | "box" | "none";
  boxed?: "lines";
  /** the number and title above the words */
  titled?: boolean;
  /** words in a blend from white to the accent */
  shine?: boolean;
  pace?: number;
  /** the accent as a second colour of the drawing is too strong: darken under the words */
  dim?: number;
  languages?: Theme["twoLanguages"];
  change?: Theme["transition"]["kind"];
}
export const GROUPS: [string, string][] = [
  ["worship", "Worship"],
  ["hymns", "Hymns"],
  ["ghana", "Kente and adinkra"],
  ["young", "Young people"],
  ["seasons", "Church year"],
  ["days", "Weddings and funerals"],
  ["plain", "Plain and clear"],
];
export const DESIGNS: Design[] = [
  { key: "evening", group: "worship", name: "Evening light", art: "glow", colours: "navy", letters: "modern", place: "middle" },
  { key: "above", group: "worship", name: "Light from above", art: "rays", colours: "purple", letters: "modern", place: "middle", chorus: "accent" },
  { key: "firstlight", group: "worship", name: "First light", art: "dawn", colours: "ember", letters: "soft", place: "high" },
  { key: "stillwater", group: "worship", name: "Still water", art: "waves", colours: "sea", letters: "soft", place: "high" },
  { key: "focus", group: "worship", name: "Out of focus", art: "bokeh", colours: "rose", letters: "modern", place: "middle" },
  { key: "sky", group: "worship", name: "Open sky", art: "clouds", colours: "navy", letters: "soft", place: "high" },
  { key: "stage", group: "worship", name: "Curtain up", art: "curtain", colours: "wine", letters: "modern", place: "middle", chorus: "accent" },
  { key: "painted", group: "worship", name: "Painted", art: "paint", colours: "forest", letters: "modern", place: "left" },
  { key: "thecross", group: "worship", name: "At the cross", art: "cross-light", colours: "slate", letters: "modern", place: "narrow" },

  { key: "hymnal", group: "hymns", name: "Old hymnal", art: "paper", colours: "paper", letters: "book", place: "inset", extra: ["side-line"], chorus: "indent", titled: true, pace: 0 },
  { key: "arches", group: "hymns", name: "Chapel arches", art: "arches", colours: "wine", letters: "bold", place: "middle", titled: true, chorus: "italic" },
  { key: "glass", group: "hymns", name: "Coloured glass", art: "window", colours: "navy", letters: "bold", place: "card", extra: ["panel"], titled: true, chorus: "italic" },
  { key: "gilded", group: "hymns", name: "Gilded", art: "glow", colours: "night", letters: "bold", place: "card", extra: ["double-frame"], shine: true, titled: true, chorus: "none" },
  { key: "columns", group: "hymns", name: "Two columns", art: "plain", colours: "forest", letters: "book", place: "columns", titled: true, chorus: "italic" },
  { key: "orderofservice", group: "hymns", name: "Order of service", art: "plain", colours: "white", letters: "book", place: "card", extra: ["frame"], titled: true, chorus: "italic" },
  { key: "linebyline", group: "hymns", name: "Line by line", art: "glow", colours: "purple", letters: "book", place: "left", extra: ["side-line"], languages: "lines", titled: true, chorus: "none" },

  { key: "kenteedge", group: "ghana", name: "Kente edge", art: "kente", colours: "earth", letters: "modern", place: "inset" },
  { key: "kentefoot", group: "ghana", name: "Kente band", art: "kente-band", colours: "navy", letters: "modern", place: "band" },
  { key: "cloth", group: "ghana", name: "Whole cloth", art: "kente-cloth", colours: "night", letters: "bold", place: "middle", chorus: "accent" },
  { key: "stamped", group: "ghana", name: "Stamped cloth", art: "adinkra", colours: "wine", letters: "bold", place: "card", extra: ["frame"] },
  { key: "stampedcream", group: "ghana", name: "Adinkra on cream", art: "adinkra", colours: "paper", letters: "bold", place: "card", extra: ["panel"], chorus: "italic" },
  { key: "festival", group: "ghana", name: "Festival", art: "kente-band", colours: "ember", letters: "loud", place: "band" },

  { key: "slanted", group: "young", name: "On the move", art: "slants", colours: "purple", letters: "poster", place: "left", change: "push" },
  { key: "rings", group: "young", name: "Rings", art: "rings", colours: "ember", letters: "loud", place: "left", change: "zoom" },
  { key: "paperstrips", group: "young", name: "Strips of paper", art: "paint", colours: "rose", letters: "loud", place: "left", boxed: "lines", chorus: "none", change: "slide-up" },
  { key: "party", group: "young", name: "Paper shapes", art: "confetti", colours: "sea", letters: "loud", place: "middle", change: "zoom" },
  { key: "poster", group: "young", name: "Big poster", art: "plain", colours: "night", letters: "poster", place: "low", extra: ["rule"], change: "slide-up" },
  { key: "sunday-school", group: "young", name: "Sunday school", art: "confetti", colours: "white", letters: "modern", place: "middle" },

  { key: "bethlehem", group: "seasons", name: "Christmas star", art: "star", colours: "navy", letters: "bold", place: "narrow", chorus: "accent" },
  { key: "watchnight", group: "seasons", name: "Watch night", art: "night", colours: "night", letters: "modern", place: "middle", chorus: "accent" },
  { key: "palmsunday", group: "seasons", name: "Palm Sunday", art: "palms", colours: "forest", letters: "bold", place: "card" },
  { key: "goodfriday", group: "seasons", name: "Good Friday", art: "three-crosses", colours: "wine", letters: "bold", place: "high" },
  { key: "easter", group: "seasons", name: "Easter morning", art: "three-crosses", colours: "blush", letters: "bold", place: "high" },
  { key: "pentecost", group: "seasons", name: "Pentecost", art: "rays", colours: "ember", letters: "modern", place: "middle", chorus: "accent" },
  { key: "harvest", group: "seasons", name: "Harvest", art: "harvest", colours: "earth", letters: "bold", place: "high" },
  { key: "table", group: "seasons", name: "The Lord’s table", art: "table", colours: "wine", letters: "book", place: "high" },

  { key: "together", group: "days", name: "Joined together", art: "glow", colours: "blush", letters: "wedding", place: "card", extra: ["double-frame"], chorus: "italic" },
  { key: "garland", group: "days", name: "Garland", art: "palms", colours: "sage", letters: "wedding", place: "card", chorus: "italic" },
  { key: "atrest", group: "days", name: "At rest", art: "clouds", colours: "slate", letters: "book", place: "high", chorus: "italic" },
  { key: "goodlife", group: "days", name: "A life well lived", art: "cross-light", colours: "white", letters: "book", place: "narrow", chorus: "italic" },
  { key: "blackandred", group: "days", name: "In memory", art: "kente", colours: "night", letters: "book", place: "inset", chorus: "italic" },

  { key: "calm", group: "plain", name: "Calm", art: "plain", colours: "navy", letters: "clear", place: "middle" },
  { key: "bright", group: "plain", name: "Bright room", art: "plain", colours: "white", letters: "clear", place: "middle" },
  { key: "fullnarrow", group: "plain", name: "More on a line", art: "plain", colours: "sea", letters: "narrow", place: "middle" },
  { key: "foot", group: "plain", name: "Along the foot", art: "plain", colours: "slate", letters: "clear", place: "low" },
];

const anim = (kind: AnimKind, ms: number, delay = 0) => ({ kind, ms, delay });
const bare = { opacity: 1, hidden: false, locked: false };
const shape = (id: string, name: string, r: Rect, fill: string, more: Partial<ShapeLayer> = {}): ShapeLayer => ({ ...bare, id, name, kind: "shape", shape: "rect", ...r, fill, radius: 0, border: { color: "#ffffff00", width: 0 }, animIn: anim("fade", 400), animOut: anim("fade", 200), ...more });
const text = (id: string, name: string, field: Field, r: Rect, s: Partial<TextStyle> & Pick<TextStyle, "font" | "size" | "color">, more: Partial<TextLayer> = {}): TextLayer => ({
  ...bare, id, name, kind: "text", field, text: "", ...r, solo: null, animIn: anim("fade", 300), animOut: anim("fade", 200), ...more,
  style: { weight: 600, italic: false, align: "left", valign: "middle", lineHeight: 1.25, letterSpacing: 0, uppercase: false, autoFit: true, minSize: s.size * 0.55, shadow: { on: false, color: "#000000b0", blur: 0.9, x: 0, y: 0.25 }, outline: { on: false, color: "#000000", width: 0.15 }, ...s },
});

const CLEAR = "#00000000";
/** Frames, panels and lines. */
function extras(d: { extra?: Extra[] }, p: Place, k: Inks): Layer[] {
  const line = k.accent;
  const all = R(p.words.x, p.words.y, p.words.w, p.second.y + p.second.h - p.words.y);
  return (d.extra ?? []).flatMap((e): Layer[] => {
    switch (e) {
      case "frame":
        return [shape("frame", "Frame", R(5, 7.5, 90, 85), CLEAR, { border: { color: line, width: 0.35 } })];
      case "double-frame":
        return [shape("frame", "Frame", R(4, 6, 92, 88), CLEAR, { border: { color: line, width: 0.6 } }), shape("frame-in", "Inner frame", R(5.1, 8, 89.8, 84), CLEAR, { border: { color: line, width: 0.18 } })];
      case "panel":
        return [shape("panel", "Panel", R(9, 7, 82, 86), k.panel, { radius: 1.4 })];
      case "side-line":
        return [shape("side", "Side line", R(all.x - 3, all.y + 2, 0.45, all.h - 4), line, { animIn: anim("wipe", 500) })];
      case "rule":
        return [shape("rule", "Line", R(all.x, p.top ? p.top.y + 6.5 : 8, 9, 0.9), line, { animIn: anim("wipe", 500) })];
    }
  });
}

/** The design as a theme of this kind, in these colours. */
export function designTheme(d: Design, kind: "song" | "scripture" | "announcement", pal: Palette = paletteOf(d.colours)): Theme {
  const c = pal.c;
  const k = inksOf(c);
  // beside a drawing the lines are shorter: smaller letters keep them whole
  const L: Letters = { ...LETTERS[d.letters], ...(d.place === "narrow" ? { size: LETTERS[d.letters].size * 0.82 } : {}) };
  const p: Place = PLACES[d.place];
  // over a drawing, dark letters need nothing; light ones a soft shadow
  const shadow = { on: !k.light && d.boxed !== "lines", color: "#000000b0", blur: 1.1, x: 0, y: 0.25 };
  const shine: Gradient | null = d.shine && !k.light && !c[0].startsWith("brand:") ? { from: "#fff6dc", to: c[3], angle: 180 } : null;
  const strip = (color: string) => ({ ...BOX_DEFAULT, mode: "lines" as const, color, padX: 1.6, padY: 0.9, radius: 0.35 });
  const words = { font: L.font, weight: L.weight, size: L.size, lineHeight: d.boxed ? 1.52 : L.lineHeight, letterSpacing: L.spacing ?? 0, uppercase: !!L.uppercase, color: d.boxed ? k.onAccent : k.ink, gradient: shine, shadow, align: p.align, balance: p.align === "center", ...(d.boxed ? { box: strip(k.accent) } : {}) } satisfies Partial<TextStyle>;
  const second = { font: L.font2 ?? L.font, weight: L.weight2 ?? L.weight, size: L.size * (L.uppercase ? 0.7 : 0.8), lineHeight: d.boxed ? 1.52 : L.font2 ? 1.3 : L.lineHeight + 0.04, italic: !!L.italic2, color: k.second, shadow, align: p.align, balance: p.align === "center", ...(d.boxed ? { box: strip(k.panel) } : {}) } satisfies Partial<TextStyle>;
  const small = { font: L.font === "Anton" ? "Montserrat" : L.font, weight: L.font === "EB Garamond" ? 500 : 600, size: L.font === "EB Garamond" ? 3.3 : 2.7, color: k.small, shadow, align: p.align } satisfies Partial<TextStyle>;
  const head = L.head ?? L.font;
  const headed = { font: head, weight: L.headWeight ?? L.weight, uppercase: !!L.uppercase, letterSpacing: L.spacing ?? 0, color: k.ink, gradient: shine, shadow, align: p.align } satisfies Partial<TextStyle>;
  const blend: Gradient = k.light ? { from: c[2], to: c[1], angle: 180 } : { from: c[1], to: c[0], angle: 165 };
  const all = R(p.words.x, p.words.y, p.words.w, p.second.y + p.second.h - p.words.y);
  const wide = d.place === "columns" ? R(9, 13, 82, 74) : all;
  const layers: Layer[] = extras(d, p, k);
  if (kind === "song") {
    // against a box's middle the two languages would drift apart: they lean on each other
    const lean = p.valign === "middle" && d.place !== "columns";
    layers.push(
      text("lyrics", "Lyrics", "lyrics", p.words, { ...words, valign: lean ? "bottom" : d.place === "columns" ? "middle" : p.valign }, { solo: p.alone ?? null }),
      text("second", "Second language", "second", p.second, { ...second, valign: d.place === "columns" ? "middle" : "top" }),
    );
    if (lean) (layers[layers.length - 2] as TextLayer).style.valign = "middle";
    if (d.titled && p.top) layers.push(text("title", "Song title", "title", p.top, { ...small, color: k.second }));
    if (p.foot) layers.push(text("copyright", "Copyright", "copyright", p.foot, { ...small, size: small.size * 0.8 }, { onlyOn: "last" }));
  } else if (kind === "scripture") {
    const foot = 9;
    const top = d.place === "low" ? 30 : wide.y;
    const h = wide.y + wide.h - top - foot - 1;
    const verse = { ...words, uppercase: false, ...(L.font === "Anton" ? { font: "Montserrat", weight: 700, lineHeight: 1.26 } : {}), size: (L.font === "EB Garamond" ? 7.6 : 6.4) * (d.place === "narrow" ? 0.9 : 1), letterSpacing: 0, minSize: 3.2 };
    layers.push(
      text("verse", "Verse text", "lyrics", R(wide.x, top, wide.w, h * 0.6), { ...verse, valign: d.place === "low" ? "bottom" : "middle" }, { solo: R(wide.x, top, wide.w, h) }),
      text("second", "Second version", "second", R(wide.x, top + h * 0.62, wide.w, h * 0.38), { ...second, font: L.font2 ?? L.font, size: verse.size * 0.82, minSize: 2.8, valign: "top" }),
      text("reference", "Reference", "reference", R(wide.x, wide.y + wide.h - foot + 1, wide.w, foot - 1), { ...headed, gradient: null, font: L.font, weight: Math.max(L.weight, 600), size: L.font === "EB Garamond" ? 5 : 4.2, color: k.second, uppercase: false, letterSpacing: 0 }),
    );
  } else {
    const h = d.place === "high" || d.place === "band" ? 0.34 : 0.32;
    const x = p.align === "center" ? 50 - 5 : wide.x;
    layers.push(
      text("title", "Title", "title", R(wide.x, wide.y, wide.w, wide.h * h - 3), { ...headed, size: 9.4 * (L.font === "EB Garamond" ? 1.1 : 1) * (L.headScale ?? 1), minSize: 4, lineHeight: 1.26, valign: "bottom" }, { animIn: anim("slide-up", 450, 100) }),
      shape("line", "Accent line", R(x, wide.y + wide.h * h, 10, 0.7), k.accent, { animIn: anim("wipe", 500) }),
      text("body", "Text", "lyrics", R(wide.x, wide.y + wide.h * h + 4, wide.w, wide.h * (1 - h) - 4), { ...second, italic: false, color: k.ink, box: undefined, shadow, size: L.font === "EB Garamond" ? 7.2 : 6, minSize: 3, lineHeight: 1.34, valign: "top", balance: false, ...(L.font2 ? { weight: 500 } : {}) }, { animIn: anim("fade", 400, 250) }),
    );
  }
  const chorus: SectionStyle | null = kind !== "song" ? null
    : { accent: { color: k.second, color2: k.ink }, italic: { italic: true }, indent: { indent: 5, italic: true }, box: null, none: null }[d.chorus ?? "none"] ?? null;
  return {
    schema_version: 1,
    name: d.name,
    kind,
    palette: c,
    background: d.art === "plain"
      ? { kind: "gradient", gradient: blend, color: c[0], image: null, fit: "cover", dim: 0 }
      : { kind: "art", art: { key: d.art, colors: c, pace: d.pace ?? 1 }, color: c[0], image: null, fit: "cover", dim: d.dim ?? 0 },
    transition: { kind: kind === "song" ? d.change ?? "fade" : "fade", ms: 320 },
    ...(kind !== "announcement" && d.languages ? { twoLanguages: d.languages, pairedSize: 80 } : {}),
    layers,
    ...(chorus ? { sections: { chorus } } : {}),
  };
}

// ---------- lower thirds ----------

export interface Low {
  key: string;
  name: string;
  colours: string;
  letters: keyof typeof LETTERS;
  how: "band" | "rise" | "card" | "tab" | "pill" | "bare" | "strips" | "glass" | "two" | "cloth" | "side" | "double";
}
export const LOWS: Low[] = [
  { key: "low-band", name: "Full band", colours: "navy", letters: "modern", how: "band" },
  { key: "low-rise", name: "Out of the dark", colours: "slate", letters: "modern", how: "rise" },
  { key: "low-card", name: "Card on the left", colours: "white", letters: "modern", how: "card" },
  { key: "low-tab", name: "Colour tab", colours: "purple", letters: "modern", how: "tab" },
  { key: "low-pill", name: "Rounded", colours: "night", letters: "soft", how: "pill" },
  { key: "low-bare", name: "Words only", colours: "slate", letters: "modern", how: "bare" },
  { key: "low-strips", name: "Paper strips", colours: "wine", letters: "loud", how: "strips" },
  { key: "low-glass", name: "Dark glass", colours: "slate", letters: "clear", how: "glass" },
  { key: "low-two", name: "Two bands", colours: "wine", letters: "bold", how: "two" },
  { key: "low-cloth", name: "Kente line", colours: "earth", letters: "modern", how: "cloth" },
  { key: "low-side", name: "Up the side", colours: "navy", letters: "book", how: "side" },
  { key: "low-double", name: "Gold lines", colours: "night", letters: "bold", how: "double" },
];
/** Strong greens are cut out when a screen is keyed. */
export const keyable = (p: Palette) => p.key === "brand" || p.c.every((c) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)); return g - Math.max(r, b) <= 8; });

export function lowTheme(d: Low, kind: "lower_third" | "scripture", pal: Palette = paletteOf(d.colours)): Theme {
  const c = pal.c;
  const k = inksOf(c);
  const L: Letters = LETTERS[d.letters];
  const book = L.font === "EB Garamond";
  const base = book ? 5.4 : 4.6;
  const brand = c[0].startsWith("brand:");
  const solid = k.light ? "#ffffff" : c[0];
  const thin = (a: string) => (brand ? `brand:4/${a}` : solid + a);
  const inAnim = anim("fade", 300, 150);
  let words = R(6, 74, 88, 13);
  let second = R(6, 87.4, 88, 9);
  let ref = R(6, 66, 88, 5);
  let align: "left" | "center" = "left";
  let ink = k.ink;
  let ink2 = k.second;
  let refInk = k.second;
  let look: Partial<TextStyle> = {};
  let look2: Partial<TextStyle> = {};
  let refLook: Partial<TextStyle> = {};
  const back: Layer[] = [];
  const box = (id: string, name: string, r: Rect, fill: string, more: Partial<ShapeLayer> = {}) => back.push(shape(id, name, r, fill, { animIn: anim("slide-up", 420), animOut: anim("fade", 200), ...more }));
  const wipe = { animIn: anim("wipe", 600, 150) };
  const soft = { on: true, color: "#000000d0", blur: 0.8, x: 0, y: 0.2 };
  switch (d.how) {
    case "band":
      box("band", "Band", R(0, 71.5, 100, 28.5), k.light ? "#fffffff2" : thin("f0"), brand || k.light ? {} : { gradient: { from: `${c[0]}f2`, to: `${c[1]}f2`, angle: 90 } });
      box("line", "Line", R(0, 71, 100, 0.7), k.accent, wipe);
      refInk = k.onAccent; ref = R(6, 66, 30, 5); refLook = { box: { ...BOX_DEFAULT, mode: "block", color: k.accent, padX: 1.4, padY: 0.5, radius: 0 } };
      break;
    case "rise":
      box("band", "Fade", R(0, 54, 100, 46), thin("ff"), { gradient: { from: thin("f5"), to: thin("00"), angle: 0 }, animIn: anim("fade", 500) });
      if (!k.light) look = look2 = { shadow: soft };
      ref = R(6, 67.5, 88, 5);
      break;
    case "card":
      words = R(7.5, 74, 60, 11.5); second = R(7.5, 85.6, 60, 7.4); ref = R(5, 66.6, 40, 5);
      box("card", "Card", R(5, 72, 65, 23), k.light ? "#fffffff5" : thin("f2"), { radius: 1.2 });
      box("edge", "Edge", R(5, 74, 0.7, 19), k.accent, wipe);
      refInk = k.onAccent; refLook = { box: { ...BOX_DEFAULT, mode: "block", color: k.accent, padX: 1.4, padY: 0.5, radius: 0.6 } };
      break;
    case "tab":
      words = R(11, 76, 82, 12); second = R(11, 88, 82, 8); ref = R(11, 68.4, 60, 5);
      box("band", "Band", R(0, 74, 100, 26), k.light ? "#fffffff2" : thin("ee"));
      box("tab", "Tab", R(5, 68, 4.4, 32), k.accent, { animIn: anim("slide-up", 520) });
      look2 = {}; refInk = "#ffffff"; refLook = { shadow: soft };
      break;
    case "pill":
      align = "center"; words = R(16, 76, 68, 10); second = R(16, 86, 68, 7); ref = R(25, 68.5, 50, 5);
      box("pill", "Rounded band", R(12, 74.5, 76, 20), k.light ? "#fffffff2" : thin("e8"), { radius: 10, border: { color: k.accent, width: 0.3 }, animIn: anim("scale", 380) });
      refInk = "#ffffff"; refLook = { shadow: soft };
      break;
    case "bare":
      align = "center"; ink = "#ffffff"; ink2 = k.light ? "#ffffff" : k.second; refInk = ink2;
      look = look2 = refLook = { weight: 700, shadow: { ...soft, blur: 1.2 }, outline: { on: true, color: "#000000c8", width: 0.22 } };
      break;
    case "strips":
      words = R(6, 72, 88, 15); second = R(6, 86.6, 88, 9.5); ref = R(6, 65, 88, 5);
      ink = k.onAccent; ink2 = k.light ? k.ink : "#ffffff";
      look = { box: { ...BOX_DEFAULT, mode: "lines", color: k.accent, padX: 1.4, padY: 0.7, radius: 0.3 }, lineHeight: 1.55 };
      look2 = { box: { ...BOX_DEFAULT, mode: "lines", color: k.light ? "#fffffff2" : thin("f2"), padX: 1.4, padY: 0.6, radius: 0.3 }, lineHeight: 1.5 };
      refInk = "#ffffff"; refLook = { shadow: soft };
      break;
    case "glass":
      words = R(7, 75.5, 86, 10.5); second = R(7, 86, 86, 7.4); ref = R(7, 68, 86, 5);
      box("glass", "Glass", R(4, 73.5, 92, 21.5), k.light ? "#ffffffd9" : thin("b8"), { radius: 1.6, border: { color: "#ffffff3d", width: 0.15 } });
      refInk = "#ffffff"; refLook = { shadow: soft };
      break;
    case "two":
      align = "center"; words = R(6, 73, 88, 13); second = R(6, 87.6, 88, 9); ref = R(6, 66.6, 88, 5);
      box("upper", "Upper band", R(0, 72, 100, 15), k.light ? "#fffffff5" : brand ? "brand:4/f5" : `${c[0]}f5`);
      box("lower", "Lower band", R(0, 87, 100, 13), k.accent, { animIn: anim("slide-up", 420, 90) });
      ink2 = k.onAccent; refInk = "#ffffff"; refLook = { shadow: soft };
      break;
    case "cloth": {
      box("band", "Band", R(0, 74.6, 100, 25.4), k.light ? "#fffffff2" : thin("f2"));
      // a woven line: blocks in turn, our own pattern
      const n = 20;
      for (let i = 0; i < n; i++) box(`weave-${i}`, `Cloth ${i + 1}`, R((i * 100) / n, 71.4, 100 / n + 0.05, 3.4), i % 2 ? k.accent : k.mid, { locked: true, animIn: anim("fade", 300) });
      for (let i = 0; i < n; i++) box(`thread-${i}`, `Thread ${i + 1}`, R((i * 100) / n + 1.6, 72.2, 100 / n - 3.2, 1.8), i % 2 ? c[0] : k.accent, { locked: true, animIn: anim("fade", 300) });
      words = R(6, 76, 88, 12); second = R(6, 88, 88, 8.4); ref = R(6, 65.4, 88, 5);
      refInk = "#ffffff"; refLook = { shadow: soft };
      break;
    }
    case "side":
      words = R(4, 20, 27, 40); second = R(4, 63, 27, 25); ref = R(4, 90, 27, 5);
      box("panel", "Side panel", R(0, 0, 34, 100), k.light ? "#ffffffee" : thin("e6"), { animIn: anim("slide-right", 480) });
      box("line", "Line", R(34, 0, 0.35, 100), k.accent, wipe);
      break;
    case "double":
      align = "center"; words = R(8, 74.4, 84, 11); second = R(8, 85.4, 84, 7.6); ref = R(8, 66.2, 84, 5);
      box("band", "Band", R(0, 73, 100, 21.6), k.light ? "#fffffff0" : thin("e6"));
      box("line", "Upper line", R(0, 72.6, 100, 0.4), k.accent, wipe);
      box("line-2", "Lower line", R(0, 94.6, 100, 0.4), k.accent, wipe);
      refInk = "#ffffff"; refLook = { shadow: soft };
      break;
  }
  const w = d.how === "side" ? 1.12 : 1;
  const alone: Rect = d.how === "two" ? words : { ...words, h: second.y + second.h - words.y };
  const songs = kind === "lower_third";
  const layers: Layer[] = [
    ...back,
    text("lyrics", songs ? "Lyrics" : "Verse text", "lyrics", words, { font: L.font, weight: L.weight, size: (songs ? base : base * 0.86) * w, minSize: 2.6, lineHeight: 1.2, uppercase: songs && !!L.uppercase, color: ink, align, valign: "middle", ...look }, { solo: alone, animIn: inAnim }),
    text("second", songs ? "Second language" : "Second version", "second", second, { font: L.font2 ?? L.font, weight: L.weight2 ?? L.weight, italic: !!L.italic2, size: base * (songs ? 0.74 : 0.66) * w, minSize: 2.2, lineHeight: 1.2, color: ink2, align, valign: d.how === "side" ? "top" : "middle", ...look2 }, { animIn: inAnim }),
    text("reference", "Reference", "reference", ref, { font: L.font, weight: 700, size: book ? 3.4 : 2.9, color: refInk, align, valign: "middle", ...refLook }, { animIn: inAnim }),
  ];
  return {
    schema_version: 1, name: d.name, kind, palette: c,
    background: { kind: "transparent", color: "#000000", image: null, fit: "cover", dim: 0 },
    transition: { kind: "fade", ms: 250 },
    layers,
  };
}

// ---------- colours of a whole theme ----------

const HEX = /^#[0-9a-f]{6}([0-9a-f]{2})?$/i;
const parts = (c: string): [string, string] => (HEX.test(c) ? [c.slice(0, 7).toLowerCase(), c.slice(7)] : /^brand:\d/.test(c) ? [c.slice(0, 7), c.slice(8)] : [c, ""]);
const join = (c: string, a: string) => (!a ? c : c.startsWith("brand:") ? `${c}/${a}` : c + a);
/** Every colour of the theme passed through `f` (with what it belongs to). */
function painted(t: Theme, f: (c: string, of: "words" | "rest") => string): Theme {
  const walk = (x: unknown, of: "words" | "rest", key: string): unknown => {
    if (typeof x === "string") return (HEX.test(x) || /^brand:\d/.test(x)) && !/^(font|src|image|text|name|id)$/.test(key) ? f(x, of) : x;
    if (Array.isArray(x)) return x.map((v) => walk(v, of, key));
    if (x && typeof x === "object") return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, walk(v, k === "style" ? "words" : k === "box" ? "rest" : of, k)]));
    return x;
  };
  return { ...t, background: walk(t.background, "rest", "") as Theme["background"], layers: walk(t.layers, "rest", "") as Layer[], ...(t.sections ? { sections: walk(t.sections, "words", "") as Theme["sections"] } : {}) };
}
/** The colours that can be seen in the theme, once each. */
export function themeColours(t: Theme): string[] {
  const n = new Map<string, number>();
  const add = (c: string | null | undefined, much: number) => {
    if (!c) return;
    const [b, a] = parts(c);
    if (a === "00" || !(HEX.test(b) || b.startsWith("brand:"))) return;
    n.set(b, (n.get(b) ?? 0) + much);
  };
  const bg = t.background;
  if (bg.kind === "color") add(bg.color, 9999);
  if (bg.kind === "gradient" && bg.gradient) add(bg.gradient.from, 9999), add(bg.gradient.to, 9998);
  if (bg.kind === "art" && bg.art) bg.art.colors.forEach((c, i) => add(c, 9999 - i));
  for (const l of t.layers) {
    if (l.hidden) continue;
    if (l.kind === "text" || l.kind === "ticker") {
      l.style.gradient ? (add(l.style.gradient.from, 3000), add(l.style.gradient.to, 2999)) : add(l.style.color, l.kind === "text" && l.field === "lyrics" ? 4000 : 1500);
      if (l.style.box && l.style.box.mode !== "off") add(l.style.box.color, 1000);
      if (l.style.outline.on) add(l.style.outline.color, 100);
    }
    if (l.kind === "shape") {
      l.gradient ? (add(l.gradient.from, l.w * l.h), add(l.gradient.to, l.w * l.h - 1)) : add(l.fill, l.w * l.h);
      if (l.border.width) add(l.border.color, 300);
    }
  }
  for (const s of Object.values(t.sections ?? {})) add(s?.color, 200), add(s?.color2, 100);
  return [...n].sort((a, b) => b[1] - a[1]).map(([c]) => c).slice(0, 10);
}
/** One colour changed wherever it is, each place keeping its own opacity. */
export const swapThemeColour = (t: Theme, from: string, to: string): Theme =>
  painted(t, (c) => {
    const [b, a] = parts(c);
    return b === from ? join(parts(to)[0], a || parts(to)[1]) : c;
  });
/** A designed theme in other colours; what the church changed itself stays. Null: this theme
 *  was not made from a design, so what each colour is for is not known. */
export function recolour(t: Theme, to: Palette): Theme | null {
  if (!t.palette) return null;
  const [a, b] = [inksOf(t.palette), inksOf(to.c)];
  const pairs = (order: (keyof Inks)[]) => {
    const m = new Map<string, string>();
    for (const k of order) {
      const [was, now] = [parts(a[k] as string)[0], parts(b[k] as string)];
      if (!m.has(was)) m.set(was, now[0]);
    }
    return m;
  };
  const words = pairs(["ink", "second", "small", "onAccent", "accent"]);
  const rest = pairs(["accent", "deep", "mid", "panel", "onAccent"]);
  t.palette.forEach((c, i) => rest.has(c) || rest.set(c, to.c[i]));
  const next = painted({ ...t, background: t.background.kind === "art" || t.background.kind === "gradient" ? { ...t.background, art: null, gradient: null } : t.background }, (c, of) => {
    const [x, al] = parts(c);
    // small lines are the words' colour, only thinner: told apart by their opacity
    if (of === "words" && c === a.small) return b.small;
    const now = (of === "words" ? words : rest).get(x);
    return now ? join(now, al) : c;
  });
  const bg = t.background;
  if (bg.kind === "art" && bg.art) next.background = { ...next.background, art: { ...bg.art, colors: to.c }, color: to.c[0] };
  if (bg.kind === "gradient") next.background = { ...next.background, gradient: b.light ? { from: to.c[2], to: to.c[1], angle: 180 } : { from: to.c[1], to: to.c[0], angle: 165 }, color: to.c[0] };
  // shadows suit light letters only
  if (a.light !== b.light) next.layers = next.layers.map((l) => (l.kind === "text" && t.kind !== "lower_third" ? { ...l, style: { ...l.style, shadow: { ...l.style.shadow, on: !b.light } } } : l));
  return { ...next, palette: to.c };
}
