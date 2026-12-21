import { useEffect, useState } from "react";
import { api, type MediaItem } from "./api";
import { Icon } from "./Icon";
import { thumbSrc } from "./MediaLibrary";
import { find } from "./match";
import { useMediaUrl } from "./theme/media";

/** Pictures and videos down the right edge: a click puts one behind the words, in place of
 *  the theme's background, on the screens set to take it (Output options → Themes). The
 *  words, the song and the slide stay as they are. */
export function BackgroundsDock({ current, version, onPick, onError, note }: { current: number | null; version: number; onPick: (id: number | null) => void; onError: (e: unknown) => void; note?: React.ReactNode }) {
  const [open, setOpen] = useState(() => localStorage.getItem("wp-bg-dock") !== "0");
  const [items, setItems] = useState<MediaItem[]>([]);
  const [q, setQ] = useState("");
  const url = useMediaUrl();
  useEffect(() => localStorage.setItem("wp-bg-dock", open ? "1" : "0"), [open]);
  // every picture and video in Media (not audio), kept in step with the Media tab
  useEffect(() => {
    if (!open) return;
    let last = "";
    const load = () =>
      api
        .listMedia(null, "")
        .then((all) => {
          const next = all.filter((m) => (m.kind === "image" || m.kind === "video") && !m.missing);
          const sig = JSON.stringify(next.map((m) => [m.id, m.title, m.thumb, m.tags]));
          if (sig !== last) (last = sig), setItems(next);
        })
        .catch(onError);
    void load();
    let t: ReturnType<typeof setTimeout> | undefined;
    const soon = () => (clearTimeout(t), (t = setTimeout(load, 250)));
    window.addEventListener("wp-media-changed", soon);
    window.addEventListener("focus", soon);
    return () => (clearTimeout(t), window.removeEventListener("wp-media-changed", soon), window.removeEventListener("focus", soon));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, version]);
  if (!open)
    return (
      <aside className="bg-dock bg-dock--closed" aria-label="Backgrounds">
        <button className="wp-icon-btn" title="Show the backgrounds" aria-label="Show the backgrounds" onClick={() => setOpen(true)}>
          <Icon name="image" />
        </button>
        <span className="bg-dock__vert">Backgrounds</span>
      </aside>
    );
  const shown = find(items, q, (m) => `${m.title} ${m.tags ?? ""}`);
  return (
    <aside className="bg-dock" aria-label="Backgrounds">
      <header className="bg-dock__head">
        <h2>Backgrounds</h2>
        <input className="wp-input bg-dock__find" placeholder="Find" aria-label="Find a background" value={q} onChange={(e) => setQ(e.target.value)} />
        <button className="wp-icon-btn" title="Hide the backgrounds" aria-label="Hide the backgrounds" onClick={() => setOpen(false)}>
          <Icon name="close" />
        </button>
      </header>
      <button className={`bg-dock__own ${current == null ? "is-on" : ""}`} onClick={() => onPick(null)} title="The themes' own backgrounds">
        Theme's own background
      </button>
      {note && (
        <p className="bg-dock__note" role="status">
          <Icon name="alert" />
          <span>{note}</span>
        </p>
      )}
      <ul className="bg-dock__grid" role="listbox" aria-label="Pictures and videos">
        {shown.map((m) => {
          const src = thumbSrc(m, url);
          // a second click (or a double-click) keeps it: only "Theme's own background" removes it
          return (
            <li key={m.id} role="option" aria-selected={current === m.id} className={current === m.id ? "is-on" : ""}>
              <button onClick={() => current !== m.id && onPick(m.id)} title={`${m.title}: behind the words on the screens that take backgrounds. “Theme's own background” above puts the theme's back.`}>
                {src ? <img src={src} alt="" draggable={false} /> : <span className="bg-dock__none" />}
                {m.kind === "video" && <span className="bg-dock__badge">Video</span>}
                <span className="bg-dock__name">{m.title}</span>
              </button>
            </li>
          );
        })}
        {!shown.length && <li className="bg-dock__empty">{items.length ? "Nothing matches." : "Add pictures or videos in the Media tab."}</li>}
      </ul>
    </aside>
  );
}
