// ProPresenter's slide editor objects: text boxes, shapes and pictures placed anywhere on a
// slide. Positions and sizes are % of the slide, text size % of its height, so a slide
// looks the same on every screen and in every thumbnail.

export type ObjKind = "text" | "shape" | "image";
export interface SlideObject {
  id: string;
  kind: ObjKind;
  x: number;
  y: number;
  w: number;
  h: number;
  text?: string;
  /** % of the slide's height */
  size?: number;
  color?: string;
  /** a shape's colour, or a text box's background */
  fill?: string | null;
  bold?: boolean;
  italic?: boolean;
  align?: "left" | "center" | "right";
  valign?: "top" | "middle" | "bottom";
  font?: string;
  shape?: "rect" | "ellipse";
  /** corner rounding, % of the smaller side */
  radius?: number;
  stroke?: string | null;
  /** % of the slide's height */
  strokeWidth?: number;
  image?: string;
  fit?: "cover" | "contain";
  opacity?: number;
  rotate?: number;
  shadow?: boolean;
}

let seq = 0;
export const newId = () => `o${Date.now().toString(36)}${(seq++).toString(36)}`;

export function newObject(kind: ObjKind, extra: Partial<SlideObject> = {}): SlideObject {
  const base = { id: newId(), kind, opacity: 1, rotate: 0 };
  if (kind === "text") return { ...base, x: 10, y: 38, w: 80, h: 24, text: "Your text", size: 9, color: "#ffffff", align: "center", valign: "middle", bold: false, fill: null, ...extra };
  if (kind === "shape") return { ...base, x: 30, y: 30, w: 40, h: 40, shape: "rect", fill: "#2b6cb0", radius: 0, stroke: null, strokeWidth: 0.5, ...extra };
  return { ...base, x: 20, y: 15, w: 60, h: 70, fit: "cover", radius: 0, ...extra };
}

export function parseObjects(v: unknown): SlideObject[] {
  return Array.isArray(v) ? (v.filter((o) => o && typeof o === "object" && typeof (o as SlideObject).id === "string") as SlideObject[]) : [];
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
/** Keeps an object on the slide (at least a corner of it) and of a sensible size. */
export function tidy(o: SlideObject): SlideObject {
  const w = clamp(o.w, 1, 200);
  const h = clamp(o.h, 1, 200);
  return { ...o, w, h, x: clamp(o.x, -w + 2, 98), y: clamp(o.y, -h + 2, 98) };
}

/** Moves an object one step up or down the stack (front is last). */
export function restack(list: SlideObject[], id: string, d: 1 | -1 | "front" | "back"): SlideObject[] {
  const i = list.findIndex((o) => o.id === id);
  if (i < 0) return list;
  const out = [...list];
  const [o] = out.splice(i, 1);
  const j = d === "front" ? out.length : d === "back" ? 0 : clamp(i + d, 0, out.length);
  out.splice(j, 0, o);
  return out;
}
