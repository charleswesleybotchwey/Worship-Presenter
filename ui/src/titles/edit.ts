import type { Title, TitleLayer, TitleTicking } from "../api";
import { placeOf, said, wide } from "./motion";

// What the Titles editor does to a title, apart from its buttons (tested on its own).

export const newId = () => `p${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;

/** A free name for one more changing text. */
const freeField = (t: Title) => {
  for (let n = t.fields.length + 1; ; n++) if (!t.fields.includes(`Text ${n}`)) return `Text ${n}`;
};

/** Words that were fixed now change with every name, or the other way round. */
export function setChanging(t: Title, id: string, on: boolean, row: string[]): Title {
  const l = t.layers.find((x) => x.id === id);
  if (!l || l.kind !== "text" || (l.field != null) === on) return t;
  if (on) {
    if (t.fields.length >= 6) return t;
    const field = t.fields.length;
    // the names already there keep the words it had
    return { ...t, fields: [...t.fields, freeField(t)], rows: t.rows.map((r) => [...t.fields.map((_, i) => r[i] ?? ""), l.text ?? ""]), layers: t.layers.map((x) => (x.id === id ? { ...x, field, live: null } : x)) };
  }
  const gone = l.field!;
  const layers = t.layers.map((x) => (x.id === id ? { ...x, field: null, text: row[gone] ?? x.text ?? "" } : x));
  return dropField({ ...t, layers }, gone);
}

export type Says = "changes" | "score" | "fixed" | "countdown" | "clock";
export const saysOf = (t: Title, l: TitleLayer): Says => (l.live ? l.live.kind : l.field == null ? "fixed" : t.numbers?.includes(l.field) ? "score" : "changes");

/** What a part says: words that change, a score, fixed words, a countdown or the clock. */
export function setSays(t: Title, id: string, says: Says, row: string[]): Title {
  const l = t.layers.find((x) => x.id === id);
  if (!l || l.kind !== "text" || saysOf(t, l) === says) return t;
  if (says === "changes" || says === "score") {
    const x = setChanging(t, id, true, row);
    const f = x.layers.find((y) => y.id === id)!.field;
    if (f == null) return t;
    const others = (x.numbers ?? []).filter((n) => n !== f);
    // a score starts from a number
    return says === "changes" ? { ...x, numbers: others } : { ...x, numbers: [...others, f], rows: x.rows.map((r) => r.map((v, i) => (i === f && !/^\d+$/.test(v) ? "0" : v))) };
  }
  const x = setChanging(t, id, false, row);
  const live: TitleTicking | null = says === "countdown" ? { kind: "countdown", to: "minutes", minutes: 5, at: "09:00" } : says === "clock" ? { kind: "clock", seconds: false } : null;
  return { ...x, layers: x.layers.map((y) => (y.id === id ? { ...y, live } : y)) };
}
/** The title's own countdown (not the timer in Live), if it has one. */
export const ownCountdown = (t: Title) => t.layers.some((l) => l.live?.kind === "countdown" && l.live.to !== "timer");

/** Takes a field away when no part shows it any more; the others move up. */
export function dropField(t: Title, field: number): Title {
  if (t.layers.some((x) => x.field === field)) return t;
  const down = (f: number) => (f > field ? f - 1 : f);
  return {
    ...t,
    fields: t.fields.filter((_, i) => i !== field),
    numbers: t.numbers?.filter((f) => f !== field).map(down),
    rows: t.rows.map((r) => r.filter((_, i) => i !== field)),
    layers: t.layers.map((x) => ({ ...x, field: x.field == null ? x.field : down(x.field), grow: x.grow ? { ...x.grow, fields: x.grow.fields.filter((f) => f !== field).map(down) } : x.grow })),
  };
}

export function removeLayer(t: Title, id: string): Title {
  const l = t.layers.find((x) => x.id === id);
  const next = { ...t, layers: t.layers.filter((x) => x.id !== id) };
  return l?.field != null ? dropField(next, l.field) : next;
}

/** A box that follows the words lying on it: which ones, and the room it had around them. */
export function setGrowing(t: Title, id: string, on: boolean, row: string[]): Title {
  const l = t.layers.find((x) => x.id === id);
  if (!l || l.kind !== "box") return t;
  const p = placeOf(t, l, row);
  if (!on) return { ...t, layers: t.layers.map((x) => (x.id === id ? { ...x, x: Math.round(p.x), w: Math.max(1, Math.round(p.w)), grow: null } : x)) };
  const texts = t.layers.filter((x) => x.kind === "text" && x.field != null);
  const over = texts.filter((x) => x.y + x.h / 2 >= l.y - 4 && x.y + x.h / 2 <= l.y + l.h + 4);
  const of = over.length ? over : texts;
  if (!of.length) return t;
  const middle = of[0].align === "center";
  const most = Math.max(...of.map((x) => Math.min(x.w, wide(said(x, row), x))));
  const pad = middle ? Math.max(0, Math.round(l.w - most)) : Math.max(0, Math.round((Math.min(...of.map((x) => x.x)) - l.x) * 2));
  return { ...t, layers: t.layers.map((x) => (x.id === id ? { ...x, grow: { fields: [...new Set(of.map((o) => o.field!))], pad, middle } } : x)) };
}

/** Where the part is drawn, to click and drag it: words only as wide as they are. */
export function outline(t: Pick<Title, "layers">, l: TitleLayer, row: string[]): { x: number; y: number; w: number; h: number } {
  const p = placeOf(t, l, row);
  if (l.kind !== "text") return { x: p.x, y: l.y, w: p.w, h: l.h };
  const w = Math.max(40, Math.min(l.w, wide(said(l, row) || "Aa", { ...l, size: p.size })));
  return { x: l.align === "center" ? l.x + l.w / 2 - w / 2 : l.align === "right" ? l.x + l.w - w : l.x, y: l.y, w, h: l.h };
}

/** Catches on the middle, the edges and the other parts within 8 px. */
export function snap(at: number, size: number, marks: number[]): { at: number; line: number | null } {
  let best: { at: number; line: number; d: number } | null = null;
  for (const m of marks)
    for (const off of [0, size / 2, size]) {
      const d = Math.abs(at + off - m);
      if (d <= 8 && (!best || d < best.d)) best = { at: m - off, line: m, d };
    }
  return best ? { at: best.at, line: best.line } : { at, line: null };
}
