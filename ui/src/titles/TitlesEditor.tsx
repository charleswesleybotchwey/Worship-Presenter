import { useUnsaved } from "../unsaved";
import { SheetPanel } from "./SheetPanel";
import { sheetName } from "./sheet";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, pickTitleSave, type Title, type TitleLayer } from "../api";
import { askYes } from "../ask";
import { Icon } from "../Icon";
import { Check, LibraryPick, Num, Select, libRef } from "../theme/ThemeEditor";
import { DESIGNS, titleFrom, type Design } from "./designs";
import { DesignGallery } from "./DesignGallery";
import { intoDesign, newId, outline, ownCountdown, removeLayer, snap } from "./edit";
import { giveLook, lineUp, takeLook } from "./look";
import { greenPart, lasts, moveLayer, nameOf, rowsFromText, textFromRows, u } from "./motion";
import { LineUp, PartPanel } from "./PartPanel";
import { Scene } from "./Scene";
import { useScreens, type TitleRequest } from "./TitlesTab";
import { NO_PHOTO, TitleParts, titleScreens } from "./TitleView";
import { WholePanel } from "./WholePanel";

// The Titles editor: a design, the words that change, how each part moves, and the names.

const clamp = (n: number, a: number, b: number) => Math.max(a, Math.min(b, n));
const LAST = 5000;
/** "Copy look" works between titles too. */
let look: ReturnType<typeof takeLook> | null = null;

const nameFor = (d: Design) => (d.group === "people" || d.group === "empty" ? "Speaker name" : d.group === "mine" ? `${d.name} copy` : d.name);

export function TitlesEditor({ request, onClose }: { request: TitleRequest; onClose: () => void }) {
  const [t, setT] = useState<Title | null>(null);
  const [saved, setSaved] = useState("");
  const [sel, setSelOne] = useState<string | null>(null);
  // more parts chosen with it (Shift or Ctrl and a click)
  const [also, setAlso] = useState<string[]>([]);
  const setSel = (id: string | null) => (setSelOne(id), setAlso([]));
  const [tab, setTab] = useState<"part" | "names" | "whole" | "show">(request.id == null && DESIGNS.find((d) => d.key === request.design)?.fields.length ? "names" : "part");
  const [gallery, setGallery] = useState(request.id == null && !request.design);
  const [near, setNear] = useState(1);
  const [guides, setGuides] = useState(false);
  const [, looked] = useState(0);
  const [dir, setDir] = useState<"in" | "out">("in");
  const [cur, setCur] = useState(0);
  const [behind, setBehind] = useState<"camera" | "bright" | "clear">("camera");
  const [playing, setPlaying] = useState(false);
  const [withNames, setWithNames] = useState(false);
  const [paste, setPaste] = useState<string | null>(null);
  const [sheet, setSheet] = useState(false);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [lines, setLines] = useState<{ x: number | null; y: number | null }>({ x: null, y: null });
  const back = useRef<Title[]>([]);
  const forth = useRef<Title[]>([]);
  const lastAt = useRef(0);
  const parts = useRef(new Map<string, HTMLElement>());
  const running = useRef<Animation[]>([]);
  const timers = useRef<number[]>([]);
  const head = useRef<HTMLSpanElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const screens = useScreens();

  useEffect(() => {
    let gone = false;
    const begin = (x: Title, asSaved: boolean) => {
      if (gone) return;
      setT(x);
      setSaved(asSaved ? JSON.stringify(x) : "");
      setSel(x.layers.find((l) => l.kind === "text")?.id ?? x.layers[0]?.id ?? null);
    };
    if (request.id != null)
      api
        .titlesList()
        .then((all) => {
          const x = all.find((y) => y.id === request.id);
          if (x) begin(x, true);
          else setMsg({ text: "That title was deleted.", bad: true });
        })
        .catch((e) => setMsg({ text: String(e), bad: true }));
    else {
      const d = DESIGNS.find((x) => x.key === request.design) ?? DESIGNS[0];
      begin(titleFrom(d, nameFor(d)), false);
    }
    return () => void (gone = true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => () => (timers.current.forEach(clearTimeout), running.current.forEach((a) => a.cancel())), []);

  const change = useCallback((next: Title | ((now: Title) => Title), quiet = false) => {
    setT((now) => {
      if (!now) return now;
      const v = typeof next === "function" ? next(now) : next;
      // typing or pulling something in one go is one step back
      const at = Date.now();
      if (!quiet && at - lastAt.current > 600) back.current = [...back.current.slice(-79), now];
      lastAt.current = at;
      forth.current = [];
      return v;
    });
    setMsg(null);
  }, []);
  const step = (from: typeof back, to: typeof back) => {
    const x = from.current.pop();
    if (!x || !t) return;
    to.current.push(t);
    lastAt.current = 0;
    setT(x);
  };
  const dirty = !!t && JSON.stringify(t) !== saved;
  useUnsaved(dirty);
  const row = useMemo(() => {
    const r = t?.rows[cur];
    if (r) return t!.fields.map((_, i) => r[i] ?? "");
    // no names yet: an example, only here
    const d = DESIGNS.find((x) => x.fields.join() === t?.fields.join());
    return t?.fields.map((f, i) => (t.pictures?.includes(i) ? NO_PHOTO : d?.sample[i] ?? (t.numbers?.includes(i) ? "0" : f))) ?? [];
  }, [t, cur]);

  const save = async () => {
    if (!t) return;
    try {
      const id = await api.titleSave(t);
      const next = (await api.titlesList()).find((x) => x.id === id) ?? { ...t, id };
      setT(next);
      setSaved(JSON.stringify(next));
      localStorage.setItem("wp-title", String(id));
      setMsg({ text: "Saved. It is ready in the Titles card." });
    } catch (e) {
      setMsg({ text: String(e instanceof Error ? e.message : e), bad: true });
    }
  };
  const close = async () => {
    if (dirty && !(await askYes("Close without saving this title?"))) return;
    onClose();
  };

  // ---------- playing the movement (here only) ----------
  const halt = () => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
    running.current.forEach((a) => a.cancel());
    running.current = [];
    setPlaying(false);
  };
  const play = (d: "in" | "out", then?: () => void) => {
    if (!t) return;
    halt();
    setDir(d);
    setPlaying(true);
    // after the picture is drawn with what was just changed
    timers.current.push(
      window.setTimeout(() => {
        const now = latest.current!;
        for (const l of now.layers) {
          const el = parts.current.get(l.id);
          if (el) running.current.push(...moveLayer(el, l, d));
        }
        const total = lasts(now, d);
        const line = head.current?.animate([{ left: "0%" }, { left: `${(total / spanOf(now)) * 100}%` }], { duration: Math.max(1, total), fill: "both" });
        if (line) running.current.push(line);
        timers.current.push(window.setTimeout(() => (then ? then() : halt()), total + (then ? 700 : d === "out" ? 500 : 60)));
      }, 30),
    );
  };
  const latest = useRef<Title | null>(null);
  latest.current = t;
  const spanOf = (x: Title) => Math.max(1600, Math.ceil((Math.max(lasts(x, "in"), lasts(x, "out")) + 200) / 400) * 400);
  // the timeline keeps its scale while a bar is pulled
  const [held, setHeld] = useState<number | null>(null);
  const span = held ?? (t ? spanOf(t) : 1600);

  const l = t?.layers.find((x) => x.id === sel) ?? null;
  const chosen = t ? t.layers.filter((x) => x.id === sel || also.includes(x.id)) : [];
  const ids = chosen.map((x) => x.id);
  const choose = (id: string, more: boolean) => {
    if (!more || !sel) return setSel(id);
    if (id === sel) return (setSelOne(also[0] ?? null), setAlso(also.slice(1)));
    setAlso(also.includes(id) ? also.filter((x) => x !== id) : [...also, id]);
  };
  const setL = (p: Partial<TitleLayer>, quiet = false) => l && change((n) => ({ ...n, layers: n.layers.map((x) => (x.id === l.id ? { ...x, ...p } : x)) }), quiet);

  const drag = (e: React.PointerEvent, move: (dx: number, dy: number, ev: PointerEvent) => void, end?: () => void) => {
    e.preventDefault();
    e.stopPropagation();
    if (t) back.current = [...back.current.slice(-79), t];
    const mv = (ev: PointerEvent) => move(ev.clientX - e.clientX, ev.clientY - e.clientY, ev);
    const up = () => {
      window.removeEventListener("pointermove", mv);
      window.removeEventListener("pointerup", up);
      lastAt.current = 0;
      end?.();
    };
    window.addEventListener("pointermove", mv);
    window.addEventListener("pointerup", up);
  };

  /** On the picture: the frontmost part under the pointer is chosen, and follows it. */
  const grab = (e: React.PointerEvent) => {
    if (!t || !stage.current || playing) return;
    const b = stage.current.getBoundingClientRect();
    const k = 1920 / b.width;
    const [px, py] = [(e.clientX - b.left) * k, (e.clientY - b.top) * k];
    const at = [...t.layers].reverse().find((x) => {
      if (x.locked || x.hidden) return false;
      const o = outline(t, x, row);
      return px >= o.x && px <= o.x + o.w && py >= o.y && py <= o.y + o.h;
    });
    if (!at) return void (!e.shiftKey && !e.ctrlKey && setSel(null));
    if (e.shiftKey || e.ctrlKey) return choose(at.id, true);
    const many = ids.length > 1 && ids.includes(at.id);
    if (!many) setSel(at.id), setTab(tab === "names" ? "names" : "part");
    const going = many ? chosen.filter((x) => !x.locked) : [at];
    const o = outline(t, at, row);
    const others = t.layers.filter((x) => !going.includes(x) && !x.hidden).map((x) => outline(t, x, row));
    const mx = [0, 960, 1920, ...others.flatMap((r) => [r.x, r.x + r.w / 2, r.x + r.w])];
    const my = [0, 540, 1080, ...others.flatMap((r) => [r.y, r.y + r.h / 2, r.y + r.h])];
    drag(
      e,
      (dx, dy, ev) => {
        const sx = ev.altKey ? { at: o.x + dx * k, line: null } : snap(o.x + dx * k, o.w, mx);
        const sy = ev.altKey ? { at: o.y + dy * k, line: null } : snap(o.y + dy * k, o.h, my);
        setLines({ x: sx.line, y: sy.line });
        const [gx, gy] = [Math.round(sx.at - o.x), Math.round(sy.at - o.y)];
        change((n) => ({ ...n, layers: n.layers.map((x) => { const was = going.find((g) => g.id === x.id); return was ? { ...x, x: was.x + gx, y: was.y + gy } : x; }) }), true);
      },
      () => setLines({ x: null, y: null }),
    );
  };
  /** By an edge or corner (n, s, e, w). One line of words: its size follows the corner. */
  const resize = (e: React.PointerEvent, side: string) => {
    if (!l || !t || !stage.current) return;
    const k = 1920 / stage.current.getBoundingClientRect().width;
    const was = l;
    const line = was.kind === "text" && !was.lines && was.round_way?.how !== "scroll";
    const o = outline(t, was, row);
    drag(e, (dx, dy, ev) => {
      const [px, py] = [dx * k, dy * k];
      if (line) {
        const r = Math.max(0.1, (o.h + (side.includes("n") ? -py : py)) / o.h);
        const h = clamp(Math.round(was.h * r), 8, 1080);
        return setL({ size: clamp(Math.round((was.size ?? 40) * r), 8, 500), h, ...(side.includes("n") ? { y: was.y + was.h - h } : {}) }, true);
      }
      const p: Partial<TitleLayer> = {};
      if (was.grow) {
        if (side.includes("e") || side.includes("w")) p.grow = { ...was.grow, pad: clamp(Math.round(was.grow.pad + (side.includes("w") ? -px : px) * (was.grow.middle ? 2 : 1)), 0, 1500) };
        if (side.includes("w") && !was.grow.middle) p.x = Math.round(was.x + px);
      } else if (side.includes("e")) p.w = clamp(Math.round(was.w + px), 2, 4000);
      else if (side.includes("w")) (p.w = clamp(Math.round(was.w - px), 2, 4000)), (p.x = was.x + was.w - p.w);
      if (side.includes("s")) p.h = clamp(Math.round(was.h + py), 2, 2000);
      else if (side.includes("n")) (p.h = clamp(Math.round(was.h - py), 2, 2000)), (p.y = was.y + was.h - p.h);
      // Shift keeps its proportions (a round photo stays round)
      if (ev.shiftKey && side.length === 2 && p.w && p.h) (p.h = Math.round((p.w * was.h) / was.w)), side.includes("n") && (p.y = was.y + was.h - p.h);
      setL(p, true);
    });
  };
  /** A bar on the timeline: moved, or pulled longer by its end. */
  const pull = (e: React.PointerEvent, x: TitleLayer, end: boolean) => {
    const lane = (e.currentTarget as HTMLElement).closest("[data-lane]")!.getBoundingClientRect().width;
    const was = x[dir];
    const near = (n: number) => Math.round(n / 20) * 20;
    setSel(x.id);
    setTab("part");
    setHeld(span);
    drag(
      e,
      (dx) => {
        const ms = (dx / lane) * span;
        const m = end ? { ...was, len: clamp(near(was.len + ms), 60, LAST - was.start) } : { ...was, start: clamp(near(was.start + ms), 0, LAST - was.len) };
        change((n) => ({ ...n, layers: n.layers.map((y) => (y.id === x.id ? { ...y, [dir]: m } : y)) }), true);
      },
      () => setHeld(null),
    );
  };

  const onKey = (e: React.KeyboardEvent) => {
    const typing = (e.target as HTMLElement).closest("input, textarea, select");
    const key = e.key.toLowerCase();
    if (e.ctrlKey && key === "s") return e.preventDefault(), void save();
    if (typing) return;
    if (e.ctrlKey && (key === "z" || key === "y")) return e.preventDefault(), key === "y" || e.shiftKey ? step(forth, back) : step(back, forth);
    if (!t || (e.target as HTMLElement).closest("[data-lane], [role=dialog]")) return;
    if (e.ctrlKey && key === "a") return e.preventDefault(), setSelOne(t.layers[0].id), setAlso(t.layers.slice(1).map((x) => x.id));
    if (!l) return;
    if (e.ctrlKey && key === "d") return e.preventDefault(), copyParts();
    const n = e.shiftKey ? 20 : 2;
    const go = { ArrowLeft: [-n, 0], ArrowRight: [n, 0], ArrowUp: [0, -n], ArrowDown: [0, n] }[e.key];
    if (go && (e.target as HTMLElement).closest(".tte__stage")) e.preventDefault(), change({ ...t, layers: t.layers.map((x) => (ids.includes(x.id) ? { ...x, x: x.x + go[0], y: x.y + go[1] } : x)) });
    else if (e.key === "Delete") e.preventDefault(), removeParts();
  };
  const removeParts = () => {
    if (!t || !ids.length || ids.length >= t.layers.length) return;
    change(ids.reduce(removeLayer, t));
    setSel(null);
  };
  const copyParts = () => {
    if (!t) return;
    const copies = chosen.map((x) => ({ ...structuredClone(x), id: newId() + x.id.slice(-2), name: `${x.name} copy`, x: x.x + 30, y: x.y - 30 }));
    change({ ...t, layers: [...t.layers, ...copies] });
    setSelOne(copies[0].id);
    setAlso(copies.slice(1).map((x) => x.id));
  };
  /** A design from the gallery: the names stay. */
  const takeDesign = (d: Design) => {
    if (!t) return;
    const fresh = t.id == null && !t.rows.length;
    change({ ...intoDesign(t, d), ...(fresh ? { name: nameFor(d) } : {}) });
    setSel(d.layers.find((x) => x.kind === "text")?.id ?? null);
    setCur(0);
    setGallery(false);
    // the list of names is what comes next
    if (fresh) setTab(d.fields.length ? "names" : "part");
    play("in");
  };

  if (!t) return <div className="tte">{msg ? <p className="wp-note tte__wait">{msg.text} <button className="wp-btn" onClick={onClose}>Close</button></p> : null}</div>;

  const add = (kind: TitleLayer["kind"], p: Partial<TitleLayer> = {}) => {
    const end = Math.max(200, lasts(t, "in") - 300);
    const x: TitleLayer = { id: newId(), name: kind === "text" ? "Words" : kind === "box" ? "Shape" : "Picture", kind, x: 160, y: 640, w: kind === "text" ? 1200 : kind === "box" ? 420 : 300, h: kind === "text" ? 80 : kind === "box" ? 120 : 300, opacity: 1, in: { how: "fade", start: Math.min(end, 600), len: 400 }, out: { how: "fade", start: 0, len: 250 }, ...(kind === "text" ? { text: "Your words", field: null, font: "Noto Sans", size: 44, weight: 600, color: "#ffffff", align: "left" } : kind === "box" ? { fill: "#2c62d4", round: 0 } : { fit: "contain" }), ...p };
    // a shape goes behind the words, the rest in front
    const at = kind === "box" ? Math.max(0, t.layers.findIndex((y) => y.kind === "text")) : t.layers.length;
    change({ ...t, layers: [...t.layers.slice(0, at), x, ...t.layers.slice(at)] });
    setSel(x.id);
    setTab("part");
  };
  const shift = (d: 1 | -1) => {
    const i = t.layers.findIndex((x) => x.id === sel);
    const j = i + d;
    if (i < 0 || j < 0 || j >= t.layers.length) return;
    const ls = [...t.layers];
    [ls[i], ls[j]] = [ls[j], ls[i]];
    change({ ...t, layers: ls });
  };
  const o = l && !playing && !l.hidden ? outline(t, l, row) : null;
  const setNow = (f: number, v: string) => (t.rows[cur] ? setRow(cur, f, v) : (setCur(0), change({ ...t, rows: [t.fields.map((_, i) => (i === f ? v : t.pictures?.includes(i) ? "" : row[i]))] })));
  const flip = (x: TitleLayer, k: "hidden" | "locked") => change({ ...t, layers: t.layers.map((y) => (y.id === x.id ? { ...y, [k]: y[k] ? undefined : true } : y)) });
  const green = greenPart(t);
  const to = titleScreens(t, screens);
  // what is typed in the list; photos are chosen beside each name
  const words = t.fields.map((_, i) => i).filter((i) => !t.pictures?.includes(i));
  const setRow = (i: number, f: number, v: string) => (setCur(i), change((n) => ({ ...n, rows: n.rows.map((r, k) => (k === i ? n.fields.map((_, j) => (j === f ? v : r[j] ?? "")) : r)) })));

  return (
    <div className="tte" onKeyDown={onKey}>
      {gallery && <DesignGallery onPick={takeDesign} onClose={() => (t.id == null && !t.rows.length && !back.current.length && !request.design ? onClose() : setGallery(false))} />}
      <header className="cve__bar">
        <label className="cve__screen">
          Title
          <input className="wp-input" value={t.name} onChange={(e) => change({ ...t, name: e.target.value })} aria-label="Name of the title" />
        </label>
        <button className="wp-btn wp-btn--quiet" disabled={!back.current.length} onClick={() => step(back, forth)} title="Undo (Ctrl+Z)">
          Undo
        </button>
        <button className="wp-btn wp-btn--quiet" disabled={!forth.current.length} onClick={() => step(forth, back)} title="Redo (Ctrl+Y)">
          Redo
        </button>
        <span className="wp-spacer" />
        {msg && (
          <span className={`cve__msg ${msg.bad ? "is-bad" : ""}`} role="status">
            {msg.text}
          </span>
        )}
        <button className="wp-btn wp-btn--primary" onClick={() => void save()} disabled={!dirty}>
          Save title
        </button>
        <button className="wp-btn wp-btn--quiet" onClick={() => void close()}>
          Close
        </button>
      </header>

      <div className="tte__body">
        <aside className="tte__pane tte__left" aria-label="Designs and parts">
          <button className="wp-btn tte__browse" onClick={() => setGallery(true)}>
            <Icon name="layers" /> Choose a design
          </button>
          <div className="tte__parthead">
            <h3>Parts</h3>
            <button className="wp-btn wp-btn--quiet" onClick={() => add("text")}>
              Words
            </button>
            <button className="wp-btn wp-btn--quiet" onClick={() => add("box")}>
              Shape
            </button>
            <LibraryPick label="Picture" kind="image" onPick={(m) => add("image", { src: libRef(m), name: m.title })} />
          </div>
          <ul className="tte__parts">
            {[...t.layers].reverse().map((x) => (
              <li key={x.id} className={x.hidden ? "is-off" : ""}>
                <button className={ids.includes(x.id) ? "is-current" : ""} aria-pressed={ids.includes(x.id)} title="Shift or Ctrl and a click chooses several" onClick={(e) => (choose(x.id, e.shiftKey || e.ctrlKey), setTab("part"))}>
                  <Icon name={x.kind === "box" ? "shape" : x.kind} />
                  <span>{x.name}</span>
                  {x.field != null && <em>{t.numbers?.includes(x.field) ? "Score" : "Changes"}</em>}
                </button>
                <button className={`wp-icon-btn ${x.locked ? "is-set" : ""}`} aria-pressed={!!x.locked} aria-label={`${x.locked ? "Unlock" : "Lock"} ${x.name}`} title={x.locked ? "Locked: a click on the picture passes by it" : "Lock, so that a click on the picture passes by it"} onClick={() => flip(x, "locked")}>
                  <Icon name={x.locked ? "lock" : "unlock"} />
                </button>
                <button className={`wp-icon-btn ${x.hidden ? "is-set" : ""}`} aria-pressed={!!x.hidden} aria-label={`${x.hidden ? "Show" : "Hide"} ${x.name}`} title={x.hidden ? "Hidden, also on the screens" : "Hide, also on the screens"} onClick={() => flip(x, "hidden")}>
                  <Icon name={x.hidden ? "eyeoff" : "eye"} />
                </button>
              </li>
            ))}
          </ul>
        </aside>

        <main className="tte__mid">
          <section className="tte__pane tte__picture" aria-label="Picture">
            <div className="tte__bar">
              <button className="wp-btn wp-btn--primary" onClick={() => play("in", () => play("out"))}>
                <Icon name="play" /> Play
              </button>
              <button className="wp-btn wp-btn--quiet" onClick={() => play("in")}>
                In
              </button>
              <button className="wp-btn wp-btn--quiet" onClick={() => play("out")}>
                Out
              </button>
              {t.rows.length > 1 && (
                <button className="wp-btn wp-btn--quiet" onClick={() => setCur((cur + 1) % t.rows.length)} title="See it with another name">
                  Next name
                </button>
              )}
              <span className="wp-spacer" />
              <button className={`wp-btn wp-btn--quiet ${near > 1 ? "is-on" : ""}`} aria-pressed={near > 1} onClick={() => setNear(near > 1 ? 1 : 2)} title="See it twice as large">
                Closer
              </button>
              <button className={`wp-btn wp-btn--quiet ${guides ? "is-on" : ""}`} aria-pressed={guides} onClick={() => setGuides(!guides)} title="Lines for the middle, and the edge that old TVs cut off">
                Lines
              </button>
              <span className="tte__say">Behind it</span>
              <div className="seg te__pages" role="radiogroup" aria-label="Behind it">
                {(
                  [
                    ["camera", "Camera"],
                    ["bright", "Bright"],
                    ["clear", "See-through"],
                  ] as const
                ).map(([k, n]) => (
                  <button key={k} role="radio" aria-checked={behind === k} className={behind === k ? "is-on" : ""} onClick={() => setBehind(k)}>
                    {n}
                  </button>
                ))}
              </div>
            </div>
            <div className={`tte__room ${near > 1 ? "is-near" : ""}`} ref={(e) => { if (e && near > 1 && e.dataset.at !== sel) (e.dataset.at = sel ?? ""), o && e.scrollTo({ left: ((o.x + o.w / 2) / 1920) * e.scrollWidth - e.clientWidth / 2, top: ((o.y + o.h / 2) / 1080) * e.scrollHeight - e.clientHeight / 2 }); }}>
              <div ref={stage} className={`tte__stage ${behind === "clear" ? "is-clear" : behind === "bright" ? "is-bright" : ""}`} onDoubleClick={() => l?.kind === "text" && (setTab("part"), requestAnimationFrame(() => document.querySelector<HTMLInputElement>(".tte__field label:last-of-type :is(input, textarea)")?.select()))} tabIndex={0} aria-label="The title. Arrow keys move the chosen part." onPointerDown={grab}>
                {behind === "camera" && <Scene />}
                <TitleParts title={t} row={row} parts={parts.current}>
                  {o && (
                    <div className="tte__sel" style={{ left: u(o.x), top: u(o.y), width: u(o.w), height: u(o.h), rotate: l!.turn ? `${l!.turn}deg` : undefined }}>
                      {!l!.locked && ids.length === 1 && !l!.turn && (l!.kind === "text" && !l!.lines && l!.round_way?.how !== "scroll" ? ["ne", "se"] : ["n", "e", "s", "w", "nw", "ne", "sw", "se"]).map((k) => <i key={k} className={`tte__h tte__h--${k}`} onPointerDown={(e) => resize(e, k)} />)}
                    </div>
                  )}
                  {!playing && chosen.filter((x) => x.id !== sel && !x.hidden).map((x) => {
                    const r = outline(t, x, row);
                    return <div key={x.id} className="tte__sel" style={{ left: u(r.x), top: u(r.y), width: u(r.w), height: u(r.h) }} />;
                  })}
                  {guides && <div className="tte__guides" />}
                  {lines.x != null && <i className="tte__line" style={{ left: u(lines.x), top: 0, bottom: 0, width: 1 }} />}
                  {lines.y != null && <i className="tte__line" style={{ top: u(lines.y), left: 0, right: 0, height: 1 }} />}
                </TitleParts>
              </div>
            </div>
            {green && <p className="tte__warn">“{green}” has a strong green. On a see-through screen over NDI it would turn partly see-through: choose another colour.</p>}
          </section>

          <section className="tte__pane tte__time" aria-label="Timeline">
            <div className="tte__bar">
              <div className="seg te__pages" role="radiogroup" aria-label="Movement">
                {(
                  [
                    ["in", "Coming in"],
                    ["out", "Going out"],
                  ] as const
                ).map(([k, n]) => (
                  <button key={k} role="radio" aria-checked={dir === k} className={dir === k ? "is-on" : ""} onClick={() => (halt(), setDir(k))}>
                    {n}
                  </button>
                ))}
              </div>
              <span className="tte__say">Takes {(lasts(t, dir) / 1000).toFixed(1)} seconds</span>
              <span className="wp-spacer" />
              <span className="tte__say tte__tip">Drag a bar to change when it moves. Drag its right end to change how long.</span>
            </div>
            <div className="tte__lanes">
              <div className="tte__ruler" aria-hidden="true">
                {Array.from({ length: Math.ceil(span / 400) }, (_, i) => (
                  <span key={i} style={{ left: `${((i * 400) / span) * 100}%` }}>
                    {(i * 0.4).toFixed(1)} s
                  </span>
                ))}
              </div>
              {[...t.layers].reverse().filter((x) => !x.hidden).map((x) => {
                const m = x[dir];
                return (
                  <div key={x.id} className={`tte__lane ${ids.includes(x.id) ? "is-current" : ""}`}>
                    <button className="tte__lname" onClick={() => (setSel(x.id), setTab("part"))}>
                      {x.name}
                    </button>
                    <div data-lane className="tte__track">
                      <button
                        className={`tte__bit is-${x.kind}`}
                        style={{ left: `${(m.start / span) * 100}%`, width: `${(m.len / span) * 100}%` }}
                        aria-label={`${x.name}: ${nameOf(m.how)}, starts at ${(m.start / 1000).toFixed(2)} s, takes ${(m.len / 1000).toFixed(2)} s. Arrow keys move it, with Shift they change its length.`}
                        title={nameOf(m.how)}
                        onPointerDown={(e) => pull(e, x, false)}
                        onKeyDown={(e) => {
                          const d = { ArrowLeft: -20, ArrowRight: 20 }[e.key];
                          if (!d) return;
                          e.preventDefault();
                          const v = e.shiftKey ? { ...m, len: clamp(m.len + d, 60, LAST - m.start) } : { ...m, start: clamp(m.start + d, 0, LAST - m.len) };
                          setSel(x.id);
                          change((n) => ({ ...n, layers: n.layers.map((y) => (y.id === x.id ? { ...y, [dir]: v } : y)) }));
                        }}
                      >
                        <span>{nameOf(m.how)}</span>
                        <i onPointerDown={(e) => pull(e, x, true)} />
                      </button>
                    </div>
                  </div>
                );
              })}
              <div className="tte__headroom" aria-hidden="true">
                <span ref={head} hidden={!playing} />
              </div>
            </div>
          </section>
        </main>

        <aside className="tte__pane te__props tte__side" aria-label="Options">
          <div className="seg te__pages tte__tabs" role="tablist">
            {(
              [
                ["names", "Names"],
                ["part", "Part"],
                ["whole", "Whole"],
                ["show", "Showing"],
              ] as const
            ).map(([k, n]) => (
              <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? "is-on" : ""} onClick={() => setTab(k)}>
                {n}
              </button>
            ))}
          </div>
          <div className="tte__scroll prop-group__body">
            {tab === "part" && !l && <p className="wp-note">Click a part on the picture or in the list to change it. Shift and a click chooses several.</p>}
            {tab === "part" && l && ids.length > 1 && (
              <>
                <h3 className="tte__many">{ids.length} parts chosen</h3>
                <LineUp t={t} ids={ids} row={row} change={change} />
                {ids.length > 2 && (
                  <div className="prop-buttons">
                    <button className="btn" onClick={() => change(lineUp(t, ids, "across", row))}>
                      Same room across
                    </button>
                    <button className="btn" onClick={() => change(lineUp(t, ids, "down", row))}>
                      Same room down
                    </button>
                  </div>
                )}
                <div className="prop-buttons">
                  <button className="btn" onClick={copyParts}>
                    Copy them
                  </button>
                  {look && (
                    <button className="btn" onClick={() => change({ ...t, layers: t.layers.map((x) => (ids.includes(x.id) ? giveLook(x, look!) : x)) })}>
                      Paste look
                    </button>
                  )}
                  <button className="btn" disabled={ids.length >= t.layers.length} onClick={removeParts}>
                    Delete them
                  </button>
                </div>
                <p className="wp-note">Drag one on the picture and the others go with it. Arrow keys move them too.</p>
              </>
            )}
            {tab === "part" && l && ids.length < 2 && (
              <>
                <div className="tte__parttop">
                  <input value={l.name} onChange={(e) => setL({ name: e.target.value })} aria-label="Name of this part" />
                  <button className="wp-icon-btn" title="Bring forward" aria-label="Bring forward" onClick={() => shift(1)}>
                    <Icon name="up" />
                  </button>
                  <button className="wp-icon-btn" title="Send back" aria-label="Send back" onClick={() => shift(-1)}>
                    <Icon name="down" />
                  </button>
                  <button className="wp-icon-btn" title="Copy this part (Ctrl+D)" aria-label="Copy this part" onClick={copyParts}>
                    <Icon name="duplicate" />
                  </button>
                  <button className="wp-icon-btn" title="Delete this part" aria-label="Delete this part" disabled={t.layers.length < 2} onClick={removeParts}>
                    <Icon name="trash" />
                  </button>
                </div>
                <div className="tte__looks">
                  <button className="wp-btn wp-btn--quiet" onClick={() => ((look = takeLook(l)), looked((n) => n + 1), setMsg({ text: "Look copied. Choose another part and press Paste look." }))}>
                    Copy look
                  </button>
                  <button className="wp-btn wp-btn--quiet" disabled={!look} onClick={() => look && change({ ...t, layers: t.layers.map((x) => (x.id === l.id ? giveLook(x, look!) : x)) })}>
                    Paste look
                  </button>
                </div>
                <PartPanel key={l.id} t={t} l={l} row={row} change={change} setL={setL} setNow={setNow} play={play} />
              </>
            )}
            {tab === "whole" && <WholePanel t={t} row={row} change={change} play={() => play("in")} />}

            {tab === "names" && sheet && <SheetPanel t={t} onClose={() => setSheet(false)} onUse={(p) => (change({ ...t, ...p }), setCur(0), setSheet(false))} />}
            {tab === "names" && !sheet &&
              (paste == null ? (
                <>
                  <div className="tte__nhead">
                    <span>{t.rows.length === 1 ? "1 name" : `${t.rows.length} names`}</span>
                    <button className="wp-btn" onClick={() => setPaste(textFromRows(t.rows.map((r) => words.map((f) => r[f] ?? ""))))}>
                      Paste a list
                    </button>
                    <button className="wp-btn" onClick={() => (setCur(t.rows.length), change({ ...t, rows: [...t.rows, t.fields.map((_, i) => (t.numbers?.includes(i) ? "0" : ""))] }))}>
                      Add
                    </button>
                  </div>
                  {!!words.length && (
                    <p className="tsheet__from">
                      {t.sheet ? <span title={t.sheet.at}>From {sheetName(t.sheet)}</span> : null}
                      <button className="wp-btn wp-btn--quiet" onClick={() => setSheet(true)}>
                        {t.sheet ? "Change" : "From Excel or Google Sheets…"}
                      </button>
                      {t.sheet && (
                        <button className="wp-btn wp-btn--quiet" title="The names stay; the title forgets the spreadsheet" onClick={() => change({ ...t, sheet: null })}>
                          Forget it
                        </button>
                      )}
                    </p>
                  )}
                  {!t.fields.length && <p className="wp-note">No words of this title change. Choose some words and choose “Words that change with every name”.</p>}
                  {!t.rows.length && !!t.fields.length && <p className="wp-note">Type the names once, or paste them from Word or Excel. During the service you only click them.</p>}
                  <ol className="tte__rows">
                    {t.rows.map((r, i) => (
                      <li key={i} className={i === cur ? "is-current" : ""}>
                        <button className="wp-icon-btn" aria-label={`See ${r[0] || "this one"} on the picture`} title="See it on the picture" onClick={() => (setCur(i), play("in"))}>
                          <Icon name="play" />
                        </button>
                        <span>
                          {t.fields.map((f, k) => t.pictures?.includes(k) ? (
                            <span key={k} className="tte__photo">
                              <LibraryPick label={r[k] ? `${f}: change` : `${f}: choose`} kind="image" onPick={(m) => setRow(i, k, libRef(m))} />
                              {r[k] && (
                                <button className="wp-icon-btn" aria-label={`Take out ${f} ${i + 1}`} title="Take out" onClick={() => setRow(i, k, "")}>
                                  <Icon name="close" />
                                </button>
                              )}
                            </span>
                          ) : (
                            <input key={k} inputMode={t.numbers?.includes(k) ? "numeric" : undefined} value={r[k] ?? ""} placeholder={f} aria-label={`${f} ${i + 1}`} onFocus={() => setCur(i)} onChange={(e) => setRow(i, k, t.numbers?.includes(k) ? e.target.value.replace(/\D/g, "").slice(0, 4) : e.target.value)} />
                          ))}
                        </span>
                        <button className="wp-icon-btn" aria-label={`Remove ${r[0] || "this one"}`} title="Remove" onClick={() => (setCur(0), change({ ...t, rows: t.rows.filter((_, k) => k !== i) }))}>
                          <Icon name="close" />
                        </button>
                      </li>
                    ))}
                  </ol>
                </>
              ) : (
                <>
                  <p className="wp-note">
                    One person on each line, with a comma between: {words.map((f) => t.fields[f]).join(", ")}. Rows copied from Excel work as they are.
                  </p>
                  <textarea className="tte__paste" value={paste} rows={14} autoFocus onChange={(e) => setPaste(e.target.value)} aria-label="The list of names" placeholder={"Ama Boateng, Worship leader\nYaw Darko, Keyboard"} />
                  <div className="tte__nhead">
                    <button className="wp-btn wp-btn--primary" onClick={() => (change({ ...t, rows: rowsFromText(paste, Math.max(1, words.length)).map((r) => { const was = t.rows.find((o) => words.every((f, i) => (o[f] ?? "") === (r[i] ?? ""))) ?? t.rows.find((o) => o[words[0]] === r[0]); return t.fields.map((_, f) => (words.includes(f) ? r[words.indexOf(f)] ?? "" : was?.[f] ?? "")); }) }), setCur(0), setPaste(null))}>
                      Use this list
                    </button>
                    <button className="wp-btn wp-btn--quiet" onClick={() => setPaste(null)}>
                      Cancel
                    </button>
                  </div>
                </>
              ))}

            {tab === "show" && (
              <>
                <Check label="Leaves by itself" value={t.stay != null} onChange={(on) => change({ ...t, stay: on ? 8 : null })} />
                {t.stay != null && <Num label="Stays for" value={t.stay} step={1} min={2} max={3600} suffix="s" slide={[3, 30]} onChange={(n) => change({ ...t, stay: clamp(Math.round(n), 2, 3600) })} />}
                {ownCountdown(t) && <Check label="Leaves when its countdown ends" value={!!t.ends} onChange={(ends) => change({ ...t, ends, stay: ends ? null : t.stay })} />}
                <Select
                  label="When you click the next name"
                  value={t.swap ? "words" : "all"}
                  options={[
                    { value: "words", label: "Only the words change" },
                    { value: "all", label: "It goes out, then comes in again" },
                  ]}
                  onChange={(v) => change({ ...t, swap: v === "words" })}
                />
                <hr />
                <strong className="tte__sub">Shows on</strong>
                {screens.map((s) => (
                  <Check key={s.role} label={s.name} value={to.includes(s.role)} onChange={(on) => change({ ...t, screens: on ? [...to, s.role] : to.filter((r) => r !== s.role).length ? to.filter((r) => r !== s.role) : to })} />
                ))}
                <Check label="Song words on the lower third step aside for it" value={t.aside} onChange={(aside) => change({ ...t, aside })} />
                <hr />
                <strong className="tte__sub">Share it</strong>
                {!!t.rows.length && <Check label="Put the names in the file too" value={withNames} onChange={setWithNames} />}
                <div className="prop-buttons">
                  <button
                    className="btn"
                    disabled={dirty || t.id == null}
                    title={dirty ? "Save the title first" : "For another computer or church"}
                    onClick={async () => {
                      const path = await pickTitleSave(t.name);
                      if (!path) return;
                      try {
                        await api.titleExport(t.id!, withNames && !!t.rows.length, path);
                        setMsg({ text: "Saved to a file. Open it on the other computer with “Open a title file”." });
                      } catch (e) {
                        setMsg({ text: String(e instanceof Error ? e.message : e), bad: true });
                      }
                    }}
                  >
                    Save to a file
                  </button>
                </div>
                <p className="wp-note">It shows over everything, also while the screen is blank. Clear all takes it off.</p>
              </>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
