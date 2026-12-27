import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, pickTitleSave, type Title, type TitleLayer, type TitleTicking } from "../api";
import { askYes } from "../ask";
import { Icon } from "../Icon";
import { FontPicker } from "../theme/FontPicker";
import { Check, Color, LibraryPick, Num, Select, libRef } from "../theme/ThemeEditor";
import { DESIGNS, titleFrom } from "./designs";
import { newId, outline, ownCountdown, removeLayer, saysOf, setGrowing, setSays, snap, type Says } from "./edit";
import { COMES, GOES, greenPart, lasts, moveLayer, nameOf, rowsFromText, textFromRows, u } from "./motion";
import { Scene } from "./Scene";
import { DesignPic, useScreens, type TitleRequest } from "./TitlesTab";
import { TitleParts, titleScreens } from "./TitleView";

// The Titles editor: a design, the words that change, how each part moves, and the names.

const clamp = (n: number, a: number, b: number) => Math.max(a, Math.min(b, n));
const LAST = 5000;
type Countdown = Extract<TitleTicking, { kind: "countdown" }>;

export function TitlesEditor({ request, onClose }: { request: TitleRequest; onClose: () => void }) {
  const [t, setT] = useState<Title | null>(null);
  const [saved, setSaved] = useState("");
  const [sel, setSel] = useState<string | null>(null);
  const [tab, setTab] = useState<"part" | "names" | "show">("part");
  const [dir, setDir] = useState<"in" | "out">("in");
  const [cur, setCur] = useState(0);
  const [behind, setBehind] = useState<"camera" | "clear">("camera");
  const [playing, setPlaying] = useState(false);
  const [withNames, setWithNames] = useState(false);
  const [paste, setPaste] = useState<string | null>(null);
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
    else begin(titleFrom(DESIGNS.find((d) => d.key === request.design) ?? DESIGNS[0]), false);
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
  const row = useMemo(() => {
    const r = t?.rows[cur];
    if (r?.some(Boolean)) return t!.fields.map((_, i) => r[i] ?? "");
    // no names yet: an example, only here
    const d = DESIGNS.find((x) => x.fields.join() === t?.fields.join());
    return t?.fields.map((f, i) => d?.sample[i] ?? f) ?? [];
  }, [t, cur]);

  const save = async () => {
    if (!t) return;
    try {
      const id = await api.titleSave(t);
      const next = (await api.titlesList()).find((x) => x.id === id) ?? { ...t, id };
      setT(next);
      setSaved(JSON.stringify(next));
      localStorage.setItem("wp-title", String(id));
      setMsg({ text: "Saved. It is ready in the Titles tab." });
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
      const o = outline(t, x, row);
      return px >= o.x && px <= o.x + o.w && py >= o.y && py <= o.y + o.h;
    });
    setSel(at?.id ?? null);
    if (!at) return;
    setTab("part");
    const o = outline(t, at, row);
    const others = t.layers.filter((x) => x.id !== at.id).map((x) => outline(t, x, row));
    const mx = [0, 960, 1920, ...others.flatMap((r) => [r.x, r.x + r.w])];
    const my = [0, 540, 1080, ...others.flatMap((r) => [r.y, r.y + r.h])];
    drag(
      e,
      (dx, dy, ev) => {
        const sx = ev.altKey ? { at: o.x + dx * k, line: null } : snap(o.x + dx * k, o.w, mx);
        const sy = ev.altKey ? { at: o.y + dy * k, line: null } : snap(o.y + dy * k, o.h, my);
        setLines({ x: sx.line, y: sy.line });
        change((n) => ({ ...n, layers: n.layers.map((x) => (x.id === at.id ? { ...x, x: Math.round(at.x + sx.at - o.x), y: Math.round(at.y + sy.at - o.y) } : x)) }), true);
      },
      () => setLines({ x: null, y: null }),
    );
  };
  const resize = (e: React.PointerEvent, side: "e" | "s" | "se") => {
    if (!l || !stage.current) return;
    const k = 1920 / stage.current.getBoundingClientRect().width;
    const was = l;
    drag(e, (dx, dy) =>
      setL({ ...(side !== "s" && !was.grow ? { w: clamp(Math.round(was.w + dx * k), 4, 3000) } : {}), ...(side !== "s" && was.grow ? { grow: { ...was.grow, pad: clamp(Math.round(was.grow.pad + dx * k), 0, 1500) } } : {}), ...(side !== "e" ? { h: clamp(Math.round(was.h + dy * k), 2, 1080) } : {}) }, true),
    );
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
    if (!l || !t || (e.target as HTMLElement).closest("[data-lane]")) return;
    const n = e.shiftKey ? 20 : 2;
    const go = { ArrowLeft: [-n, 0], ArrowRight: [n, 0], ArrowUp: [0, -n], ArrowDown: [0, n] }[e.key];
    if (go && (e.target as HTMLElement).closest(".tte__stage")) e.preventDefault(), setL({ x: l.x + go[0], y: l.y + go[1] });
    else if (e.key === "Delete" && t.layers.length > 1) e.preventDefault(), change(removeLayer(t, l.id)), setSel(null);
  };

  if (!t) return <div className="tte">{msg ? <p className="wp-note tte__wait">{msg.text} <button className="wp-btn" onClick={onClose}>Close</button></p> : null}</div>;

  const add = (kind: TitleLayer["kind"], p: Partial<TitleLayer> = {}) => {
    const end = Math.max(200, lasts(t, "in") - 300);
    const x: TitleLayer = { id: newId(), name: kind === "text" ? "Words" : kind === "box" ? "Shape" : "Picture", kind, x: 160, y: 640, w: kind === "text" ? 1200 : 420, h: kind === "text" ? 80 : 120, opacity: 1, in: { how: "fade", start: Math.min(end, 600), len: 400 }, out: { how: "fade", start: 0, len: 250 }, ...(kind === "text" ? { text: "Your words", field: null, font: "Noto Sans", size: 44, weight: 600, color: "#ffffff", align: "left" } : kind === "box" ? { fill: "#2c62d4", round: 0 } : {}), ...p };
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
  const o = l && !playing ? outline(t, l, row) : null;
  const green = greenPart(t);
  const to = titleScreens(t, screens);
  const setRow = (i: number, f: number, v: string) => (setCur(i), change((n) => ({ ...n, rows: n.rows.map((r, k) => (k === i ? n.fields.map((_, j) => (j === f ? v : r[j] ?? "")) : r)) })));

  return (
    <div className="tte" onKeyDown={onKey}>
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
          <h3>Start from</h3>
          <div className="tte__designs">
            {DESIGNS.map((d) => (
              <button
                key={d.key}
                onClick={() => {
                  // the names stay when the design has the same kind of words
                  const keep = d.fields.length === t.fields.length;
                  change({ ...t, ...d.also, fields: keep && t.rows.length ? t.fields : d.fields.slice(), numbers: d.numbers?.slice() ?? [], ends: !!d.also?.ends, layers: structuredClone(d.layers), rows: keep ? t.rows : t.rows.map((r) => d.fields.map((_, i) => r[i] ?? "")) });
                  setSel(d.layers.find((x) => x.kind === "text")!.id);
                  play("in");
                }}
              >
                <DesignPic d={d} />
                {d.name}
              </button>
            ))}
          </div>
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
              <li key={x.id}>
                <button className={x.id === sel ? "is-current" : ""} aria-pressed={x.id === sel} onClick={() => (setSel(x.id), setTab("part"))}>
                  <Icon name={x.kind === "box" ? "shape" : x.kind} />
                  <span>{x.name}</span>
                  {x.field != null && <em>{t.numbers?.includes(x.field) ? "Score" : "Changes"}</em>}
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
              <span className="tte__say">Behind it</span>
              <div className="seg te__pages" role="radiogroup" aria-label="Behind it">
                {(
                  [
                    ["camera", "Camera"],
                    ["clear", "See-through"],
                  ] as const
                ).map(([k, n]) => (
                  <button key={k} role="radio" aria-checked={behind === k} className={behind === k ? "is-on" : ""} onClick={() => setBehind(k)}>
                    {n}
                  </button>
                ))}
              </div>
            </div>
            <div className="tte__room">
              <div ref={stage} className={`tte__stage ${behind === "clear" ? "is-clear" : ""}`} tabIndex={0} aria-label="The title. Arrow keys move the chosen part." onPointerDown={grab}>
                {behind === "camera" && <Scene />}
                <TitleParts title={t} row={row} parts={parts.current}>
                  {o && (
                    <div className="tte__sel" style={{ left: u(o.x), top: u(o.y), width: u(o.w), height: u(o.h) }}>
                      {l!.kind !== "text" && (["e", "s", "se"] as const).map((k) => <i key={k} className={`tte__h tte__h--${k}`} onPointerDown={(e) => resize(e, k)} />)}
                    </div>
                  )}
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
              {[...t.layers].reverse().map((x) => {
                const m = x[dir];
                return (
                  <div key={x.id} className={`tte__lane ${x.id === sel ? "is-current" : ""}`}>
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
                ["part", "Part"],
                ["names", "Names"],
                ["show", "Showing"],
              ] as const
            ).map(([k, n]) => (
              <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? "is-on" : ""} onClick={() => setTab(k)}>
                {n}
              </button>
            ))}
          </div>
          <div className="tte__scroll prop-group__body">
            {tab === "part" && !l && <p className="wp-note">Click a part on the picture or in the list to change it.</p>}
            {tab === "part" && l && (
              <>
                <div className="tte__parttop">
                  <input value={l.name} onChange={(e) => setL({ name: e.target.value })} aria-label="Name of this part" />
                  <button className="wp-icon-btn" title="Bring forward" aria-label="Bring forward" onClick={() => shift(1)}>
                    <Icon name="up" />
                  </button>
                  <button className="wp-icon-btn" title="Send back" aria-label="Send back" onClick={() => shift(-1)}>
                    <Icon name="down" />
                  </button>
                  <button
                    className="wp-icon-btn"
                    title="Copy this part"
                    aria-label="Copy this part"
                    onClick={() => {
                      const copy = { ...structuredClone(l), id: newId(), name: `${l.name} copy`, x: l.x + 30, y: l.y - 30 };
                      change({ ...t, layers: [...t.layers, copy] });
                      setSel(copy.id);
                    }}
                  >
                    <Icon name="duplicate" />
                  </button>
                  <button className="wp-icon-btn" title="Delete this part" aria-label="Delete this part" disabled={t.layers.length < 2} onClick={() => (change(removeLayer(t, l.id)), setSel(null))}>
                    <Icon name="trash" />
                  </button>
                </div>

                {l.kind === "text" && (
                  <>
                    <div className="tte__field">
                      <Select
                        label="Says"
                        value={saysOf(t, l)}
                        options={(
                          [
                            ["changes", "Words that change with every name"],
                            ["fixed", "Always the same words"],
                            ["score", "A score"],
                            ["countdown", "A countdown"],
                            ["clock", "The time now"],
                          ] as [Says, string][]
                        ).map(([value, label]) => ({ value, label }))}
                        onChange={(says) => change(setSays(t, l.id, says, row))}
                      />
                      {l.live?.kind === "clock" ? (
                        <Check label="With seconds" value={l.live.seconds} onChange={(seconds) => setL({ live: { kind: "clock", seconds } })} />
                      ) : l.live ? (
                        <>
                          <Select
                            label="Counts down"
                            value={l.live.to}
                            options={[
                              { value: "minutes", label: "From when it comes on" },
                              { value: "time", label: "To a time of day" },
                              { value: "timer", label: "With the timer in Live" },
                            ]}
                            onChange={(to) => setL({ live: { ...(l.live as Countdown), to } })}
                          />
                          {l.live.to === "minutes" && <Num label="Minutes" value={l.live.minutes} step={1} min={0.5} max={1440} onChange={(minutes) => setL({ live: { ...(l.live as Countdown), minutes: clamp(minutes, 0.1, 1440) } })} />}
                          {l.live.to === "time" && (
                            <label className="prop">
                              <span>Time</span>
                              <input type="time" value={l.live.at} onChange={(e) => e.target.value && setL({ live: { ...(l.live as Countdown), at: e.target.value } })} />
                            </label>
                          )}
                          {l.live.to === "timer" && <p className="wp-note">Start it with Timer at the top. With no timer running, this part is empty.</p>}
                        </>
                      ) : l.field != null ? (
                        <label className="prop">
                          <span>Called</span>
                          <input value={t.fields[l.field]} onChange={(e) => change({ ...t, fields: t.fields.map((f, i) => (i === l.field ? e.target.value : f)) })} />
                        </label>
                      ) : (
                        <label className="prop">
                          <span>Always says</span>
                          <input value={l.text ?? ""} onChange={(e) => setL({ text: e.target.value })} />
                        </label>
                      )}
                    </div>
                    <FontPicker value={l.font || "Noto Sans"} onChange={(font) => setL({ font })} />
                    <Num label="Size" value={l.size ?? 40} step={1} min={8} max={300} slide={[16, 140]} onChange={(size) => setL({ size: clamp(size, 8, 300) })} />
                    <Select label="Weight" value={l.weight ?? 400} options={[300, 400, 500, 600, 700, 800].map((w) => ({ value: w, label: { 300: "Light", 400: "Regular", 500: "Medium", 600: "Semibold", 700: "Bold", 800: "Heavy" }[w]! }))} onChange={(weight) => setL({ weight })} />
                    <Color label="Colour" value={l.color ?? "#ffffff"} onChange={(color) => setL({ color })} />
                    <Select
                      label="Across"
                      value={l.align || "left"}
                      options={[
                        { value: "left", label: "Left" },
                        { value: "center", label: "Centre" },
                        { value: "right", label: "Right" },
                      ]}
                      onChange={(align) => setL({ align })}
                    />
                    <div className="prop-row">
                      <Check label="Italic" value={!!l.italic} onChange={(italic) => setL({ italic })} />
                      <Check label="Capitals" value={!!l.capitals} onChange={(capitals) => setL({ capitals })} />
                    </div>
                    <Check label="Shadow" value={!!l.shadow} onChange={(shadow) => setL({ shadow })} />
                  </>
                )}

                {l.kind === "box" && (
                  <>
                    <Select
                      label="Filled with"
                      value={l.strips?.length ? "strips" : l.fill2 ? "two" : "one"}
                      options={[
                        { value: "one", label: "One colour" },
                        { value: "two", label: "Two colours, blended" },
                        { value: "strips", label: "Strips of colour" },
                      ]}
                      onChange={(v) => setL({ strips: v === "strips" ? ["#d9992b", "#1c6b78", "#b3342b", "#17130f"] : [], fill2: v === "two" ? "#0d1424" : null, angle: v === "two" ? 90 : l.angle })}
                    />
                    {!l.strips?.length && <Color label="Colour" value={l.fill ?? "#000000"} onChange={(fill) => setL({ fill })} />}
                    {l.fill2 && !l.strips?.length && (
                      <>
                        <Color label="Second colour" value={l.fill2} onChange={(fill2) => setL({ fill2 })} />
                        <Num label="Direction" value={l.angle ?? 90} step={15} min={0} max={360} suffix="°" onChange={(angle) => setL({ angle })} />
                      </>
                    )}
                    {!!l.strips?.length && (
                      <div className="prop">
                        <span>Strips</span>
                        <span className="tte__strips">
                          {l.strips.map((c, i) => (
                            <input key={i} type="color" value={c.slice(0, 7)} aria-label={`Strip ${i + 1}`} onChange={(e) => setL({ strips: l.strips!.map((x, j) => (j === i ? e.target.value : x)) })} />
                          ))}
                          {l.strips.length < 8 && (
                            <button className="wp-icon-btn" aria-label="Add a strip" title="Add a strip" onClick={() => setL({ strips: [...l.strips!, "#f6d27a"] })}>
                              <Icon name="plus" />
                            </button>
                          )}
                          {l.strips.length > 2 && (
                            <button className="wp-icon-btn" aria-label="Remove the last strip" title="Remove the last strip" onClick={() => setL({ strips: l.strips!.slice(0, -1) })}>
                              <Icon name="minus" />
                            </button>
                          )}
                        </span>
                      </div>
                    )}
                    <Num label="Round corners" value={l.round ?? 0} step={1} min={0} max={400} slide={[0, 90]} onChange={(round) => setL({ round: clamp(round, 0, 400) })} />
                    <Check label="Grows with the words on it" value={!!l.grow} onChange={(on) => change(setGrowing(t, l.id, on, row))} />
                  </>
                )}

                {l.kind === "image" && (
                  <div className="prop-buttons">
                    <LibraryPick label="Change picture" kind="image" onPick={(m) => setL({ src: libRef(m) })} />
                  </div>
                )}

                <label className="prop">
                  <span>Opacity</span>
                  <input type="range" min={0} max={100} value={Math.round((l.opacity ?? 1) * 100)} onChange={(e) => setL({ opacity: Number(e.target.value) / 100 })} />
                </label>
                <hr />
                <Select label="Comes in" value={l.in.how} options={COMES.map(([value, label]) => ({ value, label }))} onChange={(how) => (setL({ in: { ...l.in, how } }), play("in"))} />
                <Select label="Goes out" value={l.out.how} options={GOES.map(([value, label]) => ({ value, label }))} onChange={(how) => (setL({ out: { ...l.out, how } }), play("out"))} />
                <hr />
                <div className="prop-row">
                  <Num label="Left" value={l.x} step={1} onChange={(x) => setL({ x: clamp(x, -3000, 3000) })} />
                  <Num label="Top" value={l.y} step={1} onChange={(y) => setL({ y: clamp(y, -2000, 2000) })} />
                </div>
                <div className="prop-row">
                  {l.grow ? <Num label="Room around the words" value={l.grow.pad} step={2} min={0} onChange={(pad) => setL({ grow: { ...l.grow!, pad: clamp(pad, 0, 1500) } })} /> : <Num label={l.kind === "text" ? "Most width" : "Width"} value={l.w} step={1} min={1} onChange={(w) => setL({ w: clamp(w, 1, 4000) })} />}
                  <Num label="Height" value={l.h} step={1} min={1} onChange={(h) => setL({ h: clamp(h, 1, 2000) })} />
                </div>
              </>
            )}

            {tab === "names" &&
              (paste == null ? (
                <>
                  <div className="tte__nhead">
                    <span>{t.rows.length === 1 ? "1 name" : `${t.rows.length} names`}</span>
                    <button className="wp-btn" onClick={() => setPaste(textFromRows(t.rows))}>
                      Paste a list
                    </button>
                    <button className="wp-btn" onClick={() => (setCur(t.rows.length), change({ ...t, rows: [...t.rows, t.fields.map((_, i) => (t.numbers?.includes(i) ? "0" : ""))] }))}>
                      Add
                    </button>
                  </div>
                  {!t.fields.length && <p className="wp-note">No words of this title change. Choose some words and choose “Words that change with every name”.</p>}
                  {!t.rows.length && !!t.fields.length && <p className="wp-note">Type the names once, or paste them from Word or Excel. During the service you only click them.</p>}
                  <ol className="tte__rows">
                    {t.rows.map((r, i) => (
                      <li key={i} className={i === cur ? "is-current" : ""}>
                        <button className="wp-icon-btn" aria-label={`See ${r[0] || "this one"} on the picture`} title="See it on the picture" onClick={() => (setCur(i), play("in"))}>
                          <Icon name="play" />
                        </button>
                        <span>
                          {t.fields.map((f, k) => (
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
                    One person on each line, with a comma between: {t.fields.join(", ")}. Rows copied from Excel work as they are.
                  </p>
                  <textarea className="tte__paste" value={paste} rows={14} autoFocus onChange={(e) => setPaste(e.target.value)} aria-label="The list of names" placeholder={"Ama Boateng, Worship leader\nYaw Darko, Keyboard"} />
                  <div className="tte__nhead">
                    <button className="wp-btn wp-btn--primary" onClick={() => (change({ ...t, rows: rowsFromText(paste, Math.max(1, t.fields.length)) }), setCur(0), setPaste(null))}>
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
                <Check label="Song words on the lower third step aside for it" value={t.aside} onChange={(aside) => change({ ...t, aside })} />
                <hr />
                <strong className="tte__sub">Shows on</strong>
                {screens.map((s) => (
                  <Check key={s.role} label={s.name} value={to.includes(s.role)} onChange={(on) => change({ ...t, screens: on ? [...to, s.role] : to.filter((r) => r !== s.role).length ? to.filter((r) => r !== s.role) : to })} />
                ))}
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
