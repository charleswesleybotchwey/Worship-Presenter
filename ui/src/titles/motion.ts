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
  ["open-right", "Open from the right"],
  ["open-middle", "Open from the middle"],
  ["open-up", "Open upwards"],
  ["open-down", "Open downwards"],
  ["open-slant", "Open on a slant"],
  ["rise", "Rise from behind"],
  ["drop", "Drop from behind"],
  ["slide-left", "Slide in from the left"],
  ["slide-right", "Slide in from the right"],
  ["slide-up", "Slide up from below"],
  ["slide-down", "Slide down from above"],
  ["grow", "Grow"],
  ["pop", "Pop up"],
  ["widen", "Grow sideways"],
  ["raise", "Grow upwards"],
  ["big", "From large to its size"],
  ["turn", "Turn in"],
  ["flip", "Flip over"],
  ["blur", "Come into focus"],
  ["letters", "Letter by letter"],
  ["words", "Word by word"],
  ["type", "Typed"],
  ["fade", "Fade in"],
  ["none", "At once"],
];
export const GOES: [string, string][] = [
  ["close-left", "Close to the left"],
  ["close-right", "Close to the right"],
  ["close-middle", "Close to the middle"],
  ["close-down", "Close downwards"],
  ["close-up", "Close upwards"],
  ["close-slant", "Close on a slant"],
  ["sink", "Sink behind"],
  ["lift", "Rise away"],
  ["slide-left", "Slide out to the left"],
  ["slide-right", "Slide out to the right"],
  ["slide-down", "Slide down and away"],
  ["slide-up", "Slide up and away"],
  ["shrink", "Shrink"],
  ["pop", "Shrink quickly"],
  ["narrow", "Shrink sideways"],
  ["flatten", "Shrink downwards"],
  ["big", "Grow and fade"],
  ["turn", "Turn away"],
  ["flip", "Flip over"],
  ["blur", "Go out of focus"],
  ["letters", "Letter by letter"],
  ["words", "Word by word"],
  ["type", "Letters taken back"],
  ["fade", "Fade out"],
  ["none", "At once"],
];
/** Movements only words can make. */
export const WORDY = ["letters", "words", "type"];
export const EASES: [string, string][] = [
  ["smooth", "Smooth"],
  ["soft", "Soft at both ends"],
  ["quick", "Quick, then slow"],
  ["back", "A little past, then back"],
  ["bounce", "Bounce"],
  ["even", "The same speed all the way"],
];
/** While it shows. */
export const ROUNDS: [string, string, number][] = [
  ["pulse", "Pulse", 2400],
  ["breathe", "Fade a little and back", 3000],
  ["blink", "Blink", 1200],
  ["float", "Float up and down", 4000],
  ["sway", "Sway", 4000],
  ["spin", "Turn round and round", 12000],
  ["shine", "A shine passes over it", 5000],
  ["scroll", "Words run across", 16000],
];
export const nameOf = (how: string) => [...COMES, ...GOES].find(([k]) => k === how)?.[1] ?? how;

let pen: CanvasRenderingContext2D | null = null;
/** How wide words are, in 1920ths. */
type Cutter = { segment(s: string): Iterable<{ segment: string }> };
const Seg = (Intl as unknown as { Segmenter?: new () => Cutter }).Segmenter;
const cutter = Seg ? new Seg() : null;
/** The letters as they are read: an accent stays with its letter. */
export const letters = (s: string): string[] => (cutter ? [...cutter.segment(s)].map((x) => x.segment) : [...s]);

export function wide(text: string, l: Pick<TitleLayer, "font" | "size" | "weight" | "italic" | "spacing">): number {
  if (typeof document === "undefined") return text.length * (l.size ?? 50) * 0.55;
  pen ??= document.createElement("canvas").getContext("2d");
  if (!pen) return text.length * (l.size ?? 50) * 0.55;
  pen.font = `${l.italic ? "italic " : ""}${l.weight ?? 400} ${l.size ?? 50}px ${fontStack(l.font || "Noto Sans")}`;
  return pen.measureText(text).width + (l.spacing ?? 0) * letters(text).length;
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
/** The lines these words make in this width. */
export function linesOf(text: string, room: number, width: (s: string) => number): number {
  let n = 0;
  for (const par of text.split("\n")) {
    let line = "";
    n++;
    for (const w of par.split(/\s+/)) {
      const next = line ? `${line} ${w}` : w;
      if (line && width(next) > room) (n++, (line = w));
      else line = next;
    }
  }
  return n;
}
/** Words in several lines: as large as they can be in their space. */
function block(l: TitleLayer, words: string, measure: typeof wide): { w: number; k: number } {
  const size = l.size ?? 50;
  const full = measure(words.replace(/\n/g, " "), l);
  const longest = Math.max(0, ...words.split(/\s+/).map((w) => measure(w, l)));
  let k = longest > l.w ? l.w / longest : 1;
  while (k > 0.35 && linesOf(words, l.w / k, (s) => measure(s, l)) * size * k * (l.line_height ?? 1.2) > l.h) k *= 0.95;
  return { w: Math.min(full * k, l.w), k: Math.max(0.35, k) };
}

/** Where a part is with these words in it. Boxes grow with the words; words too long for
 *  their room get smaller, never cut off. */
export function placeOf(t: Pick<Title, "layers">, l: TitleLayer, row: string[], measure = wide): Placed {
  const fit = (o: TitleLayer) => {
    if (o.lines) return block(o, said(o, row), measure);
    // words that run across keep their size, however many
    if (o.round_way?.how === "scroll") return { w: o.w, k: 1 };
    const w = measure(said(o, row), o);
    const room = Math.min(o.w, o.align === "center" ? o.w : STAGE.w - 60 - o.x);
    return { w: Math.min(w, room), k: w > room ? Math.max(0.35, room / w) : 1 };
  };
  if (l.kind === "text") return { x: l.x, w: l.w, size: (l.size ?? 50) * fit(l).k };
  if (!l.grow?.fields.length) return { x: l.x, w: l.w, size: 0 };
  const most = Math.max(0, ...t.layers.filter((o) => o.kind === "text" && !o.hidden && o.field != null && l.grow!.fields.includes(o.field)).map((o) => fit(o).w));
  const w = most + l.grow.pad;
  return { x: l.grow.middle ? l.x + l.w / 2 - w / 2 : l.x, w, size: 0 };
}

/** A part whose words are all empty is not shown (a speaker without a role). */
export const isEmpty = (l: TitleLayer, row: string[]): boolean =>
  !!l.hidden || (l.kind === "text" ? !said(l, row).trim() : l.kind === "image" && l.field != null ? !picOf(l, row) && !initials(row, l.field) : !!l.grow && l.grow.fields.length > 0 && l.grow.fields.every((f) => !(row[f] ?? "").trim()));
/** Someone without a photo shows these: "Rev. Samuel Ofori" → "SO". */
export function initials(row: string[], photo: number): string {
  const who = row.find((x, i) => i !== photo && x.trim() && !x.startsWith("media:") && !/^\d+$/.test(x)) ?? "";
  const parts = who.split(/\s+/).filter((w) => w && !w.endsWith(".") && !/^(rev|dr|mr|mrs|ms|miss|madam|elder|pastor|prophet|apostle|bishop|deacon|deaconess|evangelist|prof|osofo|maame|papa|nana)$/i.test(w));
  const of = parts.length ? parts : who.split(/\s+/).filter(Boolean);
  return [of[0], of.length > 1 ? of[of.length - 1] : ""].map((w) => (w ? letters(w)[0].toLocaleUpperCase() : "")).join("");
}
/** The picture this part shows for this line: its own, or the design's. */
export const picOf = (l: TitleLayer, row: string[]) => (l.field != null && row[l.field]?.trim()) || l.src || "";

/** From the top of the picture to its foot: it also covers a screen that is taller. */
export const fullHeight = (l: Pick<TitleLayer, "kind" | "y" | "h" | "turn">) => l.kind !== "text" && !l.turn && l.y <= 0 && l.y + l.h >= STAGE.h;

/** Which edge the title keeps to on a screen that is not 16:9: where its words are. */
export function anchor(t: Pick<Title, "layers">): "top" | "middle" | "bottom" {
  if (t.layers.some((l) => !l.hidden && fullHeight(l))) return "middle";
  const words = t.layers.filter((l) => l.kind === "text" && !l.hidden);
  const of = words.length ? words : t.layers;
  const mid = of.reduce((n, l) => n + l.y + l.h / 2, 0) / Math.max(1, of.length);
  return mid > 660 ? "bottom" : mid < 420 ? "top" : "middle";
}

export const lasts = (t: Pick<Title, "layers">, dir: "in" | "out") => Math.max(0, ...t.layers.filter((l) => !l.hidden).map((l) => l[dir].start + l[dir].len));

type Frame = Record<string, string | number>;
/** A movement as [hidden, shown]: of the part itself and of what is inside it. Words that
 *  rise "from behind" move inside their own frame, which cuts them off. */
export function frames(how: string, word: boolean, by?: number): { outer?: [Frame, Frame]; inner?: [Frame, Frame] } {
  const open: Frame = { clipPath: "inset(-20% -20% -20% -20%)" };
  switch (how) {
    case "open-left":
    case "close-left":
      return { outer: [{ clipPath: "inset(0% 100% 0% 0%)" }, { clipPath: "inset(0% 0% 0% 0%)" }] };
    case "open-middle":
    case "close-middle":
      return { outer: [{ clipPath: "inset(0% 50% 0% 50%)" }, { clipPath: "inset(0% 0% 0% 0%)" }] };
    case "open-right":
    case "close-right":
      return { outer: [{ clipPath: "inset(0% 0% 0% 100%)" }, { clipPath: "inset(0% 0% 0% 0%)" }] };
    case "open-down":
    case "close-up":
      return { outer: [{ clipPath: "inset(0% 0% 100% 0%)" }, { clipPath: "inset(0% 0% 0% 0%)" }] };
    case "open-slant":
    case "close-slant":
      return { outer: [{ clipPath: "polygon(-40% -10%, -30% -10%, -40% 110%, -50% 110%)" }, { clipPath: "polygon(-40% -10%, 140% -10%, 130% 110%, -50% 110%)" }] };
    case "slide-up":
      return { outer: [{ transform: `translateY(${u(by ?? (word ? 70 : 300))})`, opacity: 0 }, { transform: "translateY(0cqw)", opacity: 1 }] };
    case "slide-down":
      return { outer: [{ transform: `translateY(${u(-(by ?? (word ? 70 : 300)))})`, opacity: 0 }, { transform: "translateY(0cqw)", opacity: 1 }] };
    case "pop":
      return { outer: [{ transform: "scale(.4)", opacity: 0 }, { transform: "scale(1)", opacity: 1 }] };
    case "widen":
    case "narrow":
      return { outer: [{ transform: "scaleX(0)" }, { transform: "scaleX(1)" }] };
    case "raise":
    case "flatten":
      return { outer: [{ transform: "translateY(50%) scaleY(0)" }, { transform: "translateY(0%) scaleY(1)" }] };
    case "big":
      return { outer: [{ transform: "scale(1.7)", opacity: 0 }, { transform: "scale(1)", opacity: 1 }] };
    case "turn":
      return { outer: [{ transform: "rotate(-90deg) scale(.6)", opacity: 0 }, { transform: "rotate(0deg) scale(1)", opacity: 1 }] };
    case "flip":
      return { outer: [{ transform: `perspective(${u(1200)}) rotateX(-90deg)`, opacity: 0 }, { transform: `perspective(${u(1200)}) rotateX(0deg)`, opacity: 1 }] };
    case "blur":
      return { outer: [{ filter: `blur(${u(24)})`, opacity: 0 }, { filter: `blur(${u(0)})`, opacity: 1 }] };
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
      return { outer: [{ transform: `translateX(${u(-(by ?? (word ? 90 : 560)))})`, opacity: 0 }, { transform: "translateX(0cqw)", opacity: 1 }] };
    case "slide-right":
      return { outer: [{ transform: `translateX(${u(by ?? (word ? 90 : 560))})`, opacity: 0 }, { transform: "translateX(0cqw)", opacity: 1 }] };
    case "grow":
    case "shrink":
      return { outer: [{ transform: "scale(0)", ...open }, { transform: "scale(1)", ...open }] };
    default:
      return { outer: [{ opacity: 0 }, { opacity: 1 }] };
  }
}

const COMING = "cubic-bezier(.2, .75, .25, 1)";
const GOING = "cubic-bezier(.55, 0, .75, .35)";
const BOUNCE = "linear(0, .0157 5.4%, .063 10.9%, .25 21.8%, 1 43.6%, .81 54.5%, .75 63.6%, .81 72.7%, 1 87.3%, .985 91%, .984 93.6%, 1)";
/** The curve of a movement; one that goes out runs the coming one backwards. */
export function curve(ease: string | undefined, how: string, dir: "in" | "out"): string {
  const inn = dir === "in";
  switch (ease ?? (how === "pop" ? "back" : how === "letters" || how === "words" ? "smooth" : "")) {
    case "soft":
      return "cubic-bezier(.5, 0, .2, 1)";
    case "quick":
      return inn ? "cubic-bezier(.05, .9, .1, 1)" : "cubic-bezier(.9, 0, .95, .1)";
    case "back":
      return inn ? "cubic-bezier(.3, 1.5, .5, 1)" : "cubic-bezier(.5, 0, .7, -.5)";
    case "bounce":
      return inn ? BOUNCE : GOING;
    case "even":
      return "linear";
    default:
      return inn ? COMING : GOING;
  }
}

/** Moves one drawn part in or out. Hidden until it starts, and (going out) after it ends. */
export function moveLayer(el: HTMLElement, l: TitleLayer, dir: "in" | "out", over?: { how: string; start: number; len: number }): Animation[] {
  const m: { how: string; start: number; len: number; ease?: string; by?: number } = over ?? l[dir];
  const inn = dir === "in";
  if (WORDY.includes(m.how)) {
    const chars = [...el.querySelectorAll<HTMLElement>(".ttl__ch")];
    if (chars.length) {
      // one after another, all within the movement's time
      const at = (c: HTMLElement) => Number(m.how === "words" ? c.dataset.w : c.dataset.c) || 0;
      const last = Math.max(1, ...chars.map(at));
      const typed = m.how === "type";
      const each = typed ? 1 : Math.max(120, m.len * (last < 3 ? 0.7 : 0.45));
      const gap = Math.max(0, m.len - each) / last;
      const off: Keyframe = typed ? { opacity: 0 } : { opacity: 0, transform: `translateY(${m.how === "words" ? 45 : 70}%)` };
      const on: Keyframe = typed ? { opacity: 1 } : { opacity: 1, transform: "translateY(0%)" };
      const easing = typed ? "step-end" : curve(m.ease, m.how, dir);
      return chars.map((c) => c.animate(inn ? [off, on] : [on, off], { delay: m.start + (typed && !inn ? last - at(c) : at(c)) * gap, duration: each, easing, fill: "both" }));
    }
  }
  const f = frames(m.how, l.kind === "text", m.by);
  const run = (node: Element | null, pair?: [Frame, Frame]) => {
    if (!node || !pair) return null;
    const [off, on] = pair;
    return node.animate(inn ? [off, on] : [on, off], { delay: m.start, duration: Math.max(1, m.len), easing: m.how === "none" ? "step-start" : curve(m.ease, m.how, dir), fill: "both" });
  };
  return [run(el, f.outer), run(el.firstElementChild, f.inner)].filter((a): a is Animation => !!a);
}

/** The parts that are different with other words. */
export const changed = (t: Pick<Title, "layers">, a: string[], b: string[]) => t.layers.filter((l) => l.field != null && (l.kind === "text" ? said(l, a) !== said(l, b) : l.kind === "image" && picOf(l, a) !== picOf(l, b)));
/** What tells one line of the list from another: its words, without the scores and pictures. */
export const lineName = (t: Pick<Title, "numbers" | "pictures">, row: string[]) => row.filter((x, i) => x && !t.numbers?.includes(i) && !t.pictures?.includes(i)).join(", ");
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
  return t.layers.find((l) => !l.hidden && [l.edge?.width ? l.edge.color : null, ...(l.kind === "text" ? [l.color, l.color2] : l.kind === "box" ? (l.strips?.length ? l.strips : [l.fill, l.fill2]) : [])].some(strong))?.name ?? null;
}
