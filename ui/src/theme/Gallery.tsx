import { useMemo, useState } from "react";
import { api } from "../api";
import { Icon } from "../Icon";
import { find } from "../match";
import { brandColor, useBrand } from "./brand";
import { DESIGNS, GROUPS, LOWS, PALETTES, designTheme, keyable, lowTheme, paletteOf, type Design, type Low, type Palette } from "./designs";
import { inLanguages } from "./samples";
import { STYLE_NAMES, styleTheme } from "./styles";
import { ThemeView } from "./ThemeView";
import type { Theme, ThemeKind } from "./types";

// Every ready theme, by what it is for, in any of the colour sets. A theme here is a set:
// songs, readings and announcements that belong together (a lower third: songs and readings).

export { SAMPLE } from "./samples";

interface Entry {
  key: string;
  group: string;
  name: string;
  low: boolean;
  /** drawn by the app: it can move */
  moves: boolean;
  colours: string | null;
  make: (kind: ThemeKind, pal: Palette | undefined) => Theme;
}
const LOW = "low";
const SIMPLE = "simple";
const all: Entry[] = [
  ...DESIGNS.map((d: Design): Entry => ({ key: d.key, group: d.group, name: d.name, low: false, moves: d.art !== "plain" && d.pace !== 0, colours: d.colours, make: (k, p) => designTheme(d, k as "song", p) })),
  ...LOWS.map((d: Low): Entry => ({ key: d.key, group: LOW, name: d.name, low: true, moves: false, colours: d.colours, make: (k, p) => lowTheme(d, k as "lower_third", p) })),
  ...STYLE_NAMES.map((name, i): Entry => ({ key: `simple-${i}`, group: SIMPLE, name, low: false, moves: false, colours: null, make: (k) => styleTheme(i, k) })),
];
const NAV: [string, string][] = [...GROUPS, [LOW, "Lower thirds"], [SIMPLE, "Simple"]];
const groupName = (k: string) => NAV.find(([g]) => g === k)?.[1] ?? "";

/** The colour sets as buttons. `off`: sets that do not suit (a key would cut them out). */
export function ColourSets({ value, first, onPick, off }: { value: string | null; first?: string; onPick: (key: string | null) => void; off?: (p: Palette) => boolean }) {
  const brand = useBrand();
  return (
    <div className="dgal__colours" role="radiogroup" aria-label="Colours">
      {first && (
        <button role="radio" aria-checked={!value} className={!value ? "is-on" : ""} onClick={() => onPick(null)}>
          {first}
        </button>
      )}
      {PALETTES.filter((p) => !off?.(p)).map((p) => (
        <button key={p.key} role="radio" aria-checked={value === p.key} aria-label={p.name} title={p.name} className={`dgal__set ${value === p.key ? "is-on" : ""}`} onClick={() => onPick(p.key)}>
          <i style={{ background: brandColor(p.c[1], brand) }} />
          <i style={{ background: brandColor(p.c[3], brand) }} />
          {p.key === "brand" && <span>Your brand</span>}
        </button>
      ))}
    </div>
  );
}

export function Gallery({ onClose, onAdded, start = "worship" }: { onClose: () => void; onAdded: (name: string) => void; start?: string }) {
  const [group, setGroup] = useState(start);
  const [q, setQ] = useState("");
  const [set, setSet] = useState<string | null>(null);
  const [two, setTwo] = useState(true);
  const [picked, setPicked] = useState<Entry | null>(null);
  const [page, setPage] = useState<string>("song");
  const [parts, setParts] = useState({ songs: true, notices: true });
  const [still, setStill] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const shown = useMemo(() => (q.trim() ? find(all, q, (d) => `${d.name} ${groupName(d.group)}`) : all.filter((d) => d.group === group)), [q, group]);
  const inSet = (d: Entry) => (set && d.colours && (!d.low || keyable(paletteOf(set))) ? paletteOf(set) : undefined);
  const pictures = useMemo(() => shown.map((d) => ({ d, t: d.make(d.low ? "lower_third" : "song", inSet(d)) })), [shown, set]); // eslint-disable-line react-hooks/exhaustive-deps
  const open = (d: Entry) => (setPicked(d), setPage(d.low ? "lower_third" : "song"), setProblem(null));
  const calm = (t: Theme): Theme => (still && t.background.art ? { ...t, background: { ...t.background, art: { ...t.background.art, pace: 0 } } } : t);
  const pages: [string, string, ThemeKind][] = !picked ? [] : picked.low
    ? [["lower_third", "Songs", "lower_third"], ["scripture", "Readings", "scripture"]]
    : [["song", "Songs", "song"], ["chorus", "Chorus", "song"], ["scripture", "Readings", "scripture"], ["announcement", "Announcements", "announcement"]];
  const made = useMemo(() => (picked ? Object.fromEntries(pages.map(([k, , kind]) => [k, calm(picked.make(kind, inSet(picked)))])) : {}), [picked, set, still]); // eslint-disable-line react-hooks/exhaustive-deps

  const add = async (use: boolean) => {
    if (!picked) return;
    setBusy(true);
    setProblem(null);
    try {
      const pal = inSet(picked);
      const have = await api.listThemes();
      const main: ThemeKind = picked.low ? "lower_third" : "song";
      const base = pal && pal.key !== picked.colours ? `${picked.name}, ${pal.name.toLowerCase()}` : picked.name;
      let name = base;
      for (let n = 2; have.some((r) => r.name === name && r.kind !== "scripture"); n++) name = `${base} ${n}`;
      const make = (k: ThemeKind) => ({ ...calm(picked.make(k, pal)), name });
      if (parts.songs || picked.low) {
        // its readings layout first, so that the songs layout can point to it
        const readings = await api.saveTheme(null, make("scripture"));
        const songs = await api.saveTheme(null, { ...make(main), scripture_theme_id: readings } as Theme);
        if (use) {
          await api.setDefaultTheme(main, songs);
          if (!picked.low) await api.setDefaultTheme("scripture", readings);
        }
      }
      if (parts.notices && !picked.low) {
        const id = await api.saveTheme(null, make("announcement"));
        if (use) await api.setDefaultTheme("announcement", id);
      }
      onAdded(name);
      onClose();
    } catch (e) {
      setProblem(String(e instanceof Error ? e.message : e));
    } finally {
      setBusy(false);
    }
  };
  const nothing = !picked?.low && !parts.songs && !parts.notices;
  const escape = () => (picked ? setPicked(null) : q ? setQ("") : onClose());
  return (
    <div className="wp-scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()} onKeyDown={(e) => e.key === "Escape" && !e.defaultPrevented && (e.stopPropagation(), escape())}>
      <div className="wp-dialog dgal tgal" role="dialog" aria-modal="true" aria-label="Theme gallery">
        <header className="wp-dialog__head">
          {picked ? (
            <>
              <button className="wp-btn wp-btn--quiet" autoFocus onClick={() => setPicked(null)}>
                <Icon name="back" /> All themes
              </button>
              <h2>{picked.name}</h2>
            </>
          ) : (
            <h2>Theme gallery</h2>
          )}
          <label className="wp-check tgal__two">
            <input type="checkbox" checked={two} onChange={(e) => setTwo(e.target.checked)} /> Show two languages
          </label>
          {!picked && <input className="wp-input dgal__find" type="search" autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Find in ${all.length} themes`} aria-label="Find a theme" />}
          <button className="wp-btn wp-btn--quiet" onClick={onClose}>
            Close
          </button>
        </header>
        {(picked ? picked.colours : group !== SIMPLE || q) ? <ColourSets value={set} first="As drawn" onPick={setSet} off={picked?.low || (!q && group === LOW) ? (p) => !keyable(p) : undefined} /> : null}
        {!picked ? (
          <div className="dgal__body">
            <nav className="dgal__groups" aria-label="Kinds of theme">
              {NAV.map(([k, n]) => (
                <button key={k} className={!q && group === k ? "is-current" : ""} aria-pressed={!q && group === k} onClick={() => (setGroup(k), setQ(""))}>
                  <span>{n}</span>
                  <em>{all.filter((d) => d.group === k).length}</em>
                </button>
              ))}
            </nav>
            <div className="dgal__grid">
              {pictures.map(({ d, t }) => (
                <button key={d.key} onClick={() => open(d)}>
                  <span className={`ttl-pic tgal__pic ${d.low ? "tgal__pic--low" : ""}`}>
                    <ThemeView theme={t} data={inLanguages(d.low ? "lower_third" : "song", two)} still />
                  </span>
                  <strong>{d.name}</strong>
                </button>
              ))}
              {!shown.length && <p className="wp-note">No theme with those letters.</p>}
            </div>
          </div>
        ) : (
          <div className="tgal__one">
            <div className={`tgal__big ${picked.low ? "tgal__pic--low" : ""}`}>{made[page] && <ThemeView theme={made[page]} data={inLanguages(page, two)} textKey={page} phase="in" showKey={page.length} />}</div>
            <div className="tgal__pages" role="tablist" aria-label="Layouts of this theme">
              {pages.map(([k, n]) => (
                <button key={k} role="tab" aria-selected={page === k} className={page === k ? "is-on" : ""} onClick={() => setPage(k)}>
                  <span className={`tgal__pic ${picked.low ? "tgal__pic--low" : ""}`}>
                    <ThemeView theme={made[k]} data={inLanguages(k, two)} still />
                  </span>
                  {n}
                </button>
              ))}
            </div>
            <footer className="tgal__foot">
              {!picked.low && (
                <>
                  <label className="wp-check">
                    <input type="checkbox" checked={parts.songs} onChange={(e) => setParts({ ...parts, songs: e.target.checked })} /> Songs and readings
                  </label>
                  <label className="wp-check">
                    <input type="checkbox" checked={parts.notices} onChange={(e) => setParts({ ...parts, notices: e.target.checked })} /> Announcements
                  </label>
                </>
              )}
              {picked.moves && (
                <label className="wp-check" title="The background moves slowly on the screens">
                  <input type="checkbox" checked={!still} onChange={(e) => setStill(!e.target.checked)} /> Moving background
                </label>
              )}
              {problem && <span className="form-error">{problem}</span>}
              <span className="wp-spacer" />
              <button className="wp-btn wp-btn--quiet" disabled={busy || nothing} onClick={() => void add(false)}>
                Add to my themes
              </button>
              <button className="wp-btn wp-btn--primary" disabled={busy || nothing} title={picked.low ? "Every lower-third screen without a theme of its own shows it" : "Every item without a theme of its own shows it"} onClick={() => void add(true)}>
                Add and use for all
              </button>
            </footer>
          </div>
        )}
      </div>
    </div>
  );
}
