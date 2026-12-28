import { useState } from "react";
import { api, type CameraHow, type CameraLive, type CameraSetup, type LiveState } from "../api";
import { Icon } from "../Icon";
import { ScreenSample } from "../SqueezePanel";
import { CameraScene } from "./CameraStage";
import { ReplayButton } from "./ReplayButton";
import { shortName, useFoundCameras } from "./find";
import { sceneOf } from "./setup";

// The camera switcher: every camera and layout in a row, live, above the library. A click
// makes one ready; Cut, Fade or Sweep puts it on the screens.

/** One of them as a small live picture. */
export function ScenePic({ scene, named }: { scene: CameraLive; named?: boolean }) {
  return (
    <span className="cam-pic" aria-hidden="true">
      <CameraScene cam={scene} name={!!named} logo={null} words={() => <ScreenSample label="Words" />} />
    </span>
  );
}

export function CameraBar({ setup, state, rehearsal, named, say, onSetup, onLayout, onClose }: {
  setup: CameraSetup | null;
  state: LiveState | null;
  rehearsal: boolean;
  /** Names in place of pictures (a slow computer). */
  named: boolean;
  say: (m: string, bad?: boolean) => void;
  onSetup: () => void;
  onLayout: (id: number | null) => void;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  if (!setup) return null;
  const on = state?.camera?.source ?? null;
  const next = state?.camera_next && state.camera_next !== on && sceneOf(setup, state.camera_next) ? state.camera_next : null;
  const all = [...setup.cameras.map((c) => `camera:${c.id}`), ...setup.layouts.map((l) => `layout:${l.id}`)];
  const run = async (f: () => Promise<unknown>) => {
    if (rehearsal) return say("Rehearsal is on: the cameras stay as they are.", true);
    setBusy(true);
    try {
      await f();
    } catch (e) {
      say(String(e instanceof Error ? e.message : e), true);
    } finally {
      setBusy(false);
    }
  };
  const take = (source: string | null, how?: CameraHow) => run(() => api.cameraTake(source, how));
  const card = (source: string, i: number) => {
    const scene = sceneOf(setup, source)!;
    const live = on === source;
    const ready = next === source;
    return (
      <button
        key={source}
        className={`cam-card ${live ? "is-on" : ready ? "is-next" : ""}`}
        aria-pressed={live || ready}
        aria-label={`${scene.name}${live ? ", on the screens" : ready ? ", next" : ""}`}
        title={live ? "On the screens now" : `Click: next. Double-click: straight to the screens`}
        onClick={() => !live && void run(() => api.cameraNext(source))}
        onDoubleClick={() => !live && void take(source)}
      >
        <ScenePic scene={scene} named={named} />
        <span className="cam-card__name">
          <b className="wp-num">{i + 1}</b>
          <span>{scene.name}</span>
          {(live || ready) && <i>{live ? "On" : "Next"}</i>}
        </span>
      </button>
    );
  };
  return (
    <section className="cam-bar" aria-label="Cameras">
      {all.length ? (
        <>
          <div className="cam-bar__row">
            {setup.cameras.map((c, i) => card(`camera:${c.id}`, i))}
            {!!setup.layouts.length && <span className="cam-bar__gap" aria-hidden="true" />}
            {setup.layouts.map((l, i) => card(`layout:${l.id}`, i))}
          </div>
          <div className="cam-bar__do" role="group" aria-label="Change camera">
            <button className="wp-btn cam-bar__cut" disabled={!next || busy} onClick={() => void take(next, "cut")} title="To the next camera at once">
              Cut
            </button>
            <button className="wp-btn" disabled={!next || busy} onClick={() => void take(next, "fade")} title={`Dissolve to the next camera (${(setup.ms / 1000).toFixed(1)} s)`}>
              Fade
            </button>
            <button className="wp-btn" disabled={!next || busy} onClick={() => void take(next, "sweep")} title="Your colours and logo cross the screen, and the camera changes behind them">
              <Icon name="sweep" /> Sweep
            </button>
            <button className="wp-btn wp-btn--quiet" disabled={!state?.camera || busy} onClick={() => void take(null)} title="Take the camera off the screens">
              Take off
            </button>
            {!!setup.cameras.length && <ReplayButton setup={setup} state={state} run={run} say={say} />}
          </div>
        </>
      ) : (
        <NoCameras setup={setup} onSetup={onSetup} run={run} />
      )}
      <div className="cam-bar__side">
        <button className="wp-icon-btn" aria-label="Close the cameras" title="Close (the camera on the screens stays)" onClick={onClose}>
          <Icon name="close" />
        </button>
        {!!all.length && (
          <button className="wp-icon-btn" aria-label="New camera layout" title="New layout: several cameras together, or a camera beside the words" onClick={() => onLayout(null)}>
            <Icon name="plus" />
          </button>
        )}
        <button className="wp-icon-btn" aria-label="Set up the cameras" title="Set up the cameras: names, screens, how they change" onClick={onSetup}>
          <Icon name="settings" />
        </button>
      </div>
    </section>
  );
}

function NoCameras({ setup, onSetup, run }: { setup: CameraSetup; onSetup: () => void; run: (f: () => Promise<unknown>) => Promise<void> }) {
  const { cams } = useFoundCameras();
  const n = cams?.length ?? 0;
  return (
    <div className="cam-bar__none">
      <Icon name="video" />
      <p>{cams == null ? "Looking for cameras…" : n ? `Found ${n === 1 ? "a camera" : `${n} cameras`}: ${cams.map((c) => shortName(c.label)).join(", ")}.` : "No camera is plugged in. Plug in a USB camera or a capture card, or add an NDI camera."}</p>
      {n > 0 && (
        <button className="wp-btn wp-btn--primary" onClick={() => void run(() => api.camerasSave({ ...setup, cameras: cams!.slice(0, 12).map((c, i) => ({ id: i + 1, name: shortName(c.label), ...c })) }))}>
          {n === 1 ? "Use it" : `Use these ${n}`}
        </button>
      )}
      <button className="wp-btn" onClick={onSetup}>
        {n ? "Set up" : "Add a camera"}
      </button>
    </div>
  );
}
