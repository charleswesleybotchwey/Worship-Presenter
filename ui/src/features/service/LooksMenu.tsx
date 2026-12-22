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
    document.addEventListener("mousedown", off);
    return () => document.removeEventListener("mousedown", off);
  }, [open]);
  const go = async (name: string) => {
    setOpen(false);
    try {
      await applyLook(name);
      setActive(name);
      say(`Look: ${name}.`);
    } catch (e) {
      say(String(e instanceof Error ? e.message : e), true);
    }
  };
  const saveNow = async () => {
    setOpen(false);
    const name = await askText("Name for this look (what every screen shows now)", active || "Normal");
    if (!name?.trim()) return;
    try {
      const all = await saveLook(lookOf(name, await api.outputConfigs()));
      setLooks(all);
      await api.setSetting(ACTIVE_KEY, name.trim());
      setActive(name.trim());
      say(`Look “${name.trim()}” saved: every screen as it is now.`);
    } catch (e) {
      say(String(e instanceof Error ? e.message : e), true);
    }
  };
  return (
    <div className="looks" ref={box}>
      <button className={`wp-btn wp-btn--quiet looks__btn ${active ? "is-on" : ""}`} aria-expanded={open} aria-haspopup="menu" onClick={() => setOpen((o) => !o)} title="What every screen shows (as ProPresenter's looks)">
        Look{active ? `: ${active}` : ""} <Icon name="caret" />
      </button>
      {open && (
        <div className="looks__pop" role="menu" aria-label="Looks">
          {looks.length === 0 && <p className="looks__empty">Set up the screens in Settings → Outputs, then save them as a look: “Normal”, “Stream the video”…</p>}
          {looks.map((l) => (
            <div key={l.name} className={`looks__row ${l.name === active ? "is-current" : ""}`}>
              <button role="menuitemradio" aria-checked={l.name === active} className="looks__pick" onClick={() => void go(l.name)}>
                {l.name === active && <Icon name="check" />}
                {l.name}
              </button>
              <button
                className="wp-icon-btn"
                aria-label={`Delete the look ${l.name}`}
                title="Delete this look"
                onClick={async () => {
                  if (!await askYes(`Delete the look “${l.name}”? The screens stay as they are.`)) return;
                  setLooks(await deleteLook(l.name));
                  if (active === l.name) setActive("");
                }}
              >
                <Icon name="close" />
              </button>
            </div>
          ))}
          <button role="menuitem" className="looks__save" onClick={() => void saveNow()}>
            Save the screens as a look…
          </button>
        </div>
      )}
    </div>
  );
}
