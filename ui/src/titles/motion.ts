import type { Title, TitleLayer, TitleTicking } from "../api";
import { fmtLeft } from "../Cues";
import { fontStack } from "../theme/types";

// How a title is laid out and moves. Places and sizes are for a picture 1920 × 1080; a
// screen of another shape scales it by its width (see `anchor`). wp-core/src/titles.rs has
// the same rules for the built-in NDI drawing.

export const STAGE = { w: 1920, h: 1080 };
/** 1920ths of the screen's width. */
export const u = (n: number) => `${Math.round((n / 19.2) * 1000) / 1000}cqw`;

export const COMES: [string, string][] = [
  ["open-left", "Open from the left"],
  ["open-middle", "Open from the middle"],
  ["open-up", "Open upwards"],
  ["rise", "Rise from behind"],
  ["drop", "Drop from behind"],
  ["slide-left", "Slide in from the left"],
  ["slide-right", "Slide in from the right"],
  ["grow", "Grow"],
  ["fade", "Fade in"],
];
export const GOES: [string, string][] = [
  ["close-left", "Close to the left"],
  ["close-middle", "Close to the middle"],
  ["close-down", "Close downwards"],
  ["sink", "Sink behind"],
  ["lift", "Rise away"],
  ["slide-left", "Slide out to the left"],
  ["slide-right", "Slide out to the right"],
  ["shrink", "Shrink"],
  ["fade", "Fade out"],
];
export const nameOf = (how: string) => [...COMES, ...GOES].find(([k]) => k === how)?.[1] ?? how;

let pen: CanvasRenderingContext2D | null = null;
/** How wide words are, in 1920ths. */
export function wide(text: string, l: Pick<TitleLayer, "font" | "size" | "weight" | "italic">): number {
  if (typeof document === "undefined") return text.length * (l.size ?? 50) * 0.55;
  pen ??= document.createElement("canvas").getContext("2d");
  if (!pen) return text.length * (l.size ?? 50) * 0.55;
  pen.font = `${l.italic ? "italic " : ""}${l.weight ?? 400} ${l.size ?? 50}px ${fontStack(l.font || "Noto Sans")}`;
  return pen.measureText(text).width;
}

/** What a countdown or clock shows where none runs: the editor, the small pictures. */
export const example = (k: TitleTicking) => (k.kind === "clock" ? (k.seconds ? "09:30:00" : "09:30") : k.to === "minutes" ? fmtLeft(k.minutes * 60_000) : "5:00");

export const said = (l: TitleLayer, row: string[]) => {
  if (l.live) return example(l.live);
  const s = l.field != null ? row[l.field] ?? "" : l.text ?? "";
  return l.capitals ? s.toLocaleUpperCase() : s;
};

export interface Placed {
  x: number;
  w: number;
  /** words: smaller when they would not fit */
  size: number;
}
/** Where a part is with these words in it. Boxes grow with the words; words too long for
 *  their room get smaller, never cut off. */
export function placeOf(t: Pick<Title, "layers">, l: TitleLayer, row: string[], measure = wide): Placed {
  const fit = (o: TitleLayer) => {
    const w = measure(said(o, row), o);
    const room = Math.min(o.w, o.align === "center" ? o.w : STAGE.w - 60 - o.x);
    return { w: Math.min(w, room), k: w > room ? Math.max(0.35, room / w) : 1 };
  };
  if (l.kind === "text") return { x: l.x, w: l.w, size: (l.size ?? 50) * fit(l).k };
  if (!l.grow?.fields.length) return { x: l.x, w: l.w, size: 0 };
  const most = Math.max(0, ...t.layers.filter((o) => o.kind === "text" && o.field != null && l.grow!.fields.includes(o.field)).map((o) => fit(o).w));
  const w = most + l.grow.pad;
  return { x: l.grow.middle ? l.x + l.w / 2 - w / 2 : l.x, w, size: 0 };
}

/** A part whose words are all empty is not shown (a speaker without a role). */
export const isEmpty = (l: TitleLayer, row: string[]): boolean =>
  l.kind === "text" ? !said(l, row).trim() : !!l.grow && l.grow.fields.length > 0 && l.grow.fields.every((f) => !(row[f] ?? "").trim());

/** Which edge the title keeps to on a screen that is not 16:9: where its words are. */
export function anchor(t: Pick<Title, "layers">): "top" | "middle" | "bottom" {
  const words = t.layers.filter((l) => l.kind === "text");
  const of = words.length ? words : t.layers;
  const mid = of.reduce((n, l) => n + l.y + l.h / 2, 0) / Math.max(1, of.length);
  return mid > 660 ? "bottom" : mid < 420 ? "top" : "middle";
}

export const lasts = (t: Pick<Title, "layers">, dir: "in" | "out") => Math.max(0, ...t.layers.map((l) => l[dir].start + l[dir].len));

type Frame = Record<string, string | number>;
/** A movement as [hidden, shown]: of the part itself and of what is inside it. Words that
 *  rise "from behind" move inside their own frame, which cuts them off. */
export function frames(how: string, word: boolean): { outer?: [Frame, Frame]; inner?: [Frame, Frame] } {
  const open: Frame = { clipPath: "inset(-20% -20% -20% -20%)" };
  switch (how) {
    case "open-left":
    case "close-left":
      return { outer: [{ clipPath: "inset(0% 100% 0% 0%)" }, { clipPath: "inset(0% 0% 0% 0%)" }] };
    case "open-middle":
    case "close-middle":
      return { outer: [{ clipPath: "inset(0% 50% 0% 50%)" }, { clipPath: "inset(0% 0% 0% 0%)" }] };
    case "open-up":
    case "close-down":
      return { outer: [{ clipPath: "inset(100% 0% 0% 0%)" }, { clipPath: "inset(0% 0% 0% 0%)" }] };
    case "rise":
    case "sink":
      return word ? { outer: [{ clipPath: "inset(0% -20% 0% -20%)" }, { clipPath: "inset(0% -20% 0% -20%)" }], inner: [{ transform: "translateY(105%)" }, { transform: "translateY(0%)" }] } : { outer: [{ transform: "translateY(160%)", opacity: 0 }, { transform: "translateY(0%)", opacity: 1 }] };
    case "drop":
    case "lift":
      return word ? { outer: [{ clipPath: "inset(0% -20% 0% -20%)" }, { clipPath: "inset(0% -20% 0% -20%)" }], inner: [{ transform: "translateY(-105%)" }, { transform: "translateY(0%)" }] } : { outer: [{ transform: "translateY(-160%)", opacity: 0 }, { transform: "translateY(0%)", opacity: 1 }] };
    case "slide-left":
      return { outer: [{ transform: `translateX(${word ? u(-90) : u(-560)})`, opacity: 0 }, { transform: "translateX(0cqw)", opacity: 1 }] };
    case "slide-right":
      return { outer: [{ transform: `translateX(${word ? u(90) : u(560)})`, opacity: 0 }, { transform: "translateX(0cqw)", opacity: 1 }] };
    case "grow":
    case "shrink":
      return { outer: [{ transform: "scale(0)", ...open }, { transform: "scale(1)", ...open }] };
    default:
      return { outer: [{ opacity: 0 }, { opacity: 1 }] };
  }
}

const COMING = "cubic-bezier(.2, .75, .25, 1)";
const GOING = "cubic-bezier(.55, 0, .75, .35)";

/** Moves one drawn part in or out. Hidden until it starts, and (going out) after it ends. */
export function moveLayer(el: HTMLElement, l: TitleLayer, dir: "in" | "out", over?: { how: string; start: number; len: number }): Animation[] {
  const m = over ?? l[dir];
  const f = frames(m.how, l.kind === "text");
  const run = (node: Element | null, pair?: [Frame, Frame]) => {
    if (!node || !pair) return null;
    const [off, on] = pair;
    return node.animate(dir === "in" ? [off, on] : [on, off], { delay: m.start, duration: Math.max(1, m.len), easing: dir === "in" ? COMING : GOING, fill: "both" });
  };
  return [run(el, f.outer), run(el.firstElementChild, f.inner)].filter((a): a is Animation => !!a);
}

/** The parts that are different with other words. */
export const changed = (t: Pick<Title, "layers">, a: string[], b: string[]) => t.layers.filter((l) => l.kind === "text" && l.field != null && said(l, a) !== said(l, b));
/** What tells one line of the list from another: its words, without the scores. */
export const lineName = (t: Pick<Title, "numbers">, row: string[]) => row.filter((x, i) => x && !t.numbers?.includes(i)).join(", ");
/** Only scores are different. */
export const onlyScores = (t: Pick<Title, "numbers">, a: string[], b: string[]) => !!t.numbers?.length && a.every((x, i) => x === b[i] || t.numbers!.includes(i));

/** The words of one row from a pasted list: split at a tab (Excel), else at the first
 *  comma, semicolon or " - ". */
export function rowsFromText(text: string, fields: number): string[][] {
  return text
    .split(/\r?\n/)
    .map((x) => x.trim())
    .filter(Boolean)
    .map((line) => {
      let parts: string[];
      if (line.includes("\t")) parts = line.split("\t");
      else {
        const by = /\s[-–—]\s|[,;]/;
        parts = [];
        let rest = line;
        while (parts.length < fields - 1) {
          const m = by.exec(rest);
          if (!m) break;
          parts.push(rest.slice(0, m.index));
          rest = rest.slice(m.index + m[0].length);
        }
        parts.push(rest);
      }
      return Array.from({ length: fields }, (_, i) => (parts[i] ?? "").trim());
    });
}
export const textFromRows = (rows: string[][]) => rows.map((r) => (r.some((x, i) => i < r.length - 1 && /[,;]|\s[-–—]\s/.test(x)) ? r.join("\t") : r.filter((x, i) => x || i === 0).join(", "))).join("\n");

/** The NDI key cuts strong greens out of a see-through screen. */
export function greenPart(t: Pick<Title, "layers">): string | null {
  const strong = (c?: string | null) => {
    const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(c ?? "");
    if (!m) return false;
    const [r, g, b] = [1, 2, 3].map((i) => parseInt(m[i], 16));
    return g - Math.max(r, b) > 8;
  };
  return t.layers.find((l) => (l.kind === "text" ? strong(l.color) : [l.fill, l.fill2, ...(l.strips ?? [])].some(strong)))?.name ?? null;
}
