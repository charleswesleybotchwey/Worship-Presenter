import { useEffect, useRef, useState } from "react";
import { api, onSettingsChanged } from "../../api";
import { Icon } from "../../Icon";
import { CLEAR_LAYERS, GROUPS_KEY, clearLayers, parseGroups, saveGroups, type ClearGroup, type ClearLayer } from "../../live/clear";

/** Clear all, and beside it ProPresenter's clears one layer at a time and the clear groups. */
export function ClearMenu() {
  const [open, setOpen] = useState(false);
  const [groups, setGroups] = useState<ClearGroup[]>([]);
  const [draft, setDraft] = useState<ClearGroup | null>(null);
  const box = useRef<HTMLDivElement>(null);
  // the toolbar clips what hangs below it: the menu is placed on the window instead
  const [at, setAt] = useState<{ top: number; left: number } | null>(null);
  useEffect(() => {
    if (!open || !box.current) return;
    const r = box.current.getBoundingClientRect();
    setAt({ top: r.bottom + 4, left: Math.min(r.left, window.innerWidth - 300) });
  }, [open]);
  useEffect(() => {
    const load = () => api.getSettings().then((s) => setGroups(parseGroups(s[GROUPS_KEY]))).catch(() => {});
    load();
    let stop = () => {};
    let stopGone = false;
    onSettingsChanged(load).then((u) => (stopGone ? u() : (stop = u)));
    return () => ((stopGone = true), stop());
  }, []);
  useEffect(() => {
    if (!open) return;
    const off = (e: MouseEvent) => !box.current?.contains(e.target as Node) && (setOpen(false), setDraft(null));
    document.addEventListener("mousedown", off);
    return () => document.removeEventListener("mousedown", off);
  }, [open]);
  const clear = (layers: ClearLayer[]) => {
    setOpen(false);
    void clearLayers(layers);
  };
  const save = async () => {
    if (!draft?.name.trim() || !draft.layers.length) return;
    const next = [...groups.filter((g) => g.name.toLowerCase() !== draft.name.trim().toLowerCase()), { name: draft.name.trim(), layers: draft.layers }];
    await saveGroups(next);
    setGroups(next);
    setDraft(null);
  };
  return (
    <div className="clearmenu" ref={box}>
      <button className="wp-btn sw-btn clearmenu__all" title="Clear all: words, media, props, the alert and the music" onClick={() => void api.clearAll()}>
        <Icon name="clearall" /> <span className="lbl2">Clear all</span>
      </button>
      <button className="wp-btn sw-btn clearmenu__more" aria-label="Clear one layer, or a clear group" aria-expanded={open} aria-haspopup="menu" onClick={() => setOpen((o) => !o)} title="Clear one layer, or a clear group">
        <Icon name="caret" />
      </button>
      {open && (
        <div className="clearmenu__pop" role="menu" aria-label="Clear" style={at ? { position: "fixed", top: at.top, left: at.left } : undefined}>
          <span className="clearmenu__head">Clear one layer</span>
          {CLEAR_LAYERS.map(([k, l, hint]) => (
            <button key={k} role="menuitem" className="clearmenu__item" title={hint} onClick={() => clear([k])}>
              Clear {l.toLowerCase()}
            </button>
          ))}
          {groups.length > 0 && <span className="clearmenu__head">Clear groups</span>}
          {groups.map((g) => (
            <div key={g.name} className="clearmenu__row">
              <button role="menuitem" className="clearmenu__item" title={g.layers.map((x) => CLEAR_LAYERS.find((c) => c[0] === x)?.[1]).join(", ")} onClick={() => clear(g.layers)}>
                {g.name}
              </button>
              <button className="wp-icon-btn" aria-label={`Change the clear group ${g.name}`} title="Change" onClick={() => setDraft({ ...g })}>
                <Icon name="edit" />
              </button>
              <button
                className="wp-icon-btn"
                aria-label={`Delete the clear group ${g.name}`}
                title="Delete"
                onClick={async () => {
                  const next = groups.filter((x) => x.name !== g.name);
                  await saveGroups(next);
                  setGroups(next);
                }}
              >
                <Icon name="close" />
              </button>
            </div>
          ))}
          {draft ? (
            <div className="clearmenu__form" role="group" aria-label="Clear group">
              <input className="wp-input" value={draft.name} placeholder="End of worship" onChange={(e) => setDraft({ ...draft, name: e.target.value })} aria-label="Clear group name" autoFocus />
              {CLEAR_LAYERS.map(([k, l]) => (
                <label key={k} className="wp-check">
                  <input type="checkbox" checked={draft.layers.includes(k)} onChange={(e) => setDraft({ ...draft, layers: e.target.checked ? [...draft.layers, k] : draft.layers.filter((x) => x !== k) })} /> {l}
                </label>
              ))}
              <div className="clearmenu__actions">
                <button className="btn-quiet" onClick={() => setDraft(null)}>
                  Cancel
                </button>
                <button className="wp-btn wp-btn--primary" disabled={!draft.name.trim() || !draft.layers.length} onClick={() => void save()}>
                  Save group
                </button>
              </div>
            </div>
          ) : (
            <button role="menuitem" className="clearmenu__item clearmenu__new" onClick={() => setDraft({ name: "", layers: ["slide", "audio"] })}>
              New clear group…
            </button>
          )}
        </div>
      )}
    </div>
  );
}
