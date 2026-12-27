import type { Title } from "../api";
import { FontPicker } from "../theme/FontPicker";
import { brandColor, isBrand, useBrand } from "../theme/brand";
import { COLOURS, STYLES, coloursOf, dress, pace, placeAll, resizeAll, restyle, swapColour } from "./look";
import { Section } from "./PartPanel";

// What changes a whole title at once, for someone who does not want to go part by part.

const PLACES = [-1, 0, 1].flatMap((d) => [-1, 0, 1].map((a) => [a, d] as [-1 | 0 | 1, -1 | 0 | 1]));
const NAMES: Record<string, string> = { "-1,-1": "Top left", "0,-1": "Top", "1,-1": "Top right", "-1,0": "Left", "0,0": "Middle", "1,0": "Right", "-1,1": "Foot left", "0,1": "Foot", "1,1": "Foot right" };

export function WholePanel({ t, row, change, play }: { t: Title; row: string[]; change: (t: Title) => void; play: () => void }) {
  const brand = useBrand();
  const real = (c: string) => brandColor(c, brand);
  const colours = coloursOf(t);
  const words = t.layers.filter((l) => l.kind === "text");
  const fonts = [...new Set(words.map((l) => l.font || "Noto Sans"))];
  return (
    <>
      <Section name="Colours">
        <div className="tsets" role="group" aria-label="Colour sets">
          {COLOURS.map((c) => (
            <button key={c.key} title={c.name} onClick={() => change(dress(t, c, real))}>
              <span>
                <i style={{ background: real(c.main) }} />
                <i style={{ background: real(c.accent) }} />
              </span>
              {c.name}
            </button>
          ))}
        </div>
        <strong className="tte__sub">In this title</strong>
        <div className="tcolours">
          {colours.map((c, i) => (
            <label key={i} title={isBrand(c) ? "From your brand" : c}>
              <input type="color" value={/^#[0-9a-f]{6}/i.test(real(c)) ? real(c).slice(0, 7) : "#000000"} aria-label={`Colour ${i + 1}, everywhere`} onChange={(e) => change(swapColour(t, c, e.target.value))} />
            </label>
          ))}
        </div>
        <p className="wp-note">A colour changed here changes everywhere it is used.</p>
      </Section>
      {!!words.length && (
        <Section name="Font of all the words">
          <FontPicker value={fonts.length === 1 ? fonts[0] : ""} onChange={(font) => change({ ...t, layers: t.layers.map((l) => (l.kind === "text" ? { ...l, font } : l)) })} />
        </Section>
      )}
      <Section name="Movement of the whole">
        <div className="tchips">
          {STYLES.map((s) => (
            <button key={s.key} onClick={() => (change(restyle(t, s.key)), play())}>
              {s.name}
            </button>
          ))}
        </div>
        <div className="prop-buttons">
          <button className="btn" onClick={() => (change(pace(t, 0.8)), play())}>
            Quicker
          </button>
          <button className="btn" onClick={() => (change(pace(t, 1.25)), play())}>
            Slower
          </button>
        </div>
      </Section>
      <Section name="Size and place of the whole">
        <div className="prop-buttons">
          <button className="btn" onClick={() => change(resizeAll(t, 0.95, row))}>
            Smaller
          </button>
          <button className="btn" onClick={() => change(resizeAll(t, 1.05, row))}>
            Larger
          </button>
        </div>
        <div className="tplace" role="group" aria-label="Place on the screen">
          {PLACES.map(([a, d]) => (
            <button key={`${a}${d}`} aria-label={NAMES[`${a},${d}`]} title={NAMES[`${a},${d}`]} onClick={() => change(placeAll(t, a, d, row))} />
          ))}
        </div>
      </Section>
    </>
  );
}
