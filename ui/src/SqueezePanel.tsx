import { useDismiss } from "./useDismiss";
import { Icon } from "./Icon";
import { askYes } from "./ask";
import { api, type LiveState, type Squeeze } from "./api";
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
    <span className="sq-pic" style={{ background: s.canvas.background }} aria-hidden="true">
      <CanvasViews views={s.canvas.views} piecesOn logo={logo} still cams={cams} words={() => <ScreenSample label={words} />} />
    </span>
  );
}

export function SqueezePanel({ state, onEdit, onClose }: { state: LiveState | null; onEdit: (id: number | null) => void; onClose: () => void }) {
  const all = useSqueezes();
  const box = useDismiss<HTMLElement>(onClose);
  const on = state?.squeeze ?? null;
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
            <div key={s.id} className={`sqp__one ${live ? "is-on" : ""}`}>
              <button className="sqp__go" aria-pressed={live} aria-label={s.name} onClick={() => void api.setSqueeze(live ? null : s.id)} title={live ? "Go back to the full picture" : `Squeeze the screen back for “${s.name}”`}>
                <SqueezePic s={s} />
              </button>
              <span className="sqp__name">
                <strong>{s.name}</strong>
                <small>{live ? (left != null ? `On, goes back in ${left} s` : "On the screens") : s.seconds ? `Goes back after ${s.seconds} s` : ""}</small>
              </span>
              <button className="wp-icon-btn" aria-label={`Edit ${s.name}`} title="Edit" onClick={() => onEdit(s.id)}>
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
            </div>
          );
        })}
        {!all.length && <p className="wp-note">None yet. Make one for the offering: choose a layout, type the number, and it is ready.</p>}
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
