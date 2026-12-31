import { useThemes } from "../../theme/store";
import { useUnsaved } from "../../unsaved";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { askYes } from "../../ask";
import { AddScreen, LOOK_NAMES, LOOK_NOTES, NDI_START } from "./AddScreen";
import { api, type Display, type OutputConfig, type NdiStatus } from "../../api";
import { VirtualCamera, cameraLine, useVirtualCamera } from "./VirtualCamera";
import type { ThemeRow } from "../../theme/types";
import { ROLE_NAMES, defaultLook, lookLayers, outputLabel, type Layers, type OutputView } from "../../live/outputs";

const LAYER_NAMES: [keyof Layers, string, string][] = [
  ["media", "Media", "Videos, pictures and the slides' background pictures"],
  ["words", "Words", "Song, scripture and announcement words"],
  ["props", "Props", "Logos, bugs and other props"],
  ["messages", "Messages", "Alerts and subtitles"],
];

/** A screen's looks (as ProPresenter's). */
// EasyWorship's Options dialog for the outputs: Main, Alternate (lower third) and
// Foldback (stage), each with General, Themes and Logo & Blank settings.

type Tab = "general" | "themes" | "modes" | "geometry";

function Num({ label, value, onChange }: { label: string; value: number; onChange: (n: number) => void }) {
  return (
    <label className="oo-num">
      <span>{label}</span>
      <input type="number" value={value} onChange={(e) => onChange(Number(e.target.value) || 0)} />
    </label>
  );
}

/** The name receivers see, whether it is being sent, and what a change means for them. */
function NdiNote({ name, saved, sent, noRuntime, lower }: { name: string; saved?: OutputConfig; sent?: NdiStatus["sources"][number]; noRuntime: boolean; lower: boolean }) {
  const renamed = !!saved?.ndi && saved.name.trim() !== name.trim();
  return (
    <>
      {sent && !renamed && (
        <p className="oo-note" role="status">
          Sending now as “{sent.name}”. {sent.connections ? `Received by ${sent.connections} program${sent.connections === 1 ? "" : "s"}.` : "Nothing is receiving it yet."}
        </p>
      )}
      {renamed && <p className="oo-warn">Saving renames the stream to “{name.trim()}”. Choose that name again in OBS or vMix.</p>}
      {noRuntime && <p className="oo-warn">The NDI Runtime is not installed on this computer. Get it below, under NDI.</p>}
      <p className="oo-note">
        Receivers see it as “{name.trim() || "the screen's name"}”, the name of this screen, exactly as the screen looks{lower ? ", see-through around the words" : ""}. It starts with Worship Presenter. In OBS add an NDI source (DistroAV plugin); vMix lists it under NDI.
      </p>
    </>
  );
}

export function OutputOptions({ views, mainLive, onEditCanvas }: { views: (role: string) => OutputView; mainLive: boolean; onEditCanvas?: (role: string) => void }) {
  const [all, setAll] = useState<OutputConfig[]>([]);
  const [role, setRole] = useState("main");
  const [draft, setDraft] = useState<OutputConfig | null>(null);
  const [tab, setTab] = useState<Tab>("general");
  const [displays, setDisplays] = useState<Display[]>([]);
  const [themes, setThemes] = useState<ThemeRow[]>([]);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);

  // what is really being sent over NDI now, and who receives it
  const [ndi, setNdi] = useState<NdiStatus | null>(null);
  const anyNdi = all.some((o) => o.ndi) || !!draft?.ndi;
  useEffect(() => {
    if (!anyNdi) return;
    const look = () => api.ndiStatus().then(setNdi).catch(() => {});
    look();
    const t = setInterval(look, 2000);
    return () => clearInterval(t);
  }, [anyNdi]);
  const stream = (r: string) => ndi?.sources.find((x) => x.source === `out-${r}`);

  const [adding, setAdding] = useState(false);
  // the virtual camera is in the list too, under the screens it can show
  const [onCamera, setOnCamera] = useState(() => {
    const asked = sessionStorage.getItem("wp-show-camera");
    sessionStorage.removeItem("wp-show-camera");
    return !!asked;
  });
  const [camera, lookCamera] = useVirtualCamera();
  const load = () => api.outputConfigs().then((c) => (setAll(c), setDraft(structuredClone(c.find((x) => x.role === role) ?? c[0]))));
  useEffect(() => {
    void load();
    api.displays().then(setDisplays).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const { rev } = useThemes();
  useEffect(() => void api.listThemes().then(setThemes).catch(() => {}), [rev]);
  // before the next paint: no moment where the fields still belong to the screen before
  useLayoutEffect(() => {
    const c = all.find((x) => x.role === role);
    if (c) setDraft(structuredClone(c));
  }, [role, all]);
  // what adding a screen said stays when that screen is opened
  const said = useRef<{ text: string; bad?: boolean } | null>(null);
  useEffect(() => {
    setMsg(said.current);
    said.current = null;
  }, [role]);

  useUnsaved(!!draft && all.some((x) => x.role === draft.role && JSON.stringify(x) !== JSON.stringify(draft)));

  if (!draft) return <p className="wp-note">Loading outputs…</p>;
  const set = (p: Partial<OutputConfig>) => setDraft({ ...draft, ...p });
  const saved = all.find((x) => x.role === role);
  const dirty = JSON.stringify(saved) !== JSON.stringify(draft);
  const disp = draft.display_index != null ? displays.find((d) => d.index === draft.display_index) : undefined;
  const W = draft.custom?.w ?? disp?.width ?? 1920;
  const H = draft.custom?.h ?? disp?.height ?? 1080;
  const m = draft.margins;

  const save = async () => {
    try {
      const remark = await api.saveOutputConfig(draft);
      const now = draft.ndi ? await api.ndiStatus().catch(() => null) : null;
      if (now) setNdi(now);
      const sent = now?.sources.find((x) => x.source === `out-${role}`);
      if (remark) setMsg({ text: `Saved. ${remark}`, bad: true });
      else if (draft.ndi) setMsg({ text: sent ? `Saved. Sending as “${sent.name}”.` : "Saved. Press Open to start sending it." });
      else setMsg({ text: views(role).condition === "none" ? "Saved. Used the next time this output opens." : "Saved and applied to the open output." });
      await load();
    } catch (e) {
      setMsg({ text: String(e instanceof Error ? e.message : e), bad: true });
    }
  };

  const power = async (on: boolean) => {
    try {
      await (on ? api.openOutput(role, draft.display_index) : api.closeOutput(role));
      if (saved?.ndi) setNdi(await api.ndiStatus());
    } catch (e) {
      setMsg({ text: String(e instanceof Error ? e.message : e), bad: true });
    }
  };

  return (
    <div className="oo">
      {adding && (
        <AddScreen
          screens={all}
          onClose={() => setAdding(false)}
          onAdded={(r, text, bad) => {
            setAdding(false);
            setOnCamera(false);
            said.current = { text, bad };
            void load().then(() => setRole(r));
          }}
        />
      )}
      <aside className="oo-list">
        {all.map((o) => (
          <button key={o.role} className={`oo-item ${!onCamera && o.role === role ? "is-selected" : ""}`} onClick={async () => (!dirty || await askYes("Leave without saving these changes?")) && (setOnCamera(false), setRole(o.role))}>
            <span>
              {o.name} <em className="oo-look">{LOOK_NAMES[o.look ?? defaultLook(o.role)] ?? o.look}</em>
            </span>
            <small>{o.ndi ? (stream(o.role) ? "Sending over NDI" : "NDI, not being sent") : outputLabel(views(o.role), undefined).replace(ROLE_NAMES[o.role] ?? o.role, o.name)}</small>
          </button>
        ))}
        <button
          className="oo-item oo-item--add"
          onClick={async () => (!dirty || (await askYes("Leave without saving these changes?"))) && setAdding(true)}
        >
          <span>+ Add screen</span>
        </button>
        <button className={`oo-item ${onCamera ? "is-selected" : ""}`} onClick={async () => (!dirty || (await askYes("Leave without saving these changes?"))) && (saved && setDraft(structuredClone(saved)), setOnCamera(true))}>
          <span>
            Virtual camera <em className="oo-look">Webcam</em>
          </span>
          <small>{cameraLine(camera, all)}</small>
        </button>
        {!onCamera && <div className="oo-sketch" aria-label="How the margins sit on this output" style={{ aspectRatio: `${W} / ${H}` }}>
          <div className="oo-sketch__safe" style={{ left: `${(m.left / W) * 100}%`, right: `${(m.right / W) * 100}%`, top: `${(m.top / H) * 100}%`, bottom: `${(m.bottom / H) * 100}%` }}>
            verse 1<br />
            song text line one
          </div>
          {draft.alpha && <span className="oo-sketch__alpha">alpha</span>}
        </div>}
      </aside>
      {onCamera ? <div className="oo-main"><VirtualCamera screens={all} st={camera} look={lookCamera} /></div> : <div className="oo-main">
        <div className="wp-tabs oo-tabs" role="tablist">
          {(
            [
              ["general", "General"],
              ["themes", "Themes"],
              ["modes", "Logo and Blank"],
              ["geometry", "Corners and walls"],
            ] as [Tab, string][]
          ).map(([t, l]) => (
            <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)}>
              {l}
            </button>
          ))}
        </div>

        {tab === "general" && (
          <>
            <fieldset className="oo-set">
              <legend>Screen</legend>
              <label className="oo-row">
                <span>Name</span>
                <input className="wp-input" value={draft.name} onChange={(e) => set({ name: e.target.value })} aria-label="Screen name" />
              </label>
              <label className="oo-row">
                <span>What it shows</span>
                <select className="wp-input" value={draft.look ?? defaultLook(draft.role)} onChange={(e) => set({ look: e.target.value, layers: null })} aria-label="Look">
                  {Object.entries(LOOK_NAMES).map(([k, l]) => (
                    <option key={k} value={k}>
                      {l}
                    </option>
                  ))}
                </select>
              </label>
              <p className="oo-note">{LOOK_NOTES[draft.look ?? defaultLook(draft.role)]}</p>
              {onEditCanvas && (
                <div className="oo-row">
                  <span />
                  <button
                    className="wp-btn"
                    onClick={async () => {
                      if (dirty && !(await askYes("Leave without saving these changes?"))) return;
                      onEditCanvas(draft.role);
                    }}
                    title="Split this screen into views: the words, pictures, cameras, text and a clock"
                  >
                    {draft.look === "canvas" ? "Edit this screen's canvas…" : "Split this screen into views…"}
                  </button>
                </div>
              )}
              {!["stage", "board"].includes(draft.look ?? defaultLook(draft.role)) && (() => {
                const own = draft.layers ?? lookLayers(draft.look ?? defaultLook(draft.role));
                const flip = (k: keyof Layers) => set({ layers: { ...own, [k]: !own[k] } });
                return (
                  <fieldset className="oo-layers">
                    <legend>Layers on this screen</legend>
                    {LAYER_NAMES.map(([k, l, hint]) => (
                      <label key={k} className="wp-check" title={hint}>
                        <input type="checkbox" checked={own[k]} onChange={() => flip(k)} aria-label={`Layer: ${l}`} /> {l}
                      </label>
                    ))}
                    {(draft.look ?? defaultLook(draft.role)) === "lower" && (
                      <label className="wp-check oo-layers__sub" title="The picture or video chosen in Backgrounds goes behind this screen's words too">
                        <input type="checkbox" disabled={!own.media} checked={own.media && !!draft.takes_backgrounds} onChange={(e) => set({ takes_backgrounds: e.target.checked })} /> Backgrounds behind the words too
                      </label>
                    )}
                    {draft.layers && (
                      <button className="btn-quiet" onClick={() => set({ layers: null })}>
                        As the look
                      </button>
                    )}
                    <p className="oo-note">
                      {(draft.look ?? defaultLook(draft.role)) === "lower"
                        ? own.media
                          ? `Videos and pictures go full on this screen (for the stream), the words stay a lower third.${draft.takes_backgrounds ? " A background fills the screen behind them, so the camera in OBS or vMix is covered." : ""}`
                          : "Videos, pictures and background pictures stay off this screen: the stream sees the camera with the words over it."
                        : "What this screen shows. A screen setup (the button in the top bar) can switch these for every screen at once."}
                    </p>
                  </fieldset>
                );
              })()}
              <label className="wp-check">
                <input type="checkbox" checked={!!draft.large_print} onChange={(e) => set({ large_print: e.target.checked })} aria-label="Large print" /> Large print: bigger, bold, white on black (for older members or a far-away screen)
              </label>
              {draft.role !== "main" && (
                <button
                  className="btn-quiet btn-danger"
                  onClick={async () => {
                    if (!await askYes(`Remove the screen “${draft.name}”?`)) return;
                    await api.outputRemove(draft.role);
                    setRole("main");
                    await load();
                  }}
                >
                  Remove this screen
                </button>
              )}
            </fieldset>
            <fieldset className="oo-set">
              <legend>Output monitor</legend>
              <select
                className="wp-input"
                aria-label="Output monitor"
                value={draft.ndi ? "ndi" : draft.display_index ?? ""}
                onChange={(e) => {
                  // no monitor: the screen goes out over NDI, under its own name
                  if (e.target.value === "ndi") return set({ ndi: draft.ndi ?? NDI_START });
                  const i = e.target.value === "" ? null : Number(e.target.value);
                  set({ ndi: null, display_index: i, display_name: i == null ? null : displays.find((d) => d.index === i)?.name ?? null });
                }}
              >
                <option value="">Window on this screen (for testing)</option>
                {displays.map((d) => (
                  <option key={d.index} value={d.index}>
                    Monitor {d.index + 1}: {d.name} ({d.width}×{d.height}){d.primary ? ", this screen" : ""}
                  </option>
                ))}
                <option value="ndi">NDI Stream</option>
              </select>
              {draft.ndi && (
                <>
                  <label className="oo-row">
                    <span>Output format</span>
                    <select
                      className="wp-input"
                      aria-label="NDI output format"
                      value={`${draft.ndi.width}x${draft.ndi.height}@${draft.ndi.fps}`}
                      onChange={(e) => {
                        const [wh, fps] = e.target.value.split("@");
                        const [width, height] = wh.split("x").map(Number);
                        set({ ndi: { ...draft.ndi, width, height, fps: Number(fps) } });
                      }}
                    >
                      {[
                        [1920, 1080],
                        [1280, 720],
                        [1024, 768],
                        [3840, 2160],
                      ].flatMap(([w, h]) =>
                        [25, 30, 50, 60].map((f) => (
                          <option key={`${w}x${h}@${f}`} value={`${w}x${h}@${f}`}>
                            {w === 3840 ? "4K" : h === 1080 ? "HD" : h === 720 ? "HD" : "XGA"} {w} × {h} {f} Hz
                          </option>
                        )),
                      )}
                    </select>
                  </label>
                  <label className="wp-check" title="Music, video sound and anything else playing on this computer">
                    <input type="checkbox" checked={!!draft.ndi.sound} onChange={(e) => set({ ndi: { ...draft.ndi!, sound: e.target.checked } })} /> Send this computer's sound with it
                  </label>
                  <NdiNote name={draft.name} saved={saved} sent={stream(role)} noRuntime={!!ndi && !ndi.runtime} lower={(draft.look ?? defaultLook(draft.role)) === "lower" || (draft.alpha && !["stage", "board"].includes(draft.look ?? defaultLook(draft.role)))} />
                </>
              )}
              {!draft.ndi && draft.display_name && !displays.some((d) => d.name === draft.display_name) && <p className="oo-warn">“{draft.display_name}” is not connected now. This output stays closed until it is.</p>}
              {!draft.ndi && <div className="oo-actions">
                <button
                  className="wp-btn wp-btn--quiet"
                  onClick={async () => {
                    if (mainLive && !await askYes("Something is on the screens. Identify shows a big number on every monitor, the projector too, for 4 seconds. Continue?")) return;
                    try {
                      const n = await api.identifyMonitors();
                      setMsg({ text: `Showing a number on ${n} monitor${n === 1 ? "" : "s"} for 4 seconds. Choose the matching “Monitor” above.` });
                      api.displays().then(setDisplays).catch(() => {});
                    } catch (e) {
                      setMsg({ text: String(e instanceof Error ? e.message : e), bad: true });
                    }
                  }}
                >
                  Identify screens
                </button>
                <button className="wp-btn wp-btn--quiet" onClick={() => api.displays().then(setDisplays).catch(() => {})} title="Look again for monitors, after plugging one in">
                  Refresh list
                </button>
              </div>}
            </fieldset>
            {!draft.ndi && <fieldset className="oo-set">
              <legend>Output position</legend>
              <label className="wp-check">
                <input type="radio" checked={!draft.custom} onChange={() => set({ custom: null })} /> Fill the whole monitor
              </label>
              <label className="wp-check">
                <input type="radio" checked={!!draft.custom} onChange={() => set({ custom: { x: 0, y: 0, w: disp?.width ?? 1920, h: disp?.height ?? 1080 } })} /> Custom position and size (pixels from the monitor's top-left)
              </label>
              {draft.custom && (
                <div className="oo-grid">
                  <Num label="Left" value={draft.custom.x} onChange={(x) => set({ custom: { ...draft.custom!, x } })} />
                  <Num label="Top" value={draft.custom.y} onChange={(y) => set({ custom: { ...draft.custom!, y } })} />
                  <Num label="Width" value={draft.custom.w} onChange={(w) => set({ custom: { ...draft.custom!, w } })} />
                  <Num label="Height" value={draft.custom.h} onChange={(h) => set({ custom: { ...draft.custom!, h } })} />
                </div>
              )}
            </fieldset>}
            {!draft.ndi && <fieldset className="oo-set">
              <legend>Screen margins (pixels)</legend>
              <p className="wp-note wp-note--inline">Keeps words away from edges the projector cuts off, or clear of a pulpit or a TV frame.</p>
              <div className="oo-grid">
                <Num label="Left" value={m.left} onChange={(left) => set({ margins: { ...m, left: Math.max(0, left) } })} />
                <Num label="Right" value={m.right} onChange={(right) => set({ margins: { ...m, right: Math.max(0, right) } })} />
                <Num label="Top" value={m.top} onChange={(top) => set({ margins: { ...m, top: Math.max(0, top) } })} />
                <Num label="Bottom" value={m.bottom} onChange={(bottom) => set({ margins: { ...m, bottom: Math.max(0, bottom) } })} />
              </div>
            </fieldset>}
            {/* over NDI a lower third is always see-through; the stage and the hymn board never */}
            {!(draft.ndi && ["lower", "stage", "board"].includes(draft.look ?? defaultLook(draft.role))) && (
              <fieldset className="oo-set">
                <legend>Alpha channel</legend>
                <select className="wp-input" aria-label="Alpha channel" value={draft.alpha ? "on" : "off"} onChange={(e) => set({ alpha: e.target.value === "on" })}>
                  <option value="off">Disabled: black behind the words</option>
                  <option value="on">Enabled: see-through behind the words, for keying</option>
                </select>
                {draft.ndi && draft.alpha && <p className="oo-note">The backgrounds of songs and readings are left out. Pictures and videos that fill the screen stay solid. Avoid strong greens in the words: they turn partly see-through.</p>}
              </fieldset>
            )}
            {!draft.ndi && <label className="wp-check">
              <input type="checkbox" checked={draft.show_on_startup} onChange={(e) => set({ show_on_startup: e.target.checked })} /> Show this output when Worship Presenter starts (only on its own monitor)
            </label>}
          </>
        )}

        {tab === "themes" && (
          <fieldset className="oo-set">
            <legend>Theme on this output</legend>
            <p className="wp-note wp-note--inline">
              This screen shows one theme: its songs layout for songs and its scripture layout for readings. A song or reading given its own theme in the service shows it on the main screen only.
            </p>
            <label className="oo-row">
              <span>Theme</span>
              <select aria-label="Theme on this output" className="wp-input" value={draft.theme_id ?? ""} onChange={(e) => set({ theme_id: e.target.value ? Number(e.target.value) : null })}>
                <option value="">{(draft.look ?? defaultLook(draft.role)) === "lower" ? "The service's lower third" : "The service's theme"}</option>
                {(["song", "lower_third"] as const).map((k) => (
                  <optgroup key={k} label={k === "song" ? "Full-screen themes" : "Lower thirds"}>
                    {themes
                      .filter((t) => t.kind === k)
                      .map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                  </optgroup>
                ))}
              </select>
            </label>
            <label className="wp-check">
              <input
                type="checkbox"
                checked={draft.takes_backgrounds ?? (draft.look ?? defaultLook(draft.role)) === "full"}
                onChange={(e) => set({ takes_backgrounds: e.target.checked })}
              />{" "}
              Takes backgrounds picked in the Backgrounds panel (the words stay)
            </label>
          </fieldset>
        )}

        {tab === "geometry" && (
          <>
            <fieldset className="oo-set">
              <legend>Alignment</legend>
              <label className="wp-check">
                <input type="checkbox" checked={!!draft.grid} onChange={(e) => set({ grid: e.target.checked })} /> Show the alignment grid on this screen (Apply), to line up corners and edges
              </label>
            </fieldset>
            <fieldset className="oo-set">
              <legend>Corner pin (keystone)</legend>
              <p className="oo-note">When the projector is not square to the screen: move each corner inward (in % of the width and height) until the picture fits the screen exactly.</p>
              <div className="oo-pin">
                {(["Top left", "Top right", "Bottom right", "Bottom left"] as const).map((corner, k) => (
                  <div key={corner} className="oo-pin__corner">
                    <strong>{corner}</strong>
                    {(["across", "down"] as const).map((axis, a) => (
                      <label key={axis}>
                        {axis === "across" ? "Across" : "Up/down"}
                        <input
                          className="wp-input"
                          type="number"
                          step={0.25}
                          min={-45}
                          max={45}
                          value={draft.pin?.[k * 2 + a] ?? 0}
                          onChange={(e) => {
                            const p = [...(draft.pin ?? [0, 0, 0, 0, 0, 0, 0, 0])];
                            p[k * 2 + a] = Number(e.target.value) || 0;
                            set({ pin: p.every((v) => v === 0) ? null : p });
                          }}
                          aria-label={`${corner} ${axis}`}
                        />
                      </label>
                    ))}
                  </div>
                ))}
              </div>
              <button className="btn-quiet" onClick={() => set({ pin: null })}>
                Reset the corners
              </button>
            </fieldset>
            <fieldset className="oo-set">
              <legend>Mask</legend>
              <p className="oo-note">Only part of this screen shows (a screen with a frame in the way, a round or arched screen); the rest stays black.</p>
              {(() => {
                const m = draft.mask ?? { shape: "rect" as const, top: 0, right: 0, bottom: 0, left: 0, radius: 0 };
                const put = (p: Partial<typeof m>) => {
                  const n = { ...m, ...p };
                  set({ mask: n.shape === "rect" && !n.top && !n.right && !n.bottom && !n.left && !n.radius ? null : n });
                };
                return (
                  <div className="oo-mask">
                    <label className="oo-row">
                      <span>Shape</span>
                      <select className="wp-input" value={m.shape} onChange={(e) => put({ shape: e.target.value as "rect" | "ellipse" })} aria-label="Mask shape">
                        <option value="rect">Rectangle</option>
                        <option value="ellipse">Oval</option>
                      </select>
                    </label>
                    {(["top", "right", "bottom", "left"] as const).map((k) => (
                      <label key={k} className="oo-row">
                        <span>{k[0].toUpperCase() + k.slice(1)} edge</span>
                        <input type="range" min={0} max={45} step={0.5} value={m[k]} onChange={(e) => put({ [k]: Number(e.target.value) })} aria-label={`Mask ${k} edge`} />
                        <span className="wp-num">{m[k]}%</span>
                      </label>
                    ))}
                    {m.shape === "rect" && (
                      <label className="oo-row">
                        <span>Round corners</span>
                        <input type="range" min={0} max={50} value={m.radius} onChange={(e) => put({ radius: Number(e.target.value) })} aria-label="Mask round corners" />
                        <span className="wp-num">{m.radius}</span>
                      </label>
                    )}
                    <button className="btn-quiet" onClick={() => set({ mask: null })}>
                      No mask
                    </button>
                  </div>
                );
              })()}
            </fieldset>
            <fieldset className="oo-set">
              <legend>Projector wall (edge blending)</legend>
              <p className="oo-note">Several projectors making one wide picture: each screen shows its part, and the overlap gets soft edges so the seam disappears.</p>
              <div className="oo-row oo-quick">
                <span>Quick set-up</span>
                {[
                  ["2 side by side: left", { x: 0, y: 0, w: 55, h: 100 }, { left: 0, right: 18.2, top: 0, bottom: 0, gamma: 2.2 }],
                  ["2 side by side: right", { x: 45, y: 0, w: 55, h: 100 }, { left: 18.2, right: 0, top: 0, bottom: 0, gamma: 2.2 }],
                  // three screens of 37.33 % overlapping by 6 % of the picture = 16.1 % of each
                  ["3 side by side: left", { x: 0, y: 0, w: 37.33, h: 100 }, { left: 0, right: 16.1, top: 0, bottom: 0, gamma: 2.2 }],
                  ["3: middle", { x: 31.33, y: 0, w: 37.33, h: 100 }, { left: 16.1, right: 16.1, top: 0, bottom: 0, gamma: 2.2 }],
                  ["3: right", { x: 62.67, y: 0, w: 37.33, h: 100 }, { left: 16.1, right: 0, top: 0, bottom: 0, gamma: 2.2 }],
                  ["Whole picture", null, null],
                ].map(([label, region, blend]) => (
                  <button key={label as string} className="btn-quiet" onClick={() => set({ region: region as OutputConfig["region"], blend: blend as OutputConfig["blend"] })}>
                    {label as string}
                  </button>
                ))}
              </div>
              <div className="oo-grid4">
                {(["x", "y", "w", "h"] as const).map((k) => (
                  <label key={k}>
                    {{ x: "From the left", y: "From the top", w: "Width", h: "Height" }[k]} (%)
                    <input
                      className="wp-input"
                      type="number"
                      step={0.5}
                      min={0}
                      max={100}
                      value={draft.region?.[k] ?? (k === "w" || k === "h" ? 100 : 0)}
                      onChange={(e) => set({ region: { ...(draft.region ?? { x: 0, y: 0, w: 100, h: 100 }), [k]: Number(e.target.value) || 0 } })}
                      aria-label={`Region ${k}`}
                    />
                  </label>
                ))}
              </div>
              <div className="oo-grid4">
                {(["left", "right", "top", "bottom"] as const).map((k) => (
                  <label key={k}>
                    Soft edge {k} (%)
                    <input
                      className="wp-input"
                      type="number"
                      step={0.5}
                      min={0}
                      max={50}
                      value={draft.blend?.[k] ?? 0}
                      onChange={(e) => set({ blend: { ...(draft.blend ?? { left: 0, right: 0, top: 0, bottom: 0, gamma: 2.2 }), [k]: Number(e.target.value) || 0 } })}
                      aria-label={`Blend ${k}`}
                    />
                  </label>
                ))}
                <label>
                  Gamma (usually 2.2)
                  <input
                    className="wp-input"
                    type="number"
                    step={0.1}
                    min={1}
                    max={3}
                    value={draft.blend?.gamma ?? 2.2}
                    onChange={(e) => set({ blend: { ...(draft.blend ?? { left: 0, right: 0, top: 0, bottom: 0, gamma: 2.2 }), gamma: Number(e.target.value) || 2.2 } })}
                    aria-label="Blend gamma"
                  />
                </label>
              </div>
              <p className="oo-note">The soft edge is in % of this screen: two projectors each showing 55 % overlap by 10 % of the picture, which is 18.2 % of each screen.</p>
            </fieldset>
          </>
        )}
        {tab === "modes" && (
          <fieldset className="oo-set">
            <legend>When the operator presses</legend>
            <label className="oo-row">
              <span>Logo</span>
              <select className="wp-input" value={draft.on_logo} onChange={(e) => set({ on_logo: e.target.value as OutputConfig["on_logo"] })}>
                <option value="logo">Show the logo</option>
                <option value="blank">Go black</option>
                <option value="transparent">Go see-through</option>
                <option value="ignore">Keep showing the slide</option>
              </select>
            </label>
            <label className="oo-row">
              <span>Blank</span>
              <select className="wp-input" value={draft.on_blank} onChange={(e) => set({ on_blank: e.target.value as OutputConfig["on_blank"] })}>
                <option value="blank">Go black</option>
                <option value="transparent">Go see-through</option>
                <option value="ignore">Keep showing the slide</option>
              </select>
            </label>
          </fieldset>
        )}

        {msg && <p className={`wp-banner ${msg.bad ? "wp-banner--bad" : ""}`}>{msg.text}</p>}
        <div className="oo-actions">
          <button className="wp-btn" onClick={() => void power(true)}>
            Open
          </button>
          {!draft.ndi && <button
            className="wp-btn wp-btn--quiet"
            disabled={views(role).condition === "none" || views(role).condition === "disconnected"}
            title={views(role).condition === "none" ? "Open this output first; or use Identify screens to number every monitor" : "Test pattern on this output for 4 seconds"}
            onClick={async () => {
              if (role === "main" && mainLive && !await askYes("Main is showing the service. Identify puts a test pattern on the screen the congregation can see for 4 seconds. Continue?")) return;
              void api.identifyOutput(role);
            }}
          >
            Test pattern
          </button>}
          <button className="wp-btn wp-btn--quiet" onClick={() => void power(false)}>
            Close
          </button>
          <span className="wp-spacer" />
          <button className="wp-btn wp-btn--quiet" disabled={!dirty} onClick={() => saved && setDraft(structuredClone(saved))}>
            Cancel
          </button>
          <button className="wp-btn wp-btn--primary" disabled={!dirty} onClick={save}>
            Save
          </button>
        </div>
        {!draft.ndi && <p className="wp-note">{saved?.name ?? draft.name}: a lost display is never moved onto your screen; one that comes back stays black until you choose Resume or Go live.</p>}
      </div>}
    </div>
  );
}
