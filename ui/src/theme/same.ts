import type { Layer, TextStyle, Theme } from "./types";

/** Whether two themes (or parts) say the same. What did not change is the same object, so this
 *  costs next to nothing even with pictures inside; a missing value equals an undefined one. */
export function same(a: unknown, b: unknown): boolean {
  if (a === b || (a == null && b == null && (a === undefined || b === undefined))) return true;
  if (typeof a !== "object" || typeof b !== "object" || !a || !b) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const [x, y] = [a as Record<string, unknown>, b as Record<string, unknown>];
  for (const k in x) if (!same(x[k], y[k])) return false;
  for (const k in y) if (!(k in x) && y[k] !== undefined && y[k] !== null) return false;
  return true;
}

/** A theme with the colours another state of it had; every place, size and letter stays. */
export function withColoursOf(t: Theme, was: Theme): Theme {
  const style = (s: TextStyle, w: TextStyle): TextStyle => ({
    ...s,
    color: w.color,
    gradient: s.gradient && w.gradient ? { ...s.gradient, from: w.gradient.from, to: w.gradient.to } : s.gradient,
    shadow: { ...s.shadow, color: w.shadow.color },
    outline: { ...s.outline, color: w.outline.color },
    ...(s.box && w.box ? { box: { ...s.box, color: w.box.color } } : {}),
  });
  const bg = t.background, wb = was.background;
  return {
    ...t,
    palette: was.palette,
    background: {
      ...bg,
      color: wb.color,
      ...(bg.gradient && wb.gradient ? { gradient: { ...bg.gradient, from: wb.gradient.from, to: wb.gradient.to } } : {}),
      ...(bg.art && wb.art ? { art: { ...bg.art, colors: wb.art.colors } } : {}),
    },
    layers: t.layers.map((l): Layer => {
      const w = was.layers.find((x) => x.id === l.id);
      if (l.kind === "text" && w?.kind === "text") return { ...l, style: style(l.style, w.style) };
      if (l.kind === "ticker" && w?.kind === "ticker") return { ...l, fill: w.fill, style: style(l.style, w.style) };
      if (l.kind === "shape" && w?.kind === "shape") return { ...l, fill: w.fill, gradient: l.gradient && w.gradient ? { ...l.gradient, from: w.gradient.from, to: w.gradient.to } : l.gradient, border: { ...l.border, color: w.border.color } };
      return l;
    }),
    ...(t.sections
      ? { sections: Object.fromEntries(Object.entries(t.sections).map(([k, s]) => { const w = was.sections?.[k as "chorus"]; return [k, s && w ? { ...s, color: w.color, color2: w.color2 } : s]; })) as Theme["sections"] }
      : {}),
  };
}
