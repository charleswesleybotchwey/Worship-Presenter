import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { api, onTitlesChanged, type LiveState, type OutputConfig, type Title, type TitleLayer, type TitleTicking, type Timer } from "../api";
import { fmtLeft, timerLeft, useNow } from "../Cues";
import { useMediaUrl } from "../theme/media";
import { fontStack, gradientCss } from "../theme/types";
import { anchor, changed, example, isEmpty, lasts, moveLayer, onlyScores, placeOf, said, u, wide } from "./motion";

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

function paint(l: TitleLayer, size: number, url: (s: string) => string): React.CSSProperties {
  if (l.kind === "text")
    return {
      justifyContent: l.align === "center" ? "center" : l.align === "right" ? "flex-end" : "flex-start",
      font: `${l.italic ? "italic " : ""}${l.weight ?? 400} ${u(size)}/1.2 ${fontStack(l.font || "Noto Sans")}`,
      color: l.color,
      fontVariantNumeric: l.live ? "tabular-nums" : undefined,
      textShadow: l.shadow ? `0 ${u(3)} ${u(14)} rgba(0, 0, 0, .75)` : undefined,
    };
  if (l.kind === "image") return { background: l.src ? `center / contain no-repeat url("${url(l.src).replace(/"/g, "%22")}")` : undefined };
  const strips = l.strips?.length ? `repeating-linear-gradient(90deg, ${l.strips.map((c, i) => `${c} ${u(i * 44)} ${u((i + 1) * 44)}`).join(", ")})` : null;
  return { background: strips ?? (l.fill2 ? gradientCss({ from: l.fill || "#000", to: l.fill2, angle: l.angle ?? 180 }) : l.fill), borderRadius: u(l.round ?? 0) };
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

/** The parts, at rest. `parts`: each drawn part by its id, to be moved. */
export function TitleParts({ title, row, parts, children }: { title: Pick<Title, "layers">; row: string[]; parts?: Map<string, HTMLElement>; children?: React.ReactNode }) {
  const url = useMediaUrl();
  useFontsReady(title, row);
  return (
    <div className="ttl" aria-hidden="true">
      <div className="ttl__stage" data-at={anchor(title)}>
        {title.layers.map((l) => {
          if (isEmpty(l, row)) return null;
          const p = placeOf(title, l, row, wide);
          return (
            <div key={l.id} ref={(e) => void (e ? parts?.set(l.id, e) : parts?.delete(l.id))} className="ttl__part" data-part={l.name} data-kind={l.kind} style={{ left: u(p.x), top: u(l.y), width: u(p.w), height: u(l.h) }}>
              <div className="ttl__in" style={{ ...paint(l, p.size, url), opacity: l.opacity ?? 1 }}>
                {l.kind !== "text" ? null : l.live ? <Ticking k={l.live} /> : said(l, row)}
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
      <TitleParts title={design} row={shown.row} parts={parts.current} />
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

/** The screens a title shows on (as `plays_on` in wp-core/src/titles.rs). */
export function titleScreens(t: Pick<Title, "screens">, all: Pick<OutputConfig, "role" | "look">[]): string[] {
  const can = all.filter((c) => c.look !== "stage" && c.look !== "board");
  if (t.screens.length) return can.filter((c) => t.screens.includes(c.role)).map((c) => c.role);
  const low = can.filter((c) => c.look === "lower").map((c) => c.role);
  return low.length ? low : ["main"];
}
