import { memo, useEffect, useMemo, useRef, useState } from "react";
import { api, type MediaItem, type ProgramItem, type Slide } from "../../api";
import { groupColor } from "../../groups";
import { SlideView } from "../../SlideView";
import { sectionName } from "./SlideList";

/** An item's slides, without putting it in Preview. */
async function slidesOf(item: ProgramItem): Promise<{ slides: Slide[]; media?: MediaItem | null }> {
  switch (item.kind) {
    case "song":
      if (item.langs?.length) return { slides: await api.previewItem(item) };
      if (item.lyrics?.length) return { slides: await api.previewSongDoc({ id: item.song_id, title: item.title, author: null, copyright: null, ccli: null, numbers: [], lyrics: item.lyrics, sequence: "", lines_per_slide: null }) };
      return { slides: await api.previewSong(item.song_id, item.title) };
    case "announcement":
      return { slides: await api.previewAnnouncement(item.presentation_id) };
    case "scripture":
      return { slides: (await api.previewScripture(item.reference, item.versions))[0] };
    case "media": {
      const media = (await api.listMedia(null, "")).find((m) => m.id === item.media_id) ?? null;
      return { slides: media ? [{ label: "Media", occurrence: 0, first_key: 0, last_key: 0, primary: [item.title], second: [] }] : [], media };
    }
    default:
      return { slides: [] };
  }
}

const dotColours = ["#e0a030", "#3f82e8", "#2f9d66", "#a855c7", "#0f9aa8", "#d8604f"];
/** The colour of the k-th heading of a service (the same in the service order and here). */
export const headingColour = (k: number) => dotColours[k % dotColours.length];

export interface WholeProps {
  items: ProgramItem[];
  /** what is staged: its slides come from Preview itself, so its languages and theme are right */
  staged: { item: ProgramItem; slides: Slide[]; media?: MediaItem | null } | null;
  stagedIdx: number;
  stagedAt: number | null;
  /** `at`: the row that is live, null when it is not in the service order */
  live: { item: ProgramItem | null | undefined; at: number | null; idx: number; on: boolean };
  themeOf: (it: ProgramItem) => number | null;
  title: (it: ProgramItem) => string;
  same: (a: ProgramItem | null | undefined, b: ProgramItem | null | undefined) => boolean;
  /** changes when the library or a theme does: the slides are read again */
  version: string;
  onPick: (at: number | null, idx: number) => void;
  onActivate: (at: number | null, idx: number) => void;
}

/** Preview → Whole service: every item of the service order with its slides, one under the
 *  other. A click puts a slide in Preview, a double-click sends it to the screens. */
export function WholeService(p: WholeProps) {
  const box = useRef<HTMLDivElement>(null);
  const at = p.stagedAt != null && p.staged && p.same(p.items[p.stagedAt], p.staged.item) ? p.stagedAt : p.items.findIndex((x) => p.same(x, p.staged?.item));
  const extra = !!p.staged && at < 0;
  // the staged slide comes into view, whoever staged it (the arrows, the service order…)
  useEffect(() => {
    const t = setTimeout(() => box.current?.querySelector<HTMLElement>(".wp-thumb.is-current")?.scrollIntoView({ block: "nearest" }), 60);
    return () => clearTimeout(t);
  }, [at, p.stagedIdx, p.staged?.item]);
  let heading = -1;
  return (
    <div className="whole" ref={box} role="listbox" aria-label="Every slide of the service">
      {extra && (
        <>
          <h3 className="whole__head">Not in the service order</h3>
          <Item {...p} item={p.staged!.item} at={null} isStaged />
        </>
      )}
      {p.items.map((it, i) => {
        if (it.kind === "header") {
          heading += 1;
          return (
            <h3 key={i} className="whole__head">
              <i style={{ background: headingColour(heading) }} /> {it.title}
            </h3>
          );
        }
        return <Item key={i} {...p} item={it} at={i} isStaged={i === at} />;
      })}
      {!p.items.length && !extra && <p className="wp-empty wp-empty--inline">The slides of every item in the service order show here.</p>}
    </div>
  );
}

function Item({ item, at, isStaged, ...p }: WholeProps & { item: ProgramItem; at: number | null; isStaged: boolean }) {
  const box = useRef<HTMLElement>(null);
  const [near, setNear] = useState(isStaged);
  const [own, setOwn] = useState<{ slides: Slide[]; media?: MediaItem | null; bad?: boolean } | null>(null);
  // a long service: an item's slides are read and drawn when it is about to be seen
  useEffect(() => {
    if (near || !box.current) return;
    const o = new IntersectionObserver((es) => es.some((e) => e.isIntersecting) && setNear(true), { rootMargin: "500px 0px" });
    o.observe(box.current);
    return () => o.disconnect();
  }, [near]);
  const key = JSON.stringify(item);
  useEffect(() => {
    if (!near) return;
    let on = true;
    slidesOf(item)
      .then((r) => on && setOwn(r))
      .catch(() => on && setOwn({ slides: [], bad: true }));
    return () => {
      on = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, near, p.version]);
  const st = isStaged ? p.staged : null;
  const slides = st?.slides ?? own?.slides ?? [];
  const media = st?.media ?? own?.media;
  const isLive = p.live.on && (at == null ? p.live.at == null && p.same(item, p.live.item) : at === p.live.at);
  const themeId = p.themeOf(item);
  return (
    <section ref={box} className={`whole__item ${isStaged ? "is-staged" : ""}`} aria-label={p.title(item)}>
      <header className="whole__name">
        <strong>{p.title(item)}</strong>
        <span className="wp-num">{item.kind === "web" ? "Web page" : own || st ? `${slides.length} slide${slides.length === 1 ? "" : "s"}` : ""}</span>
      </header>
      {item.kind === "web" ? (
        <button className="wp-btn" onClick={() => p.onPick(at, 0)} onDoubleClick={() => p.onActivate(at, 0)}>
          Show in Preview
        </button>
      ) : own?.bad ? (
        <p className="wp-note wp-note--inline">This item could not be read. Is it still in the library?</p>
      ) : (
        <div className="whole__grid">
          {slides.map((s, i) => (
            <Thumb key={i} s={s} i={i} n={slides.length} kind={item.kind} media={media} themeId={themeId} current={isStaged && i === p.stagedIdx} live={isLive && i === p.live.idx} onPick={() => p.onPick(at, i)} onActivate={() => p.onActivate(at, i)} />
          ))}
        </div>
      )}
    </section>
  );
}

const Picture = memo(function Picture({ s, i, n, kind, media, themeId }: { s: Slide; i: number; n: number; kind: ProgramItem["kind"]; media?: MediaItem | null; themeId: number | null }) {
  const position = useMemo(() => ({ first: i === 0, last: i === n - 1 }), [i, n]);
  return <SlideView slide={s} position={position} kind={kind} media={media} themeId={themeId} still />;
});

function Thumb({ s, i, n, kind, media, themeId, current, live, onPick, onActivate }: { s: Slide; i: number; n: number; kind: ProgramItem["kind"]; media?: MediaItem | null; themeId: number | null; current: boolean; live: boolean; onPick: () => void; onActivate: () => void }) {
  return (
    <button
      role="option"
      aria-selected={current}
      className={`wp-thumb ${current ? "is-current" : ""} ${live ? "is-live" : ""}`}
      onClick={(e) => e.detail < 2 && onPick()}
      onDoubleClick={onActivate}
      title="Click to stage, double-click to go live"
    >
      <span className="wp-thumb__bar">
        <span className="grp-chip" style={{ "--grp": groupColor(s.label) } as React.CSSProperties}>
          {kind === "media" ? (media?.kind === "video" ? "Video" : media?.kind === "audio" ? "Sound" : "Picture") : sectionName(s.label)}
        </span>
        {live ? <span className="wp-thumb__live">Live</span> : current ? <span className="wp-thumb__ready">Preview</span> : <span className="wp-thumb__pos">{i + 1}</span>}
      </span>
      <Picture s={s} i={i} n={n} kind={kind} media={media} themeId={themeId} />
    </button>
  );
}
