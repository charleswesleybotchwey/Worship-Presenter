import { useEffect, useRef, useState } from "react";
import { api, type CameraSetup, type LiveState } from "../api";
import { Icon } from "../Icon";
import { LENGTHS, MOST, keptCameras, lastReplay, replayNow, replayOf, showReplay } from "./replay";

const SPEEDS: [number, string][] = [
  [1, "Normal speed"],
  [0.5, "Half speed"],
  [0.25, "Quarter speed"],
];

/** Replay the last seconds of a camera: one button, and beside it which, how long, how slow. */
export function ReplayButton({ setup, state, run, say }: { setup: CameraSetup; state: LiveState | null; run: (f: () => Promise<unknown>) => Promise<void>; say: (m: string, bad?: boolean) => void }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const last = lastReplay();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const off = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", off);
    return () => document.removeEventListener("mousedown", off);
  }, [open]);
  const kept = keptCameras(setup);
  const secs = setup.replay_secs || 8;
  const rate = setup.replay_rate || 0.5;
  const clip = state?.camera?.clip ?? null;
  const onNow = replayOf(setup, state);
  const set = (p: Partial<CameraSetup>) => void run(() => api.camerasSave({ ...setup, ...p }));
  const play = async (id: number) => {
    setBusy(true);
    setOpen(false);
    await run(() => replayNow(setup, state, id));
    setBusy(false);
  };
  if (clip)
    return (
      <button className="wp-btn is-on" onClick={() => void run(() => api.cameraTake(clip.back ?? null))} title="Back to the camera that was on before">
        End the replay
      </button>
    );
  return (
    <div className="rply" ref={box} onKeyDown={(e) => e.key === "Escape" && open && (e.stopPropagation(), setOpen(false))}>
      <button className="wp-btn" disabled={busy} onClick={() => (onNow ? void play(onNow.id) : setOpen(true))} title={onNow ? `Shows the last ${secs} seconds of ${onNow.name}, then goes back` : "Choose which cameras to keep for replays"}>
        <Icon name="reset" /> {busy ? "Getting it…" : onNow ? `Replay ${secs} s` : "Replay"}
      </button>
      <button className="wp-btn rply__more" aria-label="Replay choices" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <Icon name="caretup" />
      </button>
      {open && (
        <div className="ltime__pop rply__pop" role="dialog" aria-label="Replay choices">
          <strong>Keep the last seconds of</strong>
          {setup.cameras.map((c) => {
            const is = !!setup.replay?.includes(c.id);
            return (
              <div key={c.id} className="rply__cam">
                <label className="wp-check">
                  <input type="checkbox" checked={is} disabled={!is && kept.length >= MOST} onChange={(e) => set({ replay: e.target.checked ? [...(setup.replay ?? []), c.id] : (setup.replay ?? []).filter((x) => x !== c.id) })} /> {c.name}
                </label>
                {is && kept.length > 1 && (
                  <button className="wp-btn wp-btn--quiet" onClick={() => void play(c.id)}>
                    Replay
                  </button>
                )}
              </div>
            );
          })}
          <div className="rply__set" role="radiogroup" aria-label="How long">
            {LENGTHS.map((n) => (
              <button key={n} role="radio" aria-checked={secs === n} className={secs === n ? "is-on" : ""} onClick={() => set({ replay_secs: n })}>
                {n} s
              </button>
            ))}
          </div>
          <div className="rply__set" role="radiogroup" aria-label="How fast">
            {SPEEDS.map(([r, l]) => (
              <button key={r} role="radio" aria-checked={rate === r} className={rate === r ? "is-on" : ""} onClick={() => set({ replay_rate: r })}>
                {l}
              </button>
            ))}
          </div>
          {last && (
            <div className="rply__cam">
              <button className="wp-btn wp-btn--quiet" onClick={() => (setOpen(false), void run(() => showReplay(setup, last)))}>
                Show the last one again
              </button>
              <button
                className="wp-btn wp-btn--quiet"
                onClick={() => void run(async () => (await api.replayKeep(last), say("The replay is in Media.")))}
                title="Adds it to your media library"
              >
                Keep it in Media
              </button>
            </div>
          )}
          <p className="ltime__note">Picture only, no sound. Up to {MOST} cameras: each one makes this computer work harder.</p>
        </div>
      )}
    </div>
  );
}
