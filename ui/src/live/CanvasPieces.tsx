import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import qrcode from "qrcode-generator";
import { fmtLeft, timerLeft, useNow } from "../Cues";
import { api, onSqueezesChanged, type CanvasContent, type CanvasView, type LiveState, type MediaItem, type Squeeze, type Timer, type ViewStyle } from "../api";
import { MediaView } from "../MediaView";
import { CameraFeed } from "./feeds";
import { gradient, lookOf, lettersOf, zoomOf } from "./viewStyle";

// What a screen canvas and a squeeze back are drawn with. The screens and the operator's
// monitors use the same pieces, so both show the same picture.

/** A canvas view's own content: a picture or video, a camera or NDI source, text, the
 *  clock or the logo. Blank hides them as it hides the slides. */
export function CanvasPiece({ content, style, showing, logo, still, cams }: { style?: ViewStyle | null; content: CanvasContent; showing: boolean; logo: MediaItem | null; still?: boolean; cams?: boolean }) {
  const [media, setMedia] = useState<MediaItem | null>(null);
  const [now, setNow] = useState(() => new Date());
  const id = content.kind === "media" ? content.media_id : 0;
  useEffect(() => {
    if (!id) return;
    api.listMedia(null, "").then((all) => setMedia(all.find((m) => m.id === id && !m.missing) ?? null)).catch(() => setMedia(null));
  }, [id]);
  useEffect(() => {
    if (content.kind !== "clock") return;
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, [content.kind]);
  if (!showing) return null;
  switch (content.kind) {
    case "media":
      return media ? <div className="cv__fill" style={zoomOf(style)}><MediaView item={{ ...media, repeat: "loop", fit: content.fit === "contain" ? "fit" : "fill" }} muted still={still} /></div> : null;
    case "camera":
      // the operator's small monitors name the camera, unless told to show it (`cams`)
      if (still && !cams) return content.device_id ? <div className="cv__cam">{content.label || "Camera"}</div> : null;
      return content.device_id ? <div className="cv__fill" style={zoomOf(style)}><CameraFeed cam={content} /></div> : null;
    case "logo":
      return logo ? <div className="cv__fill"><MediaView item={{ ...logo, repeat: "loop", fit: "fit" }} muted still={still} /></div> : null;
    case "qr":
      return <Qr text={content.text} />;
    case "countdown":
      return <Countdown c={content} style={style} />;
    case "text":
      return style?.scroll ? <Running c={content} style={style} /> : <FitText c={content} style={style} />;
    case "clock":
      return (
        <div className="cv__text cv__clock" style={{ color: content.color, ...lettersOf(style) }}>
          <span>{now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", ...(content.seconds ? { second: "2-digit" } : {}) })}</span>
        </div>
      );
    default:
      return null;
  }
}

/** The service's timer, and when the squeeze back goes back by itself (Unix ms). */
export type TimeLeft = { timer: Timer | null; back: number | null };
/** Without a provider (the editor, the small pictures) a countdown shows an example. */
export const TimeLeftContext = createContext<TimeLeft | null>(null);

function Countdown({ c, style }: { style?: ViewStyle | null; c: Extract<CanvasContent, { kind: "countdown" }> }) {
  const t = useContext(TimeLeftContext);
  const running = !!t && (c.of === "back" ? t.back != null : !!t.timer);
  const now = useNow(running);
  const text = !t ? (c.of === "back" ? "0:45" : "5:00") : !running ? "" : fmtLeft(c.of === "back" ? Math.max(0, t.back! - now) : timerLeft(t.timer!, now));
  return (
    <div className="cv__text cv__clock" style={{ color: c.color, fontWeight: 700, ...lettersOf(style) }}>
      <span>{text}</span>
    </div>
  );
}

/** The squares of a QR code as one path, or null when it is empty or too long. */
export function qrPath(text: string): { n: number; d: string } | null {
  if (!text.trim()) return null;
  try {
    const q = qrcode(0, "M");
    q.addData(text.trim());
    q.make();
    const n = q.getModuleCount();
    let d = "";
    for (let r = 0; r < n; r++) for (let k = 0; k < n; k++) if (q.isDark(r, k)) d += `M${k + 4} ${r + 4}h1v1h-1z`;
    return { n, d };
  } catch {
    return null;
  }
}

/** A QR code, always black on white with its quiet edge, as large as its view allows. */
function Qr({ text }: { text: string }) {
  const q = useMemo(() => qrPath(text), [text]);
  if (!q) return null;
  return (
    <svg className="cv__qr" viewBox={`0 0 ${q.n + 8} ${q.n + 8}`} role="img" aria-label="QR code" shapeRendering="crispEdges">
      <rect width={q.n + 8} height={q.n + 8} fill="#fff" />
      <path d={q.d} fill="#000" />
    </svg>
  );
}

/** Text at its size, or smaller when it would not fit its view: words are never cut off. */
function FitText({ c, style }: { style?: ViewStyle | null; c: Extract<CanvasContent, { kind: "text" }> }) {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const fit = () => {
      const words = el.firstElementChild as HTMLElement;
      let size = c.size;
      el.style.fontSize = `${size}cqh`;
      for (let i = 0; i < 40 && size > 2 && (words.scrollHeight > el.clientHeight + 1 || words.scrollWidth > words.clientWidth + 1); i++) el.style.fontSize = `${(size *= 0.94)}cqh`;
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    void document.fonts?.ready.then(fit);
    return () => ro.disconnect();
  }, [c.text, c.size, c.bold, style?.font, style?.spacing, style?.line, style?.upper, style?.italic]);
  return (
    <div ref={box} className="cv__text" style={{ color: c.color, fontWeight: c.bold ? 700 : 400, textAlign: c.align, ...lettersOf(style) }}>
      <span>{c.text}</span>
    </div>
  );
}

/** Words that run along in one line from right to left, over and over (a news bar). */
function Running({ c, style }: { style: ViewStyle; c: Extract<CanvasContent, { kind: "text" }> }) {
  const box = useRef<HTMLDivElement>(null);
  const line = c.text.split("\n").map((l) => l.trim()).filter(Boolean).join("     •     ");
  useEffect(() => {
    const el = box.current;
    const words = el?.firstElementChild as HTMLElement | undefined;
    if (!el || !words) return;
    let run: Animation | null = null;
    const start = () => {
      const from = run?.currentTime ?? 0;
      run?.cancel();
      const [w, t] = [el.clientWidth, words.scrollWidth];
      if (!w || !t) return;
      // at 50 the words cross a screen's width in about ten seconds, whatever its size
      const screen = el.closest<HTMLElement>(".sq, .cvm, .cve__stage, .output, .sq-pic")?.clientWidth || w;
      run = words.animate([{ transform: `translateX(${w}px)` }, { transform: `translateX(${-t}px)` }], { duration: ((w + t) / screen) * (500_000 / style.scroll!), iterations: Infinity });
      run.currentTime = from;
    };
    start();
    const ro = new ResizeObserver(start);
    ro.observe(el);
    void document.fonts?.ready.then(start);
    return () => (ro.disconnect(), run?.cancel());
  }, [line, c.size, c.bold, style.scroll, style.font, style.spacing, style.upper]);
  return (
    <div ref={box} className="cv__text cv__run" style={{ color: c.color, fontWeight: c.bold ? 700 : 400, ...lettersOf(style), fontSize: `${c.size}cqh` }}>
      <span>{line}</span>
    </div>
  );
}

const edge = (v: CanvasView) => v.border && <span className="cv__edge" style={{ boxShadow: `inset 0 0 0 ${v.border.width}px ${v.border.color}`, borderRadius: v.radius ? `${v.radius}cqmin` : undefined }} />;
const place = (v: CanvasView): React.CSSProperties => ({ left: `${v.x}%`, top: `${v.y}%`, width: `${v.w}%`, height: `${v.h}%`, opacity: v.opacity, ...lookOf(v), borderRadius: v.radius ? `${v.radius}cqmin` : undefined });

/** A canvas's views, stacked in order. `words` draws a view of the live slide. */
export function CanvasViews({ views, piecesOn, logo, words, still, cams }: { cams?: boolean; views: CanvasView[]; piecesOn: boolean; logo: MediaItem | null; words: (v: CanvasView, part: "full" | "lower" | "words") => React.ReactNode; still?: boolean }) {
  return (
    <>
      {views.map((v) => (
        <div key={v.id} className="cv__view" data-view={v.name} style={place(v)}>
          {v.content.kind === "words" || v.content.kind === "program" ? words(v, v.content.kind === "words" ? v.content.part : "full") : <CanvasPiece content={v.content} style={v.style} showing={piecesOn} logo={logo} still={still} cams={cams} />}
          {edge(v)}
        </div>
      ))}
    </>
  );
}

// ---------- squeeze back ----------

/** The saved squeeze backs, kept up to date. `showing`: the one that is on; when it is not
 *  known here yet (a missed notice), the list is fetched again until it is. */
export function useSqueezes(showing?: number | null): Squeeze[] {
  const [all, setAll] = useState<Squeeze[]>([]);
  useEffect(() => {
    const load = () => api.squeezesList().then(setAll).catch(() => {});
    load();
    let off = () => {};
    let gone = false;
    onSqueezesChanged(load).then((u) => (gone ? u() : (off = u)));
    return () => ((gone = true), off());
  }, []);
  const unknown = showing != null && !all.some((s) => s.id === showing);
  useEffect(() => {
    if (!unknown) return;
    let tries = 0;
    const again = () => void (api.squeezesList().then(setAll).catch(() => {}), ++tries >= 10 && clearInterval(t));
    const t = setInterval(again, 400);
    again();
    return () => clearInterval(t);
  }, [unknown, showing]);
  return all;
}

/** Whether it plays on a screen: chosen by name, else on every full screen (as `plays_on`). */
export function playsOn(s: Squeeze, role: string, look: string): boolean {
  if (look === "stage" || look === "board") return false;
  return s.screens.length ? s.screens.includes(role) : look !== "lower";
}

/** The one showing on this screen now, if any. */
export function squeezeFor(all: Squeeze[], state: LiveState | null | undefined, role: string, look: string): Squeeze | null {
  const s = state?.squeeze ? all.find((x) => x.id === state.squeeze!.id) : undefined;
  return s && playsOn(s, role, look) ? s : null;
}

/** Where the picture goes: shrunk evenly to cover its box, and cut to the box's shape when
 *  that differs from the screen's (it is never stretched). Enlarged, only the chosen part shows. */
export function boxStyle(v: CanvasView): { transform: string; clipPath: string } {
  const scale = (Math.max(v.w, v.h) / 100) * (v.style?.zoom ?? 1);
  const n = (x: number) => Math.round(x * 1000) / 1000;
  // the part of the picture that shows, in % of it
  const [w, h] = [v.w / scale, v.h / scale];
  const left = ((100 - w) * (v.style?.focus_x ?? 50)) / 100;
  const top = ((100 - h) * (v.style?.focus_y ?? 50)) / 100;
  return {
    transform: `translate(${n(v.x - 50 - (left - 50) * scale)}%, ${n(v.y - 50 - (top - 50) * scale)}%) scale(${n(scale)})`,
    clipPath: v.style?.shape === "circle" ? `ellipse(${n(w / 2)}% ${n(h / 2)}% at ${n(left + w / 2)}% ${n(top + h / 2)}%)` : `inset(${n(top)}% ${n(100 - left - w)}% ${n(100 - top - h)}% ${n(left)}% round ${n(v.radius / Math.max(scale, 0.02))}cqmin)`,
  };
}

const isDesign = (v: CanvasView) => v.w >= 90 && v.h >= 90;

/** The panel a view lies on, if any: it comes in with it. */
function holder(v: CanvasView, all: CanvasView[]): CanvasView | undefined {
  const holds = (p: CanvasView) => p !== v && p.content.kind !== "program" && !isDesign(p) && p.w * p.h > v.w * v.h && p.x <= v.x + 0.5 && p.y <= v.y + 0.5 && p.x + p.w >= v.x + v.w - 0.5 && p.y + p.h >= v.y + v.h - 0.5;
  return all.filter(holds).sort((a, b) => b.w * b.h - a.w * a.h)[0];
}

/** When a view starts to move, how long it takes, and how: its own, else its panel's, else
 *  the squeeze back's. */
export function timesOf(v: CanvasView, s: Pick<Squeeze, "ms" | "motion" | "canvas">): { delay: number; ms: number; enter: string } {
  const on = v.style?.enter ? undefined : holder(v, s.canvas.views)?.style;
  return { delay: v.style?.delay ?? on?.delay ?? 0, ms: v.style?.ms ?? on?.ms ?? s.ms, enter: v.style?.enter ?? on?.enter ?? (s.motion === "fade" ? "fade" : "") };
}
/** How long the whole movement takes, the last part included. */
export const lengthOf = (s: Pick<Squeeze, "ms" | "motion" | "canvas">) => Math.max(s.ms, ...s.canvas.views.map((v) => (({ delay, ms }) => delay + ms)(timesOf(v, s))));
export const outOf = (s: Pick<Squeeze, "ms" | "out_ms">) => s.out_ms ?? s.ms;

const CURVES: Record<string, string> = { soft: "cubic-bezier(.45, 0, .15, 1)", quick: "cubic-bezier(.05, .8, .1, 1)", back: "cubic-bezier(.35, 1.4, .5, 1)", even: "linear" };
const curveOf = (s: Pick<Squeeze, "ease">, coming: boolean) => (s.ease === "back" && !coming ? CURVES.soft : CURVES[s.ease ?? ""] ?? "cubic-bezier(.65, 0, .2, 1)");

/** How far a view waits out of sight, in % of the screen: past its nearest edge. A wide bar
 *  comes from above or below, a tall panel from its side. What lies on a panel rides in with
 *  it. A design filling the screen stays put behind the shrinking picture. */
export function awayFrom(v: CanvasView, all: CanvasView[] = []): [number, number] {
  const own = v.style?.enter;
  if (own === "left") return [-(v.x + v.w), 0];
  if (own === "right") return [100 - v.x, 0];
  if (own === "top") return [0, -(v.y + v.h)];
  if (own === "bottom") return [0, 100 - v.y];
  if (own || isDesign(v)) return [0, 0];
  const on = holder(v, all);
  // as the panel it lies on
  if (on) return on.style?.enter && !["left", "right", "top", "bottom"].includes(on.style.enter) ? [0, 0] : awayFrom(on);
  const below: [number, [number, number]] = [100 - v.y - v.h, [0, 100 - v.y]];
  const above: [number, [number, number]] = [v.y, [0, -(v.y + v.h)]];
  const left: [number, [number, number]] = [v.x, [-(v.x + v.w), 0]];
  const right: [number, [number, number]] = [100 - v.x - v.w, [100 - v.x, 0]];
  // in a corner two edges are equally near: a wide view takes the upper or lower one
  const order = v.w >= v.h ? [below, above, left, right] : [left, right, below, above];
  return order.reduce((a, b) => (b[0] < a[0] - 0.5 ? b : a))[1];
}

/** The screen's picture (`children`), which shrinks into its box while `on`, with the panels
 *  coming in around it. The picture stays the same element all along, so a playing video or
 *  camera is not interrupted. `clear`: a see-through screen keeps no colour behind. */
export function SqueezeFrame({ on, logo, clear, still, children }: { on: Squeeze | null; logo: MediaItem | null; clear?: boolean; still?: boolean; children: React.ReactNode }) {
  // kept while it goes back
  const [shown, setShown] = useState<Squeeze | null>(on);
  const [there, setThere] = useState(false);
  const last = useRef<Squeeze | null>(null);
  if (on) last.current = on;
  useEffect(() => {
    if (on) {
      setShown(on);
      // drawn once in its starting place, then moved
      const t = setTimeout(() => setThere(true), 40);
      return () => clearTimeout(t);
    }
    setThere(false);
    const t = setTimeout(() => setShown(null), (last.current ? outOf(last.current) : 0) + 80);
    return () => clearTimeout(t);
  }, [on]);
  const s = shown;
  const views = s?.canvas.views ?? [];
  const at = views.findIndex((v) => v.content.kind === "program");
  const box = at >= 0 ? views[at] : null;
  // the picture's own movement: with its box's delay, if it has one
  const pic = s && box ? timesOf(box, s) : { delay: 0, ms: 0 };
  const move = !s ? "0ms" : there ? `${pic.ms}ms ${curveOf(s, true)} ${pic.delay}ms` : `${outOf(s)}ms ${curveOf(s, false)}`;
  return (
    <div className="sq" data-squeezed={s && there ? s.name : undefined}>
      {s && !clear && <div className="sq__back" style={{ background: gradient(s.canvas.background, s.canvas.background2, s.canvas.angle) }} />}
      {s && <Panels key={`b${s.id}`} views={views.slice(0, at)} there={there} s={s} logo={logo} still={still} />}
      {!!box?.style?.shadow && s && <BoxEdge box={box} there={there} s={s} under />}
      <div className="sq__pic" style={box ? { ...(there ? boxStyle(box) : { transform: "translate(0%, 0%) scale(1)", clipPath: box.style?.shape === "circle" ? "ellipse(75% 75% at 50% 50%)" : "inset(0% 0% 0% 0% round 0cqmin)" }), transition: `transform ${move}, clip-path ${move}` } : undefined}>
        {children}
      </div>
      {box?.border && s && <BoxEdge box={box} there={there} s={s} />}
      {s && <Panels key={`f${s.id}`} views={views.slice(at + 1)} there={there} s={s} logo={logo} still={still} />}
    </div>
  );
}

/** The screen's box: its border over the picture, or (`under`) its shadow behind it. */
function BoxEdge({ box, there, s, under }: { box: CanvasView; there: boolean; s: Squeeze; under?: boolean }) {
  const t = timesOf(box, s);
  const drawn = under ? lookOf({ ...box, background: null }).boxShadow : `inset 0 0 0 ${box.border!.width}px ${box.border!.color}`;
  return <div className="sq__edge" style={{ left: `${box.x}%`, top: `${box.y}%`, width: `${box.w}%`, height: `${box.h}%`, opacity: there ? 1 : 0, transition: `opacity ${there ? (under ? 300 : t.ms / 3) : 80}ms linear ${there ? t.delay + t.ms * (under ? 0.9 : 2 / 3) : 0}ms`, boxShadow: drawn, borderRadius: box.style?.shape === "circle" ? "50%" : `${box.radius}cqmin` }} />;
}

function Panels({ views, there, s, logo, still }: { views: CanvasView[]; there: boolean; s: Squeeze; logo: MediaItem | null; still?: boolean }) {
  // another squeeze back in place of this one: its panels come in from outside too
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setReady(true), 40);
    return () => clearTimeout(t);
  }, []);
  const inn = there && ready;
  return (
    <>
      {views.map((v) => {
        const [dx, dy] = inn ? [0, 0] : awayFrom(v, s.canvas.views);
        const t = timesOf(v, s);
        const look = place(v);
        // the move is measured in the view's own size; what does not slide appears in its place
        const out: React.CSSProperties =
          inn || (isDesign(v) && !v.style?.enter)
            ? {}
            : t.enter === "fade"
              ? { opacity: 0 }
              : t.enter === "grow"
                ? { opacity: 0, transform: "scale(.55)" }
                : t.enter === "wipe"
                  ? { clipPath: "inset(0% 100% 0% 0%)", opacity: v.style?.shape ? 0 : v.opacity }
                  : { transform: `translate(${(dx / v.w) * 100}%, ${(dy / v.h) * 100}%)` };
        const move = inn ? `${t.ms}ms ${curveOf(s, true)} ${t.delay}ms` : `${outOf(s)}ms ${curveOf(s, false)}`;
        const wiped = t.enter === "wipe" && !v.style?.shape ? { clipPath: "inset(0% 0% 0% 0%)" } : {};
        return (
          <div key={v.id} className="cv__view" data-view={v.name} style={{ ...look, transform: "translate(0%, 0%)", ...wiped, ...out, transition: `transform ${move}, opacity ${move}, clip-path ${move}` }}>
            <CanvasPiece content={v.content} style={v.style} showing logo={logo} still={still} />
            {edge(v)}
          </div>
        );
      })}
    </>
  );
}
