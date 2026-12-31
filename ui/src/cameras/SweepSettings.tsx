import { useEffect, useRef, useState } from "react";
import { api, type CameraSetup } from "../api";
import { Icon } from "../Icon";
import { useLogoMedia } from "../live/feeds";
import { Color, LibraryPick } from "../theme/ThemeEditor";
import { NO_CAMERAS, useCameraSetup } from "./setup";
import { SweepView } from "./Sweep";

// The logo sweep (a stinger): its colours, its time and its picture. The same fields stand in
// Settings and in the camera window.

type Sweep = CameraSetup["sweep"];

export function SweepFields({ sweep, onChange }: { sweep: Sweep; onChange: (s: Sweep) => void }) {
  const logo = useLogoMedia();
  const [play, setPlay] = useState<number | null>(null);
  const [other, setOther] = useState(false);
  const change = (p: Partial<Sweep>) => onChange({ ...sweep, ...p });
  const tryIt = () => {
    setPlay(Date.now());
    window.setTimeout(() => setOther((x) => !x), sweep.ms / 2);
  };
  return (
    <>
      <div>
      <div className="cam-set__try">
        <div className={`cam-set__sample ${other ? "is-other" : ""}`}>
          <span>{other ? "The next picture" : "What is on now"}</span>
        </div>
        {play != null && <SweepView key={play} look={sweep} atMs={play} onDone={() => setPlay(null)} />}
      </div>
      <button className="wp-btn" disabled={play != null} onClick={tryIt} title="Plays here; nothing goes to the screens">
        <Icon name="play" /> Try it
      </button>
      </div>
      <div>
      <div className="cam-set__sweep">
        <Color label="Main colour" value={sweep.color1} onChange={(color1) => change({ color1 })} />
        <Color label="Second colour" value={sweep.color2} onChange={(color2) => change({ color2 })} />
      </div>
      <label className="cve__field">
        <span className="cve__k">Takes {(sweep.ms / 1000).toFixed(1)} seconds</span>
        <input type="range" min={600} max={4000} step={100} value={sweep.ms} onChange={(e) => change({ ms: Number(e.target.value) })} aria-label="How long the sweep takes" />
      </label>
      <label className="cve__check">
        <input type="checkbox" checked={sweep.logo} onChange={(e) => change({ logo: e.target.checked })} /> With {sweep.media_id ? "the chosen picture" : "the church's logo"}
      </label>
      {sweep.logo && !sweep.media_id && !logo && <p className="wp-note">No logo is set yet: right-click a picture in Media and choose “Use as logo background”, or pick another picture here.</p>}
      {sweep.logo && (
        <div className="cam-set__add">
          <LibraryPick label="Another picture" kind="image" onPick={(m) => change({ media_id: m.id })} />
          {sweep.media_id != null && (
            <button className="wp-btn wp-btn--quiet" onClick={() => change({ media_id: null })}>
              Back to the logo
            </button>
          )}
        </div>
      )}
      <button className="wp-btn wp-btn--quiet" onClick={() => onChange(NO_CAMERAS.sweep)}>
        As it was at first
      </button>
      </div>
    </>
  );
}

/** The page in Settings. Every change is kept at once. */
export function SweepPage() {
  const setup = useCameraSetup();
  const [draft, setDraft] = useState<Sweep | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const waiting = useRef<{ t: number; sweep: Sweep } | null>(null);
  const keep = async (sweep: Sweep) => {
    try {
      // with the cameras as they are now: another window may have changed them meanwhile
      await api.camerasSave({ ...(await api.camerasGet()), sweep });
      setProblem(null);
    } catch (e) {
      setProblem(String(e instanceof Error ? e.message : e));
    }
  };
  // left while a change was still waiting: it is kept
  useEffect(
    () => () => {
      if (waiting.current) window.clearTimeout(waiting.current.t), void keep(waiting.current.sweep);
    },
    [], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const change = (sweep: Sweep) => {
    setDraft(sweep);
    if (waiting.current) window.clearTimeout(waiting.current.t);
    waiting.current = { sweep, t: window.setTimeout(() => ((waiting.current = null), void keep(sweep)), 250) };
  };
  // saved (or changed in the camera window): what is saved counts again
  useEffect(() => {
    if (!waiting.current) setDraft(null);
  }, [setup]);
  if (!setup) return null;
  return (
    <div className="sweep-page">
      {problem && <p className="form-error" role="alert">{problem}</p>}
      <SweepFields sweep={draft ?? setup.sweep} onChange={change} />
    </div>
  );
}
