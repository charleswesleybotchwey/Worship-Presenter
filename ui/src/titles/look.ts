import type { Title, TitleLayer } from "../api";
import { COMES, GOES, WORDY, STAGE, fullHeight } from "./motion";
import { outline } from "./edit";

// What is done to a whole title at once: its colours, how it moves, its size and place.

export interface Colours {
  key: string;
  name: string;
  /** "brand:1" follows the brand kit */
  main: string;
  accent: string;
  light: string;
  dark: string;
}
export const COLOURS: Colours[] = [
  { key: "brand", name: "Your brand", main: "brand:1", accent: "brand:2", light: "#ffffff", dark: "#0d1424" },
  { key: "navy", name: "Navy and gold", main: "#14233f", accent: "#e2a62b", light: "#ffffff", dark: "#17120a" },
  { key: "wine", name: "Wine and cream", main: "#6d1a36", accent: "#f0dcb0", light: "#fffaf0", dark: "#3a0d1c" },
  { key: "royal", name: "Royal purple", main: "#3c1f6e", accent: "#f2b84b", light: "#ffffff", dark: "#1d0f38" },
  { key: "sky", name: "Blue and white", main: "#1d5fbf", accent: "#e8f1ff", light: "#ffffff", dark: "#0e2a55" },
  { key: "sunset", name: "Sunset", main: "#8f2d56", accent: "#ff9b54", light: "#fff7f0", dark: "#35101f" },
  { key: "earth", name: "Earth", main: "#4a2c17", accent: "#e0a126", light: "#fff6e2", dark: "#1d1108" },
  { key: "sea", name: "Deep sea", main: "#0f4c5c", accent: "#fb8b24", light: "#ffffff", dark: "#06242c" },
  { key: "red", name: "Red and black", main: "#17171a", accent: "#e0322b", light: "#ffffff", dark: "#0c0c0e" },
  { key: "rose", name: "Rose", main: "#b83263", accent: "#ffe1ea", light: "#ffffff", dark: "#4a0f26" },
  { key: "paper", name: "White", main: "#ffffff", accent: "#2c62d4", light: "#ffffff", dark: "#14203a" },
  { key: "stone", name: "Grey", main: "#2f3640", accent: "#cfd6df", light: "#ffffff", dark: "#14181d" },
];

type Rgb = [number, number, number];
const rgb = (c: string): Rgb => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)) as Rgb;
/** #rrggbb and what follows it (its opacity); a brand colour stays whole. */
const split = (c: string): [string, string] => (/^#[0-9a-f]{6}/i.test(c) ? [c.slice(0, 7).toLowerCase(), c.slice(7)] : c.startsWith("brand:") ? [c.slice(0, 7), c.slice(7)] : [c, ""]);
/** A colour with this opacity ("80"). */
const thin = (c: string, a: string) => (!a ? c : c.startsWith("brand:") ? `${c}/${a.replace("/", "")}` : c + a.replace("/", ""));
const light = (c: string) => {
  const [r, g, b] = rgb(c).map((n) => ((n /= 255), n <= 0.03928 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export const contrast = (a: string, b: string) => {
  const [x, y] = [light(a), light(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};
const strength = (c: string) => {
  const v = rgb(c);
  return (Math.max(...v) - Math.min(...v)) / 255;
};
const blend = (a: string, b: string, n: number) => `#${rgb(a).map((x, i) => Math.round(x + (rgb(b)[i] - x) * n).toString(16).padStart(2, "0")).join("")}`;

const COLOUR_KEYS = ["fill", "fill2", "color", "color2"] as const;
/** The same title with each of its colours passed through `f`. */
function painted(t: Title, f: (c: string, l: TitleLayer) => string): Title {
  return {
    ...t,
    layers: t.layers.map((l) => {
      const n = { ...l };
      for (const k of COLOUR_KEYS) if (n[k]) n[k] = f(n[k]!, l);
      if (n.strips?.length) n.strips = n.strips.map((c) => f(c, l));
      if (n.edge) n.edge = { ...n.edge, color: f(n.edge.color, l) };
      if (n.shade) n.shade = { ...n.shade, color: f(n.shade.color, l) };
      return n;
    }),
  };
}
/** The colours used, once each, the largest first. Shadows are left out. */
export function coloursOf(t: Pick<Title, "layers">): string[] {
  const n = new Map<string, number>();
  const add = (c: string | null | undefined, much: number) => {
    if (!c) return;
    const [base, a] = split(c);
    if (/^(00|0)$/.test(a)) return;
    n.set(base, (n.get(base) ?? 0) + much);
  };
  for (const l of t.layers) {
    if (l.hidden) continue;
    const area = l.w * l.h;
    if (l.kind === "text") add(l.color, 3000), add(l.color2, 2000);
    else if (l.kind === "box") l.strips?.length ? l.strips.forEach((c) => add(c, area / l.strips!.length)) : (add(l.fill, area), add(l.fill2, area / 2));
    if (l.edge?.width) add(l.edge.color, 1000);
  }
  return [...n].sort((a, b) => b[1] - a[1]).map(([c]) => c);
}
/** One colour changed wherever it is, each place keeping its own opacity. */
export const swapColour = (t: Title, from: string, to: string): Title =>
  painted(t, (c) => {
    const [base, a] = split(c);
    return base === from ? thin(split(to)[0], a || split(to)[1]) : c;
  });

/** Dresses a title in a set of colours: large boxes take the main one, smaller ones the
 *  accent, whites stay white, and words what can be read on what is behind them.
 *  `real`: a brand colour as it is now. */
export function dress(t: Title, set: Colours, real: (c: string) => string = (c) => c): Title {
  const isLight = (c: string) => c.startsWith("#") && light(c) > 0.7 && strength(c) < 0.22;
  // the colours of the boxes by size, whites apart
  const boxes = coloursOf({ layers: t.layers.filter((l) => l.kind === "box") }).filter((c) => !isLight(real(c)));
  const [main, accent] = [real(set.main), real(set.accent)];
  const more = [set.main, set.accent, blend(accent, "#ffffff", 0.4), blend(main, light(main) > 0.4 ? "#000000" : "#ffffff", 0.22), blend(accent, "#000000", 0.35)];
  const all = t.layers.filter((l) => l.kind === "box" && !l.hidden);
  const whites = all.some((l) => l.fill && isLight(split(real(l.fill))[0]) && l.w * l.h > 12000);
  // a white set beside white boxes, or only thin lines: the accent leads
  if ((light(main) > 0.6 && whites) || !all.some((l) => l.w * l.h > 12000)) more.splice(0, 2, set.accent, light(main) > 0.6 ? set.dark : set.main);
  const white = light(main) > 0.6 ? blend(main, "#000000", 0.06) : set.light;
  const role = new Map(boxes.map((c, i) => [c, more[Math.min(i, more.length - 1)]]));
  const paintBox = (c: string) => {
    const [base, a] = split(c);
    return thin(role.get(base) ?? (isLight(real(base)) ? white : base), a);
  };
  const next = painted(t, (c, l) => (l.kind === "text" ? c : l.kind === "image" ? set.accent : paintBox(c)));
  // a blend goes from its colour to a shade of the same, so that the words stay readable
  next.layers = next.layers.map((l, i) => {
    const was = t.layers[i];
    if (l.kind !== "box" || !l.fill || !l.fill2 || !was.fill2 || was.strips?.length) return l;
    const [a, b] = [split(real(was.fill!)), split(real(was.fill2))];
    const now = split(l.fill)[0];
    return { ...l, fill2: thin(a[0] === b[0] ? now : light(b[0]) > light(a[0]) && light(real(now)) < 0.12 ? blend(real(now), "#ffffff", 0.16) : blend(real(now), "#000000", light(real(now)) > 0.6 ? 0.09 : 0.42), b[1]) };
  });
  // shadows stay dark; a glow takes the accent
  next.layers = next.layers.map((l, i) => {
    const was = t.layers[i].shade;
    return was ? { ...l, shade: { ...was, color: was.x || was.y || strength(split(was.color)[0].startsWith("#") ? split(was.color)[0] : "#000000") < 0.2 ? was.color : thin(split(accent)[0], split(was.color)[1]) } } : l;
  });
  next.layers = next.layers.map((l, i) => {
    if (l.kind !== "text" || !l.color) return l;
    const [cx, cy] = [l.align === "center" ? l.x + l.w / 2 : l.align === "right" ? l.x + l.w - 60 : l.x + 60, l.y + l.h / 2];
    const under = next.layers.slice(0, i).reverse().find((b) => {
      const a = split(b.fill ?? "")[1].replace("/", "");
      return b.kind === "box" && !b.hidden && !b.strips?.length && b.fill && (!a || parseInt(a, 16) > 110) && cx >= b.x && cx <= b.x + b.w && cy >= b.y && cy <= b.y + b.h;
    });
    const was = split(real(l.color))[0];
    const tinted = was.startsWith("#") && (strength(was) > 0.16 || l === next.layers.find((x) => x.kind === "text" && x.color !== l.color && (x.size ?? 0) > (l.size ?? 0)));
    // over the picture itself: light words, the smaller ones tinted
    const back = under ? split(real(under.fill!))[0] : "#1c1c1c";
    const ink = contrast(set.light, back) >= contrast(set.dark, back) ? set.light : set.dark;
    const best = tinted && contrast(accent, back) >= 4.2 ? set.accent : tinted && contrast(main, back) >= 4.5 && light(main) < 0.6 ? set.main : ink;
    return { ...l, color: thin(best, split(l.color)[1]), color2: l.color2 ? thin(tinted ? ink : contrast(accent, back) > 3 ? set.accent : ink, "") : l.color2 };
  });
  return next;
}

// ---------- movement of the whole ----------

export const STYLES: { key: string; name: string; box: [string, string]; words: [string, string]; gap: number; len: number; ease?: string }[] = [
  { key: "calm", name: "Calm", box: ["fade", "fade"], words: ["fade", "fade"], gap: 120, len: 700, ease: "soft" },
  { key: "open", name: "Open out", box: ["open-left", "close-left"], words: ["rise", "fade"], gap: 130, len: 560 },
  { key: "middle", name: "From the middle", box: ["open-middle", "close-middle"], words: ["grow", "fade"], gap: 130, len: 560 },
  { key: "slide", name: "Slide", box: ["slide-left", "slide-left"], words: ["slide-left", "slide-left"], gap: 90, len: 620, ease: "quick" },
  { key: "up", name: "From below", box: ["slide-up", "slide-down"], words: ["slide-up", "slide-down"], gap: 90, len: 600 },
  { key: "pop", name: "Lively", box: ["pop", "pop"], words: ["pop", "pop"], gap: 110, len: 520 },
  { key: "slant", name: "On a slant", box: ["open-slant", "close-slant"], words: ["open-slant", "close-slant"], gap: 110, len: 640 },
  { key: "focus", name: "Into focus", box: ["fade", "fade"], words: ["blur", "blur"], gap: 140, len: 760, ease: "soft" },
  { key: "letters", name: "Letter by letter", box: ["open-left", "close-left"], words: ["letters", "fade"], gap: 140, len: 700 },
  { key: "typed", name: "Typed", box: ["open-left", "close-left"], words: ["type", "type"], gap: 160, len: 800 },
  { key: "cut", name: "At once", box: ["none", "none"], words: ["none", "none"], gap: 0, len: 60 },
];
/** The parts in the order they come in now, moved in this style. */
export function restyle(t: Title, key: string): Title {
  const s = STYLES.find((x) => x.key === key)!;
  const order = [...t.layers].filter((l) => !l.hidden).sort((a, b) => a.in.start - b.in.start);
  const boxes = order.filter((l) => l.kind !== "text").length;
  const last = Math.max(0, ...order.map((_, i) => i));
  return {
    ...t,
    layers: t.layers.map((l) => {
      const word = l.kind === "text";
      const i = Math.max(0, order.indexOf(l));
      // a background for the whole screen only fades
      const pair = fullHeight(l) && l.w >= STAGE.w ? (["fade", "fade"] as const) : word ? s.words : s.box;
      const start = Math.min(2400, Math.round(i * s.gap * (last > 8 ? 8 / last : 1)) + (word && boxes && s.gap ? 120 : 0));
      const len = word && WORDY.includes(pair[0]) ? s.len : Math.min(s.len, 760);
      const ease = s.ease ? { ease: s.ease } : {};
      return { ...l, in: { how: pair[0], start, len, ...ease }, out: { how: pair[1], start: word || !s.gap ? 0 : 160, len: s.gap ? (word ? Math.min(300, s.len) : 400) : 60, ...ease } };
    }),
  };
}
/** Everything quicker or slower: 1 as it is, 2 half as fast. */
export function pace(t: Title, k: number): Title {
  const lim = (n: number, most: number) => Math.max(0, Math.min(most, Math.round(n * k)));
  const m = <M extends { start: number; len: number }>(x: M): M => ({ ...x, start: lim(x.start, 3000), len: Math.max(60, lim(x.len, 2000)) });
  return { ...t, layers: t.layers.map((l) => ({ ...l, in: m(l.in), out: m(l.out) })) };
}
export const known = (how: string, dir: "in" | "out") => (dir === "in" ? COMES : GOES).some(([k]) => k === how);

// ---------- size and place of the whole ----------

/** The room the title takes, without backgrounds that fill the screen. */
export function bounds(t: Title, row: string[]) {
  const of = t.layers.filter((l) => !l.hidden && !(l.kind !== "text" && l.w >= STAGE.w));
  const r = (of.length ? of : t.layers).map((l) => outline(t, l, row));
  const [x, y] = [Math.min(...r.map((o) => o.x)), Math.min(...r.map((o) => o.y))];
  return { x, y, w: Math.max(...r.map((o) => o.x + o.w)) - x, h: Math.max(...r.map((o) => o.y + o.h)) - y };
}
const whole = (l: TitleLayer) => l.kind !== "text" && l.w >= STAGE.w && l.h >= STAGE.h;
/** Everything `k` times as large, about the corner it sits in. */
export function resizeAll(t: Title, k: number, row: string[]): Title {
  const b = bounds(t, row);
  const [ax, ay] = [b.x + b.w / 2 > 1150 ? b.x + b.w : b.x + b.w / 2 < 770 ? b.x : b.x + b.w / 2, b.y + b.h / 2 > 600 ? b.y + b.h : b.y + b.h / 2 < 480 ? b.y : b.y + b.h / 2];
  const n = (v: number) => Math.round(v * k * 10) / 10;
  return {
    ...t,
    layers: t.layers.map((l) =>
      whole(l)
        ? l
        : {
            ...l,
            x: Math.round(ax + (l.x - ax) * k), y: Math.round(ay + (l.y - ay) * k), w: Math.max(1, Math.round(l.w * k)), h: Math.max(1, Math.round(l.h * k)),
            ...(l.size ? { size: n(l.size) } : {}), ...(l.round ? { round: n(l.round) } : {}), ...(l.cut ? { cut: n(l.cut) } : {}), ...(l.corners ? { corners: l.corners.map(n) } : {}), ...(l.spacing ? { spacing: n(l.spacing) } : {}), ...(l.strip ? { strip: Math.max(4, n(l.strip)) } : {}),
            ...(l.edge ? { edge: { ...l.edge, width: n(l.edge.width) } } : {}), ...(l.shade ? { shade: { ...l.shade, x: n(l.shade.x), y: n(l.shade.y), blur: n(l.shade.blur) } } : {}), ...(l.grow ? { grow: { ...l.grow, pad: n(l.grow.pad) } } : {}),
          },
    ),
  };
}
/** The whole to one of nine places: -1, 0, 1 across and down, clear of the edges. */
export function placeAll(t: Title, across: -1 | 0 | 1, down: -1 | 0 | 1, row: string[]): Title {
  const b = bounds(t, row);
  const [mx, my] = [110, 76];
  const dx = Math.round((across < 0 ? mx : across > 0 ? STAGE.w - mx - b.w : (STAGE.w - b.w) / 2) - b.x);
  const dy = Math.round((down < 0 ? my : down > 0 ? STAGE.h - my - b.h : (STAGE.h - b.h) / 2) - b.y);
  return { ...t, layers: t.layers.map((l) => (whole(l) ? l : { ...l, x: l.kind !== "text" && l.w >= STAGE.w ? l.x : l.x + dx, y: l.y + dy })) };
}

// ---------- several parts at once ----------

export type Line = "left" | "center" | "right" | "top" | "middle" | "bottom" | "across" | "down";
/** Lines parts up with each other, or one part with the picture; "across" and "down" leave
 *  the same room between them. */
export function lineUp(t: Title, ids: string[], how: Line, row: string[]): Title {
  const at = new Map(t.layers.filter((l) => ids.includes(l.id)).map((l) => [l.id, outline(t, l, row)]));
  const r = [...at.values()];
  if (!r.length) return t;
  const [x0, y0, x1, y1] = r.length > 1 ? [Math.min(...r.map((o) => o.x)), Math.min(...r.map((o) => o.y)), Math.max(...r.map((o) => o.x + o.w)), Math.max(...r.map((o) => o.y + o.h))] : [0, 0, STAGE.w, STAGE.h];
  const to = new Map<string, [number, number]>();
  if (how === "across" || how === "down") {
    if (r.length < 3) return t;
    const [p, s] = how === "across" ? (["x", "w"] as const) : (["y", "h"] as const);
    const list = [...at].sort((a, b) => a[1][p] - b[1][p]);
    const room = ((how === "across" ? x1 - x0 : y1 - y0) - r.reduce((n, o) => n + o[s], 0)) / (r.length - 1);
    let go = how === "across" ? x0 : y0;
    for (const [id, o] of list) to.set(id, how === "across" ? [go - o.x, 0] : [0, go - o.y]), (go += o[s] + room);
  } else
    for (const [id, o] of at)
      to.set(id, how === "left" ? [x0 - o.x, 0] : how === "right" ? [x1 - o.x - o.w, 0] : how === "center" ? [(x0 + x1 - o.w) / 2 - o.x, 0] : how === "top" ? [0, y0 - o.y] : how === "bottom" ? [0, y1 - o.y - o.h] : [0, (y0 + y1 - o.h) / 2 - o.y]);
  return { ...t, layers: t.layers.map((l) => (to.has(l.id) ? { ...l, x: Math.round(l.x + to.get(l.id)![0]), y: Math.round(l.y + to.get(l.id)![1]) } : l)) };
}

/** What "Copy look" takes from a part. */
const LOOK: Record<TitleLayer["kind"], (keyof TitleLayer)[]> = {
  text: ["font", "size", "weight", "italic", "capitals", "color", "color2", "angle", "spacing", "edge", "shade", "shadow", "underline", "line_height"],
  box: ["fill", "fill2", "angle", "strips", "strip_way", "strip", "round", "corners", "shape", "cut", "edge", "shade", "opacity"],
  image: ["fit", "round", "corners", "shape", "cut", "edge", "shade", "opacity"],
};
export const takeLook = (l: TitleLayer): { kind: TitleLayer["kind"]; look: Partial<TitleLayer> } => ({ kind: l.kind, look: Object.fromEntries(LOOK[l.kind].map((k) => [k, structuredClone(l[k])])) });
export const giveLook = (l: TitleLayer, from: ReturnType<typeof takeLook>): TitleLayer => (l.kind === from.kind ? { ...l, ...structuredClone(from.look) } : { ...l, ...Object.fromEntries(["edge", "shade", "opacity"].filter((k) => k in from.look).map((k) => [k, from.look[k as keyof TitleLayer]])) });
