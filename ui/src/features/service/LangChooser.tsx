import type { LangMode } from "../../api";
import { langName } from "../../languages";

/** The languages a song in three or more shows when its item has not chosen: the choice made
 *  last (when the song has all of those), else its first two. */
export function defaultLangs(have: string[], mode: LangMode | undefined, last?: string[] | null): string[] {
  if (have.length < 2) return have.slice(0, 1);
  if (have.length >= 3 && last?.length && last.every((l) => have.includes(l))) return last;
  if (mode === "primary") return [have[0]];
  if (mode === "second") return [have[1]];
  return have.slice(0, 2);
}

/** Songs in three or more languages: a chip per language. Clicking one adds it (after those
 *  already chosen) or takes it away; its number is its place on screen (1: the main words,
 *  2 and after: the second-language place). One language at least always stays. */
export function LangChooser({ have, chosen, mode, last, onChange, label }: { have: string[]; chosen: string[] | null | undefined; mode?: LangMode; last?: string[] | null; onChange: (langs: string[]) => void; label: string }) {
  if (have.length < 3) return null;
  const own = chosen?.filter((l) => have.includes(l)) ?? [];
  const on = own.length ? own : defaultLangs(have, mode, last);
  const toggle = (l: string) => {
    if (on.includes(l)) {
      if (on.length > 1) onChange(on.filter((x) => x !== l));
    } else onChange([...on, l]);
  };
  return (
    <div className="lang-switch" role="group" aria-label={label}>
      {have.map((l) => {
        const at = on.indexOf(l);
        return (
          <button
            key={l}
            className={at >= 0 ? "is-on" : ""}
            aria-pressed={at >= 0}
            title={at < 0 ? `Show ${langName(l)} too` : at === 0 ? `${langName(l)}: the main words` : `${langName(l)}: in the second-language place`}
            onClick={() => toggle(l)}
          >
            {at >= 0 && <span className="lang-switch__n">{at + 1}</span>}
            {langName(l)}
          </button>
        );
      })}
    </div>
  );
}

/** Songs in two languages: both in the song's own order, or one of them for a while (the Live
 *  switch; amber when not both). */
export function LangModeSwitch({ have, mode, onMode, label = "Languages on the screens" }: { have: string[]; mode: LangMode | undefined; onMode: (m: LangMode) => void; label?: string }) {
  if (have.length !== 2) return null;
  const m = mode ?? "both";
  const opts: [LangMode, string, string][] = [
    ["both", "Both", `${langName(have[0])} with ${langName(have[1])} under it`],
    ["primary", langName(have[0]), `Only ${langName(have[0])}`],
    ["second", langName(have[1]), `Only ${langName(have[1])}`],
  ];
  return (
    <div className={`lang-switch ${m !== "both" ? "is-limited" : ""}`} role="radiogroup" aria-label={label}>
      {opts.map(([v, text, tip]) => (
        <button key={v} role="radio" aria-checked={m === v} className={m === v ? "is-on" : ""} title={tip} onClick={() => onMode(v)}>
          {text}
        </button>
      ))}
    </div>
  );
}

/** A two-language song's item choice as a switch position: [a] → "primary", [b] → "second",
 *  both → "both"; none → whatever the screens' switch says. */
export function itemMode(have: string[], chosen: string[] | null | undefined, screens: LangMode | undefined): LangMode {
  const own = chosen?.filter((l) => have.includes(l)) ?? [];
  if (have.length !== 2 || !own.length) return screens ?? "both";
  if (own.length > 1) return "both";
  return own[0] === have[0] ? "primary" : "second";
}

/** The switch position as the item's languages, in the song's own order. */
export function modeLangs(have: string[], m: LangMode): string[] {
  return m === "primary" ? [have[0]] : m === "second" ? [have[1]] : have.slice(0, 2);
}
