import { useEffect, useState } from "react";
import { api, type OldScripture } from "../api";
import { SAMPLE } from "./Gallery";
import { ThemeView } from "./ThemeView";

// Asked once: themes made before each had a scripture layout of its own design show
// readings in a full-screen layout that does not match their songs. Here the operator sees
// each one as it is and rebuilt, and ticks the ones to change.

export function OldThemes({ themes, onDone }: { themes: OldScripture[]; onDone: (text?: string) => void }) {
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<number[]>(() => themes.map((t) => t.id));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    if (!open) return;
    const f = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation(); // Esc closes this box; it does not blank the screens
      setOpen(false);
    };
    window.addEventListener("keydown", f, true);
    return () => window.removeEventListener("keydown", f, true);
  }, [open]);
  const answer = async (ids: number[]) => {
    setBusy(true);
    try {
      const n = await api.rebuildScriptureLayouts(ids);
      onDone(n ? `Readings now match the songs in ${n} theme${n === 1 ? "" : "s"}. A backup was made first.` : undefined);
    } catch (e) {
      setProblem(String(e instanceof Error ? e.message : e));
      setBusy(false);
    }
  };
  const n = themes.length;
  return (
    <>
      <div className="wp-banner" role="status">
        <span>{n === 1 ? `Bible readings in the theme “${themes[0].name}” don't match its songs.` : `Bible readings in ${n} of your themes don't match their songs.`}</span>
        <button className="wp-btn wp-btn--primary" onClick={() => setOpen(true)}>
          Compare and fix…
        </button>
        <button className="wp-btn wp-btn--quiet" disabled={busy} title="You won't be asked again. Any theme can still be changed in the theme editor." onClick={() => void answer([])}>
          Keep as they are
        </button>
        {problem && !open && <span>{problem}</span>}
      </div>
      {open && (
        <div className="wp-scrim" onMouseDown={(e) => e.target === e.currentTarget && setOpen(false)}>
          <div className="wp-dialog wp-dialog--wide oldt" role="dialog" aria-modal="true" aria-label="Match readings to songs">
            <header className="wp-dialog__head">
              <h2>Match readings to songs</h2>
              <span className="wp-note wp-note--inline">Tick the themes to change. A backup is made first.</span>
            </header>
            <div className="oldt__list">
              {themes.map((t) => (
                <label key={t.id} className="oldt__row">
                  <input type="checkbox" checked={picked.includes(t.id)} onChange={(e) => setPicked((p) => (e.target.checked ? [...p, t.id] : p.filter((x) => x !== t.id)))} />
                  <span className="oldt__name">{t.name}</span>
                  {([["Now", t.now], ["Changed to", t.rebuilt]] as const).map(([label, theme]) => (
                    <span key={label} className="oldt__one">
                      <span className="ft-pic">
                        <ThemeView theme={theme} data={SAMPLE.scripture} still />
                      </span>
                      <span className="oldt__label">{label}</span>
                    </span>
                  ))}
                </label>
              ))}
            </div>
            {problem && <p className="wp-banner wp-banner--bad">{problem}</p>}
            <footer className="wp-actions wp-actions--bare oldt__foot">
              <button className="wp-btn wp-btn--quiet" onClick={() => setOpen(false)}>
                Not now
              </button>
              <button className="wp-btn wp-btn--primary" autoFocus disabled={busy || !picked.length} onClick={() => void answer(picked)}>
                Change {picked.length} theme{picked.length === 1 ? "" : "s"}
              </button>
            </footer>
          </div>
        </div>
      )}
    </>
  );
}
