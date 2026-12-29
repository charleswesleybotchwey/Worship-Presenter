import { gradient } from "../live/viewStyle";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { CameraLive, CanvasView, MediaItem } from "../api";
import { CanvasViews } from "../live/CanvasPieces";
import { CameraFeed } from "../live/feeds";
import { ReplayFeed } from "./ReplayFeed";

// The cameras on a screen. The one to follow is opened out of sight; a change waits until
// it has a picture, then cuts or dissolves, so nothing black comes between. The screens and
// the operator's monitors draw it with the same code.

const keyOf = (c: CameraLive) => c.source ?? `one:${c.device_id}`;
/** A camera that gives no picture does not hold a change longer than this. */
const LONGEST_WAIT = 2500;

/** One camera, or a layout of several. `name`: true only says which it is. */
export function CameraScene({ cam, name, wait, logo, words }: { cam: CameraLive; name?: boolean; wait?: number; logo: MediaItem | null; words: (v: CanvasView, part: "full" | "lower" | "words") => React.ReactNode }) {
  if (cam.canvas)
    return (
      <div className="camstage__layout" style={{ background: gradient(cam.canvas.background, cam.canvas.background2, cam.canvas.angle) }}>
        <CanvasViews views={cam.canvas.views} piecesOn logo={logo} words={words} still={name !== undefined} cams={!name} />
      </div>
    );
  if (cam.clip && !name) return <ReplayFeed clip={cam.clip} />;
  if (name) return <div className="camfeed cv__cam">{cam.name || cam.label || "Camera"}</div>;
  return <CameraFeed cam={cam} wait={wait} />;
}

export function CameraStage({ cam, warm = [], ms, offMs, covers, corner, name, logo, words, onFront }: {
  cam: CameraLive | null;
  warm?: CameraLive[];
  /** How long a change to `cam`, or its leaving, takes. */
  ms: number;
  offMs: number;
  /** Whether a camera covers the slides (else it is drawn behind them). */
  covers?: (c: CameraLive) => boolean;
  corner?: boolean;
  name?: boolean;
  logo: MediaItem | null;
  words: (v: CanvasView, part: "full" | "lower" | "words") => React.ReactNode;
  /** Told which camera shows now (null: all have left). */
  onFront?: (c: CameraLive | null) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const known = useRef(new Map<string, CameraLive>());
  const [at, setAt] = useState<{ front: string | null; prev: string | null; ms: number }>({ front: null, prev: null, ms: 0 });
  const want = cam ? keyOf(cam) : null;
  for (const c of [...warm, ...(cam ? [cam] : [])]) known.current.set(keyOf(c), c);
  const keys = [...new Set([at.prev, at.front, want, ...warm.map(keyOf)])].filter((k): k is string => !!k && known.current.has(k));
  const told = useRef(onFront);
  told.current = onFront;

  useEffect(() => {
    if (want === at.front) return;
    const change = (dur: number) => {
      setAt((a) => ({ front: want, prev: a.front, ms: dur }));
      told.current?.(want ? known.current.get(want) ?? null : null);
    };
    if (!want) return change(offMs);
    const since = Date.now();
    let t = 0;
    const look = () => {
      const el = [...(box.current?.children ?? [])].find((x) => (x as HTMLElement).dataset.scene === want);
      if (Date.now() - since < LONGEST_WAIT && (!el || el.querySelector('[data-feed="wait"]'))) return void (t = window.setTimeout(look, 25));
      // drawn once out of sight, then shown
      t = window.setTimeout(() => change(ms), 30);
    };
    look();
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [want]);

  // the one that left goes when the change is over
  useEffect(() => {
    if (!at.prev) return;
    const t = window.setTimeout(() => setAt((a) => (a.prev === at.prev && a.front === at.front ? { ...a, prev: null } : a)), at.ms + 60);
    return () => window.clearTimeout(t);
  }, [at]);
  useLayoutEffect(() => {
    for (const k of [...known.current.keys()]) if (!keys.includes(k)) known.current.delete(k);
  });

  if (!keys.length) return null;
  // where the one that shows now belongs, also while it leaves
  const shown = known.current.get(at.front ?? at.prev ?? "");
  const over = !!shown && !!covers?.(shown);
  return (
    <div ref={box} className={`camstage ${over ? "camstage--over" : ""} ${corner ? "camstage--corner" : ""} ${at.front || at.prev ? "" : "is-empty"}`} data-camera={at.front ? known.current.get(at.front)?.name || known.current.get(at.front)?.label : undefined}>
      {keys.sort().map((k) => {
        const front = k === at.front;
        const prev = k === at.prev;
        // the new one dissolves in over the old, which stays whole beneath it
        const opacity = front || (prev && at.front) ? 1 : 0;
        return (
          <div key={k} className="camstage__one" data-scene={k} aria-hidden={!front} style={{ opacity, zIndex: front ? 2 : prev ? 1 : 0, transition: front || (prev && !at.front) ? `opacity ${at.ms}ms linear` : "none" }}>
            <CameraScene cam={known.current.get(k)!} name={name} wait={name === false ? 1500 : 0} logo={logo} words={words} />
          </div>
        );
      })}
    </div>
  );
}
