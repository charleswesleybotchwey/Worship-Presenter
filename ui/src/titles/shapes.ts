import type { TitleLayer } from "../api";

// The shapes a part of a title can have (SHAPES in wp-core/src/titles.rs), as corners in
// the part's own size. A picture can be cut to any of them.

export const SHAPES: [string, string][] = [
  ["rect", "Rectangle"],
  ["oval", "Circle or oval"],
  ["slant", "Leaning right"],
  ["slant-back", "Leaning left"],
  ["slope", "Slanted end"],
  ["slope-start", "Slanted start"],
  ["trapezoid", "Narrow at the top"],
  ["arrow", "Arrow"],
  ["chevron", "Arrow with a tail"],
  ["flag", "Flag"],
  ["ribbon", "Ribbon"],
  ["cut", "Cut corners"],
  ["hexagon", "Hexagon"],
  ["diamond", "Diamond"],
  ["triangle", "Triangle"],
  ["wave", "Wave on top"],
  ["cross", "Cross"],
];
export const hasCut = (shape?: string | null) => !!shape && !["rect", "oval", "diamond", "triangle"].includes(shape);
/** A depth that looks right for a part of this size, until another is chosen. */
export const cutFor = (l: Pick<TitleLayer, "shape" | "w" | "h">) => Math.round(l.shape === "cross" ? Math.min(l.w, l.h) * 0.3 : l.shape === "wave" ? l.h * 0.25 : l.h * (l.shape === "cut" ? 0.25 : 0.4));

/** The corners, or null for a rectangle or oval (drawn without them). */
export function corners(shape: string | null | undefined, w: number, h: number, depth: number): [number, number][] | null {
  const c = Math.max(0, Math.min(depth, shape === "cut" ? Math.min(w, h) / 2 : shape === "hexagon" || shape === "trapezoid" ? w / 2 : w));
  switch (shape) {
    case "slant":
      return [[c, 0], [w, 0], [w - c, h], [0, h]];
    case "slant-back":
      return [[0, 0], [w - c, 0], [w, h], [c, h]];
    case "slope":
      return [[0, 0], [w, 0], [w - c, h], [0, h]];
    case "slope-start":
      return [[c, 0], [w, 0], [w, h], [0, h]];
    case "trapezoid":
      return [[c, 0], [w - c, 0], [w, h], [0, h]];
    case "arrow":
      return [[0, 0], [w - c, 0], [w, h / 2], [w - c, h], [0, h]];
    case "chevron":
      return [[0, 0], [w - c, 0], [w, h / 2], [w - c, h], [0, h], [c, h / 2]];
    case "flag":
      return [[0, 0], [w, 0], [w - c, h / 2], [w, h], [0, h]];
    case "ribbon":
      return [[0, 0], [w, 0], [w - c, h / 2], [w, h], [0, h], [c, h / 2]];
    case "cut":
      return [[c, 0], [w - c, 0], [w, c], [w, h - c], [w - c, h], [c, h], [0, h - c], [0, c]];
    case "hexagon":
      return [[c, 0], [w - c, 0], [w, h / 2], [w - c, h], [c, h], [0, h / 2]];
    case "diamond":
      return [[w / 2, 0], [w, h / 2], [w / 2, h], [0, h / 2]];
    case "triangle":
      return [[w / 2, 0], [w, h], [0, h]];
    case "wave": {
      const top = Array.from({ length: 49 }, (_, i): [number, number] => [(w * i) / 48, (Math.min(c, h) / 2) * (1 + Math.sin((i / 48) * Math.PI * 3))]);
      return [...top, [w, h], [0, h]];
    }
    case "cross": {
      const a = Math.min(depth, w, h) / 2;
      const y = Math.max(a, h * 0.34);
      return [[w / 2 - a, 0], [w / 2 + a, 0], [w / 2 + a, y - a], [w, y - a], [w, y + a], [w / 2 + a, y + a], [w / 2 + a, h], [w / 2 - a, h], [w / 2 - a, y + a], [0, y + a], [0, y - a], [w / 2 - a, y - a]];
    }
    default:
      return null;
  }
}

const n2 = (n: number) => Math.round(n * 100) / 100;
export const asPoints = (p: [number, number][]) => p.map(([x, y]) => `${n2(x)},${n2(y)}`).join(" ");
export const asClip = (p: [number, number][], w: number, h: number) => `polygon(${p.map(([x, y]) => `${n2((x / w) * 100)}% ${n2((y / h) * 100)}%`).join(", ")})`;

/** Where a CSS angle's blend begins and ends in a box, for an SVG gradient. */
export function blendLine(angle: number, w: number, h: number) {
  const a = (angle * Math.PI) / 180;
  const half = (Math.abs(w * Math.sin(a)) + Math.abs(h * Math.cos(a))) / 2;
  const [dx, dy] = [Math.sin(a) * half, -Math.cos(a) * half];
  return { x1: w / 2 - dx, y1: h / 2 - dy, x2: w / 2 + dx, y2: h / 2 + dy };
}

/** A woven cloth of these colours as a tile: blocks of upright threads beside blocks of
 *  level ones, our own drawing. */
export function weave(colors: string[]): string {
  const c = (i: number) => colors[i % colors.length].replace(/#/g, "%23");
  const r = (x: number, y: number, w: number, h: number, f: string) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${f}"/>`;
  let s = "";
  for (const [bx, by, up] of [[0, 0, 1], [40, 0, 0], [0, 40, 0], [40, 40, 1]] as const) {
    s += r(bx, by, 40, 40, up ? c(0) : c(colors.length - 1));
    for (let i = 0; i < 3; i++) s += up ? r(bx + 4 + i * 12, by, 7, 40, c(1 + i)) : r(bx, by + 4 + i * 12, 40, 7, c(i));
  }
  return `url("data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 80 80'>${s.replace(/"/g, "'")}</svg>")`;
}
