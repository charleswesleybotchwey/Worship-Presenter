import { useMemo, useState } from "react";
import type { Canvas, CanvasTemplate } from "../api";
import { SqueezePic } from "../SqueezePanel";
import { brandColor, useBrand, type Brand } from "../theme/brand";
import { COLOURS, type Colours } from "../titles/look";
import { DESIGNS, GROUPS, labelled, paintOf, type Paint } from "./designs";

// Every ready squeeze back, by what it is for, in any of the colour sets.

export const paintFrom = (c: Colours, b: Brand): Paint => paintOf({ main: brandColor(c.main, b), accent: brandColor(c.accent, b), light: c.light, dark: c.dark });
const usual = COLOURS.find((c) => c.key === "navy")!;

/** The colour sets as small swatches. */
export function ColourSets({ value, onPick }: { value: string | null; onPick: (c: Colours) => void }) {
  const brand = useBrand();
  return (
    <div className="dgal__colours" role="radiogroup" aria-label="Colour sets">
      {COLOURS.map((c) => (
        <button key={c.key} role="radio" aria-checked={value === c.key} aria-label={c.name} title={c.name} className={`dgal__set ${value === c.key ? "is-on" : ""}`} onClick={() => onPick(c)}>
          <i style={{ background: brandColor(c.main, brand) }} />
          <i style={{ background: brandColor(c.accent, brand) }} />
          {c.key === "brand" && <span>Your brand</span>}
        </button>
      ))}
    </div>
  );
}

export function SqueezeGallery({ plain, onPick, onClose }: { plain: CanvasTemplate[]; onPick: (t: { name: string; canvas: Canvas }) => void; onClose: () => void }) {
  const [group, setGroup] = useState("giving");
  const [set, setSet] = useState<Colours>(usual);
  const brand = useBrand();
  const paint = useMemo(() => paintFrom(set, brand), [set, brand]);
  const shown = useMemo(() => DESIGNS.filter((d) => d.group === group).map((d) => ({ d, pic: { canvas: labelled(d.make(paint, true), paint) } })), [group, paint]);
  return (
    <div className="wp-scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()} onKeyDown={(e) => e.key === "Escape" && !e.defaultPrevented && (e.stopPropagation(), onClose())}>
      <div className="wp-dialog dgal sgal" role="dialog" aria-modal="true" aria-label="Choose a layout">
        <header className="wp-dialog__head">
          <h2>Choose a design</h2>
          <button className="wp-btn wp-btn--quiet" autoFocus onClick={onClose}>
            Close
          </button>
        </header>
        <ColourSets value={set.key} onPick={setSet} />
        <div className="dgal__body">
          <nav className="dgal__groups" aria-label="Kinds of design">
            {GROUPS.map(([k, n]) => (
              <button key={k} className={group === k ? "is-current" : ""} aria-pressed={group === k} onClick={() => setGroup(k)}>
                <span>{n}</span>
                <em>{k === "plain" ? plain.length : DESIGNS.filter((d) => d.group === k).length}</em>
              </button>
            ))}
          </nav>
          <div className="dgal__grid">
            {group === "plain"
              ? plain.map((t) => (
                  <button key={t.name} onClick={() => onPick(t)}>
                    <SqueezePic s={t} />
                    <strong>{t.name}</strong>
                    <small>{t.about}</small>
                  </button>
                ))
              : shown.map(({ d, pic }) => (
                  <button key={d.key} onClick={() => onPick({ name: d.name, canvas: d.make(paint, false) })}>
                    <SqueezePic s={pic} />
                    <strong>{d.name}</strong>
                    <small>{d.about}</small>
                  </button>
                ))}
          </div>
        </div>
      </div>
    </div>
  );
}
