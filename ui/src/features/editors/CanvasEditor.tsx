import { useUnsaved } from "../../unsaved";
import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { catchMiddle, undoKeys, useUndo } from "../../ui/useUndo";
import { api, type CameraSetup, type Canvas, type CanvasContent, type CanvasTemplate, type CanvasView, type MediaItem, type OutputConfig, type Squeeze, type ViewStyle } from "../../api";
import { gradient, lookOf } from "../../live/viewStyle";
import { FontPicker } from "../../theme/FontPicker";
import { COLOURS } from "../../titles/look";
import { useBrand } from "../../theme/brand";
import { ColourSets, SqueezeGallery, paintFrom } from "../../squeeze/SqueezeGallery";
import { paletteOf, recolour } from "../../squeeze/designs";
import { Icon } from "../../Icon";
import { askYes } from "../../ask";
import { ScreenSample, SqueezePic } from "../../SqueezePanel";
import { loadOffering } from "../../OfferingSlide";
import { CanvasPiece, SqueezeFrame, lengthOf, outOf, qrPath } from "../../live/CanvasPieces";
import { useLogoMedia } from "../../live/feeds";
import { NO_CAMERAS, cameraLayouts, useCameraSetup } from "../../cameras/setup";
import { defaultLook } from "../../live/outputs";
import { useDismiss } from "../../useDismiss";

// The screen canvas: one screen split into views (an LED wall, picture-in-picture, a composed
// stream). Pick a layout to start, then move, resize and fill each view. Saving puts the
// screen on the Canvas look.

const KINDS: [CanvasContent["kind"], string][] = [
  ["words", "Live words"],
  ["media", "Picture or video"],
  ["camera", "Camera or NDI source"],
  ["text", "Text"],
  ["clock", "Clock"],
  ["countdown", "Countdown"],
  ["qr", "QR code"],
  ["logo", "Logo"],
  ["empty", "A panel of colour"],
];
const PARTS: [string, string][] = [
  ["full", "Whole slide (theme and background)"],
  ["lower", "As a lower third"],
  ["words", "Words alone"],
];
const SWATCHES = ["#000000", "#0b1220", "#111827", "#1e3a5f", "#4a3b1a", "#2e1f47", "#123524", "#ffffff"];

/** The colours this canvas was made with, offered first. */
const NONE: string[] = [];
const OwnColours = createContext<string[]>(NONE);

const blank = (kind: CanvasContent["kind"]): CanvasContent => {
  switch (kind) {
    case "words":
      return { kind, part: "full" };
    case "media":
      return { kind, media_id: 0, fit: "cover" };
    case "camera":
      return { kind, device_id: "", label: "" };
    case "text":
      return { kind, text: "Welcome", color: "#ffffff", size: 30, align: "center", bold: true };
    case "clock":
      return { kind, seconds: false, color: "#ffffff" };
    case "countdown":
      return { kind, of: "timer", color: "#ffffff" };
    case "qr":
      return { kind, text: "" };
    default:
      return { kind } as CanvasContent;
  }
};

const round = (n: number) => Math.round(n * 100) / 100;
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/** What a view shows, in a few words. */
function summary(c: CanvasContent, media: MediaItem[]): string {
  switch (c.kind) {
    case "words":
      return c.part === "lower" ? "Live words, lower third" : c.part === "words" ? "Live words alone" : "The live slide";
    case "media":
      return media.find((m) => m.id === c.media_id)?.title ?? "Choose a picture or video";
    case "camera":
      return c.label || (c.device_id ? "Camera" : "Choose a camera");
    case "text":
      return c.text || "Text";
    case "clock":
      return "Clock";
    case "logo":
      return "Logo";
    case "countdown":
      return c.of === "back" ? "Time until it goes back" : "The service timer";
    case "qr":
      return !c.text.trim() ? "Paste its link or text" : qrPath(c.text) ? "QR code" : "Too long for a QR code";
    case "program":
      return "What is live, squeezed";
    default:
      return "A panel of colour";
  }
}

const ICONS: Record<string, string> = { words: "slides", media: "image", camera: "video", text: "heading", clock: "timer", logo: "logo", empty: "blank", program: "monitor", qr: "qr", countdown: "timer" };

/** A ready layout with what the church already typed for its offering slide. */
function withOffering(cv: Canvas): Canvas {
  const o = loadOffering();
  const way = o.lines.find((l) => l.number.trim());
  const fill = (t: string) => (way ? t.replace("Mobile Money: type the number here", `${way.network}: ${way.number.trim()}`).replace("Type the number here", way.number.trim()).replace("Name on the account", way.name.trim() || "Name on the account") : t);
  return { ...cv, views: cv.views.map((v) => (v.content.kind === "text" ? { ...v, content: { ...v.content, text: fill(v.content.text) } } : v.content.kind === "qr" && !v.content.text ? { ...v, content: { ...v.content, text: o.qr.trim() } } : v)) };
}

const NEW_SQUEEZE: Squeeze = { id: null, name: "Offering", canvas: { views: [], background: "#0b1a33" }, ms: 900, motion: "slide", screens: [], seconds: null };

/** Arranges a screen's canvas or, with `squeeze` (its id, or null for a new one), a squeeze
 *  back, or with `layout` a layout of the camera switcher. */
export function CanvasEditor({ role: firstRole, squeeze, layout, onClose }: { role?: string; squeeze?: number | null; layout?: number | null; onClose: () => void }) {
  const isSq = squeeze !== undefined;
  // a camera layout: its name and number; the cameras it can show
  const isCam = layout !== undefined;
  const [cam, setCam] = useState<{ id: number | null; name: string }>({ id: layout ?? null, name: "" });
  const cams = useCameraSetup();
  const [sq, setSq] = useState<Squeeze>(NEW_SQUEEZE);
  const [savedSq, setSavedSq] = useState("");
  // the movement, played in the drawing
  const [trying, setTrying] = useState<"off" | "ready" | "on">("off");
  const logo = useLogoMedia();
  const [outputs, setOutputs] = useState<OutputConfig[]>([]);
  const [role, setRole] = useState(firstRole ?? "main");
  const [canvas, setCanvas] = useState<Canvas>({ views: [], background: "#000000" });
  const [savedJson, setSavedJson] = useState("");
  const [sel, setSel] = useState<string | null>(null);
  const [snap, setSnap] = useState(true);
  const [templates, setTemplates] = useState<CanvasTemplate[]>([]);
  const [picking, setPicking] = useState(false);
  const [media, setMedia] = useState<MediaItem[]>([]);
  const [size, setSize] = useState<{ w: number; h: number }>({ w: 1920, h: 1080 });
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const stage = useRef<HTMLDivElement>(null);

  const cfg = outputs.find((o) => o.role === role);
  const dirty = isCam ? JSON.stringify({ name: cam.name, canvas }) !== savedJson : isSq ? JSON.stringify({ ...sq, canvas }) !== savedSq : JSON.stringify(canvas) !== savedJson || cfg?.look !== "canvas";
  // what the person changed (a screen that never had a canvas is not "changed" by being looked at)
  const changed = isSq || isCam ? dirty && canvas.views.length > 0 : savedJson !== "" && JSON.stringify(canvas) !== savedJson;
  useUnsaved(changed);
  const view = canvas.views.find((v) => v.id === sel) ?? null;

  const steps = useUndo(canvas, setCanvas);
  const [mid, setMid] = useState<[boolean, boolean]>([false, false]);

  const openLayout = (x: CameraSetup) => {
    setTemplates(cameraLayouts(x));
    const l = x.layouts.find((y) => y.id === layout);
    if (layout == null) return;
    if (!l) return void setMsg({ text: "That layout was deleted.", bad: true });
    steps.fresh();
    setCam({ id: l.id, name: l.name });
    setCanvas(structuredClone(l.canvas));
    setSavedJson(JSON.stringify({ name: l.name, canvas: l.canvas }));
  };

  const loadScreen = (list: OutputConfig[], r: string) => {
    const c = list.find((o) => o.role === r);
    const cv: Canvas = c?.canvas?.views?.length ? structuredClone(c.canvas) : { views: [], background: "#000000" };
    // an empty screen is what the editor already holds: nothing to wait for
    if (JSON.stringify(cv) === JSON.stringify(canvas)) steps.settled();
    else steps.fresh();
    setCanvas(cv);
    setSavedJson(JSON.stringify(cv));
    setSel(cv.views[cv.views.length - 1]?.id ?? null);
    setMsg(null);
  };

  useEffect(() => {
    api
      .outputConfigs()
      .then((list) => {
        setOutputs(list);
        if (isSq || isCam) return;
        loadScreen(list, firstRole ?? "main");
        // a screen with no views yet starts at the layouts
        if (!list.find((o) => o.role === (firstRole ?? "main"))?.canvas?.views?.length) setPicking(true);
      })
      .catch(() => {});
    if (isCam) {
      if (layout == null) setPicking(true);
      void api.camerasGet().then((x) => openLayout(x));
    } else (isSq ? api.squeezeTemplates() : api.canvasTemplates()).then(setTemplates).catch(() => {});
    if (isSq) {
      if (squeeze == null) setPicking(true);
      else
        api
          .squeezesList()
          .then((all) => {
            const s = all.find((x) => x.id === squeeze);
            if (!s) return void setMsg({ text: "That squeeze back was deleted.", bad: true });
            steps.fresh();
            setSq(s);
            setCanvas(structuredClone(s.canvas));
            setSavedSq(JSON.stringify(s));
          })
          .catch(() => {});
    }
    api.listMedia(null, "").then((all) => setMedia(all.filter((m) => m.kind !== "audio" && !m.missing))).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // the screen's own size, for the drawing's shape
  useEffect(() => {
    if (!cfg) return;
    if (cfg.ndi) return void setSize({ w: cfg.ndi.width, h: cfg.ndi.height });
    if (cfg.custom) return void setSize({ w: cfg.custom.w, h: cfg.custom.h });
    api
      .displays()
      .then((d) => {
        const m = d.find((x) => x.index === cfg.display_index) ?? (cfg.display_name ? d.find((x) => x.name === cfg.display_name) : undefined);
        setSize(m ? { w: m.width, h: m.height } : { w: 1920, h: 1080 });
      })
      .catch(() => setSize({ w: 1920, h: 1080 }));
  }, [cfg]);

  const change = (id: string, p: Partial<CanvasView>) => setCanvas((c) => ({ ...c, views: c.views.map((v) => (v.id === id ? { ...v, ...p } : v)) }));
  const setContent = (id: string, content: CanvasContent) => change(id, { content });

  const switchScreen = async (r: string) => {
    if (r === role) return;
    if (JSON.stringify(canvas) !== savedJson && !(await askYes("Leave this screen's canvas without saving?"))) return;
    setRole(r);
    loadScreen(outputs, r);
  };

  const useTemplate = async (t: Pick<CanvasTemplate, "name" | "canvas">) => {
    if (canvas.views.length && !(await askYes(`Replace the views here with “${t.name}”?`, { yes: "Replace" }))) return;
    const cv = isSq ? withOffering(structuredClone(t.canvas)) : structuredClone(t.canvas);
    setCanvas(cv);
    if (isCam && !cam.name) setCam({ ...cam, name: t.name });
    // a squeeze back starts at its name, speed and screens
    setSel(isSq ? null : cv.views.find((v) => v.content.kind === "words")?.id ?? cv.views[0]?.id ?? null);
    setPicking(false);
  };

  const addView = () => {
    const n = canvas.views.length + 1;
    let id = `view-${n}`;
    while (canvas.views.some((v) => v.id === id)) id += "x";
    const v: CanvasView = { id, name: `View ${n}`, x: 30, y: 30, w: 40, h: 40, content: isSq ? { kind: "text", text: "Your text", color: "#ffffff", size: 30, align: "center", bold: true } : isCam ? { kind: "camera", device_id: "", label: "" } : canvas.views.length ? { kind: "empty" } : { kind: "words", part: "full" }, background: null, opacity: 1, border: null, radius: 0 };
    setCanvas((c) => ({ ...c, views: [...c.views, v] }));
    setSel(id);
  };

  const remove = (id: string) => {
    if (canvas.views.find((v) => v.id === id)?.content.kind === "program") return; // a squeeze back always has its screen
    setCanvas((c) => ({ ...c, views: c.views.filter((v) => v.id !== id) }));
    setSel(null);
  };

  const duplicate = (v: CanvasView) => {
    let id = `${v.id}-copy`;
    while (canvas.views.some((x) => x.id === id)) id += "x";
    const copy = { ...structuredClone(v), id, name: `${v.name} copy`, x: clamp(v.x + 3, 0, 100 - v.w), y: clamp(v.y + 3, 0, 100 - v.h) };
    setCanvas((c) => ({ ...c, views: [...c.views, copy] }));
    setSel(id);
  };

  // front and back: later views sit in front
  const move = (id: string, d: 1 | -1) =>
    setCanvas((c) => {
      const i = c.views.findIndex((v) => v.id === id);
      const j = i + d;
      if (i < 0 || j < 0 || j >= c.views.length) return c;
      const views = [...c.views];
      [views[i], views[j]] = [views[j], views[i]];
      return { ...c, views };
    });

  const save = async () => {
    if (isCam) {
      try {
        const x = (await api.camerasGet().catch(() => null)) ?? NO_CAMERAS;
        const name = cam.name.trim();
        if (!name) throw new Error("Give the layout a name.");
        const id = cam.id != null && x.layouts.some((l) => l.id === cam.id) ? cam.id : Math.max(0, ...x.layouts.map((l) => l.id)) + 1;
        const l = { id, name, canvas };
        await api.camerasSave({ ...x, layouts: x.layouts.some((y) => y.id === id) ? x.layouts.map((y) => (y.id === id ? l : y)) : [...x.layouts, l] });
        setCam({ id, name });
        setSavedJson(JSON.stringify({ name, canvas }));
        setMsg({ text: "Saved. It is in the row of cameras, in the service." });
      } catch (e) {
        setMsg({ text: String(e instanceof Error ? e.message : e), bad: true });
      }
      return;
    }
    if (isSq) {
      try {
        const id = await api.squeezeSave({ ...sq, canvas });
        const s = { ...sq, id, canvas };
        setSq(s);
        setSavedSq(JSON.stringify(s));
        setMsg({ text: "Saved. Bring it on with Squeeze, in the service." });
      } catch (e) {
        setMsg({ text: String(e instanceof Error ? e.message : e), bad: true });
      }
      return;
    }
    if (!cfg) return;
    try {
      await api.saveOutputConfig({ ...cfg, look: "canvas", layers: null, canvas });
      const list = await api.outputConfigs();
      setOutputs(list);
      setSavedJson(JSON.stringify(canvas));
      setMsg({ text: cfg.look === "canvas" ? "Saved: the screen shows it now." : `Saved: ${cfg.name} now shows this canvas.` });
    } catch (e) {
      setMsg({ text: String(e instanceof Error ? e.message : e), bad: true });
    }
  };

  // plays the movement once in the drawing: in, a moment there, and back
  const tryIt = () => {
    setSel(null);
    setTrying("ready");
    setTimeout(() => setTrying("on"), 350);
    const [inn, out] = [lengthOf(sample), outOf(sample)];
    setTimeout(() => setTrying("ready"), 350 + inn + 1600);
    setTimeout(() => setTrying("off"), 350 + inn + out + 1800);
  };
  const sample = useMemo<Squeeze>(() => ({ ...sq, id: sq.id ?? 0, canvas }), [sq, canvas]);
  const close = async () => {
    if (changed && !(await askYes(`Close without saving this ${isSq ? "squeeze back" : isCam ? "layout" : "canvas"}?`))) return;
    onClose();
  };

  // dragging a view, or one of its edges and corners
  const drag = (e: React.PointerEvent, v: CanvasView, edge: string) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    setSel(v.id);
    const box = stage.current?.getBoundingClientRect();
    if (!box) return;
    const start = { x: e.clientX, y: e.clientY };
    const from = { x: v.x, y: v.y, w: v.w, h: v.h };
    const step = snap ? 2.5 : 0.5;
    const q = (n: number) => round(Math.round(n / step) * step);
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const moveTo = (ev: PointerEvent) => {
      const dx = ((ev.clientX - start.x) / box.width) * 100;
      const dy = ((ev.clientY - start.y) / box.height) * 100;
      let { x, y, w, h } = from;
      if (edge === "move") {
        let cx = false;
        let cy = false;
        x = clamp(q(from.x + dx), 0, 100 - w);
        y = clamp(q(from.y + dy), 0, 100 - h);
        // the middle of the screen catches a view that comes near it (Alt: place freely)
        if (!ev.altKey) ([x, cx] = catchMiddle(x, w, 1.3)), ([y, cy] = catchMiddle(y, h, 1.8));
        setMid([cx, cy]);
      } else {
        if (edge.includes("w")) {
          const nx = clamp(q(from.x + dx), 0, from.x + from.w - 2);
          w = round(from.x + from.w - nx);
          x = nx;
        }
        if (edge.includes("e")) w = clamp(q(from.x + from.w + dx) - from.x, 2, 100 - from.x);
        if (edge.includes("n")) {
          const ny = clamp(q(from.y + dy), 0, from.y + from.h - 2);
          h = round(from.y + from.h - ny);
          y = ny;
        }
        if (edge.includes("s")) h = clamp(q(from.y + from.h + dy) - from.y, 2, 100 - from.y);
      }
      // the box for the screen keeps the screen's shape (Shift: any shape, cut to fit)
      if (edge !== "move" && v.content.kind === "program" && !ev.shiftKey) {
        const side = edge === "n" || edge === "s" ? h : edge === "e" || edge === "w" ? w : Math.max(w, h);
        const west = edge.includes("w");
        const north = edge.includes("n");
        const s = Math.min(side, west ? from.x + from.w : 100 - from.x, north ? from.y + from.h : 100 - from.y);
        [w, h] = [s, s];
        x = west ? from.x + from.w - s : from.x;
        y = north ? from.y + from.h - s : from.y;
      }
      change(v.id, { x: round(x), y: round(y), w: round(w), h: round(h) });
    };
    const up = () => {
      setMid([false, false]);
      el.removeEventListener("pointermove", moveTo);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
    };
    el.addEventListener("pointermove", moveTo);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
  };

  // arrow keys nudge the chosen view; Delete removes it
  const onKey = (e: React.KeyboardEvent) => {
    if (undoKeys(e, steps)) return;
    if (!view || (e.target as HTMLElement).closest("input, textarea, select")) return;
    const d = e.shiftKey ? 5 : 0.5;
    const nudge: Record<string, [number, number]> = { ArrowLeft: [-d, 0], ArrowRight: [d, 0], ArrowUp: [0, -d], ArrowDown: [0, d] };
    if (nudge[e.key]) {
      e.preventDefault();
      const [dx, dy] = nudge[e.key];
      change(view.id, { x: round(clamp(view.x + dx, 0, 100 - view.w)), y: round(clamp(view.y + dy, 0, 100 - view.h)) });
    } else if (e.key === "Delete") {
      e.preventDefault();
      remove(view.id);
    }
  };

  const ratio = size.w / size.h;
  const g = (a: number, b: number): number => (b ? g(b, a % b) : a);
  const d = g(size.w, size.h);
  const ratioText = size.w / d <= 32 ? `${size.w / d}:${size.h / d}` : `${ratio.toFixed(2)}:1`;

  return (
    <OwnColours.Provider value={canvas.palette ?? NONE}>
    <div className="cve" onKeyDown={onKey}>
      <header className="cve__bar">
        {isCam ? (
          <label className="cve__screen">
            <span>Name</span>
            <input className="wp-input" value={cam.name} placeholder="Preacher and verse…" onChange={(e) => setCam({ ...cam, name: e.target.value })} aria-label="Name of the layout" />
          </label>
        ) : isSq ? (
          <label className="cve__screen">
            <span>Name</span>
            <input className="wp-input" value={sq.name} onChange={(e) => setSq({ ...sq, name: e.target.value })} aria-label="Name of the squeeze back" />
          </label>
        ) : (
        <label className="cve__screen">
          <span>Screen</span>
          <select className="wp-input" value={role} onChange={(e) => void switchScreen(e.target.value)} aria-label="Screen to arrange">
            {outputs.map((o) => (
              <option key={o.role} value={o.role}>
                {o.name}
                {o.look === "canvas" ? " (canvas)" : ""}
              </option>
            ))}
          </select>
        </label>
        )}
        <span className="cve__size" title="The screen's size: the drawing has its shape">
          {size.w} × {size.h} · {ratioText}
        </span>
        <button className="wp-btn" onClick={() => setPicking(true)}>
          <Icon name="layers" /> {isSq ? "Designs" : "Layouts"}
        </button>
        {isSq && (
          <>
            <button className={`wp-btn ${view ? "" : "is-on"}`} onClick={() => setSel(null)}>
              <Icon name="settings" /> Movement and screens
            </button>
            <button className="wp-btn" disabled={!canvas.views.length || trying !== "off"} onClick={tryIt} title="Play the movement here; nothing goes to the screens">
              <Icon name="play" /> Try it
            </button>
          </>
        )}
        <button className="wp-btn" onClick={addView} disabled={canvas.views.length >= 24}>
          <Icon name="plus" /> Add view
        </button>
        <button className="wp-btn wp-btn--quiet" disabled={!steps.canUndo} onClick={steps.undo} title="Undo (Ctrl+Z)">
          Undo
        </button>
        <button className="wp-btn wp-btn--quiet" disabled={!steps.canRedo} onClick={steps.redo} title="Redo (Ctrl+Y)">
          Redo
        </button>
        <button className={`wp-btn ${snap ? "is-on" : ""}`} aria-pressed={snap} onClick={() => setSnap(!snap)} title="Snap to a 2.5 % grid while dragging (Shift + arrows: 5 %)">
          Grid
        </button>
        <span className="wp-spacer" />
        {msg && <span className={`cve__msg ${msg.bad ? "is-bad" : ""}`} role="status">{msg.text}</span>}
        <button className="wp-btn wp-btn--primary" onClick={() => void save()} disabled={!canvas.views.length || !dirty}>
          {!isSq && !isCam && cfg && cfg.look !== "canvas" ? "Save and use on this screen" : "Save"}
        </button>
        <button className="wp-btn wp-btn--quiet" onClick={() => void close()}>
          Close
        </button>
      </header>

      <div className="cve__body">
        <div className="cve__work">
          <div className="cve__stagewrap" onPointerDown={() => setSel(null)}>
            <div ref={stage} className={`cve__stage ${snap ? "has-grid" : ""}`} style={{ aspectRatio: `${size.w} / ${size.h}`, background: gradient(canvas.background, canvas.background2, canvas.angle), ["--cve-r" as string]: String(ratio) }} aria-label="Canvas">
              {canvas.views.map((v, i) => {
                const m = v.content.kind === "media" ? media.find((x) => x.id === (v.content as { media_id: number }).media_id) : undefined;
                return (
                  <div
                    key={v.id}
                    className={`cve__view ${sel === v.id ? "is-sel" : ""} ${v.content.kind === "text" || v.content.kind === "clock" || v.content.kind === "countdown" || (v.content.kind === "qr" && v.content.text.trim()) || m ? "is-real" : ""}`}
                    style={{ left: `${v.x}%`, top: `${v.y}%`, width: `${v.w}%`, height: `${v.h}%`, zIndex: i + 1, opacity: Math.max(0.35, v.opacity), borderRadius: v.radius ? `${v.radius}%` : undefined }}
                    onPointerDown={(e) => drag(e, v, "move")}
                    role="button"
                    tabIndex={0}
                    aria-label={`View: ${v.name}`}
                    aria-pressed={sel === v.id}
                    onFocus={() => setSel(v.id)}
                  >
                    {/* what is known already is drawn as the screen will show it */}
                    {(v.background || v.style) && <span className="cve__skin" style={{ ...lookOf(v), borderRadius: "inherit" }} />}
                    {v.border && <span className="cve__skin cve__skin--edge" style={{ boxShadow: `inset 0 0 0 ${Math.max(1, v.border.width / 2)}px ${v.border.color}`, borderRadius: "inherit" }} />}
                    {v.content.kind === "program" ? (
                      <span className="cve__real" style={v.style?.shape ? { clipPath: lookOf(v).clipPath } : undefined}><ScreenSample /></span>
                    ) : v.content.kind === "text" || v.content.kind === "clock" || v.content.kind === "countdown" || (v.content.kind === "qr" && qrPath(v.content.text)) || (v.content.kind === "logo" && logo) || m ? (
                      <span className="cve__real" style={v.style?.shape ? { clipPath: lookOf(v).clipPath } : undefined}><CanvasPiece content={v.content} style={v.style} showing logo={logo} still /></span>
                    ) : v.content.kind === "camera" && v.content.device_id && isCam ? (
                      <span className="cve__real" style={v.style?.shape ? { clipPath: lookOf(v).clipPath } : undefined}><CanvasPiece content={v.content} style={v.style} showing logo={logo} still cams /></span>
                    ) : v.content.kind === "empty" && (isSq || isCam) ? null : (
                      <span className="cve__what">
                        <Icon name={ICONS[v.content.kind]} />
                        <span>{(v.content.kind === "camera" && isCam && cams?.cameras.find((c) => v.content.kind === "camera" && c.device_id === v.content.device_id)?.name) || summary(v.content, media)}</span>
                      </span>
                    )}
                    <span className="cve__label">{v.name}</span>
                    {sel === v.id &&
                      ["n", "s", "e", "w", "ne", "nw", "se", "sw"].map((h) => <span key={h} className={`cve__h cve__h--${h}`} onPointerDown={(e) => drag(e, v, h)} aria-hidden="true" />)}
                  </div>
                );
              })}
              {mid[0] && <span className="mid-line mid-line--v" aria-hidden="true" />}
              {mid[1] && <span className="mid-line mid-line--h" aria-hidden="true" />}
              {trying !== "off" && (
                <div className="cve__try">
                  <SqueezeFrame on={trying === "on" ? sample : null} logo={logo} still>
                    <ScreenSample label="What is live" />
                  </SqueezeFrame>
                </div>
              )}
              {!canvas.views.length && (
                <div className="cve__empty">
                  <p>No views yet.</p>
                  <button className="wp-btn wp-btn--primary" onClick={() => setPicking(true)}>
                    Choose a layout
                  </button>
                </div>
              )}
            </div>
          </div>
          <p className="cve__hint">{isSq ? "“The screen” is where the live picture goes; it keeps its shape as you resize it (Shift: any shape, cut to fit). Everything else comes in around it." : "Drag a view to move it, its edges to resize it. Arrows nudge the chosen view (Shift: 5 %). Later views sit in front."}</p>
          <div className="cve__views" role="listbox" aria-label="Views on this screen, front first">
            {[...canvas.views].reverse().map((v) => (
              <button key={v.id} role="option" aria-selected={sel === v.id} className={sel === v.id ? "is-sel" : ""} onClick={() => setSel(v.id)}>
                <Icon name={ICONS[v.content.kind]} />
                <strong>{v.name}</strong>
                <span>{(v.content.kind === "camera" && isCam && cams?.cameras.find((c) => v.content.kind === "camera" && c.device_id === v.content.device_id)?.name) || summary(v.content, media)}</span>
              </button>
            ))}
          </div>
        </div>

        <aside className="cve__side" aria-label="View settings">
          {!view ? (
            <>
              {isSq && <WholeColours canvas={canvas} onChange={setCanvas} />}
              {isSq && <SqueezeSettings s={sq} canvas={canvas} outputs={outputs} onChange={(p) => setSq({ ...sq, ...p })} onCanvas={setCanvas} />}
              <h3>{isSq || isCam ? "Background" : "Canvas"}</h3>
              <Colour label="Behind every view" value={canvas.background} onChange={(c) => setCanvas({ ...canvas, background: c ?? "#000000" })} />
              <Blend second={canvas.background2} angle={canvas.angle} onChange={(background2, angle) => setCanvas({ ...canvas, background2, angle })} />
              <p className="wp-note">Choose a view in the drawing or the list to change it.</p>
            </>
          ) : (
            <ViewPanel
              v={view}
              isSq={isSq}
              cameras={cams?.cameras}
              media={media}
              first={canvas.views[0]?.id === view.id}
              last={canvas.views[canvas.views.length - 1]?.id === view.id}
              onChange={(p) => change(view.id, p)}
              onContent={(c) => setContent(view.id, c)}
              onForward={() => move(view.id, 1)}
              onBack={() => move(view.id, -1)}
              onDuplicate={() => duplicate(view)}
              onRemove={() => remove(view.id)}
            />
          )}
        </aside>
      </div>

      {picking && isSq && <SqueezeGallery plain={templates} onPick={(t) => void useTemplate(t)} onClose={() => setPicking(false)} />}
      {picking && !isSq && <Layouts real={isCam} words={isCam ? "Words" : undefined} templates={templates} onPick={(t) => void useTemplate(t)} onClose={() => setPicking(false)} />}
    </div>
    </OwnColours.Provider>
  );
}

/** A squeeze back's own settings: how it moves, where it plays, and when it goes back. */
function SqueezeSettings({ s, canvas, outputs, onChange, onCanvas }: { s: Squeeze; canvas: Canvas; outputs: OutputConfig[]; onChange: (p: Partial<Squeeze>) => void; onCanvas: (c: Canvas) => void }) {
  // the parts one after another: each panel (and what lies on it) a little later than the last
  const order = (gap: number) => {
    const parts = canvas.views.filter((v) => v.content.kind !== "program" && !(v.w >= 90 && v.h >= 90));
    // from the left and the top, as one reads; a part that lies on another moves with it
    const within = (v: CanvasView) => parts.find((p) => p !== v && p.w * p.h > v.w * v.h && p.x <= v.x + 0.5 && p.y <= v.y + 0.5 && p.x + p.w >= v.x + v.w - 0.5 && p.y + p.h >= v.y + v.h - 0.5);
    const free = parts.filter((v) => !within(v)).sort((a, b) => a.y - b.y || a.x - b.x);
    onCanvas({
      ...canvas,
      views: canvas.views.map((v) => {
        const i = free.indexOf(within(v) ?? v);
        const { delay: _, ...rest } = v.style ?? {};
        const style: ViewStyle = gap && i > 0 ? { ...rest, delay: i * gap } : rest;
        return { ...v, style: Object.keys(style).length ? style : undefined };
      }),
    });
  };
  const can = outputs.filter((o) => !["stage", "board"].includes(o.look ?? defaultLook(o.role)));
  const lower = can.filter((o) => (o.look ?? defaultLook(o.role)) === "lower" && s.screens.includes(o.role));
  return (
    <>
      <h3>Movement</h3>
      <label className="cve__field">
        <span className="cve__k">The panels</span>
        <select className="wp-input" value={s.motion} onChange={(e) => onChange({ motion: e.target.value as Squeeze["motion"] })} aria-label="How the panels come in">
          <option value="slide">Push in from the edges</option>
          <option value="fade">Fade in</option>
        </select>
      </label>
      <label className="cve__field">
        <span className="cve__k">It moves</span>
        <select className="wp-input" value={s.ease ?? ""} onChange={(e) => onChange({ ease: (e.target.value || undefined) as Squeeze["ease"] })} aria-label="How the movement runs">
          <option value="">Smoothly</option>
          <option value="soft">Softly, slow at both ends</option>
          <option value="quick">Quickly, then settles</option>
          <option value="back">A little too far, and back</option>
          <option value="even">At one speed</option>
        </select>
      </label>
      <div className="cve__field">
        <span className="cve__k">The parts come in</span>
        <div className="cve__seg" role="group" aria-label="The parts come in">
          <button onClick={() => order(0)}>Together</button>
          <button onClick={() => order(140)}>Close behind</button>
          <button onClick={() => order(400)}>One by one</button>
        </div>
      </div>
      <label className="cve__field">
        <span className="cve__k">Takes {(s.ms / 1000).toFixed(1)} seconds</span>
        <input type="range" min={0} max={3000} step={100} value={s.ms} onChange={(e) => onChange({ ms: Number(e.target.value) })} aria-label="How long the movement takes" />
      </label>
      <label className="cve__field">
        <span className="cve__k">Going back takes {((s.out_ms ?? s.ms) / 1000).toFixed(1)} seconds</span>
        <input type="range" min={0} max={3000} step={100} value={s.out_ms ?? s.ms} onChange={(e) => onChange({ out_ms: Number(e.target.value) })} aria-label="How long going back takes" />
      </label>
      <label className="cve__check">
        <input type="checkbox" checked={s.seconds != null} onChange={(e) => onChange({ seconds: e.target.checked ? 60 : null })} /> Goes back by itself
      </label>
      {s.seconds != null && (
        <label className="cve__num">
          <span>After (seconds)</span>
          <input type="number" min={3} max={3600} value={s.seconds} onChange={(e) => onChange({ seconds: clamp(Math.round(Number(e.target.value)) || 3, 3, 3600) })} aria-label="Goes back after (seconds)" />
        </label>
      )}
      <h3>Screens</h3>
      <div className="cve__checks">
        <label className="cve__check">
          <input type="checkbox" checked={!s.screens.length} onChange={(e) => onChange({ screens: e.target.checked ? [] : can.filter((o) => (o.look ?? defaultLook(o.role)) !== "lower").map((o) => o.role) })} /> Every full screen
        </label>
        {!!s.screens.length &&
          can.map((o) => (
            <label key={o.role} className="cve__check">
              <input type="checkbox" checked={s.screens.includes(o.role)} onChange={(e) => onChange({ screens: e.target.checked ? [...s.screens, o.role] : s.screens.filter((r) => r !== o.role) })} /> {o.name}
            </label>
          ))}
      </div>
      {!!lower.length && <p className="wp-note">On a lower third the box is see-through: the panels come in over your camera in OBS or vMix, and the camera itself stays full size there.</p>}
    </>
  );
}

function Layouts({ templates, onPick, onClose, real, words }: { real?: boolean; words?: string; templates: CanvasTemplate[]; onPick: (t: CanvasTemplate) => void; onClose: () => void }) {
  const dismiss = useDismiss<HTMLDivElement>(onClose);
  return (
    <div className="wp-scrim">
      <div ref={dismiss} className="wp-dialog wp-dialog--wide cve-layouts" role="dialog" aria-modal="true" aria-label="Choose a layout">
        <header className="wp-dialog__head">
          <h2>Choose a layout</h2>
          <button className="wp-btn wp-btn--quiet" onClick={onClose}>
            Close
          </button>
        </header>
        <p className="cve-layouts__note">{templates.length} starting arrangements. Every view can be moved, resized and filled after.</p>
        <div className="cve-layouts__grid">
          {templates.map((t) => (
            <button key={t.name} className="cve-layouts__card" onClick={() => onPick(t)}>
              {real ? (
                <SqueezePic s={t} words={words} cams={!!words} />
              ) : (
              <span className="cve-layouts__pic" aria-hidden="true">
                {t.canvas.views.map((v) => (
                  <span key={v.id} className={`is-${v.content.kind}`} style={{ left: `${v.x}%`, top: `${v.y}%`, width: `${v.w}%`, height: `${v.h}%` }} />
                ))}
              </span>
              )}
              <strong>{t.name}</strong>
              <small>{t.about}</small>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

/** The colour sets for the whole squeeze back; a part coloured by hand keeps its colour. */
function WholeColours({ canvas, onChange }: { canvas: Canvas; onChange: (c: Canvas) => void }) {
  const brand = useBrand();
  if (!canvas.palette?.length) return null;
  const now = COLOURS.find((c) => paletteOf(paintFrom(c, brand)).join() === canvas.palette!.join());
  return (
    <>
      <h3>Colours</h3>
      <ColourSets value={now?.key ?? null} onPick={(c) => onChange(recolour(canvas, paintFrom(c, brand)))} />
    </>
  );
}

/** A second colour that the first blends into, and in which direction. */
function Blend({ second, angle = 135, onChange }: { second?: string; angle?: number; onChange: (second: string | undefined, angle: number | undefined) => void }) {
  return (
    <>
      <label className="cve__check">
        <input type="checkbox" checked={!!second} onChange={(e) => (e.target.checked ? onChange("#1e3a5f", angle) : onChange(undefined, undefined))} /> Blend into a second colour
      </label>
      {second && (
        <>
          <Colour label="Second colour" value={second} onChange={(c) => onChange(c ?? "#000000", angle)} />
          <label className="cve__field">
            <span className="cve__k">Direction: {angle}°</span>
            <input type="range" min={0} max={360} step={15} value={angle} onChange={(e) => onChange(second, Number(e.target.value))} aria-label="Direction of the blend" />
          </label>
        </>
      )}
    </>
  );
}

function Colour({ label, value, onChange, none }: { label: string; value: string | null; onChange: (c: string | null) => void; none?: string }) {
  const own = useContext(OwnColours);
  const all = own.length ? [...new Set([...own, "#000000", "#ffffff"])] : SWATCHES;
  return (
    <div className="cve__colour" role="group" aria-label={label}>
      <span className="cve__k">{label}</span>
      <div className="cve__swatches">
        {none && (
          <button className={`cve__sw cve__sw--none ${value == null ? "is-on" : ""}`} title={none} aria-label={none} aria-pressed={value == null} onClick={() => onChange(null)} />
        )}
        {all.map((c) => (
          <button key={c} className={`cve__sw ${value === c ? "is-on" : ""}`} style={{ background: c }} title={c} aria-label={c} aria-pressed={value === c} onClick={() => onChange(c)} />
        ))}
        <input type="color" value={value ?? "#000000"} onChange={(e) => onChange(e.target.value)} aria-label={`${label}: your own colour`} />
      </div>
    </div>
  );
}

type Page = "content" | "look" | "move" | "place";
/** The page of the panel stays as one goes from view to view. */
let lastPage: Page = "content";
const SHAPES: [string, string][] = [
  ["", "Straight"],
  ["slant", "Slanted at the right"],
  ["slant-back", "Slanted at the left"],
  ["both", "Slanted at both sides"],
  ["arrow", "Arrow"],
  ["circle", "Circle"],
];
const ENTERS: [string, string][] = [
  ["", "As the whole does (nearest edge)"],
  ["left", "From the left"],
  ["right", "From the right"],
  ["top", "From above"],
  ["bottom", "From below"],
  ["fade", "Fades in"],
  ["grow", "Grows in its place"],
  ["wipe", "Is uncovered from the left"],
];

function ViewPanel({
  v,
  isSq,
  cameras,
  media,
  first,
  last,
  onChange,
  onContent,
  onForward,
  onBack,
  onDuplicate,
  onRemove,
}: {
  v: CanvasView;
  isSq: boolean;
  cameras?: CameraSetup["cameras"];
  media: MediaItem[];
  first: boolean;
  last: boolean;
  onChange: (p: Partial<CanvasView>) => void;
  onContent: (c: CanvasContent) => void;
  onForward: () => void;
  onBack: () => void;
  onDuplicate: () => void;
  onRemove: () => void;
}) {
  const c = v.content;
  const [chosen, setPage] = useState<Page>(lastPage);
  const page = chosen === "move" && !isSq ? "content" : chosen;
  const turn = (p: Page) => ((lastPage = p), setPage(p));
  const st = v.style ?? {};
  /** What is as usual is not kept. */
  const style = (p: Partial<ViewStyle>) => {
    const next = Object.fromEntries(Object.entries({ ...st, ...p }).filter(([, x]) => x !== undefined && x !== "" && x !== false)) as ViewStyle;
    onChange({ style: Object.keys(next).length ? next : undefined });
  };
  const slide = (label: string, value: number, min: number, max: number, set: (n: number) => void, unit = "", step = 1) => (
    <label className="cve__field">
      <span className="cve__k">
        {label}: {Math.round(value * 100) / 100}
        {unit}
      </span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => set(Number(e.target.value))} aria-label={label} />
    </label>
  );
  const lettered = c.kind === "text" || c.kind === "clock" || c.kind === "countdown";
  const pictured = c.kind === "program" || c.kind === "camera" || c.kind === "media";
  const at = (x: number | null, y: number | null) => onChange({ ...(x != null ? { x: round(x * (100 - v.w)) } : {}), ...(y != null ? { y: round(y * (100 - v.h)) } : {}) });
  const num = (k: "x" | "y" | "w" | "h", label: string) => (
    <label className="cve__num">
      <span>{label}</span>
      <input
        type="number"
        step={0.5}
        value={v[k]}
        onChange={(e) => {
          const n = Number(e.target.value);
          if (!isFinite(n)) return;
          const p: Partial<CanvasView> = {};
          if (k === "x") p.x = round(clamp(n, 0, 100 - v.w));
          if (k === "y") p.y = round(clamp(n, 0, 100 - v.h));
          if (k === "w") p.w = round(clamp(n, 2, 100 - v.x));
          if (k === "h") p.h = round(clamp(n, 2, 100 - v.y));
          onChange(p);
        }}
      />
    </label>
  );
  return (
    <>
      <div className="cve__seg cve__pages" role="tablist" aria-label="Settings of this view">
        {([["content", "Content"], ["look", "Look"], ...(isSq ? [["move", "Movement"]] : []), ["place", "Place"]] as [Page, string][]).map(([k, l]) => (
          <button key={k} role="tab" aria-selected={page === k} className={page === k ? "is-on" : ""} onClick={() => turn(k)}>
            {l}
          </button>
        ))}
      </div>
      {page === "content" && <>
      <label className="cve__field">
        <span className="cve__k">Name</span>
        <input className="wp-input" value={v.name} onChange={(e) => onChange({ name: e.target.value })} aria-label="View name" />
      </label>
      {c.kind === "program" ? (
        <p className="wp-note">The live picture shrinks into this box. It is not stretched: when the box has another shape, the picture is cut to fit.</p>
      ) : (
      <label className="cve__field">
        <span className="cve__k">Shows</span>
        <select className="wp-input" value={c.kind} onChange={(e) => onContent(blank(e.target.value as CanvasContent["kind"]))} aria-label="What this view shows">
          {KINDS.map(([k, l]) => (
            <option key={k} value={k}>
              {l}
            </option>
          ))}
        </select>
      </label>
      )}
      {c.kind === "words" && (
        <label className="cve__field">
          <span className="cve__k">The words</span>
          <select className="wp-input" value={c.part} onChange={(e) => onContent({ ...c, part: e.target.value as "full" })} aria-label="How the words show">
            {PARTS.map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
        </label>
      )}
      {c.kind === "media" && (
        <>
          <label className="cve__field">
            <span className="cve__k">Picture or video</span>
            <select className="wp-input" value={c.media_id || ""} onChange={(e) => onContent({ ...c, media_id: Number(e.target.value) })} aria-label="Picture or video">
              <option value="">Choose…</option>
              {media.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.title} ({m.kind === "video" ? "video" : "picture"})
                </option>
              ))}
            </select>
          </label>
          <label className="cve__check">
            <input type="checkbox" checked={c.fit === "contain"} onChange={(e) => onContent({ ...c, fit: e.target.checked ? "contain" : "cover" })} /> Show it whole (else it fills the view)
          </label>
        </>
      )}
      {c.kind === "camera" && <CameraPick value={c} own={cameras} onChange={onContent} />}
      {c.kind === "text" && (
        <>
          <label className="cve__field">
            <span className="cve__k">Text</span>
            <textarea className="wp-input" rows={3} value={c.text} onChange={(e) => onContent({ ...c, text: e.target.value })} aria-label="Text" />
          </label>
          <div className="cve__row">
            <label className="cve__num">
              <span>Size (% of view)</span>
              <input type="number" min={2} max={100} value={c.size} onChange={(e) => onContent({ ...c, size: clamp(Number(e.target.value) || 30, 2, 100) })} />
            </label>
            <label className="cve__num">
              <span>Align</span>
              <select className="wp-input" value={c.align} onChange={(e) => onContent({ ...c, align: e.target.value as "center" })}>
                <option value="left">Left</option>
                <option value="center">Centre</option>
                <option value="right">Right</option>
              </select>
            </label>
          </div>
          <label className="cve__check">
            <input type="checkbox" checked={c.bold} onChange={(e) => onContent({ ...c, bold: e.target.checked })} /> Bold
          </label>
          <label className="cve__check">
            <input type="checkbox" checked={!!st.scroll} onChange={(e) => style({ scroll: e.target.checked ? 45 : undefined })} /> The words run along in one line
          </label>
          {!!st.scroll && slide("Speed", st.scroll, 10, 100, (n) => style({ scroll: n }))}
          <Colour label="Text colour" value={c.color} onChange={(x) => onContent({ ...c, color: x ?? "#ffffff" })} />
        </>
      )}
      {c.kind === "clock" && (
        <>
          <label className="cve__check">
            <input type="checkbox" checked={c.seconds} onChange={(e) => onContent({ ...c, seconds: e.target.checked })} /> Show seconds
          </label>
          <Colour label="Clock colour" value={c.color} onChange={(x) => onContent({ ...c, color: x ?? "#ffffff" })} />
        </>
      )}
      {c.kind === "countdown" && (
        <>
          <label className="cve__field">
            <span className="cve__k">Counts</span>
            <select className="wp-input" value={c.of} onChange={(e) => onContent({ ...c, of: e.target.value as "timer" })} aria-label="What it counts">
              <option value="timer">The service timer (Timer, at the top)</option>
              <option value="back">Until the squeeze back goes back by itself</option>
            </select>
          </label>
          <Colour label="Countdown colour" value={c.color} onChange={(x) => onContent({ ...c, color: x ?? "#ffffff" })} />
          <p className="wp-note">Empty on the screens while nothing is counting.</p>
        </>
      )}
      {c.kind === "qr" && (
        <>
          <label className="cve__field">
            <span className="cve__k">Its link or text</span>
            <textarea className="wp-input" rows={3} value={c.text} onChange={(e) => onContent({ ...c, text: e.target.value })} placeholder="https://… or the bank's GhQR text" aria-label="QR code text" />
          </label>
          {c.text.trim() && !qrPath(c.text) && <p className="form-error">That is too long for a QR code. Use a payment link.</p>}
          <p className="wp-note">Paste exactly what your bank, MoMo merchant account or payment page gives you. Scan it with a phone before Sunday.</p>
        </>
      )}
      {c.kind === "logo" && <p className="wp-note">The logo chosen in Settings → Logo.</p>}

      {pictured && (
        <>
          {slide("Enlarged", st.zoom ?? 1, 1, 4, (n) => style({ zoom: n > 1 ? n : undefined, ...(n > 1 ? {} : { focus_x: undefined, focus_y: undefined }) }), " ×", 0.05)}
          {!!st.zoom && (
            <>
              {slide("Shows from the left", st.focus_x ?? 50, 0, 100, (n) => style({ focus_x: n }), " %")}
              {slide("Shows from the top", st.focus_y ?? 50, 0, 100, (n) => style({ focus_y: n }), " %")}
            </>
          )}
        </>
      )}
      </>}

      {page === "place" && <>
      <h3>Position and size (% of the screen)</h3>
      <div className="cve__row">
        {num("x", "Left")}
        {num("y", "Top")}
      </div>
      <div className="cve__row">
        {num("w", "Width")}
        {num("h", "Height")}
      </div>
      <div className="cve__row">
        <button className="wp-btn" onClick={onForward} disabled={last}>
          Bring forward
        </button>
        <button className="wp-btn" onClick={onBack} disabled={first}>
          Send backward
        </button>
      </div>
      <h3>Line up on the screen</h3>
      <div className="cve__seg" role="group" aria-label="Line up across">
        <button onClick={() => at(0, null)}>Left</button>
        <button onClick={() => at(0.5, null)}>Middle</button>
        <button onClick={() => at(1, null)}>Right</button>
      </div>
      <div className="cve__seg" role="group" aria-label="Line up down">
        <button onClick={() => at(null, 0)}>Top</button>
        <button onClick={() => at(null, 0.5)}>Middle</button>
        <button onClick={() => at(null, 1)}>Bottom</button>
      </div>
      <button className="wp-btn" onClick={() => onChange({ x: 0, y: 0, w: 100, h: 100 })}>
        Fill the screen
      </button>
      </>}

      {page === "move" && <>
      <label className="cve__field">
        <span className="cve__k">{c.kind === "program" ? "The picture shrinks into its box" : "It comes in"}</span>
        {c.kind !== "program" && (
          <select className="wp-input" value={st.enter ?? ""} onChange={(e) => style({ enter: e.target.value as ViewStyle["enter"] })} aria-label="How this part comes in">
            {ENTERS.map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
        )}
      </label>
      {slide("Waits", (st.delay ?? 0) / 1000, 0, 5, (n) => style({ delay: n ? Math.round(n * 1000) : undefined }), " s", 0.05)}
      <label className="cve__check">
        <input type="checkbox" checked={st.ms != null} onChange={(e) => style({ ms: e.target.checked ? 600 : undefined })} /> Its own speed
      </label>
      {st.ms != null && slide("Takes", st.ms / 1000, 0, 5, (n) => style({ ms: Math.round(n * 1000) }), " s", 0.05)}
      <p className="wp-note">What lies on a panel moves with it unless it has a movement of its own. Try it, at the top, plays the whole here.</p>
      </>}

      {page === "look" && <>
      {lettered && (
        <>
          <h3>Letters</h3>
          <FontPicker value={st.font ?? "Noto Sans"} onChange={(font) => style({ font: font === "Noto Sans" ? undefined : font })} />
          <div className="cve__checks cve__checks--row">
            <label className="cve__check">
              <input type="checkbox" checked={!!st.italic} onChange={(e) => style({ italic: e.target.checked })} /> Italic
            </label>
            <label className="cve__check">
              <input type="checkbox" checked={!!st.upper} onChange={(e) => style({ upper: e.target.checked })} /> CAPITALS
            </label>
          </div>
          <div className="cve__field">
            <span className="cve__k">In its view, the words stand</span>
            <div className="cve__seg" role="group" aria-label="The words stand">
              {([["top", "At the top"], [undefined, "Middle"], ["bottom", "Below"]] as [ViewStyle["valign"], string][]).map(([k, l]) => (
                <button key={l} className={st.valign === k ? "is-on" : ""} aria-pressed={st.valign === k} onClick={() => style({ valign: k })}>
                  {l}
                </button>
              ))}
            </div>
          </div>
          {slide("Between the letters", st.spacing ?? 0, -10, 50, (n) => style({ spacing: n || undefined }))}
          {c.kind === "text" && slide("Between the lines", st.line ?? 1.15, 0.8, 2.5, (n) => style({ line: n === 1.15 ? undefined : n }), "", 0.05)}
          {slide("Shadow of the letters", st.text_shadow ?? 40, 0, 100, (n) => style({ text_shadow: n }))}
          <label className="cve__check">
            <input type="checkbox" checked={!!st.outline} onChange={(e) => style({ outline: e.target.checked ? { color: "#000000", width: 6 } : undefined })} /> Outline
          </label>
          {st.outline && (
            <>
              {slide("Outline width", st.outline.width, 1, 30, (n) => style({ outline: { ...st.outline!, width: n } }))}
              <Colour label="Outline colour" value={st.outline.color} onChange={(x) => style({ outline: { ...st.outline!, color: x ?? "#000000" } })} />
            </>
          )}
          <h3>Behind the letters</h3>
        </>
      )}
      {c.kind !== "program" && <>
      <label className="cve__field">
        <span className="cve__k">Opacity: {Math.round(v.opacity * 100)} %</span>
        <input type="range" min={0} max={100} value={Math.round(v.opacity * 100)} onChange={(e) => onChange({ opacity: Number(e.target.value) / 100 })} aria-label="View opacity" />
      </label>
      <Colour label="Background" value={v.background} none="No background: the views behind show through" onChange={(x) => onChange({ background: x })} />
      {v.background && (
        <>
          <Blend second={st.fill2} angle={st.angle} onChange={(fill2, angle) => style({ fill2, angle })} />
          {slide("How solid the background is", Math.round((st.solid ?? 1) * 100), 0, 100, (n) => style({ solid: n < 100 ? n / 100 : undefined }), " %")}
        </>
      )}
      </>}
      <label className="cve__field">
        <span className="cve__k">Shape</span>
        <select className="wp-input" value={st.shape ?? ""} onChange={(e) => style({ shape: e.target.value as ViewStyle["shape"] })} aria-label="Shape">
          {SHAPES.filter(([k]) => c.kind !== "program" || !k || k === "circle").map(([k, l]) => (
            <option key={k} value={k}>
              {l}
            </option>
          ))}
        </select>
      </label>
      {!st.shape && slide("Shadow", st.shadow ?? 0, 0, 100, (n) => style({ shadow: n || undefined }))}
      <label className="cve__check">
        <input type="checkbox" checked={!!v.border} onChange={(e) => onChange({ border: e.target.checked ? { color: "#ffffff", width: 3 } : null })} /> Border
      </label>
      {v.border && (
        <div className="cve__row">
          <label className="cve__num">
            <span>Width (px)</span>
            <input type="number" min={1} max={40} value={v.border.width} onChange={(e) => onChange({ border: { ...v.border!, width: clamp(Number(e.target.value) || 1, 1, 40) } })} />
          </label>
          <label className="cve__num">
            <span>Colour</span>
            <input type="color" value={v.border.color} onChange={(e) => onChange({ border: { ...v.border!, color: e.target.value } })} />
          </label>
        </div>
      )}
      <label className="cve__field">
        <span className="cve__k">Rounded corners: {v.radius} %</span>
        <input type="range" min={0} max={50} value={v.radius} onChange={(e) => onChange({ radius: Number(e.target.value) })} aria-label="Rounded corners" />
      </label>
      </>}
      {c.kind !== "program" && <div className="cve__row cve__row--end">
        <button className="wp-btn" onClick={onDuplicate}>
          Duplicate
        </button>
        <button className="wp-btn wp-btn--danger" onClick={onRemove}>
          Delete view
        </button>
      </div>}
    </>
  );
}

/** A camera or capture card on this computer, or an NDI source on the network. */
function CameraPick({ value, own, onChange }: { own?: CameraSetup["cameras"]; value: Extract<CanvasContent, { kind: "camera" }>; onChange: (c: CanvasContent) => void }) {
  const [cams, setCams] = useState<MediaDeviceInfo[]>([]);
  const [ndi, setNdi] = useState<{ name: string; url: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    navigator.mediaDevices
      ?.enumerateDevices()
      .then((d) => setCams(d.filter((x) => x.kind === "videoinput")))
      .catch(() => setProblem("Cameras cannot be listed on this computer."));
  }, []);
  const options = useMemo(
    () => [
      ...(own ?? []).map((c) => ({ id: c.device_id, label: c.name, device: c.label })),
      ...cams.map((c, i) => ({ id: c.deviceId, label: c.label || `Camera ${i + 1}` })),
      ...ndi.map((s) => ({ id: `ndi:${s.name}\u0001${s.url}`, label: `NDI: ${s.name}` })),
      ...(value.device_id && !cams.some((c) => c.deviceId === value.device_id) && !ndi.some((s) => value.device_id === `ndi:${s.name}\u0001${s.url}`) ? [{ id: value.device_id, label: value.label || "Chosen before" }] : []),
    ].filter((o, i, all) => all.findIndex((x) => x.id === o.id) === i) as { id: string; label: string; device?: string }[],
    [cams, ndi, own, value.device_id, value.label],
  );
  return (
    <>
      <label className="cve__field">
        <span className="cve__k">Camera or NDI source</span>
        <select
          className="wp-input"
          value={value.device_id}
          onChange={(e) => onChange({ kind: "camera", device_id: e.target.value, label: ((o) => o?.device || o?.label || "")(options.find((x) => x.id === e.target.value)) })}
          aria-label="Camera or NDI source"
        >
          <option value="">Choose…</option>
          {options.map((o) => (
            <option key={o.id} value={o.id}>
              {o.label}
            </option>
          ))}
        </select>
      </label>
      <button
        className="wp-btn"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setProblem(null);
          try {
            const found = await api.ndiSources();
            setNdi(found);
            if (!found.length) setProblem("No NDI sources found on this network.");
          } catch (e) {
            setProblem(String(e instanceof Error ? e.message : e));
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? "Looking…" : "Find NDI sources"}
      </button>
      {problem && <p className="wp-note">{problem}</p>}
    </>
  );
}
