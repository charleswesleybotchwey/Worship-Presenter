import { createContext, useContext, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { api, onTitlesChanged, type LiveState, type OutputConfig, type Title, type TitleLayer, type TitleTicking, type Timer } from "../api";
import { fmtLeft, timerLeft, useNow } from "../Cues";
import { useMediaUrl } from "../theme/media";
import { brandColor, useBrand } from "../theme/brand";
import { fontStack, gradientCss } from "../theme/types";
import { WORDY, anchor, changed, example, fullHeight, initials, isEmpty, lasts, letters, moveLayer, onlyScores, picOf, placeOf, said, u, wide } from "./motion";
import { asClip, asPoints, blendLine, corners, cutFor, weave } from "./shapes";

// A title as the screens, the monitors and the editor draw it.

/** Fonts still loading measure wrongly: drawn again once they are there. */
function useFontsReady(t: Pick<Title, "layers"> | null, row: string[]) {
  const [, again] = useState(0);
  const need = t ? [...new Set(t.layers.filter((l) => l.kind === "text").map((l) => `${l.italic ? "italic " : ""}${l.weight ?? 400} 40px "${(l.font || "Noto Sans").replace(/"/g, "")}"`))].join("|") : "";
  useEffect(() => {
    if (!need || !document.fonts) return;
    let gone = false;
    Promise.all(need.split("|").map((f) => document.fonts.load(f, row.join(" ") || "A").catch(() => []))).then(() => !gone && again((n) => n + 1));
    return () => void (gone = true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [need]);
}

/** Someone's outline, where a design shows a photo and none is chosen yet (never saved). */
export const NO_PHOTO = "sample:person";
const PERSON = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><rect width="200" height="200" fill="#b9c3d6"/><circle cx="100" cy="78" r="36" fill="#74829e"/><path d="M28 200q4-74 72-74t72 74z" fill="#74829e"/></svg>')}`;

type Hue = (c: string | null | undefined) => string;
const shadeCss = (s: { x: number; y: number; blur: number; color: string }, hue: Hue, soft = 1) => `${u(s.x)} ${u(s.y)} ${u(s.blur * soft)} ${hue(s.color)}`;

/** How a part looks, apart from its place. */
function paint(l: TitleLayer, w: number, size: number, row: string[], url: (s: string) => string, hue: Hue): React.CSSProperties {
  const edge = l.edge && l.edge.width > 0 ? l.edge : null;
  // the older plain shadow of words
  const shade = l.shade ?? (l.shadow ? { x: 0, y: 3, blur: 14, color: "#000000bf" } : null);
  if (l.kind === "text") {
    const k = size / (l.size || size || 1);
    const blend = !!l.color2;
    return {
      justifyContent: l.align === "center" ? "center" : l.align === "right" ? "flex-end" : "flex-start",
      alignItems: l.valign === "top" ? "flex-start" : l.valign === "bottom" ? "flex-end" : "center",
      textAlign: l.align === "center" ? "center" : l.align === "right" ? "right" : "left",
      font: `${l.italic ? "italic " : ""}${l.weight ?? 400} ${u(size)}/${l.line_height ?? 1.2} ${fontStack(l.font || "Noto Sans")}`,
      letterSpacing: l.spacing ? u(l.spacing * k) : undefined,
      whiteSpace: l.lines ? "pre-wrap" : undefined,
      color: hue(l.color),
      ...(blend ? { "--blend": gradientCss({ from: hue(l.color) || "#fff", to: hue(l.color2), angle: l.angle ?? 180 }) } : {}),
      fontVariantNumeric: l.live ? "tabular-nums" : undefined,
      textDecoration: l.underline ? "underline" : undefined,
      textDecorationThickness: l.underline ? ".07em" : undefined,
      textUnderlineOffset: l.underline ? ".16em" : undefined,
      textShadow: shade && !blend ? shadeCss(shade, hue) : undefined,
      filter: shade && blend ? `drop-shadow(${shadeCss(shade, hue, 0.5)})` : undefined,
      WebkitTextStroke: edge ? `${u(edge.width * 2)} ${hue(edge.color)}` : undefined,
      paintOrder: edge ? "stroke fill" : undefined,
    } as React.CSSProperties;
  }
  const pts = corners(l.shape, w, l.h, l.cut ?? cutFor(l));
  const radius = l.shape === "oval" ? "50%" : l.corners ? l.corners.map(u).join(" ") : u(l.round ?? 0);
  const line = edge && !pts ? { border: `${u(edge.width)} solid ${hue(edge.color)}`, backgroundOrigin: "border-box" } : {};
  if (l.kind === "image") {
    const p = picOf(l, row);
    return {
      backgroundImage: p ? `url("${(p === NO_PHOTO ? PERSON : url(p)).replace(/"/g, "%22")}")` : undefined,
      backgroundPosition: "center",
      backgroundRepeat: "no-repeat",
      backgroundSize: l.fit === "cover" ? "cover" : "contain",
      borderRadius: pts ? undefined : radius,
      clipPath: pts ? asClip(pts, w, l.h) : undefined,
      filter: shade && !pts ? `drop-shadow(${shadeCss(shade, hue, 0.5)})` : undefined,
      ...line,
    };
  }
  const strips = l.strips?.length ? l.strips.map((c) => hue(c)) : null;
  const wide = l.strip ?? 44;
  const angle = { across: 90, down: 180, slant: 115 }[l.strip_way as string] ?? 90;
  const fill = strips
    ? l.strip_way === "weave"
      ? { backgroundImage: weave(strips), backgroundSize: `${u(wide * 2)} ${u(wide * 2)}` }
      : { background: `repeating-linear-gradient(${angle}deg, ${strips.map((c, i) => `${c} ${u(i * wide)} ${u((i + 1) * wide)}`).join(", ")})` }
    : { background: l.fill2 ? gradientCss({ from: hue(l.fill) || "#000", to: hue(l.fill2), angle: l.angle ?? 180 }) : hue(l.fill) };
  if (pts) return strips ? { ...fill, clipPath: asClip(pts, w, l.h) } : { filter: shade ? `drop-shadow(${shadeCss(shade, hue, 0.5)})` : undefined };
  return { ...fill, borderRadius: radius, boxShadow: shade ? shadeCss(shade, hue) : undefined, ...line };
}

/** A box that is not a rectangle, with its blend and outline. */
function Drawn({ l, w, hue }: { l: TitleLayer; w: number; hue: Hue }) {
  const id = useId();
  const pts = l.kind === "box" && !l.strips?.length ? corners(l.shape, w, l.h, l.cut ?? cutFor(l)) : null;
  if (!pts) return null;
  const edge = l.edge && l.edge.width > 0 ? l.edge : null;
  return (
    <svg className="ttl__drawn" viewBox={`0 0 ${w} ${l.h}`} preserveAspectRatio="none">
      {l.fill2 && (
        <linearGradient id={id} gradientUnits="userSpaceOnUse" {...blendLine(l.angle ?? 180, w, l.h)}>
          <stop offset="0" stopColor={hue(l.fill)} />
          <stop offset="1" stopColor={hue(l.fill2)} />
        </linearGradient>
      )}
      <polygon points={asPoints(pts)} fill={l.fill2 ? `url(#${id})` : hue(l.fill)} stroke={edge ? hue(edge.color) : "none"} strokeWidth={edge?.width ?? 0} strokeLinejoin={l.shape === "wave" ? "round" : "miter"} />
    </svg>
  );
}

/** The words, letter by letter when a movement needs them apart. */
function Words({ l, text }: { l: TitleLayer; text: string }) {
  const apart = !l.color2 && (WORDY.includes(l.in.how) || WORDY.includes(l.out.how));
  if (!apart) return l.color2 ? <span className="ttl__blend">{text}</span> : <>{text}</>;
  let c = 0;
  let w = -1;
  return (
    <span>
      {text.split(/(\s+)/).map((word, i) => {
        if (!word) return null;
        if (/^\s/.test(word)) return word;
        w++;
        return (
          <span key={i} className="ttl__word">
            {letters(word).map((x) => (
              <span key={c} className="ttl__ch" data-c={c++} data-w={w}>
                {x}
              </span>
            ))}
          </span>
        );
      })}
    </span>
  );
}

/** What goes on while it shows, once it has come in. */
function goesOn(l: TitleLayer, calm?: boolean): { cls: string; style: React.CSSProperties } {
  const g = l.round_way;
  if (!g || calm) return { cls: "", style: {} };
  // light that comes and goes: at most twice a second, whatever was set (more than three
  // flashes a second can harm people who are sensitive to light)
  const every = g.how === "blink" || g.how === "breathe" ? Math.max(500, g.every) : g.every;
  return { cls: ` ttl--${g.how}`, style: { "--every": `${every}ms`, "--from": `${g.how === "scroll" ? l.in.start : l.in.start + l.in.len}ms`, "--box": u(l.w) } as React.CSSProperties };
}

/** What the countdowns of a title on the screens count to. Without it: an example. */
export const TickContext = createContext<{ timer: Timer | null; countTo: number | null } | null>(null);

function Ticking({ k }: { k: TitleTicking }) {
  const c = useContext(TickContext);
  const now = useNow(!!c);
  if (!c) return <>{example(k)}</>;
  if (k.kind === "clock") return <>{new Date(now).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", ...(k.seconds ? { second: "2-digit" } : {}) })}</>;
  if (k.to === "timer") return <>{c.timer ? fmtLeft(timerLeft(c.timer, now)) : ""}</>;
  return <>{c.countTo != null ? fmtLeft(Math.max(0, c.countTo - now)) : ""}</>;
}

function Shine({ l, w }: { l: TitleLayer; w: number }) {
  const pts = corners(l.shape, w, l.h, l.cut ?? cutFor(l));
  return (
    <span className="ttl__shine" style={pts ? { clipPath: asClip(pts, w, l.h) } : { borderRadius: l.shape === "oval" ? "50%" : l.corners ? l.corners.map(u).join(" ") : u(l.round ?? 0) }}>
      <i />
    </span>
  );
}

/** The parts, at rest. `parts`: each drawn part by its id, to be moved. `calm`: nothing goes
 *  on by itself (small pictures). */
export function TitleParts({ title, row, parts, calm, children }: { calm?: boolean; title: Pick<Title, "layers">; row: string[]; parts?: Map<string, HTMLElement>; children?: React.ReactNode }) {
  const url = useMediaUrl();
  useFontsReady(title, row);
  const brand = useBrand();
  const hue: Hue = (c) => (c ? brandColor(c, brand) : "");
  return (
    <div className="ttl" aria-hidden="true">
      <div className="ttl__stage" data-at={anchor(title)}>
        {title.layers.map((l) => {
          if (isEmpty(l, row)) return null;
          const p = placeOf(title, l, row, wide);
          const on = goesOn(l, calm);
          return (
            <div key={l.id} ref={(e) => void (e ? parts?.set(l.id, e) : parts?.delete(l.id))} className="ttl__part" data-part={l.name} data-kind={l.kind} style={{ left: u(p.x), width: u(p.w), ...(fullHeight(l) ? { top: "calc(28.125cqw - max(50cqh, 28.125cqw))", height: "max(100cqh, 56.25cqw)" } : { top: u(l.y), height: u(l.h) }) }}>
              <div className="ttl__in">
                <div className={`ttl__paint${on.cls}`} style={{ ...paint(l, p.w, p.size, row, url, hue), opacity: l.opacity ?? 1, rotate: l.turn ? `${l.turn}deg` : undefined, ...on.style }}>
                  <Drawn l={l} w={p.w} hue={hue} />
                  {l.round_way?.how === "shine" && l.kind !== "text" && !calm && <Shine l={l} w={p.w} />}
                  {l.kind === "image" && l.field != null && !picOf(l, row) && (
                    <span className="ttl__initials" style={{ background: hue(l.edge?.color) || "#3f5277", fontSize: u(Math.min(p.w, l.h) * 0.42), borderRadius: "inherit" }}>
                      {initials(row, l.field)}
                    </span>
                  )}
                  {l.kind !== "text" ? null : l.live ? <Ticking k={l.live} /> : l.round_way?.how === "scroll" ? <span className="ttl__run">{said(l, row)}</span> : <Words l={l} text={said(l, row)} />}
                </div>
              </div>
            </div>
          );
        })}
        {children}
      </div>
    </div>
  );
}

const SWAP_OUT = 240;
type Shown = { t: Title; row: string[]; how: "in" | "swap"; was?: string[] };

/** Brings a title in, changes its words, and takes it out, with its own movements.
 *  `on` null: nothing (what is showing goes out first). */
export function TitleStage({ on, still }: { on: { t: Title; row: string[] } | null; still?: boolean }) {
  const [shown, setShown] = useState<Shown | null>(null);
  const parts = useRef(new Map<string, HTMLElement>());
  const running = useRef<Animation[]>([]);
  const now = useRef<Shown | null>(null);
  now.current = shown;
  const want = on ? `${on.t.id}|${JSON.stringify(on.row)}` : "";
  const stop = () => (running.current.forEach((a) => a.cancel()), (running.current = []));

  useEffect(() => {
    let timer = 0;
    const is = now.current;
    const next = on ? { t: on.t, row: on.row } : null;
    if (is && next && is.t.id === next.t.id && JSON.stringify(is.row) === JSON.stringify(next.row)) {
      // back again while it was leaving
      stop();
      return;
    }
    const goes = (then: Shown | null) => {
      stop();
      if (still) return setShown(then);
      for (const l of is!.t.layers) {
        const el = parts.current.get(l.id);
        if (el) running.current.push(...moveLayer(el, l, "out"));
      }
      // what follows is drawn before the old movement is let go, so nothing flashes
      timer = window.setTimeout(() => setShown(then), lasts(is!.t, "out") + 20);
    };
    if (!next) {
      if (is) goes(null);
    } else if (!is) setShown({ ...next, how: "in" });
    else if ((next.t.swap || onlyScores(next.t, is.row, next.row)) && is.t.id === next.t.id && !still) {
      stop();
      // only what is different moves: a goal changes the score, not the teams
      for (const l of changed(is.t, is.row, next.row)) {
        const el = parts.current.get(l.id);
        if (el) running.current.push(...moveLayer(el, l, "out", { how: "fade", start: 0, len: SWAP_OUT }));
      }
      timer = window.setTimeout(() => setShown({ ...next, how: "swap", was: is.row }), SWAP_OUT);
    } else goes({ ...next, how: "in" });
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [want]);

  // the design edited while it shows: drawn as it is now, without moving
  const design = on && shown && on.t.id === shown.t.id ? on.t : shown?.t;

  useLayoutEffect(() => {
    if (!shown) return;
    stop();
    if (still) return;
    const moved = shown.how === "swap" ? changed(shown.t, shown.was ?? [], shown.row) : [];
    for (const l of shown.t.layers) {
      const el = parts.current.get(l.id);
      if (!el) continue;
      if (shown.how === "in") running.current.push(...moveLayer(el, l, "in"));
      else if (moved.includes(l)) running.current.push(...moveLayer(el, l, "in", { how: l.in.how, start: 120, len: Math.min(460, l.in.len) }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown]);

  if (!shown || !design) return null;
  return (
    <div className="ttl-wrap" data-title={shown.t.name}>
      <TitleParts title={design} row={shown.row} parts={parts.current} calm={still} />
    </div>
  );
}

/** The saved titles, kept up to date. `showing`: the one that is on; when it is not known
 *  here yet, the list is fetched again until it is. */
export function useTitles(showing?: number | null): Title[] | null {
  const [all, setAll] = useState<Title[] | null>(null);
  useEffect(() => {
    const load = () => api.titlesList().then(setAll).catch(() => {});
    load();
    let off = () => {};
    let gone = false;
    onTitlesChanged(load).then((x) => (gone ? x() : (off = x)));
    return () => ((gone = true), off());
  }, []);
  const unknown = showing != null && !all?.some((t) => t.id === showing);
  useEffect(() => {
    if (!unknown) return;
    let tries = 0;
    const again = () => void (api.titlesList().then(setAll).catch(() => {}), ++tries >= 10 && clearInterval(t));
    const t = setInterval(again, 300);
    again();
    return () => clearInterval(t);
  }, [unknown, showing]);
  return all;
}

/** The title on this screen now, if any. */
export function LiveTitle({ role, state, still }: { role: string; state: LiveState | null | undefined; still?: boolean }) {
  const on = state?.title ?? null;
  const all = useTitles(on?.id);
  const t = on && on.screens.includes(role) ? all?.find((x) => x.id === on.id) : null;
  // kept while it leaves, so that its last seconds stay readable
  const count = useRef<number | null>(null);
  if (on) count.current = on.count_to_ms ?? null;
  return (
    <TickContext.Provider value={{ timer: state?.timer ?? null, countTo: count.current }}>
      <TitleStage on={t ? { t, row: on!.row } : null} still={still} />
    </TickContext.Provider>
  );
}

/** For the lower third: "1" while its own words step aside for a title. */
export const stepsAside = (state: LiveState | null | undefined, role: string, look: string) => (look !== "lower" ? undefined : state?.title?.aside && state.title.screens.includes(role) ? "1" : "0");

/** The screens a title shows on: Main, or those chosen, never a lower third (as `plays_on` in
 *  wp-core/src/titles.rs). */
export function titleScreens(t: Pick<Title, "screens">, all: Pick<OutputConfig, "role" | "look">[]): string[] {
  const chosen = t.screens.filter((r) => !all.some((c) => c.role === r && c.look === "lower"));
  if (!chosen.length) return ["main"];
  return all.filter((c) => c.look !== "stage" && c.look !== "board" && c.look !== "lower" && chosen.includes(c.role)).map((c) => c.role);
}
