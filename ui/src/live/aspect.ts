import { useEffect, useState } from "react";
import { api, onOutputConfigChanged, type Display, type OutputConfig } from "../api";

// Every small picture of a screen has that screen's own shape: a 4:3 projector, an upright TV,
// a long LED wall. Themes take the shape too (layers are placed in percentages, text is sized
// to the height), so the words break and shrink in the small picture as on the screen.
// Main's shape is the usual one (--wp-aspect on the page): Preview, the theme editor and
// thumbnails. Each screen under Live says its own on its box.

type Shaped = Pick<OutputConfig, "role"> & Partial<Pick<OutputConfig, "ndi" | "custom" | "display_index">>;

/** A screen's width and height in pixels; null: it is not on any display yet. */
export function shapeOf(c: Shaped | undefined, displays: Pick<Display, "index" | "width" | "height">[]): [number, number] | null {
  if (!c) return null;
  if (c.ndi && c.ndi.width > 0 && c.ndi.height > 0) return [c.ndi.width, c.ndi.height];
  if (c.custom && c.custom.w > 0 && c.custom.h > 0) return [c.custom.w, c.custom.h];
  const d = c.display_index != null ? displays.find((x) => x.index === c.display_index) : undefined;
  return d && d.width > 0 && d.height > 0 ? [d.width, d.height] : null;
}

/** The style that gives a box a screen's shape. `--shape` is the box's own width for its
 *  height, kept within reason: a very long or very narrow screen gets a band beside its
 *  picture rather than a box too thin to see. */
export function shapeStyle([w, h]: [number, number]): React.CSSProperties {
  return { "--wp-aspect": `${w} / ${h}`, "--shape": String(Math.round(Math.max(0.75, Math.min(3, w / h)) * 1000) / 1000) } as React.CSSProperties;
}

/** The shape of each of these screens. One not set up yet is as Main, and Main as 16:9. */
export function useShapes(screens: Shaped[]): (role: string) => [number, number] {
  const [displays, setDisplays] = useState<Display[]>([]);
  useEffect(() => {
    let gone = false;
    const load = () =>
      api
        .displays()
        .then((d) => !gone && setDisplays((o) => (JSON.stringify(o) === JSON.stringify(d) ? o : d)))
        .catch(() => {});
    load();
    // a projector plugged in, or its resolution changed in Windows
    const t = setInterval(() => !document.hidden && load(), 5000);
    let stop = () => {};
    onOutputConfigChanged(load).then((u) => (gone ? u() : (stop = u)));
    return () => ((gone = true), clearInterval(t), stop());
  }, []);
  const main = shapeOf(screens.find((x) => x.role === "main"), displays) ?? [16, 9];
  const [w, h] = main;
  useEffect(() => {
    for (const [k, v] of Object.entries(shapeStyle([w, h]))) document.documentElement.style.setProperty(k, String(v));
  }, [w, h]);
  return (role) => shapeOf(screens.find((x) => x.role === role), displays) ?? main;
}
