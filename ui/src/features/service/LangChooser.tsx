import type { LangMode } from "../../api";
import { langName } from "../../languages";

/** The languages shown when an item has not chosen its own: as the Live switch says. */
export function defaultLangs(have: string[], mode: LangMode | undefined): string[] {
  if (have.length < 2) return have.slice(0, 1);
  if (mode === "primary") return [have[0]];
  if (mode === "second") return [have[1]];
  return have.slice(0, 2);
}

/** A chip per language the song has. Clicking one adds it (after those already chosen) or
 *  takes it away; its number is its place on screen (1: the main words, 2 and after: the
 *  second-language place). One language at least always stays. */
export function LangChooser({ have, chosen, mode, onChange, label }: { have: string[]; chosen: string[] | null | undefined; mode?: LangMode; onChange: (langs: string[]) => void; label: string }) {
  if (have.length < 2) return null;
  const on = (chosen?.filter((l) => have.includes(l)).length ? chosen.filter((l) => have.includes(l)) : defaultLangs(have, mode)) as string[];
  const limited = on.length < have.length && on.length < 2;
  const toggle = (l: string) => {
    if (on.includes(l)) {
      if (on.length > 1) onChange(on.filter((x) => x !== l));
    } else onChange([...on, l]);
  };
  return (
    <div className={`lang-switch ${limited ? "is-limited" : ""}`} role="group" aria-label={label}>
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
            {at >= 0 && have.length > 2 && <span className="lang-switch__n">{at + 1}</span>}
            {langName(l)}
          </button>
        );
      })}
    </div>
  );
}
