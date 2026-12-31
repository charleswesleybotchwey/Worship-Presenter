import { Icon } from "../../Icon";
import { useEffect, useRef, useState } from "react";
import { askYes, askText } from "../../ask";
import { api, onSettingsChanged } from "../../api";
import { ACTIVE_KEY, LOOKS_KEY, applyLook, deleteLook, lookOf, parseLooks, saveLook, type LookPreset } from "../../live/looks";

/** Live → Look: every screen's look in one click (as ProPresenter). */
export function LooksMenu({ say }: { say: (msg: string, bad?: boolean) => void }) {
  const [looks, setLooks] = useState<LookPreset[]>([]);
  const [active, setActive] = useState("");
  const [open, setOpen] = useState(false);
  // the toolbar clips what hangs below it: the menu is placed on the window instead
  const [at, setAt] = useState<{ top: number; left: number } | null>(null);
  useEffect(() => {
    if (!open || !box.current) return;
    const r = box.current.getBoundingClientRect();
    setAt({ top: r.bottom + 6, left: Math.max(8, Math.min(r.left, window.innerWidth - 300)) });
  }, [open]);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const load = () =>
      api
        .getSettings()
        .then((s) => (setLooks(parseLooks(s[LOOKS_KEY])), setActive(s[ACTIVE_KEY] ?? "")))
        .catch(() => {});
    load();
    let stop = () => {};
    let stopGone = false;
    onSettingsChanged(load).then((u) => (stopGone ? u() : (stop = u)));
    return () => ((stopGone = true), stop());
  }, []);
  useEffect(() => {
    if (!open) return;
    const off = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && (e.preventDefault(), e.stopPropagation(), setOpen(false));
    document.addEventListener("mousedown", off);
    window.addEventListener("keydown", esc, true);
    return () => (document.removeEventListener("mousedown", off), window.removeEventListener("keydown", esc, true));
  }, [open]);
  const go = async (name: string) => {
    setOpen(false);
    try {
      await applyLook(name);
      setActive(name);
      say(`Screen setup: ${name}.`);
    } catch (e) {
      say(String(e instanceof Error ? e.message : e), true);
    }
  };
  const saveNow = async () => {
    setOpen(false);
    const name = await askText("Name for this setup (what every screen shows now)", active || "Normal");
    if (!name?.trim()) return;
    try {
      const all = await saveLook(lookOf(name, await api.outputConfigs()));
      setLooks(all);
      await api.setSetting(ACTIVE_KEY, name.trim());
      setActive(name.trim());
      say(`Setup “${name.trim()}” saved: every screen as it is now.`);
    } catch (e) {
      say(String(e instanceof Error ? e.message : e), true);
    }
  };
  return (
    <div className="looks" ref={box}>
      <button className={`wp-btn sw-btn looks__btn ${active ? "is-on" : ""}`} aria-expanded={open} aria-haspopup="menu" onClick={() => setOpen((o) => !o)} title="Change what every screen shows in one click, from a setup you saved">
        {active ? `Setup: ${active}` : "Screen setup"} <Icon name="caret" />
      </button>
      {open && (
        <div className="looks__pop" role="menu" aria-label="Screen setups" style={at ? { position: "fixed", top: at.top, left: at.left, right: "auto" } : undefined}>
          {looks.length === 0 && <p className="looks__empty">Set up the screens in Settings → Outputs, then save them here as a setup, such as “Normal” or “Full video”. One click then changes every screen.</p>}
          {looks.map((l) => (
            <div key={l.name} className={`looks__row ${l.name === active ? "is-current" : ""}`}>
              <button role="menuitemradio" aria-checked={l.name === active} className="looks__pick" onClick={() => void go(l.name)}>
                {l.name === active && <Icon name="check" />}
                {l.name}
              </button>
              <button
                className="wp-icon-btn"
                aria-label={`Delete the setup ${l.name}`}
                title="Delete this setup"
                onClick={async () => {
                  if (!await askYes(`Delete the setup “${l.name}”? The screens stay as they are.`)) return;
                  setLooks(await deleteLook(l.name));
                  if (active === l.name) setActive("");
                }}
              >
                <Icon name="close" />
              </button>
            </div>
          ))}
          <button role="menuitem" className="looks__save" onClick={() => void saveNow()}>
            Save the screens as they are now…
          </button>
        </div>
      )}
    </div>
  );
}
