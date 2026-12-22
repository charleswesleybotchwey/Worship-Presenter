import { Icon } from "../../Icon";
import { useEffect, useRef, useState } from "react";
import { api, type LiveState } from "../../api";
import { useBesideLive } from "../../ui/besideLive";

const KINDS: [string, string][] = [
  ["cut", "Cut"],
  ["fade", "Fade"],
  ["push", "Push"],
  ["wipe", "Wipe"],
  ["slide-up", "Slide up"],
  ["zoom", "Zoom"],
  ["cover", "Cover"],
  ["cube", "Cube"],
  ["drop", "Drop"],
  ["iris", "Iris"],
  ["pageflip", "Page flip"],
];
const SPEEDS = [250, 500, 800, 1200, 2000];
const EVERY = [4, 6, 8, 10, 15, 20, 30];

function usePop() {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  useBesideLive(pop, open);
  useEffect(() => {
    if (!open) return;
    const off = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", off);
    return () => document.removeEventListener("mousedown", off);
  }, [open]);
  return { open, setOpen, box };
}

/** ProPresenter's transition button: one transition for every screen, or each theme's own. */
export function TransitionPicker({ state, run }: { state: LiveState | undefined; run: (p: Promise<unknown>) => void }) {
  const { open, setOpen, box } = usePop();
  const t = state?.transition ?? null;
  const name = t ? KINDS.find((k) => k[0] === t.kind)?.[1] ?? t.kind : "Theme's";
  return (
    <div className="ltime" ref={box}>
      <button className={`wp-btn wp-btn--quiet ${t ? "is-on" : ""}`} aria-expanded={open} onClick={() => setOpen((o) => !o)} title="The transition between slides on every screen">
        {t ? name : "Transition"} <Icon name="caret" />
      </button>
      {open && (
        <div className="ltime__pop" role="dialog" aria-label="Transition">
          <label className="wp-check">
            <input type="radio" name="tr" checked={!t} onChange={() => run(api.setTransition(null))} /> Each theme's own
          </label>
          <div className="ltime__grid">
            {KINDS.map(([k, l]) => (
              <button key={k} className={`wp-btn ${t?.kind === k ? "is-on" : ""}`} aria-pressed={t?.kind === k} onClick={() => run(api.setTransition({ kind: k, ms: t?.ms ?? 500 }))}>
                {l}
              </button>
            ))}
          </div>
          {t && t.kind !== "cut" && (
            <label className="ltime__row">
              <span>Speed</span>
              <select className="wp-input" value={t.ms} onChange={(e) => run(api.setTransition({ ...t, ms: Number(e.target.value) }))} aria-label="Transition speed">
                {SPEEDS.map((ms) => (
                  <option key={ms} value={ms}>
                    {ms < 1000 ? `${ms} ms` : `${ms / 1000} s`}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
      )}
    </div>
  );
}

/** ProPresenter's slide timer: the next slide every few seconds, for whatever is live. */
export function AutoPicker({ state, run, hasSlides }: { state: LiveState | undefined; run: (p: Promise<unknown>) => void; hasSlides: boolean }) {
  const { open, setOpen, box } = usePop();
  const a = state?.auto ?? null;
  const every = a ? Math.round((a.durations_ms[0] ?? 0) / 1000) : null;
  const [loop, setLoop] = useState(true);
  return (
    <div className="ltime" ref={box}>
      <button className={`wp-btn wp-btn--quiet ${a ? "is-on" : ""}`} disabled={!hasSlides} aria-expanded={open} onClick={() => setOpen((o) => !o)} title="Go to the next slide by itself every few seconds (this item only)">
        {a ? `Auto ${every} s` : "Auto"} {a?.looping && <Icon name="loop" />} <Icon name="caret" />
      </button>
      {open && (
        <div className="ltime__pop" role="dialog" aria-label="Advance by itself">
          <div className="ltime__grid">
            <button className={`wp-btn ${!a ? "is-on" : ""}`} onClick={() => (run(api.setAutoEvery(null, false)), setOpen(false))}>
              Off
            </button>
            {EVERY.map((s) => (
              <button key={s} className={`wp-btn ${every === s ? "is-on" : ""}`} aria-pressed={every === s} onClick={() => run(api.setAutoEvery(s * 1000, loop))}>
                {s} s
              </button>
            ))}
          </div>
          <label className="wp-check">
            <input
              type="checkbox"
              checked={a ? a.looping : loop}
              onChange={(e) => {
                setLoop(e.target.checked);
                if (a) run(api.setAutoEvery(a.durations_ms[0] ?? 8000, e.target.checked));
              }}
            />{" "}
            Back to the first slide after the last
          </label>
          <p className="ltime__note">For this item only: the next item starts by hand again.</p>
        </div>
      )}
    </div>
  );
}
