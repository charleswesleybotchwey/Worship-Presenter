import { useRef, useState } from "react";
import { Art, ART, artOf } from "./art";
import { brandColor, resolveBrand, useBrand } from "./brand";
import { ColourSets } from "./Gallery";
import { PALETTES, keyable, paletteOf, recolour, swapThemeColour, themeColours } from "./designs";
import { Color, Num } from "./ThemeEditor";
import type { ArtSpec, Theme } from "./types";

/** The first drawing for a theme that had none, in the theme's own colours where it has them. */
export const firstArt = (t: Theme): ArtSpec => ({ key: "glow", colors: t.palette ?? paletteOf("navy").c, pace: 1 });

const NAMES = ["Deep colour", "Main colour", "Light", "Accent"];
/** A background drawn by the app: which, its four colours, and how it moves. */
export function ArtProps({ art, onChange }: { art: ArtSpec; onChange: (a: ArtSpec) => void }) {
  const [open, setOpen] = useState(false);
  const brand = useBrand();
  const colors = art.colors.map((c) => brandColor(c, brand)) as ArtSpec["colors"];
  return (
    <>
      <button className="te__artnow" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span>
          <Art art={{ ...art, colors }} still />
        </span>
        <strong>{artOf(art.key).name}</strong>
        <em>{open ? "Close" : "Change"}</em>
      </button>
      {open && (
        <div className="te__arts" role="radiogroup" aria-label="Drawing">
          {ART.map((a) => (
            <button key={a.key} role="radio" aria-checked={a.key === art.key} className={a.key === art.key ? "is-on" : ""} title={a.name} aria-label={a.name} onClick={() => onChange({ ...art, key: a.key })}>
              <Art art={{ ...art, key: a.key, colors }} still />
            </button>
          ))}
        </div>
      )}
      {NAMES.map((n, i) => (
        <Color key={n} solid label={n} value={art.colors[i]} onChange={(c) => onChange({ ...art, colors: art.colors.map((x, j) => (j === i ? c.slice(0, 7) : x)) as ArtSpec["colors"] })} />
      ))}
      {artOf(art.key).sheets.some((s) => s.move) ? (
        <Num label="Movement" value={Math.round(art.pace * 100)} step={25} min={0} max={400} suffix="%" slide={[0, 300]} onChange={(v) => onChange({ ...art, pace: v / 100 })} />
      ) : (
        <p className="hint hint--tight">This drawing stands still.</p>
      )}
    </>
  );
}

/** Every colour of the theme in one place; one from the app's designs takes a whole set. */
export function ThemeColours({ theme, onChange }: { theme: Theme; onChange: (t: Theme) => void }) {
  const brand = useBrand();
  const now = theme.palette ? PALETTES.find((p) => p.c.join() === theme.palette!.join())?.key ?? null : null;
  // while one colour is being chosen it passes over others: it must not melt into them
  const pull = useRef<{ i: number; from: string; start: Theme; last: Theme } | null>(null);
  const swap = (i: number, c: string, to: string) => {
    const p = pull.current;
    const now = p && p.i === i && p.last === theme ? p : { i, from: c, start: theme, last: theme };
    now.last = swapThemeColour(now.start, now.from, to);
    pull.current = now;
    onChange(now.last);
  };
  const used = themeColours(theme);
  const shown = themeColours(resolveBrand(theme, brand));
  return (
    <>
      {theme.palette && (
        <ColourSets
          value={now ?? ""}
          off={theme.kind === "lower_third" || theme.background.kind === "transparent" ? (p) => !keyable(p) : undefined}
          onPick={(k) => {
            const next = k && recolour(theme, paletteOf(k));
            if (next) onChange(next);
          }}
        />
      )}
      <div className="te__inks">
        {used.map((c, i) => (
          // by place, not by colour: the box must stay open while its colour changes
          <label key={i} title={`Change this colour wherever the theme uses it (${shown.length === used.length ? brandColor(c, brand) : c})`}>
            <i style={{ background: brandColor(c, brand) }} />
            <input type="color" value={brandColor(c, brand).slice(0, 7)} aria-label={`Colour ${i + 1} of this theme`} onChange={(e) => swap(i, c, e.target.value)} onBlur={() => (pull.current = null)} />
          </label>
        ))}
      </div>
      <p className="hint hint--tight">Each one changes everywhere the theme uses it.</p>
    </>
  );
}
