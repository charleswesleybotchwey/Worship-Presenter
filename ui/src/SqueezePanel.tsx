import { gradient } from "./live/viewStyle";
import { useState } from "react";
import { useDismiss } from "./useDismiss";
import { Icon } from "./Icon";
import { askYes } from "./ask";
import { api, type CanvasView, type LiveState, type Squeeze } from "./api";
import { CanvasViews, useSqueezes } from "./live/CanvasPieces";
import { useLogoMedia } from "./live/feeds";
import { useNow } from "./Cues";

// Squeeze back, in Live: each saved one as a small picture. A click brings it on; the same
// click takes it back.

/** The screen inside a small picture of a squeeze back. */
export const ScreenSample = ({ label = "The screen" }: { label?: string }) => (
  <div className="sq-sample">
    <span>{label}</span>
  </div>
);

export function SqueezePic({ s, words, cams }: { s: Pick<Squeeze, "canvas">; words?: string; cams?: boolean }) {
  const logo = useLogoMedia();
  return (
    <span className="sq-pic" style={{ background: gradient(s.canvas.background, s.canvas.background2, s.canvas.angle) }} aria-hidden="true">
      <CanvasViews views={s.canvas.views} piecesOn logo={logo} still cams={cams} words={() => <ScreenSample label={words} />} />
    </span>
  );
}

const typed = (v: CanvasView) => v.content.kind === "text" || v.content.kind === "qr";

/** Its words, to change without opening the designer: the number, the headline, the code. */
function Words({ s, onDone }: { s: Squeeze; onDone: () => void }) {
  const [views, setViews] = useState(s.canvas.views);
  const [problem, setProblem] = useState<string | null>(null);
  const set = (v: CanvasView, text: string) => setViews(views.map((x) => (x.id === v.id ? ({ ...x, content: { ...x.content, text } } as CanvasView) : x)));
  return (
    <form
      className="sqp__words"
      onSubmit={(e) => {
        e.preventDefault();
        api.squeezeSave({ ...s, canvas: { ...s.canvas, views } }).then(onDone, (x) => setProblem(String(x instanceof Error ? x.message : x)));
      }}
    >
      {views.filter(typed).map((v) => (
        <label key={v.id}>
          <span>{v.name}</span>
          <textarea aria-label={v.name} rows={Math.min(3, (v.content as { text: string }).text.split("\n").length)} value={(v.content as { text: string }).text} placeholder={v.content.kind === "qr" ? "Paste its link or text" : ""} onChange={(e) => set(v, e.target.value)} />
        </label>
      ))}
      {problem && <p className="form-error">{problem}</p>}
      <button className="wp-btn wp-btn--primary">Save the words</button>
    </form>
  );
}

export function SqueezePanel({ state, onEdit, onClose }: { state: LiveState | null; onEdit: (id: number | null) => void; onClose: () => void }) {
  const all = useSqueezes();
  const box = useDismiss<HTMLElement>(onClose);
  const on = state?.squeeze ?? null;
  const [words, setWords] = useState<number | null>(null);
  const now = useNow(!!on?.until_ms, 500);
  const held = state?.item_idx != null && (state.mode === "blank" || state.mode === "logo");
  return (
    <aside ref={box} className="opn prp sqp" role="dialog" aria-label="Squeeze back">
      <header className="opn__head">
        <h2>Squeeze back</h2>
        <button className="wp-btn wp-btn--quiet" onClick={onClose}>
          Close
        </button>
      </header>
      <p className="wp-note">The screen shrinks into a box and a panel comes in around it, as on TV: the offering, a notice, an event. Click one to bring it on; click it again to go back.</p>
      {held && <p className="wp-banner">{state!.mode === "blank" ? "Blank" : "Logo"} is on: the squeeze back shows when the words come back.</p>}
      <div className="sqp__grid">
        {all.map((s) => {
          const live = on?.id === s.id;
          const left = live && on?.until_ms ? Math.max(0, Math.ceil((on.until_ms - now) / 1000)) : null;
          return (
            <div key={s.id} className={`sqp__one ${live ? "is-on" : ""} ${words === s.id ? "is-open" : ""}`}>
              <button className="sqp__go" aria-pressed={live} aria-label={s.name} onClick={() => void api.setSqueeze(live ? null : s.id)} title={live ? "Go back to the full picture" : `Squeeze the screen back for “${s.name}”`}>
                <SqueezePic s={s} />
              </button>
              <span className="sqp__name">
                <strong>{s.name}</strong>
                <small>{live ? (left != null ? `On, goes back in ${left} s` : "On the screens") : s.seconds ? `Goes back after ${s.seconds} s` : ""}</small>
              </span>
              {s.canvas.views.some(typed) && (
                <button className="wp-icon-btn" aria-label={`Words of ${s.name}`} aria-expanded={words === s.id} title="Change its words" onClick={() => setWords(words === s.id ? null : s.id)}>
                  <Icon name="heading" />
                </button>
              )}
              <button className="wp-icon-btn" aria-label={`Copy ${s.name}`} title="Make a copy" onClick={() => void api.squeezeSave({ ...s, id: null, name: `${s.name} copy` })}>
                <Icon name="copy" />
              </button>
              <button className="wp-icon-btn" aria-label={`Edit ${s.name}`} title="Edit everything: colours, parts, movement" onClick={() => onEdit(s.id)}>
                <Icon name="edit" />
              </button>
              <button
                className="wp-icon-btn"
                aria-label={`Delete ${s.name}`}
                title="Delete"
                onClick={async () => {
                  if (await askYes(`Delete the squeeze back “${s.name}”?`)) await api.squeezeDelete(s.id!);
                }}
              >
                <Icon name="trash" />
              </button>
              {words === s.id && <Words s={s} onDone={() => setWords(null)} />}
            </div>
          );
        })}
        {!all.length && <p className="wp-note">None yet. Make one for the offering: choose a design, type the number, and it is ready.</p>}
      </div>
      <div className="prp__foot">
        <button className="wp-btn" disabled={!on} onClick={() => void api.setSqueeze(null)}>
          Go back
        </button>
        <button className="wp-btn wp-btn--primary" onClick={() => onEdit(null)}>
          New squeeze back
        </button>
      </div>
    </aside>
  );
}
