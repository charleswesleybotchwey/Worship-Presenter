import { blankTheme, newId, BOX_DEFAULT, type Gradient, type Layer, type Rect, type ShapeLayer, type TextLayer, type TextStyle, type Theme, type ThemeKind } from "./types";

// Ready-made styles: a place to start for a church that does not want to design from nothing.
// Each is a few differences from the app's plain layout, so one style gives a songs layout,
// a scripture layout and a lower third that belong together.

type Look = Partial<Omit<TextStyle, "shadow" | "outline">> & { shadow?: boolean; outline?: [string, number] };
interface Recipe {
  name: string;
  back: Partial<Theme["background"]>;
  /** the words, and the second language (also the reference and thin lines) */
  a?: Look;
  b?: Look;
  /** songs: where the words and the second language sit */
  at?: Rect;
  at2?: Rect;
  /** small lines (copyright, title): their colour */
  small?: string;
  shapes?: Partial<ShapeLayer>[];
}
const fade = (from: string, to: string, angle = 165): Partial<Theme["background"]> => ({ kind: "gradient", gradient: { from, to, angle }, color: to });
const plain = (color: string): Partial<Theme["background"]> => ({ kind: "color", color });
const R = (x: number, y: number, w: number, h: number): Rect => ({ x, y, w, h });
const box = (color: string, mode: "block" | "lines" = "block", radius = 1.2) => ({ ...BOX_DEFAULT, mode, color, radius, padX: 2.2, padY: 1 });
const gold: Gradient = { from: "#fff2c4", to: "#e0a63a", angle: 180 };

const RECIPES: Recipe[] = [
  { name: "Sunday blue", back: fade("#2c4785", "#0b142c"), b: { color: "#ffd35c" } },
  { name: "Plain black", back: plain("#000000"), a: { shadow: false }, b: { shadow: false, color: "#c6d1e3" } },
  { name: "Clean white", back: fade("#ffffff", "#cfd9e8", 180), a: { color: "#101b33", shadow: false }, b: { color: "#1f4fa8", shadow: false }, small: "#42536d" },
  { name: "Hymn book", back: plain("#f4ecd8"), a: { font: "Georgia", color: "#2b1d10", align: "left", weight: 500, shadow: false, size: 7.6 }, b: { font: "Georgia", color: "#8a3418", align: "left", italic: true, shadow: false }, at: R(14, 16, 80, 36), at2: R(14, 54, 80, 30), small: "#6b5540", shapes: [{ name: "Side line", x: 8, y: 16, w: 0.6, h: 68, fill: "#8a3418" }] },
  { name: "Gold on plum", back: fade("#6b3a86", "#180d24", 180), a: { font: "Cambria", gradient: gold }, b: { font: "Cambria", color: "#e9d8f5", italic: true } },
  { name: "Big capitals", back: plain("#0b0d12"), a: { font: "Bahnschrift", uppercase: true, size: 9, weight: 800, lineHeight: 1.1, shadow: false }, b: { color: "#8fa3c0", size: 6.2, shadow: false } },
  { name: "Words in a box", back: fade("#2c5c93", "#e6b67c", 180), a: { box: box("#0b1220c0"), shadow: false }, b: { box: box("#0b1220c0"), shadow: false, color: "#ffd35c" }, small: "#0b1220" },
  { name: "Paper strips", back: fade("#a8431f", "#6d2412"), a: { box: box("#ffffff", "lines", 0.5), color: "#2a120a", shadow: false, lineHeight: 1.5 }, b: { box: box("#2a120a", "lines", 0.5), color: "#ffe3c2", shadow: false, lineHeight: 1.5 } },
  { name: "Side by side", back: fade("#1c7f94", "#0a2036", 200), a: { align: "left", valign: "middle", size: 6.8 }, b: { align: "left", valign: "middle", size: 6.4, color: "#ffd35c" }, at: R(5, 14, 43, 72), at2: R(54, 14, 42, 72), shapes: [{ name: "Middle line", x: 50.8, y: 18, w: 0.25, h: 64, fill: "#ffffff66" }] },
  { name: "Low on the screen", back: fade("#8c5118", "#1d1008", 180), a: { valign: "bottom", size: 7.8 }, b: { valign: "top", size: 6.6, color: "#ffd9a0" }, at: R(6, 44, 88, 27), at2: R(6, 72, 88, 22) },
  { name: "Youth night", back: fade("#ff6f4e", "#2c1b57", 135), a: { uppercase: true, align: "left", weight: 800, size: 9.4, lineHeight: 1.12, outline: ["#1d0f3a", 0.45], shadow: false }, b: { align: "left", color: "#ffe14d", size: 6.2 }, at: R(6, 20, 86, 42), at2: R(6, 64, 86, 26) },
  { name: "Quiet green", back: fade("#1f6a57", "#08201e", 200), a: { font: "Trebuchet MS", weight: 500 }, b: { font: "Trebuchet MS", italic: true, color: "#bfe8d2" }, shapes: [{ name: "Frame", x: 3, y: 5, w: 94, h: 90, fill: "#00000000", border: { color: "#bfe8d28c", width: 0.4 }, radius: 1.5 }] },
];

export const STYLE_NAMES = RECIPES.map((r) => r.name);

function dress(s: TextStyle, l: Look | undefined, sized: boolean): TextStyle {
  if (!l) return s;
  const { shadow, outline, ...rest } = l;
  if (!sized) delete rest.size;
  return { ...s, gradient: null, box: undefined, uppercase: false, ...rest, shadow: { ...s.shadow, on: shadow ?? s.shadow.on }, outline: outline ? { on: true, color: outline[0], width: outline[1] } : { ...s.outline, on: false } };
}

/** The style as a theme of this kind (songs, scripture, lower third…). */
export function styleTheme(i: number, kind: ThemeKind): Theme {
  const r = RECIPES[i];
  const t = blankTheme(kind);
  const songs = kind === "song";
  const low = kind === "lower_third";
  if (!low) t.background = { ...t.background, ...r.back };
  t.layers = t.layers.map((l): Layer => {
    if (l.kind === "shape" && low) return l.h < 2 ? { ...l, fill: r.b?.color ?? "#ffd35c" } : l;
    if (l.kind !== "text") return l;
    // over the stream the words stay white on the dark band, in the style's own letters
    if (low) return { ...l, style: { ...l.style, font: (l.field === "second" ? r.b?.font : r.a?.font) ?? l.style.font, uppercase: l.field === "lyrics" && !!r.a?.uppercase, italic: l.field === "second" && !!r.b?.italic, color: l.field === "lyrics" ? "#ffffff" : l.field === "second" ? bright(r.b?.color) : l.style.color } };
    if (l.field === "lyrics") return { ...l, ...(songs && r.at ? { ...r.at, solo: { ...r.at, y: Math.min(r.at.y, 12), h: Math.max(r.at.h, 76), w: r.at2 && r.at2.x > r.at.x + 5 ? 90 : r.at.w } } : {}), style: { ...dress(l.style, r.a, songs) } };
    if (l.field === "second") return { ...l, ...(songs && r.at2 ? r.at2 : {}), style: dress(l.style, r.b, songs) };
    const thin = l.field === "reference" || l.field === "section" ? r.b : { color: r.small ?? r.a?.color, font: r.a?.font, align: r.a?.align, shadow: r.a?.shadow };
    return { ...l, style: { ...dress(l.style, { ...thin, box: undefined }, false), color: thin?.color ?? l.style.color } };
  });
  const base = { opacity: 1, hidden: false, locked: false, animIn: { kind: "none" as const, ms: 300, delay: 0 }, animOut: { kind: "none" as const, ms: 200, delay: 0 } };
  if (!low && !(kind !== "song" && r.name === "Side by side"))
    t.layers = [...(r.shapes ?? []).map((s): Layer => ({ ...base, id: newId("shape"), kind: "shape", shape: "rect", radius: 0, border: { color: "#ffffff00", width: 0 }, name: "Shape", x: 0, y: 0, w: 10, h: 10, fill: "#ffffff", ...s })), ...t.layers];
  return { ...t, name: r.name };
}

/** A second-language colour that still reads on a dark band. */
function bright(c = "#ffd35c") {
  const v = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
  return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2] > 120 ? c : "#ffd35c";
}

/** `theme` with another theme's look. "all": its layout too. "look": only colours, letters
 *  and background; every layer stays where this church put it, at its size and alignment. */
export function wear(theme: Theme, from: Theme, how: "all" | "look"): Theme {
  if (how === "all") return { ...theme, background: structuredClone(from.background), layers: from.layers.map((l) => ({ ...structuredClone(l), id: newId(l.kind) })), ...(from.twoLanguages ? { twoLanguages: from.twoLanguages } : {}), ...(from.pairedSize ? { pairedSize: from.pairedSize } : {}), ...(from.languageGap ? { languageGap: from.languageGap } : {}), ...(from.sections ? { sections: structuredClone(from.sections) } : {}), palette: from.palette };
  const text = (f: string) => from.layers.find((l): l is TextLayer => l.kind === "text" && l.field === f) ?? from.layers.find((l): l is TextLayer => l.kind === "text" && l.field === "lyrics");
  // a chorus colour chosen for the old look may not be readable on the new one
  const sections = theme.sections && Object.fromEntries(Object.entries(theme.sections).map(([k, s]) => [k, s && { ...s, color: from.sections?.[k as "chorus"]?.color ?? null, color2: from.sections?.[k as "chorus"]?.color2 ?? null }]));
  return {
    ...theme,
    ...(sections ? { sections } : {}),
    palette: from.palette,
    background: theme.background.kind === "transparent" ? theme.background : structuredClone(from.background),
    layers: theme.layers.map((l) => {
      if (l.kind === "shape") {
        const twin = from.layers.find((x): x is ShapeLayer => x.kind === "shape" && x.name === l.name);
        return twin ? { ...l, fill: twin.fill, gradient: twin.gradient ?? null, border: { ...twin.border } } : l;
      }
      if (l.kind !== "text") return l;
      const n = text(l.field)?.style;
      if (!n) return l;
      const s = l.style;
      return { ...l, style: { ...s, font: n.font, weight: n.weight, italic: n.italic, color: n.color, uppercase: n.uppercase, gradient: n.gradient ?? null, box: n.box, shadow: { ...n.shadow }, outline: { ...n.outline } } };
    }),
  };
}
