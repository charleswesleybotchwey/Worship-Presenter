import { useEffect, useState } from "react";
import { api, onCamerasChanged, type Canvas, type CanvasContent, type CanvasView, type CameraLive, type CameraSetup, type LiveState } from "../api";
import { useKeepOpen } from "./pool";

// The camera switcher's own data, and what of it a screen shows now.

export const NO_CAMERAS: CameraSetup = { cameras: [], layouts: [], screens: ["main"], mode: "full", how: "fade", ms: 500, sweep: { color1: "brand:1", color2: "brand:2", ms: 1300, logo: true, media_id: null }, replay: [], replay_secs: 8, replay_rate: 0.5 };

/** The saved cameras and layouts, kept up to date (null: not read yet). */
export function useCameraSetup(): CameraSetup | null {
  const [s, setS] = useState<CameraSetup | null>(null);
  useEffect(() => {
    let gone = false;
    let off = () => {};
    const load = () => api.camerasGet().then((x) => !gone && setS(x)).catch(() => {});
    load();
    onCamerasChanged(load).then((u) => (gone ? u() : (off = u)));
    return () => ((gone = true), off());
  }, []);
  return s;
}

/** A camera ("camera:3") or layout ("layout:2") as it would be on the screens. */
export function sceneOf(s: CameraSetup | null, source: string | null | undefined): CameraLive | null {
  if (!s || !source) return null;
  const [kind, n] = source.split(":");
  const c = kind === "camera" ? s.cameras.find((x) => x.id === Number(n)) : undefined;
  if (c) return { source, device_id: c.device_id, label: c.label || c.name, name: c.name, mode: s.mode, screens: s.screens, canvas: null };
  const l = kind === "layout" ? s.layouts.find((x) => x.id === Number(n)) : undefined;
  return l ? { source, device_id: "", label: l.name, name: l.name, mode: "full", screens: s.screens, canvas: l.canvas } : null;
}

/** Whether a screen with this look shows it (as `Camera::shows` in wp-core/src/live.rs). */
export function camShows(c: Pick<CameraLive, "screens">, role: string, look: string, mode: LiveState["mode"]): boolean {
  const on = c.screens?.length ? c.screens.includes(role) : role === "main";
  return on && !["stage", "board", "canvas"].includes(look) && (look === "lower" || mode === "live" || mode === "clear");
}

export const hasWords = (c: CameraLive | null | undefined) => !!c?.canvas?.views.some((v) => v.content.kind === "words");

export interface ScreenCamera {
  /** What it shows now. */
  cam: CameraLive | null;
  /** Opened out of sight, to be there at once. */
  warm: CameraLive[];
  offMs: number;
  /** Whether a camera covers the slides here; else it is behind the words. */
  covers: (c: CameraLive) => boolean;
  /** The one now does. */
  over: boolean;
}

/** What of the cameras one screen shows now, and what it keeps ready. */
export function screenCamera(setup: CameraSetup | null, state: LiveState | null | undefined, role: string, look: string, lost?: boolean): ScreenCamera {
  // on a lower third a single camera always fills the picture, under the words
  const here = (x: CameraLive | null): CameraLive | null => (x && look === "lower" && x.mode !== "behind" && !x.canvas ? { ...x, mode: "behind" } : x);
  const c = here(state?.camera ?? null);
  const cam = c && !lost && camShows(c, role, look, state!.mode) ? c : null;
  const next = here(sceneOf(setup, state?.camera_next));
  // covered by Blank or Logo, it stays open
  const warm = [cam ? null : c, next].filter((x): x is CameraLive => !!x && x.mode !== "corner" && camShows(x, role, look, "live"));
  // a lower third keeps its words over the camera; a layout with the words has its own
  const covers = (x: CameraLive) => hasWords(x) || (look !== "lower" && x.mode === "full");
  return { cam, warm, offMs: c ? 0 : (state?.camera_off_ms ?? 0), covers, over: !!cam && covers(cam) };
}

/** A screen keeps every camera of the switcher open while it is in use. */
export function useCamerasOpen(setup: CameraSetup | null, state: LiveState | null | undefined, role: string, look: string, off?: boolean) {
  const inUse = !off && !!setup && !!(state?.camera || state?.camera_next) && camShows(setup, role, look, "live");
  useKeepOpen(inUse ? setup!.cameras.slice(0, 6) : []);
}

// ---------- ready layouts ----------

const view = (id: string, name: string, x: number, y: number, w: number, h: number, content: CanvasContent, more?: Partial<CanvasView>): CanvasView => ({ id, name, x, y, w, h, content, background: null, opacity: 1, border: null, radius: 0, ...more });

/** Layouts to start from, filled with the cameras there are. */
export function cameraLayouts(s: CameraSetup): { name: string; about: string; canvas: Canvas }[] {
  const cam = (i: number): CanvasContent => {
    const c = s.cameras[i];
    return { kind: "camera", device_id: c?.device_id ?? "", label: c?.label ?? "" };
  };
  const name = (i: number) => s.cameras[i]?.name ?? `Camera ${i + 1}`;
  const words = (part: "full" | "lower"): CanvasContent => ({ kind: "words", part });
  const inset = { border: { color: "#ffffff", width: 2 }, radius: 2 };
  const on = (views: CanvasView[], background = "#0b1220"): Canvas => ({ views, background });
  return [
    { name: "Side by side", about: "Two cameras, half the screen each", canvas: on([view("a", name(0), 0, 0, 49.8, 100, cam(0)), view("b", name(1), 50.2, 0, 49.8, 100, cam(1))]) },
    { name: "Beside the words", about: "The preacher, and the verse or song beside", canvas: on([view("words", "Words", 38, 0, 62, 100, words("full")), view("a", name(0), 0, 0, 38, 100, cam(0))]) },
    { name: "Words below", about: "A camera on the whole screen, the words as a lower third", canvas: on([view("a", name(0), 0, 0, 100, 100, cam(0)), view("words", "Words", 0, 0, 100, 100, words("lower"))]) },
    { name: "Small camera over the words", about: "The slide on the whole screen, a camera in the corner", canvas: on([view("words", "Words", 0, 0, 100, 100, words("full")), view("a", name(0), 71, 67, 26, 28, cam(0), inset)]) },
    { name: "Camera in a camera", about: "One on the whole screen, one small", canvas: on([view("a", name(0), 0, 0, 100, 100, cam(0)), view("b", name(1), 70, 5, 27, 27, cam(1), inset)]) },
    { name: "One large, two small", about: "Three cameras", canvas: on([view("a", name(0), 0, 0, 66.4, 100, cam(0)), view("b", name(1), 66.8, 0, 33.2, 49.7, cam(1)), view("c", name(2), 66.8, 50.3, 33.2, 49.7, cam(2))]) },
    { name: "Four cameras", about: "A quarter of the screen each", canvas: on([view("a", name(0), 0, 0, 49.8, 49.7, cam(0)), view("b", name(1), 50.2, 0, 49.8, 49.7, cam(1)), view("c", name(2), 0, 50.3, 49.8, 49.7, cam(2)), view("d", name(3), 50.2, 50.3, 49.8, 49.7, cam(3))]) },
  ];
}
