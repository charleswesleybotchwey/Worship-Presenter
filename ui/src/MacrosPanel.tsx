import { Icon } from "./Icon";
import { lineName } from "./titles/motion";
import { useTitles } from "./titles/TitleView";
import { useCameraSetup } from "./cameras/setup";
import { useSqueezes } from "./live/CanvasPieces";
import { GROUPS_KEY, parseGroups, type ClearGroup } from "./live/clear";
import { askYes } from "./ask";
import { LOOKS_KEY, parseLooks, type LookPreset } from "./live/looks";
import { useEffect, useState } from "react";
import { api, onMacrosChanged, type Macro, type MacroAction, type OutputConfig, type Prop } from "./api";

// Macros (as ProPresenter): one button that runs several actions in order.

export const ACTIONS: [string, string][] = [
  ["blank", "Blank"],
  ["logo", "Logo"],
  ["clear", "Clear the words"],
  ["resume", "Resume (show the slide)"],
  ["media_off", "Media off"],
  ["media_on", "Media on"],
  ["prop_on", "Show a prop"],
  ["prop_off", "Hide a prop"],
  ["props_clear", "Clear props"],
  ["title_on", "Show a title"],
  ["title_off", "Send the title out"],
  ["camera_on", "Camera or camera layout on"],
  ["camera_off", "Take the camera off"],
  ["sweep", "Logo sweep (the next steps change behind it)"],
  ["squeeze_on", "Squeeze back on"],
  ["squeeze_off", "Squeeze back off"],
  ["next_item", "Next item"],
  ["previous_item", "Previous item"],
  ["countdown", "Start a countdown (minutes)"],
  ["timer_stop", "Stop the timer"],
  ["music_play", "Play the background music"],
  ["music_stop", "Stop the music"],
  ["look", "Change what one screen shows"],
  ["look_preset", "Switch to a screen setup (every screen)"],
  ["clear_group", "Run a clear group"],
  ["clear_all", "Clear all"],
  ["wait", "Wait (seconds)"],
];
const NAME = Object.fromEntries(ACTIONS);
const LOOKS: [string, string][] = [
  ["full", "Full slides"],
  ["lower", "Lower third"],
  ["stage", "Stage display"],
  ["words", "Words only"],
  ["media", "Media only"],
];

export function MacrosPanel({ onRun, onClose }: { onRun: (m: Macro) => void; onClose: () => void }) {
  const [all, setAll] = useState<Macro[]>([]);
  const [edit, setEdit] = useState<Macro | null>(null);
  const [props, setProps] = useState<Prop[]>([]);
  const squeezes = useSqueezes();
  const cameras = useCameraSetup();
  const titles = useTitles() ?? [];
  const [screens, setScreens] = useState<OutputConfig[]>([]);
  const [presets, setPresets] = useState<LookPreset[]>([]);
  const [clearGroups, setClearGroups] = useState<ClearGroup[]>([]);
  useEffect(() => {
    api.getSettings().then((s) => (setPresets(parseLooks(s[LOOKS_KEY])), setClearGroups(parseGroups(s[GROUPS_KEY])))).catch(() => {});
  }, []);
  const [problem, setProblem] = useState<string | null>(null);
  const load = () => api.macrosList().then(setAll).catch(() => {});
  useEffect(() => {
    void load();
    let off = () => {};
    let offGone = false;
    onMacrosChanged(() => void load()).then((u) => (offGone ? u() : (off = u)));
    api.propsList().then(setProps).catch(() => {});
    api.outputConfigs().then(setScreens).catch(() => {});
    return () => ((offGone = true), off());
  }, []);
  const setStep = (i: number, a: MacroAction) => edit && setEdit({ ...edit, actions: edit.actions.map((x, k) => (k === i ? a : x)) });
  const move = (i: number, d: number) => {
    if (!edit) return;
    const l = [...edit.actions];
    const j = i + d;
    if (j < 0 || j >= l.length) return;
    [l[i], l[j]] = [l[j], l[i]];
    setEdit({ ...edit, actions: l });
  };
  const value = (a: MacroAction, i: number) => {
    if (a.kind === "prop_on" || a.kind === "prop_off")
      return (
        <select className="wp-input" value={Number(a.value) || ""} onChange={(e) => setStep(i, { ...a, value: Number(e.target.value) })} aria-label="Which prop">
          <option value="">Choose…</option>
          {props.map((p) => (
            <option key={p.id} value={p.id ?? ""}>
              {p.name}
            </option>
          ))}
        </select>
      );
    if (a.kind === "title_on") {
      const v = (a.value as { id?: number; line?: string }) ?? {};
      const t = titles.find((x) => x.id === v.id);
      return (
        <span className="mac__pair">
          <select className="wp-input" value={v.id ?? ""} onChange={(e) => {
            const x = titles.find((y) => y.id === Number(e.target.value));
            setStep(i, { ...a, value: x ? { id: x.id, line: lineName(x, x.rows[0] ?? []) } : null });
          }} aria-label="Which title">
            <option value="">Title…</option>
            {titles.map((x) => (
              <option key={x.id} value={x.id ?? ""}>
                {x.name}
              </option>
            ))}
          </select>
          {!!t?.fields.length && (
            <select className="wp-input" value={v.line ?? ""} onChange={(e) => setStep(i, { ...a, value: { ...v, line: e.target.value } })} aria-label="Which name">
              {!t.rows.some((r) => lineName(t, r) === v.line) && <option value={v.line ?? ""}>{v.line ? `${v.line} (not in the list)` : "Name…"}</option>}
              {t.rows.map((r, k) => (
                <option key={k} value={lineName(t, r)}>
                  {lineName(t, r)}
                </option>
              ))}
            </select>
          )}
        </span>
      );
    }
    if (a.kind === "camera_on") {
      const v = (a.value as { source?: string; how?: string }) ?? {};
      return (
        <span className="mac__pair">
          <select className="wp-input" value={v.source ?? ""} onChange={(e) => setStep(i, { ...a, value: { ...v, source: e.target.value } })} aria-label="Which camera">
            <option value="">Choose…</option>
            {cameras?.cameras.map((c) => (
              <option key={c.id} value={`camera:${c.id}`}>
                {c.name}
              </option>
            ))}
            {!!cameras?.layouts.length && (
              <optgroup label="Layouts">
                {cameras.layouts.map((l) => (
                  <option key={l.id} value={`layout:${l.id}`}>
                    {l.name}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
          <select className="wp-input" value={v.how ?? ""} onChange={(e) => setStep(i, { ...a, value: { source: v.source, ...(e.target.value ? { how: e.target.value } : {}) } })} aria-label="How it changes">
            <option value="">Usual change</option>
            <option value="cut">Cut</option>
            <option value="fade">Fade</option>
            <option value="sweep">Logo sweep</option>
          </select>
        </span>
      );
    }
    if (a.kind === "squeeze_on")
      return (
        <select className="wp-input" value={Number(a.value) || ""} onChange={(e) => setStep(i, { ...a, value: Number(e.target.value) })} aria-label="Which squeeze back">
          <option value="">Choose…</option>
          {squeezes.map((s) => (
            <option key={s.id} value={s.id ?? ""}>
              {s.name}
            </option>
          ))}
        </select>
      );
    if (a.kind === "countdown" || a.kind === "wait")
      return <input className="wp-input mac__num" type="number" min={1} max={a.kind === "wait" ? 60 : 180} value={Number(a.value) || (a.kind === "wait" ? 2 : 5)} onChange={(e) => setStep(i, { ...a, value: Number(e.target.value) })} aria-label={a.kind === "wait" ? "Seconds" : "Minutes"} />;
    if (a.kind === "clear_group") {
      return (
        <select className="wp-input" value={typeof a.value === "string" ? a.value : ""} onChange={(e) => setStep(i, { ...a, value: e.target.value })} aria-label="Which clear group">
          <option value="">Clear group…</option>
          {clearGroups.map((g) => (
            <option key={g.name} value={g.name}>
              {g.name}
            </option>
          ))}
        </select>
      );
    }
    if (a.kind === "look_preset") {
      return (
        <select className="wp-input" value={typeof a.value === "string" ? a.value : ""} onChange={(e) => setStep(i, { ...a, value: e.target.value })} aria-label="Which screen setup">
          <option value="">Screen setup…</option>
          {presets.map((p) => (
            <option key={p.name} value={p.name}>
              {p.name}
            </option>
          ))}
        </select>
      );
    }
    if (a.kind === "look") {
      const v = (a.value as { role?: string; look?: string }) ?? {};
      return (
        <span className="mac__pair">
          <select className="wp-input" value={v.role ?? ""} onChange={(e) => setStep(i, { ...a, value: { ...v, role: e.target.value } })} aria-label="Which screen">
            <option value="">Screen…</option>
            {screens.map((o) => (
              <option key={o.role} value={o.role}>
                {o.name}
              </option>
            ))}
          </select>
          <select className="wp-input" value={v.look ?? "full"} onChange={(e) => setStep(i, { ...a, value: { ...v, look: e.target.value } })} aria-label="Look">
            {LOOKS.map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
        </span>
      );
    }
    return null;
  };
  return (
    <aside className="opn mac" role="dialog" aria-label="Macros">
      <header className="opn__head">
        <h2>Macros</h2>
        <button className="wp-btn wp-btn--quiet" onClick={onClose}>
          Close
        </button>
      </header>
      <p className="wp-note">One button for several actions: the walk-in, the sermon, the end of the service. Stream Deck: Companion address /api/v1/macro/N.</p>
      <div className="mac__grid">
        {all.length === 0 && <p className="wp-note">No macros yet.</p>}
        {all.map((m) => (
          <div key={m.id} className="mac__tile">
            <button className="mac__run" style={{ "--grp": m.color } as React.CSSProperties} onClick={() => onRun(m)} title={m.actions.map((a) => NAME[a.kind] ?? a.kind).join(" → ")}>
              {m.name}
            </button>
            <button className="btn-quiet" onClick={() => setEdit(structuredClone(m))}>
              Edit · #{m.id}
            </button>
          </div>
        ))}
      </div>
      <button className="wp-btn wp-btn--primary" onClick={() => setEdit({ id: null, name: "", color: "#3b82f6", actions: [{ kind: "logo" }] })}>
        New macro
      </button>
      {edit && (
        <div className="prp__edit">
          <h3>{edit.id == null ? "New macro" : `Edit “${edit.name}”`}</h3>
          <label className="ps__row">
            <span>Name</span>
            <input className="wp-input" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} aria-label="Macro name" autoFocus />
            <input type="color" value={edit.color} onChange={(e) => setEdit({ ...edit, color: e.target.value })} aria-label="Macro colour" />
          </label>
          <ol className="mac__steps">
            {edit.actions.map((a, i) => (
              <li key={i} className="mac__step">
                <select className="wp-input" value={a.kind} onChange={(e) => setStep(i, { kind: e.target.value })} aria-label={`Step ${i + 1}`}>
                  {ACTIONS.map(([k, l]) => (
                    <option key={k} value={k}>
                      {l}
                    </option>
                  ))}
                </select>
                {value(a, i)}
                <span className="mac__moves">
                  <button className="btn-quiet" aria-label="Move up" onClick={() => move(i, -1)}>
                    <Icon name="up" />
                  </button>
                  <button className="btn-quiet" aria-label="Move down" onClick={() => move(i, 1)}>
                    <Icon name="down" />
                  </button>
                  <button className="btn-quiet" aria-label="Remove step" onClick={() => setEdit({ ...edit, actions: edit.actions.filter((_, k) => k !== i) })}>
                    <Icon name="close" />
                  </button>
                </span>
              </li>
            ))}
          </ol>
          <button className="btn-quiet" onClick={() => setEdit({ ...edit, actions: [...edit.actions, { kind: "wait", value: 2 }] })}>
            + Add a step
          </button>
          {problem && <p className="form-error">{problem}</p>}
          <div className="ps__foot">
            {edit.id != null && (
              <button className="btn-quiet btn-danger" onClick={async () => await askYes(`Delete the macro “${edit.name}”?`) && void api.macroDelete(edit.id!).then(() => (setEdit(null), load()))}>
                Delete
              </button>
            )}
            <button className="wp-btn" onClick={() => setEdit(null)}>
              Cancel
            </button>
            <button
              className="wp-btn wp-btn--primary"
              onClick={() =>
                void api.macroSave(edit).then(
                  () => (setEdit(null), setProblem(null), load()),
                  (e) => setProblem(String(e instanceof Error ? e.message : e)),
                )
              }
            >
              Save
            </button>
          </div>
        </div>
      )}
    </aside>
  );
}
