import type { CanvasView, ViewStyle } from "../api";

// A view's finer look, as CSS. The screens, the monitors and the editor all draw with it.

/** A colour (#rrggbb) as solid as asked, 0 to 1. */
export const seeThrough = (c: string, solid = 1) => (solid >= 1 ? c : `color-mix(in srgb, ${c} ${Math.round(solid * 100)}%, transparent)`);
export const gradient = (a: string, b?: string, angle = 135, solid = 1) => (b ? `linear-gradient(${angle}deg, ${seeThrough(a, solid)}, ${seeThrough(b, solid)})` : seeThrough(a, solid));

// the slant is measured in the screen's height, so a long bar and a short one lean alike
const LEAN = "min(9cqh, 40%)";
const SHAPES: Record<string, string> = {
  slant: `polygon(0 0, 100% 0, calc(100% - ${LEAN}) 100%, 0 100%)`,
  "slant-back": `polygon(${LEAN} 0, 100% 0, 100% 100%, 0 100%)`,
  both: `polygon(${LEAN} 0, 100% 0, calc(100% - ${LEAN}) 100%, 0 100%)`,
  arrow: `polygon(0 0, calc(100% - ${LEAN}) 0, 100% 50%, calc(100% - ${LEAN}) 100%, 0 100%)`,
  circle: "ellipse(50% 50%)",
};

/** Its background, shape and shadow. */
export function lookOf(v: Pick<CanvasView, "background" | "style">): { background?: string; clipPath?: string; boxShadow?: string } {
  const s = v.style;
  return {
    background: v.background ? gradient(v.background, s?.fill2, s?.angle, s?.solid) : undefined,
    ...(s?.shape ? { clipPath: SHAPES[s.shape] } : {}),
    ...(s?.shadow ? { boxShadow: `0 ${s.shadow / 50}cqh ${s.shadow / 12}cqh rgba(0, 0, 0, ${0.25 + s.shadow / 200})` } : {}),
  };
}

/** The part of a picture or camera that shows when it is enlarged. */
export const zoomOf = (s?: ViewStyle | null): React.CSSProperties | undefined => (s?.zoom && s.zoom > 1 ? { transform: `scale(${s.zoom})`, transformOrigin: `${s.focus_x ?? 50}% ${s.focus_y ?? 50}%` } : undefined);

/** Its letters. */
export function lettersOf(s?: ViewStyle | null): React.CSSProperties {
  if (!s) return {};
  const shadow = s.text_shadow;
  return {
    ...(s.font ? { fontFamily: `"${s.font.replace(/["\\]/g, "")}", "Noto Sans", sans-serif` } : {}),
    ...(s.italic ? { fontStyle: "italic" } : {}),
    ...(s.upper ? { textTransform: "uppercase" } : {}),
    ...(s.spacing ? { letterSpacing: `${s.spacing / 100}em` } : {}),
    ...(s.line ? { lineHeight: s.line } : {}),
    ...(s.valign ? { alignItems: s.valign === "top" ? "flex-start" : "flex-end" } : {}),
    ...(s.outline ? { WebkitTextStroke: `${s.outline.width / 100}em ${s.outline.color}`, paintOrder: "stroke fill" } : {}),
    ...(shadow != null ? { textShadow: shadow ? `0 ${shadow / 1000}em ${shadow / 250}em rgba(0, 0, 0, ${Math.min(0.9, 0.2 + shadow / 120)})` : "none" } : {}),
  };
}
