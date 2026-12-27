import { useEffect, useRef, useState } from "react";
import { api, type CameraHow, type CameraSetup, type OutputConfig } from "../api";
import { Icon } from "../Icon";
import { askYes } from "../ask";
import { useLogoMedia } from "../live/feeds";
import { defaultLook } from "../live/outputs";
import { Color, LibraryPick } from "../theme/ThemeEditor";
import { ScenePic } from "./CameraBar";
import { shortName, useFoundCameras } from "./find";
import { NO_CAMERAS, sceneOf } from "./setup";
import { SweepView } from "./Sweep";

// The cameras by name, their layouts, the screens they go to and how one gives way to the
// next. Every change is kept at once.

type Page = "cameras" | "layouts" | "change";

export function CameraSetupDialog({ setup, onClose, onLayout }: { setup: CameraSetup; onClose: () => void; onLayout: (id: number | null) => void }) {
  const [s, setS] = useState(setup);
  const [page, setPage] = useState<Page>("cameras");
  const [problem, setProblem] = useState<string | null>(null);
  const [outputs, setOutputs] = useState<OutputConfig[]>([]);
  const first = useRef(true);
  const waiting = useRef<number>(0);
  useEffect(() => {
    api.outputConfigs().then(setOutputs).catch(() => {});
  }, []);
  const keep = (x: CameraSetup) =>
    api
      .camerasSave(x)
      .then(() => setProblem(null))
      .catch((e) => setProblem(String(e instanceof Error ? e.message : e)));
  const latest = useRef(s);
  latest.current = s;
  useEffect(() => {
    if (first.current) return void (first.current = false);
    waiting.current = window.setTimeout(() => ((waiting.current = 0), void keep(s)), 250);
    return () => window.clearTimeout(waiting.current);
  }, [s]);
  // closed while a change was still waiting: it is kept
  const close = async (then: () => void = onClose) => {
    if (waiting.current) window.clearTimeout(waiting.current), await keep(latest.current);
    then();
  };
  const set = (p: Partial<CameraSetup>) => setS((o) => ({ ...o, ...p }));
  return (
    <div className="wp-scrim" onMouseDown={(e) => e.target === e.currentTarget && void close()} onKeyDown={(e) => e.key === "Escape" && !e.defaultPrevented && void close()}>
      <div className="wp-dialog wp-dialog--wide cam-set" role="dialog" aria-modal="true" aria-label="Set up the cameras">
        <header className="wp-dialog__head">
          <h2>Cameras</h2>
          <div className="cam-set__tabs" role="tablist">
            {(
              [
                ["cameras", "Cameras"],
                ["layouts", "Layouts"],
                ["change", "Screens and changes"],
              ] as [Page, string][]
            ).map(([p, l]) => (
              <button key={p} role="tab" aria-selected={page === p} onClick={() => setPage(p)}>
                {l}
              </button>
            ))}
          </div>
          <button className="wp-btn wp-btn--quiet" autoFocus onClick={() => void close()}>
            Close
          </button>
        </header>
        <div className="cam-set__body">
          {problem && <p className="form-error" role="alert">{problem}</p>}
          {page === "cameras" && <Cameras s={s} set={set} />}
          {page === "layouts" && <Layouts s={s} set={set} onLayout={(id) => void close(() => onLayout(id))} />}
          {page === "change" && <Changes s={s} set={set} outputs={outputs} />}
        </div>
      </div>
    </div>
  );
}

type P = { s: CameraSetup; set: (p: Partial<CameraSetup>) => void };

function Cameras({ s, set }: P) {
  const { cams, ndi, looking, problem, look } = useFoundCameras();
  const found = [...(cams ?? []), ...ndi];
  const free = found.filter((f) => !s.cameras.some((c) => c.device_id === f.device_id));
  const change = (id: number, p: Partial<CameraSetup["cameras"][number]>) => set({ cameras: s.cameras.map((c) => (c.id === id ? { ...c, ...p } : c)) });
  const move = (i: number, d: number) => {
    const l = [...s.cameras];
    [l[i], l[i + d]] = [l[i + d], l[i]];
    set({ cameras: l });
  };
  const remove = async (id: number, name: string) => {
    const used = s.layouts.some((l) => l.canvas.views.some((v) => v.content.kind === "camera" && v.content.device_id === s.cameras.find((c) => c.id === id)?.device_id));
    if (await askYes(`Take “${name}” out of the list?${used ? " Layouts that show it keep it." : ""}`, { yes: "Take out" })) set({ cameras: s.cameras.filter((c) => c.id !== id) });
  };
  const add = (f: { device_id: string; label: string }) => set({ cameras: [...s.cameras, { id: Math.max(0, ...s.cameras.map((c) => c.id)) + 1, name: shortName(f.label), ...f }] });
  return (
    <>
      <ul className="cam-set__list">
        {s.cameras.map((c, i) => (
          <li key={c.id}>
            <ScenePic scene={sceneOf(s, `camera:${c.id}`)!} />
            <div className="cam-set__fields">
              <input className="wp-input" value={c.name} aria-label={`Name of camera ${i + 1}`} placeholder="Pulpit, choir, wide…" onChange={(e) => change(c.id, { name: e.target.value })} />
              <select className="wp-input" value={c.device_id} aria-label={`Which camera “${c.name}” is`} onChange={(e) => change(c.id, { device_id: e.target.value, label: found.find((f) => f.device_id === e.target.value)?.label ?? c.label })}>
                {!found.some((f) => f.device_id === c.device_id) && <option value={c.device_id}>{shortName(c.label)}{c.device_id.startsWith("ndi:") ? " (NDI)" : cams ? " (not plugged in)" : ""}</option>}
                {found.map((f) => (
                  <option key={f.device_id} value={f.device_id}>
                    {f.label}
                  </option>
                ))}
              </select>
            </div>
            <button className="wp-icon-btn" aria-label={`Move ${c.name} left`} title="Earlier in the row" disabled={i === 0} onClick={() => move(i, -1)}>
              <Icon name="up" />
            </button>
            <button className="wp-icon-btn" aria-label={`Move ${c.name} right`} title="Later in the row" disabled={i === s.cameras.length - 1} onClick={() => move(i, 1)}>
              <Icon name="down" />
            </button>
            <button className="wp-icon-btn" aria-label={`Take out ${c.name}`} title="Take out of the list" onClick={() => void remove(c.id, c.name)}>
              <Icon name="trash" />
            </button>
          </li>
        ))}
      </ul>
      {!s.cameras.length && !free.length && cams && <p className="wp-note">No camera is plugged in. Plug in a USB camera or a capture card and it shows here by itself, or look for NDI cameras on the network.</p>}
      {!!free.length && s.cameras.length < 12 && (
        <div className="cam-set__add">
          <h3>Add</h3>
          {free.map((f) => (
            <button key={f.device_id} className="wp-btn" onClick={() => add(f)}>
              <Icon name="plus" /> {f.label}
            </button>
          ))}
        </div>
      )}
      <div className="cam-set__add">
        <button className="wp-btn wp-btn--quiet" disabled={looking} onClick={() => void look()}>
          {looking ? "Looking for NDI sources…" : "Look for NDI cameras on the network"}
        </button>
        {problem && <span className="wp-note wp-note--inline">{problem}</span>}
      </div>
    </>
  );
}

function Layouts({ s, set, onLayout }: P & { onLayout: (id: number | null) => void }) {
  return (
    <>
      <p className="wp-note">Several cameras together, or the preacher beside the words. Set one up once, then bring it on from the row of cameras like any camera.</p>
      <div className="cam-set__grid">
        {s.layouts.map((l) => (
          <div key={l.id} className="cam-set__one">
            <button className="cam-set__open" aria-label={`Edit ${l.name}`} title="Edit" onClick={() => onLayout(l.id)}>
              <ScenePic scene={sceneOf(s, `layout:${l.id}`)!} />
            </button>
            <strong>{l.name}</strong>
            <button className="wp-icon-btn" aria-label={`Delete ${l.name}`} title="Delete" onClick={async () => (await askYes(`Delete the layout “${l.name}”?`)) && set({ layouts: s.layouts.filter((x) => x.id !== l.id) })}>
              <Icon name="trash" />
            </button>
          </div>
        ))}
        <button className="cam-set__new" onClick={() => onLayout(null)}>
          <Icon name="plus" /> New layout
        </button>
      </div>
    </>
  );
}

const HOW: [CameraHow, string][] = [
  ["cut", "Cut"],
  ["fade", "Fade"],
  ["sweep", "Logo sweep"],
];

function Changes({ s, set, outputs }: P & { outputs: OutputConfig[] }) {
  const logo = useLogoMedia();
  const [play, setPlay] = useState<number | null>(null);
  const [other, setOther] = useState(false);
  const can = outputs.filter((o) => !["stage", "board", "canvas"].includes(o.look ?? defaultLook(o.role)));
  const lower = can.some((o) => (o.look ?? defaultLook(o.role)) === "lower" && s.screens.includes(o.role));
  const sweep = (p: Partial<CameraSetup["sweep"]>) => set({ sweep: { ...s.sweep, ...p } });
  const tryIt = () => {
    setPlay(Date.now());
    window.setTimeout(() => setOther((x) => !x), s.sweep.ms / 2);
  };
  return (
    <div className="cam-set__cols">
      <div>
        <h3>Screens</h3>
        {can.map((o) => (
          <label key={o.role} className="cve__check">
            <input type="checkbox" checked={s.screens.includes(o.role)} disabled={s.screens.length === 1 && s.screens[0] === o.role} onChange={(e) => set({ screens: e.target.checked ? [...s.screens, o.role] : s.screens.filter((r) => r !== o.role) })} /> {o.name}
          </label>
        ))}
        {lower && <p className="wp-note">On the lower third the camera fills the picture and the words stay over it: ready for the stream or a recording, without another program.</p>}
        <h3>One camera on a full screen</h3>
        {(
          [
            ["full", "Fills the screen"],
            ["behind", "Behind the words"],
            ["corner", "In a corner, over the slides"],
          ] as const
        ).map(([m, l]) => (
          <label key={m} className="cve__check">
            <input type="radio" name="cam-mode" checked={s.mode === m} onChange={() => set({ mode: m })} /> {l}
          </label>
        ))}
        <h3>Usual change</h3>
        <p className="wp-note">For a double-click, Take off, the phone and button boxes.</p>
        {HOW.map(([h, l]) => (
          <label key={h} className="cve__check">
            <input type="radio" name="cam-how" checked={s.how === h} onChange={() => set({ how: h })} /> {l}
          </label>
        ))}
        <label className="cve__field">
          <span className="cve__k">A fade takes {(s.ms / 1000).toFixed(1)} seconds</span>
          <input type="range" min={100} max={3000} step={100} value={s.ms} onChange={(e) => set({ ms: Number(e.target.value) })} aria-label="How long a fade takes" />
        </label>
      </div>
      <div>
        <h3>Logo sweep</h3>
        <div className="cam-set__try">
          <div className={`cam-set__sample ${other ? "is-other" : ""}`}>
            <span>{other ? "The next picture" : "What is on now"}</span>
          </div>
          {play != null && <SweepView key={play} look={s.sweep} atMs={play} onDone={() => setPlay(null)} />}
        </div>
        <button className="wp-btn" disabled={play != null} onClick={tryIt} title="Plays here; nothing goes to the screens">
          <Icon name="play" /> Try it
        </button>
        <div className="cam-set__sweep">
          <Color label="Main colour" value={s.sweep.color1} onChange={(color1) => sweep({ color1 })} />
          <Color label="Second colour" value={s.sweep.color2} onChange={(color2) => sweep({ color2 })} />
        </div>
        <label className="cve__field">
          <span className="cve__k">Takes {(s.sweep.ms / 1000).toFixed(1)} seconds</span>
          <input type="range" min={600} max={4000} step={100} value={s.sweep.ms} onChange={(e) => sweep({ ms: Number(e.target.value) })} aria-label="How long the sweep takes" />
        </label>
        <label className="cve__check">
          <input type="checkbox" checked={s.sweep.logo} onChange={(e) => sweep({ logo: e.target.checked })} /> With {s.sweep.media_id ? "the chosen picture" : "the church's logo"}
        </label>
        {s.sweep.logo && !s.sweep.media_id && !logo && <p className="wp-note">No logo is set yet: right-click a picture in Media and choose “Use as logo background”, or pick another picture here.</p>}
        {s.sweep.logo && (
          <div className="cam-set__add">
            <LibraryPick label="Another picture" kind="image" onPick={(m) => sweep({ media_id: m.id })} />
            {s.sweep.media_id != null && (
              <button className="wp-btn wp-btn--quiet" onClick={() => sweep({ media_id: null })}>
                Back to the logo
              </button>
            )}
          </div>
        )}
        <button className="wp-btn wp-btn--quiet" onClick={() => set({ sweep: NO_CAMERAS.sweep })}>
          As it was at first
        </button>
      </div>
    </div>
  );
}
