import { memo } from "react";
import { currentBrand, resolveBrand } from "./brand";
import type { ArtSpec, Theme } from "./types";

// Backgrounds drawn by the app, our own work: any colours, no files, and they can move
// slowly. Each is a few flat pictures (SVG) laid over each other; only whole pictures are
// moved, which the graphics card does, so a drawn background costs far less than a video.

interface Colours {
  deep: string;
  mid: string;
  glow: string;
  accent: string;
  /** light backgrounds (paper, white) are shaded, dark ones lit */
  light: boolean;
}
interface Sheet {
  svg: (c: Colours) => string;
  /** drift | sway | breathe | turn | rise, and the seconds for one way */
  move?: [string, number];
}
export interface ArtDef {
  key: string;
  name: string;
  /** what must stay in sight on a screen less wide than 16:9 */
  keep?: "left" | "right";
  sheets: Sheet[];
}

const W = 1600;
const H = 900;
const num = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
export const mix = (a: string, b: string, n: number) => `#${num(a).map((x, i) => Math.round(x + (num(b)[i] - x) * n).toString(16).padStart(2, "0")).join("")}`;
export const lightness = (c: string) => {
  const [r, g, b] = num(c).map((n) => ((n /= 255), n <= 0.03928 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
/** The same "chance" every time, so a background never changes by itself. */
const dice = (seed: number) => () => ((seed = (seed * 16807) % 2147483647), seed / 2147483647);
const f = (n: number) => Math.round(n * 10) / 10;

let ids = 0;
/** A soft light: strong in its middle, nothing at its edge. */
const light = (x: number, y: number, rx: number, ry: number, c: string, o: number) => {
  const id = `g${++ids}`;
  return `<radialGradient id="${id}"><stop offset="0" stop-color="${c}" stop-opacity="${o}"/><stop offset=".35" stop-color="${c}" stop-opacity="${f(o * 62) / 100}"/><stop offset=".7" stop-color="${c}" stop-opacity="${f(o * 18) / 100}"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></radialGradient><ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="url(#${id})"/>`;
};
const base = (from: string, to: string, angle = 160) => {
  const id = `g${++ids}`;
  const a = (angle * Math.PI) / 180;
  const [dx, dy] = [Math.sin(a) / 2, -Math.cos(a) / 2];
  return `<linearGradient id="${id}" x1="${f((0.5 - dx) * 100)}%" y1="${f((0.5 - dy) * 100)}%" x2="${f((0.5 + dx) * 100)}%" y2="${f((0.5 + dy) * 100)}%"><stop offset="0" stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient><rect x="-200" y="-200" width="2000" height="1300" fill="url(#${id})"/>`;
};
/** A dark (or on paper, tinted) edge all round, which keeps the eye on the words. */
const edges = (c: Colours, o = 0.5) => {
  const id = `g${++ids}`;
  return `<radialGradient id="${id}" cx=".5" cy=".5" r=".72"><stop offset=".45" stop-color="${c.light ? c.mid : "#000"}" stop-opacity="0"/><stop offset="1" stop-color="${c.light ? c.mid : "#000"}" stop-opacity="${o}"/></radialGradient><rect x="-200" y="-200" width="2000" height="1300" fill="url(#${id})"/>`;
};
const poly = (p: number[][], fill: string, o = 1) => `<polygon points="${p.map(([x, y]) => `${f(x)},${f(y)}`).join(" ")}" fill="${fill}" fill-opacity="${o}"/>`;
/** A smooth line of hills or water from side to side, filled to the foot. */
const ridge = (y: number, high: number, waves: number, phase: number, fill: string, o = 1, rough = 0, seed = 7) => {
  const r = dice(seed);
  const p: number[][] = [];
  for (let i = 0; i <= 80; i++) {
    const x = -160 + (i / 80) * 1920;
    p.push([x, y - high * (0.6 * Math.sin((i / 80) * Math.PI * waves + phase) + 0.4 * Math.sin((i / 80) * Math.PI * waves * 2.3 + phase * 2)) - (rough ? r() * rough : 0)]);
  }
  return poly([...p, [1800, 1100], [-200, 1100]], fill, o);
};
const cross = (x: number, y: number, h: number, fill: string, o = 1) => {
  const t = h * 0.085;
  const w = h * 0.31;
  const arm = y + h * 0.3;
  return `<path d="M${f(x - t / 2)} ${f(y)}h${f(t)}v${f(arm - y)}h${f(w - t / 2)}v${f(t)}h${f(-(w - t / 2))}V${f(y + h)}h${f(-t)}V${f(arm + t)}h${f(-(w - t / 2))}v${f(-t)}h${f(w - t / 2)}z" fill="${fill}" fill-opacity="${o}"/>`;
};
/** Adinkrahene: three rings, one in another. */
const adinkrahene = (x: number, y: number, r: number, c: string) => [1, 0.62, 0.24].map((k) => `<circle cx="${f(x)}" cy="${f(y)}" r="${f(r * k)}" fill="${k < 0.3 ? c : "none"}" stroke="${c}" stroke-width="${f(r * 0.13)}"/>`).join("");
/** Nsoromma: the star. */
const nsoromma = (x: number, y: number, r: number, c: string) =>
  poly(Array.from({ length: 16 }, (_, i) => { const a = (i / 16) * Math.PI * 2 - Math.PI / 2; const k = i % 2 ? r * 0.5 : r * 1.08; return [x + Math.cos(a) * k, y + Math.sin(a) * k]; }), c);
/** A band of kente-like weaving, drawn from blocks of our own. */
const woven = (x: number, y: number, cols: number, rows: number, s: number, c: string[], o = 1) => {
  let t = `<g opacity="${o}">`;
  const box = (bx: number, by: number, w: number, h: number, k: string) => (t += `<rect x="${f(bx)}" y="${f(by)}" width="${f(w)}" height="${f(h)}" fill="${k}"/>`);
  for (let i = 0; i < cols; i++)
    for (let j = 0; j < rows; j++) {
      const [bx, by] = [x + i * s, y + j * s];
      const kind = (i + j * 2) % 4;
      box(bx, by, s + 0.4, s + 0.4, kind % 2 ? c[0] : c[1]);
      if (kind === 0) for (let k = 0; k < 3; k++) box(bx, by + s * (0.12 + k * 0.3), s, s * 0.15, c[2]);
      else if (kind === 1) for (let k = 0; k < 4; k++) box(bx + s * (0.06 + k * 0.25), by, s * 0.12, s, c[(k % 2) + 2]);
      else if (kind === 2) for (let k = 0; k < 3; k++) box(bx + s * (k * 0.17), by + s * (k * 0.17), s * (1 - k * 0.34), s * (1 - k * 0.34), c[[3, 0, 2][k]]);
      else for (let k = 0; k < 4; k++) box(bx + s * 0.25 * k, by + s * 0.25 * (3 - k), s * 0.25, s * 0.25 * (k + 1), c[k % 2 ? 2 : 3]);
    }
  return t + "</g>";
};
const cloth = (c: Colours) => [c.light ? mix(c.accent, "#000000", 0.55) : mix(c.deep, "#000000", 0.35), c.accent, mix(c.accent, c.light ? "#ffffff" : c.glow, 0.45), mix(c.glow, c.mid, c.light ? 0.4 : 0.65)];
const star = (x: number, y: number, r: number, c: string, o = 1) => poly(Array.from({ length: 8 }, (_, i) => { const a = (i / 8) * Math.PI * 2 - Math.PI / 2; const k = i % 2 ? r * 0.12 : i % 4 === 0 ? r * (i === 4 ? 1.9 : 1) : r * 0.7; return [x + Math.cos(a) * k, y + Math.sin(a) * k]; }), c, o);
const leaf = (x: number, y: number, len: number, turn: number, c: string, o: number) => {
  let t = `<g transform="translate(${x} ${y}) rotate(${turn})" fill="${c}" fill-opacity="${o}"><path d="M0-3Q${len * 0.5}-${f(len * 0.05)} ${len} 0Q${len * 0.5} ${f(len * 0.03)} 0 3z"/>`;
  for (let i = 1; i < 17; i++) {
    const at = (i / 17) * len * 0.96;
    const l = len * 0.36 * Math.sin((i / 17) * Math.PI * 0.86 + 0.42);
    for (const s of [-1, 1]) t += `<path d="M${f(at)} 0q${f(l * 0.5)} ${f(s * l * 0.32)} ${f(l * 0.82)} ${f(s * l * 0.86)}q${f(-l * 0.62)} ${f(-s * l * 0.28)} ${f(-l * 0.82 - 9)} ${f(-s * l * 0.86)}z"/>`;
  }
  return t + "</g>";
};
const lit = (c: Colours, n: number) => (c.light ? mix(c.deep, c.mid, n) : mix(c.deep, c.mid, n));

export const ART: ArtDef[] = [
  { key: "glow", name: "Soft lights", sheets: [
    { svg: (c) => base(lit(c, 0.55), c.deep) },
    { svg: (c) => light(330, 180, 820, 620, c.glow, c.light ? 0.9 : 0.42), move: ["drift", 34] },
    { svg: (c) => light(1330, 760, 760, 560, c.light ? c.mid : mix(c.glow, c.accent, 0.35), c.light ? 0.8 : 0.3), move: ["sway", 44] },
    { svg: (c) => edges(c, 0.42) },
  ] },
  { key: "rays", name: "Light from above", sheets: [
    { svg: (c) => base(lit(c, 0.8), c.deep, 180) },
    { svg: (c) => { let s = ""; const r = dice(11); for (let i = 0; i < 13; i++) { const a = -1.15 + (i / 12) * 2.3 + r() * 0.06; const w = 0.03 + r() * 0.05; const id = `g${++ids}`; s += `<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="800" cy="-140" r="1300"><stop offset="0" stop-color="${c.light ? "#ffffff" : c.glow}" stop-opacity="${f((0.3 + r() * 0.3) * 10) / 10}"/><stop offset="1" stop-color="${c.light ? "#ffffff" : c.glow}" stop-opacity="0"/></radialGradient><polygon points="800,-140 ${f(800 + Math.sin(a - w) * 1500)},${f(-140 + Math.cos(a - w) * 1500)} ${f(800 + Math.sin(a + w) * 1500)},${f(-140 + Math.cos(a + w) * 1500)}" fill="url(#${id})"/>`; } return s; }, move: ["turn", 30] },
    { svg: (c) => light(800, -60, 900, 520, c.light ? "#ffffff" : c.glow, 0.6), move: ["breathe", 14] },
    { svg: (c) => edges(c, 0.55) },
  ] },
  { key: "dawn", name: "Hills at dawn", sheets: [
    { svg: (c) => base(c.light ? c.glow : mix(c.deep, c.mid, 0.35), c.light ? c.mid : mix(c.mid, c.accent, 0.12), 180) },
    { svg: (c) => light(800, 800, 900, 330, c.accent, c.light ? 0.5 : 0.66), move: ["breathe", 18] },
    { svg: (c) => ridge(690, 46, 3.1, 0.6, mix(c.mid, c.light ? c.accent : c.deep, c.light ? 0.16 : 0.35)), move: ["sway", 60] },
    { svg: (c) => ridge(765, 52, 2.3, 2.2, mix(c.mid, c.light ? c.accent : c.deep, c.light ? 0.3 : 0.65)) },
    { svg: (c) => ridge(850, 40, 2.9, 4, c.light ? mix(c.mid, c.accent, 0.48) : mix(c.deep, "#000000", 0.2)) + edges(c, 0.35) },
  ] },
  { key: "waves", name: "Still water", sheets: [
    { svg: (c) => base(lit(c, 0.25), lit(c, 0.9), 180) + light(1180, 230, 620, 420, c.glow, c.light ? 0.8 : 0.35) },
    ...[0, 1, 2, 3].map((i): Sheet => ({ svg: (c) => ridge(560 + i * 88, 34 - i * 3, 2.4 + i * 0.5, i * 1.7, mix(c.mid, i % 2 ? c.glow : c.deep, c.light ? 0.2 + i * 0.1 : 0.28 + i * 0.12), 0.55), move: [i % 2 ? "sway" : "back", 22 + i * 7] })),
    { svg: (c) => edges(c, 0.4) },
  ] },
  { key: "kente", name: "Kente edge", keep: "left", sheets: [
    { svg: (c) => base(lit(c, 0.5), c.deep, 140) + light(1000, 380, 900, 640, c.glow, c.light ? 0.6 : 0.16) + woven(0, 0, 3, 18, 50, cloth(c)) + `<rect x="150" width="8" height="900" fill="${c.accent}"/>` + edges(c, 0.3) },
  ] },
  { key: "kente-band", name: "Kente band", sheets: [
    { svg: (c) => base(lit(c, 0.55), c.deep, 180) + light(800, 330, 980, 560, c.glow, c.light ? 0.6 : 0.2) + woven(0, 804, 34, 2, 48, cloth(c)) + `<rect y="796" width="1600" height="8" fill="${c.accent}"/>` },
  ] },
  { key: "kente-cloth", name: "Whole cloth", sheets: [
    { svg: (c) => `<rect width="1600" height="900" fill="${c.deep}"/>` + woven(0, 0, 16, 9, 100, cloth(c), c.light ? 0.13 : 0.17) + light(800, 450, 900, 560, c.deep, 0.72) + edges(c, 0.5) },
  ] },
  { key: "adinkra", name: "Stamped cloth", sheets: [
    { svg: (c) => { const k = mix(c.light ? c.mid : c.deep, c.light ? c.accent : c.glow, c.light ? 0.22 : 0.17); let s = base(lit(c, 0.42), c.deep, 150); for (let i = 0; i < 9; i++) for (let j = 0; j < 5; j++) s += (i + j) % 2 ? adinkrahene(100 + i * 176, 90 + j * 180, 40, k) : nsoromma(100 + i * 176, 90 + j * 180, 40, k); return s + light(800, 450, 860, 480, lit(c, 0.2), c.light ? 0.95 : 0.75) + edges(c, 0.4); } },
  ] },
  { key: "night", name: "Night sky", sheets: [
    { svg: (c) => base(c.deep, lit(c, 0.8), 180) },
    ...[3, 19].map((seed, k): Sheet => ({ svg: (c) => { const r = dice(seed); let s = ""; for (let i = 0; i < 90; i++) s += `<circle cx="${f(r() * W)}" cy="${f(r() * H * 0.82)}" r="${f(0.8 + r() * 2)}" fill="${c.light ? c.accent : "#ffffff"}" fill-opacity="${f((0.25 + r() * 0.6) * 10) / 10}"/>`; return s; }, move: ["breathe", 7 + k * 4] })),
    { svg: (c) => ridge(850, 26, 3.3, 1, c.light ? mix(c.mid, c.accent, 0.3) : mix(c.deep, "#000000", 0.35)) },
  ] },
  { key: "star", name: "Star of Bethlehem", keep: "right", sheets: [
    { svg: (c) => base(c.deep, lit(c, 0.85), 180) + (() => { const r = dice(5); let s = ""; for (let i = 0; i < 70; i++) s += `<circle cx="${f(r() * W)}" cy="${f(r() * 620)}" r="${f(0.8 + r() * 1.6)}" fill="${c.light ? c.accent : "#ffffff"}" fill-opacity=".5"/>`; return s; })() },
    { svg: (c) => light(1240, 190, 460, 400, c.accent, 0.55), move: ["breathe", 9] },
    { svg: (c) => star(1240, 175, 96, mix(c.accent, "#ffffff", 0.55)) },
    { svg: (c) => { const k = c.light ? mix(c.mid, c.accent, 0.5) : mix(c.deep, "#000000", 0.35); let s = ridge(800, 30, 2.2, 0.4, k); for (const [x, w, h] of [[1050, 60, 92], [1116, 84, 62], [1204, 52, 112], [1260, 90, 72], [1352, 64, 54]]) s += `<rect x="${x}" y="${822 - h}" width="${w}" height="${h + 80}" fill="${k}"/>`; s += `<path d="M1204 710q26-34 52 0z" fill="${k}"/>`; for (const [x, y] of [[1068, 758], [1142, 786], [1222, 744], [1286, 776], [1376, 790]]) s += `<rect x="${x}" y="${y}" width="9" height="13" fill="${c.accent}" fill-opacity=".85"/>`; return s; } },
  ] },
  { key: "three-crosses", name: "Three crosses", sheets: [
    { svg: (c) => base(c.light ? c.glow : lit(c, 0.4), c.light ? c.mid : mix(c.mid, c.accent, 0.12), 180) },
    { svg: (c) => light(800, 800, 760, 330, c.light ? "#ffffff" : c.accent, 0.72), move: ["breathe", 16] },
    { svg: (c) => { const k = c.light ? mix(c.mid, c.accent, 0.62) : mix(c.deep, "#000000", 0.3); return cross(800, 650, 150, k) + cross(660, 704, 106, k) + cross(940, 704, 106, k) + poly([[-200, 1000], [-200, 850], [260, 846], [560, 800], [800, 782], [1040, 800], [1340, 846], [1800, 850], [1800, 1000]], k); } },
  ] },
  { key: "cross-light", name: "The cross in light", keep: "right", sheets: [
    { svg: (c) => base(lit(c, 0.6), c.deep, 180) },
    { svg: (c) => light(1220, 420, 620, 620, c.light ? "#ffffff" : c.glow, 0.5), move: ["breathe", 15] },
    { svg: (c) => cross(1220, 110, 640, c.light ? mix(c.mid, c.accent, 0.35) : mix(c.glow, "#ffffff", 0.35), c.light ? 0.6 : 0.32) + edges(c, 0.45) },
  ] },
  { key: "window", name: "Coloured glass", sheets: [
    { svg: (c) => { const r = dice(23); const n = 9, m = 5; const p: number[][][] = []; for (let i = 0; i <= n; i++) { p.push([]); for (let j = 0; j <= m; j++) p[i].push([(i / n) * 1800 - 100 + (r() - 0.5) * 120, (j / m) * 1060 - 80 + (r() - 0.5) * 110]); } let s = `<rect width="1600" height="900" fill="${c.deep}"/>`; for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) for (const t of [[p[i][j], p[i + 1][j], p[i][j + 1]], [p[i + 1][j], p[i + 1][j + 1], p[i][j + 1]]]) { const v = r(); s += `<polygon points="${t.map(([x, y]) => `${f(x)},${f(y)}`).join(" ")}" fill="${v > 0.9 ? mix(c.mid, c.accent, c.light ? 0.25 : 0.45) : mix(c.deep, v > 0.6 ? mix(c.mid, c.glow, 0.4) : c.mid, v)}" stroke="${mix(c.deep, c.light ? c.accent : "#000000", c.light ? 0.2 : 0.3)}" stroke-width="3"/>`; } return s; } },
    { svg: (c) => light(560, 300, 820, 620, c.light ? "#ffffff" : c.glow, 0.32), move: ["drift", 26] },
    { svg: (c) => light(800, 470, 880, 470, c.deep, 0.62) + edges(c, 0.45) },
  ] },
  { key: "arches", name: "Church arches", sheets: [
    { svg: (c) => { let s = base(lit(c, 0.7), lit(c, 0.35), 180); for (let i = 5; i >= 0; i--) { const w = 260 + i * 250; const top = 250 - i * 62; s = `${s}<path d="M${800 - w / 2} 1000V${top + w * 0.42}Q${800 - w / 2} ${top} 800 ${top - 60}Q${800 + w / 2} ${top} ${800 + w / 2} ${top + w * 0.42}V1000z" fill="${mix(c.mid, c.deep, c.light ? 0.9 - i * 0.16 : 0.12 + i * 0.16)}" stroke="${mix(c.deep, c.light ? c.accent : c.glow, 0.25)}" stroke-width="3" stroke-opacity=".5"/>`; } return s; } },
    { svg: (c) => light(800, 420, 560, 560, c.light ? "#ffffff" : c.glow, 0.42), move: ["breathe", 17] },
    { svg: (c) => edges(c, 0.45) },
  ] },
  { key: "bokeh", name: "Lights out of focus", sheets: [
    { svg: (c) => base(lit(c, 0.6), c.deep, 200) },
    ...[31, 47, 71].map((seed, k): Sheet => ({ svg: (c) => { const r = dice(seed); let s = ""; for (let i = 0; i < 13; i++) { const R = 26 + r() * 74; s += `<circle cx="${f(r() * W)}" cy="${f(H * (0.12 + r() * 0.86))}" r="${f(R)}" fill="${[c.glow, c.accent, mix(c.mid, c.glow, 0.5)][k]}" fill-opacity="${f((0.06 + r() * 0.12) * 100) / 100}" stroke="${[c.glow, c.accent, c.glow][k]}" stroke-opacity=".16" stroke-width="2"/>`; } return s; }, move: [["drift", "sway", "rise"][k], 30 + k * 9] })),
    { svg: (c) => light(800, 430, 820, 420, c.deep, 0.5) + edges(c, 0.4) },
  ] },
  { key: "curtain", name: "Curtain", sheets: [
    { svg: (c) => { const id = `g${++ids}`; let s = `<linearGradient id="${id}"><stop offset="0" stop-color="${lit(c, 0.05)}"/><stop offset=".3" stop-color="${lit(c, 0.85)}"/><stop offset=".55" stop-color="${lit(c, 0.45)}"/><stop offset=".8" stop-color="${lit(c, 0.7)}"/><stop offset="1" stop-color="${lit(c, 0.05)}"/></linearGradient>`; const r = dice(9); for (let x = -40; x < 1640; ) { const w = 90 + r() * 90; s += `<rect x="${f(x)}" width="${f(w + 1)}" height="900" fill="url(#${id})"/>`; x += w; } return s + `<rect width="1600" height="900" fill="${c.deep}" fill-opacity=".3"/>`; } },
    { svg: (c) => light(800, 60, 700, 720, c.light ? "#ffffff" : c.glow, 0.42), move: ["breathe", 13] },
    { svg: (c) => edges(c, 0.6) },
  ] },
  { key: "paper", name: "Old paper", sheets: [
    { svg: (c) => { const r = dice(41); let s = base(c.light ? c.glow : lit(c, 0.6), c.deep, 150); for (let i = 0; i < 26; i++) s += light(f(r() * W), f(r() * H), 80 + f(r() * 240), 60 + f(r() * 180), r() > 0.5 ? c.mid : c.glow, f((0.08 + r() * 0.2) * 100) / 100); for (let i = 0; i < 260; i++) s += `<circle cx="${f(r() * W)}" cy="${f(r() * H)}" r="${f(0.5 + r() * 1.3)}" fill="${c.light ? c.accent : c.glow}" fill-opacity=".16"/>`; return s + edges(c, 0.85); } },
  ] },
  { key: "palms", name: "Palm branches", sheets: [
    { svg: (c) => base(lit(c, 0.65), c.deep, 200) + light(980, 420, 860, 620, c.glow, c.light ? 0.7 : 0.26) },
    { svg: (c) => { const k = c.light ? mix(c.mid, c.accent, 0.42) : mix(c.mid, c.glow, 0.3); return leaf(-60, 940, 620, -62, k, 0.5) + leaf(-80, 900, 640, -34, k, 0.62) + leaf(-60, 960, 520, -10, k, 0.4); }, move: ["turn", 16] },
    { svg: (c) => { const k = c.light ? mix(c.mid, c.accent, 0.42) : mix(c.mid, c.glow, 0.3); return leaf(1670, -50, 600, 118, k, 0.5) + leaf(1680, -20, 620, 146, k, 0.62) + leaf(1660, -70, 500, 170, k, 0.38); }, move: ["turn", 20] },
    { svg: (c) => edges(c, 0.4) },
  ] },
  { key: "harvest", name: "Harvest", sheets: [
    { svg: (c) => base(lit(c, 0.35), c.light ? mix(c.mid, c.accent, 0.12) : mix(c.mid, c.accent, 0.16), 180) + light(800, 860, 900, 330, c.accent, c.light ? 0.3 : 0.45) },
    ...[0, 1].map((k): Sheet => ({ svg: (c) => { const r = dice(13 + k * 8); const col = k ? (c.light ? mix(c.mid, c.accent, 0.6) : mix(c.accent, c.deep, 0.35)) : c.light ? mix(c.mid, c.accent, 0.35) : mix(c.accent, c.deep, 0.62); let s = ""; for (let i = 0; i < 26; i++) { const x = -60 + i * 68 + r() * 40; const top = (k ? 715 : 655) + r() * 80; const lean = (r() - 0.5) * 60; s += `<path d="M${f(x)} 960Q${f(x + lean * 0.2)} ${f((960 + top) / 2)} ${f(x + lean)} ${f(top)}" stroke="${col}" stroke-width="4" fill="none"/>`; for (let g = 0; g < 7; g++) for (const d of [-1, 1]) s += `<ellipse cx="${f(x + lean + d * 9)}" cy="${f(top + g * 18)}" rx="6.5" ry="14" fill="${col}" transform="rotate(${d * 26} ${f(x + lean + d * 9)} ${f(top + g * 18)})"/>`; } return s; }, move: [k ? "sway" : "back", 9 + k * 3] })),
  ] },
  { key: "slants", name: "Slanted bands", keep: "right", sheets: [
    { svg: (c) => base(lit(c, 0.3), c.deep, 120) },
    { svg: (c) => poly([[1000, -100], [1340, -100], [900, 1000], [560, 1000]], c.mid, 0.42) + poly([[1400, -100], [1500, -100], [1060, 1000], [960, 1000]], c.glow, c.light ? 0.5 : 0.22), move: ["sway", 30] },
    { svg: (c) => poly([[1540, -100], [1900, -100], [1460, 1000], [1100, 1000]], c.mid, 0.6) + poly([[1512, -100], [1524, -100], [1084, 1000], [1072, 1000]], c.accent, 0.9), move: ["back", 38] },
    { svg: (c) => edges(c, 0.35) },
  ] },
  { key: "rings", name: "Rings", sheets: [
    { svg: (c) => base(lit(c, 0.55), c.deep, 210) },
    { svg: (c) => Array.from({ length: 9 }, (_, i) => `<circle cx="1340" cy="160" r="${90 + i * 118}" fill="none" stroke="${i === 3 ? c.accent : c.light ? mix(c.mid, c.accent, 0.3) : c.glow}" stroke-width="${i === 3 ? 5 : 2}" stroke-opacity="${f((0.5 - i * 0.045) * 100) / 100}"/>`).join(""), move: ["drift", 40] },
    { svg: (c) => light(1340, 160, 560, 480, c.glow, 0.36), move: ["breathe", 12] },
  ] },
  { key: "paint", name: "Brush strokes", sheets: [
    { svg: (c) => { const r = dice(29); let s = base(lit(c, 0.25), c.deep, 160); for (const [y, col, o] of [[130, c.mid, 0.5], [330, mix(c.mid, c.glow, 0.45), 0.34], [560, c.mid, 0.5], [760, mix(c.mid, c.accent, 0.5), 0.36]] as [number, string, number][]) for (let i = 0; i < 26; i++) { const yy = y + (i - 13) * 7 + r() * 5; const x0 = -100 + r() * 160; const x1 = 1360 + r() * 320; s += `<path d="M${f(x0)} ${f(yy + 34)}Q800 ${f(yy - 46 + r() * 16)} ${f(x1)} ${f(yy)}" stroke="${col}" stroke-width="${f(3 + r() * 8)}" stroke-opacity="${f(o * (0.4 + r() * 0.6) * 100) / 100}" fill="none" stroke-linecap="round"/>`; } return s + light(800, 450, 860, 460, c.deep, 0.5) + edges(c, 0.4); } },
  ] },
  { key: "confetti", name: "Paper shapes", sheets: [
    { svg: (c) => base(lit(c, 0.75), c.deep, 160) },
    ...[17, 61].map((seed, k): Sheet => ({ svg: (c) => { const r = dice(seed); let s = ""; for (let i = 0; i < 26; i++) { const [x, y] = [r() * W, r() * H]; if (Math.abs(x - 800) < 560 && Math.abs(y - 450) < 250) continue; const col = [c.accent, c.glow, c.light ? c.accent : "#ffffff", mix(c.accent, c.glow, 0.5)][Math.floor(r() * 4)]; const z = 12 + r() * 20; const t = Math.floor(r() * 3); s += `<g transform="translate(${f(x)} ${f(y)}) rotate(${f(r() * 360)})" fill="${col}" fill-opacity="${f((0.45 + r() * 0.4) * 10) / 10}">${t === 0 ? `<rect x="${f(-z / 2)}" y="${f(-z / 4)}" width="${f(z)}" height="${f(z / 2)}"/>` : t === 1 ? `<circle r="${f(z / 2.4)}"/>` : `<path d="M0 ${f(-z / 2)}L${f(z / 2)} ${f(z / 2)}H${f(-z / 2)}z"/>`}</g>`; } return s; }, move: [k ? "rise" : "drift", 16 + k * 6] })),
  ] },
  { key: "clouds", name: "Clouds", sheets: [
    { svg: (c) => base(lit(c, 0.35), c.light ? c.glow : mix(c.mid, c.glow, 0.3), 180) },
    ...[0, 1].map((k): Sheet => ({ svg: (c) => { const r = dice(37 + k * 20); let s = ""; for (let i = 0; i < 5; i++) { const x = r() * W; const y = 560 + r() * 330 - k * 60; for (let j = 0; j < 6; j++) s += light(f(x + (j - 2.5) * 96 + r() * 40), f(y + r() * 46), 150 + f(r() * 110), 84 + f(r() * 50), c.light ? "#ffffff" : mix(c.glow, "#ffffff", 0.4), c.light ? 0.55 : 0.17); } return s; }, move: [k ? "back" : "sway", 44 + k * 14] })),
    { svg: (c) => edges(c, 0.35) },
  ] },
  { key: "table", name: "Bread and cup", keep: "right", sheets: [
    { svg: (c) => base(lit(c, 0.6), c.deep, 180) },
    { svg: (c) => light(800, 720, 720, 460, c.glow, c.light ? 0.7 : 0.4), move: ["breathe", 14] },
    { svg: (c) => { const k = c.light ? mix(c.mid, c.accent, 0.5) : mix(c.mid, c.glow, 0.28); return `<g transform="translate(430 243) scale(.7)"><path d="M1246 560h170q-4 118-62 138v78q44 8 50 34h-146q6-26 50-34v-78q-58-20-62-138z" fill="${k}" fill-opacity=".75"/><ellipse cx="1331" cy="560" rx="85" ry="15" fill="${c.accent}" fill-opacity=".55"/><path d="M1010 812q-10-84 96-90t112 60q4 24-8 30z" fill="${k}" fill-opacity=".6"/><path d="M1056 752l26 30M1100 740l22 32M1146 742l16 30" stroke="${c.deep}" stroke-width="5" stroke-opacity=".5"/></g><rect y="810" width="1600" height="90" fill="${c.light ? mix(c.mid, c.accent, 0.25) : mix(c.deep, "#000000", 0.3)}" fill-opacity=".8"/>`; } },
    { svg: (c) => edges(c, 0.45) },
  ] },
];

export const artOf = (key: string): ArtDef => ART.find((a) => a.key === key) ?? ART[0];
const cache = new Map<string, string[]>();
/** The drawing as pictures, one for each sheet. */
function sheets(art: ArtSpec): string[] {
  const key = `${art.key}|${art.colors.join()}`;
  const had = cache.get(key);
  if (had) return had;
  const [deep, mid, was, accent] = art.colors.map((c) => (/^#[0-9a-f]{6}/i.test(c) ? c.slice(0, 7) : "#444444"));
  // a brand kit has no light tint of its main colour: one is made
  const glow = was === mid ? mix(mid, "#ffffff", 0.38) : was;
  const c: Colours = { deep, mid, glow, accent, light: lightness(deep) > 0.45 };
  const def = artOf(art.key);
  const at = def.keep === "left" ? "xMin" : def.keep === "right" ? "xMax" : "xMid";
  const out = def.sheets.map((s) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="${at}YMid slice">${s.svg(c)}</svg>`)}`);
  if (cache.size > 160) cache.clear();
  cache.set(key, out);
  return out;
}

/** Drawn on a screen. `still`: small pictures and Preview do not move. */
export const Art = memo(function Art({ art, still }: { art: ArtSpec; still?: boolean }) {
  const def = artOf(art.key);
  const moves = !still && art.pace > 0;
  return (
    <div className="tv__bg art" aria-hidden="true">
      {sheets(art).map((src, i) => {
        const m = def.sheets[i].move;
        return <i key={i} style={{ backgroundImage: `url("${src}")`, ...(m ? { inset: "-6%" } : null), ...(m && moves ? { animation: `art-${m[0]} ${(m[1] / art.pace).toFixed(1)}s ease-in-out infinite alternate` } : null) }} />;
      })}
    </div>
  );
}, (a, b) => a.still === b.still && JSON.stringify(a.art) === JSON.stringify(b.art));

/** The same as one picture (JPEG). */
export async function artPicture(art: ArtSpec, width = 1600): Promise<string> {
  const c = document.createElement("canvas");
  c.width = width;
  c.height = Math.round((width * 9) / 16);
  const g = c.getContext("2d")!;
  const def = artOf(art.key);
  for (const [i, src] of sheets(art).entries()) {
    const img = new Image();
    // an svg needs a size of its own to be drawn at
    img.src = src.replace("viewBox%3D", `width%3D%22${W}%22%20height%3D%22${H}%22%20viewBox%3D`);
    await img.decode();
    const m = def.sheets[i].move ? 0.06 : 0;
    g.drawImage(img, -c.width * m, -c.height * m, c.width * (1 + 2 * m), c.height * (1 + 2 * m));
  }
  return c.toDataURL("image/jpeg", 0.84);
}
/** A theme with the picture of its drawn background made anew. */
export async function withPicture(theme: Theme): Promise<Theme> {
  const art = resolveBrand(theme, currentBrand()).background.art;
  if (!art) return theme;
  const image = await artPicture(art).catch(() => theme.background.image);
  return { ...theme, background: { ...theme.background, image, color: art.colors[0] } };
}

let redraw: ReturnType<typeof setTimeout> | undefined;
/** The brand kit changed: the pictures of drawn backgrounds in its colours are made again. */
export function redrawBrandPictures() {
  clearTimeout(redraw);
  redraw = setTimeout(async () => {
    const { api } = await import("../api");
    for (const r of await api.listThemes()) if (r.theme.background.kind === "art" && r.theme.background.art?.colors.some((c) => c.startsWith("brand:"))) await api.saveTheme(r.id, r.theme).catch(() => {});
  }, 1500);
}
