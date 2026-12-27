import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import qrcode from "qrcode-generator";
import { fmtLeft, timerLeft, useNow } from "../Cues";
import { api, onSqueezesChanged, type CanvasContent, type CanvasView, type LiveState, type MediaItem, type Squeeze, type Timer } from "../api";
import { MediaView } from "../MediaView";
import { CameraFeed } from "./feeds";

// What a screen canvas and a squeeze back are drawn with. The screens and the operator's
// monitors use the same pieces, so both show the same picture.

/** A canvas view's own content: a picture or video, a camera or NDI source, text, the
 *  clock or the logo. Blank hides them as it hides the slides. */
export function CanvasPiece({ content, showing, logo, still, cams }: { content: CanvasContent; showing: boolean; logo: MediaItem | null; still?: boolean; cams?: boolean }) {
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
      return media ? <div className="cv__fill"><MediaView item={{ ...media, repeat: "loop", fit: content.fit === "contain" ? "fit" : "fill" }} muted still={still} /></div> : null;
    case "camera":
      // the operator's small monitors name the camera, unless told to show it (`cams`)
      if (still && !cams) return content.device_id ? <div className="cv__cam">{content.label || "Camera"}</div> : null;
      return content.device_id ? <div className="cv__fill"><CameraFeed cam={content} /></div> : null;
    case "logo":
      return logo ? <div className="cv__fill"><MediaView item={{ ...logo, repeat: "loop", fit: "fit" }} muted still={still} /></div> : null;
    case "qr":
      return <Qr text={content.text} />;
    case "countdown":
      return <Countdown c={content} />;
    case "text":
      return <FitText c={content} />;
    case "clock":
      return (
        <div className="cv__text cv__clock" style={{ color: content.color }}>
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

function Countdown({ c }: { c: Extract<CanvasContent, { kind: "countdown" }> }) {
  const t = useContext(TimeLeftContext);
  const running = !!t && (c.of === "back" ? t.back != null : !!t.timer);
  const now = useNow(running);
  const text = !t ? (c.of === "back" ? "0:45" : "5:00") : !running ? "" : fmtLeft(c.of === "back" ? Math.max(0, t.back! - now) : timerLeft(t.timer!, now));
  return (
    <div className="cv__text cv__clock" style={{ color: c.color, fontWeight: 700 }}>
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
function FitText({ c }: { c: Extract<CanvasContent, { kind: "text" }> }) {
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
  }, [c.text, c.size, c.bold]);
  return (
    <div ref={box} className="cv__text" style={{ color: c.color, fontWeight: c.bold ? 700 : 400, textAlign: c.align }}>
      <span>{c.text}</span>
    </div>
  );
}

const edge = (v: CanvasView) => v.border && <span className="cv__edge" style={{ boxShadow: `inset 0 0 0 ${v.border.width}px ${v.border.color}`, borderRadius: v.radius ? `${v.radius}cqmin` : undefined }} />;
const place = (v: CanvasView): React.CSSProperties => ({ left: `${v.x}%`, top: `${v.y}%`, width: `${v.w}%`, height: `${v.h}%`, opacity: v.opacity, background: v.background ?? undefined, borderRadius: v.radius ? `${v.radius}cqmin` : undefined });

/** A canvas's views, stacked in order. `words` draws a view of the live slide. */
export function CanvasViews({ views, piecesOn, logo, words, still, cams }: { cams?: boolean; views: CanvasView[]; piecesOn: boolean; logo: MediaItem | null; words: (v: CanvasView, part: "full" | "lower" | "words") => React.ReactNode; still?: boolean }) {
  return (
    <>
      {views.map((v) => (
        <div key={v.id} className="cv__view" data-view={v.name} style={place(v)}>
          {v.content.kind === "words" || v.content.kind === "program" ? words(v, v.content.kind === "words" ? v.content.part : "full") : <CanvasPiece content={v.content} showing={piecesOn} logo={logo} still={still} cams={cams} />}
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
 *  that differs from the screen's (it is never stretched). */
export function boxStyle(v: CanvasView): { transform: string; clipPath: string } {
  const scale = Math.max(v.w, v.h) / 100;
  const n = (x: number) => Math.round(x * 1000) / 1000;
  const cut = (side: number) => n(((1 - side / (scale * 100)) / 2) * 100);
  return {
    transform: `translate(${n(v.x + v.w / 2 - 50)}%, ${n(v.y + v.h / 2 - 50)}%) scale(${n(scale)})`,
    clipPath: `inset(${cut(v.h)}% ${cut(v.w)}% round ${n(v.radius / Math.max(scale, 0.02))}cqmin)`,
  };
}

const isDesign = (v: CanvasView) => v.w >= 90 && v.h >= 90;

/** How far a view waits out of sight, in % of the screen: past its nearest edge. A wide bar
 *  comes from above or below, a tall panel from its side. What lies on a panel rides in with
 *  it. A design filling the screen stays put behind the shrinking picture. */
export function awayFrom(v: CanvasView, all: CanvasView[] = []): [number, number] {
  if (isDesign(v)) return [0, 0];
  const holds = (p: CanvasView) => p !== v && p.content.kind !== "program" && !isDesign(p) && p.w * p.h > v.w * v.h && p.x <= v.x + 0.5 && p.y <= v.y + 0.5 && p.x + p.w >= v.x + v.w - 0.5 && p.y + p.h >= v.y + v.h - 0.5;
  const on = all.filter(holds).sort((a, b) => b.w * b.h - a.w * a.h)[0];
  if (on) return awayFrom(on);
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
    const t = setTimeout(() => setShown(null), (last.current?.ms ?? 0) + 80);
    return () => clearTimeout(t);
  }, [on]);
  const s = shown;
  const views = s?.canvas.views ?? [];
  const at = views.findIndex((v) => v.content.kind === "program");
  const box = at >= 0 ? views[at] : null;
  const move = s ? `${s.ms}ms cubic-bezier(.65, 0, .2, 1)` : "0ms";
  return (
    <div className="sq" data-squeezed={s && there ? s.name : undefined}>
      {s && !clear && <div className="sq__back" style={{ background: s.canvas.background }} />}
      {s && <Panels key={`b${s.id}`} views={views.slice(0, at)} there={there} s={s} move={move} logo={logo} still={still} />}
      <div className="sq__pic" style={box ? { ...(there ? boxStyle(box) : { transform: "translate(0%, 0%) scale(1)", clipPath: "inset(0% 0% round 0cqmin)" }), transition: `transform ${move}, clip-path ${move}` } : undefined}>
        {children}
      </div>
      {box?.border && <div className="sq__edge" style={{ left: `${box.x}%`, top: `${box.y}%`, width: `${box.w}%`, height: `${box.h}%`, opacity: there ? 1 : 0, transition: `opacity ${there ? s!.ms / 3 : 80}ms linear ${there ? (s!.ms * 2) / 3 : 0}ms`, boxShadow: `inset 0 0 0 ${box.border.width}px ${box.border.color}`, borderRadius: `${box.radius}cqmin` }} />}
      {s && <Panels key={`f${s.id}`} views={views.slice(at + 1)} there={there} s={s} move={move} logo={logo} still={still} />}
    </div>
  );
}

function Panels({ views, there, s, move, logo, still }: { views: CanvasView[]; there: boolean; s: Squeeze; move: string; logo: MediaItem | null; still?: boolean }) {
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
        // the move is measured in the view's own size
        const from = s.motion === "slide" ? { transform: `translate(${(dx / v.w) * 100}%, ${(dy / v.h) * 100}%)` } : { opacity: inn || isDesign(v) ? v.opacity : 0 };
        return (
          <div key={v.id} className="cv__view" data-view={v.name} style={{ ...place(v), ...from, transition: `transform ${move}, opacity ${move}` }}>
            <CanvasPiece content={v.content} showing logo={logo} still={still} />
            {edge(v)}
          </div>
        );
      })}
    </>
  );
}
