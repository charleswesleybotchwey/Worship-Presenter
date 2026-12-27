import { useEffect, useMemo, useRef, useState } from "react";
import { api, onSettingsChanged, type LiveState, type OutputConfig, type Title } from "../api";
import { askYes } from "../ask";
import { useNow } from "../Cues";
import { Icon } from "../Icon";
import { defaultLook } from "../live/outputs";
import { find as findIn } from "../match";
import { DESIGNS, type Design } from "./designs";
import { Scene } from "./Scene";
import { TitleParts, TitleStage, titleScreens, useTitles } from "./TitleView";

// The Titles tab of the library: the names, ready to click. A click brings one on; the
// same click takes it off; another name changes the words.

const same = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);

/** A design in small, with the part that matters in view. */
export function DesignPic({ d }: { d: Design }) {
  const [zoom, x, y] = d.look;
  return (
    <span className="ttl-pic" aria-hidden="true">
      <span className="ttl-pic__zoom" style={{ width: `${zoom * 100}%`, left: `${-(zoom - 1) * x}%`, top: `${-(zoom - 1) * y}%`, height: `${zoom * 100}%` }}>
        <TitleParts title={d} row={d.sample} />
      </span>
    </span>
  );
}

export function useScreens(): OutputConfig[] {
  const [all, setAll] = useState<OutputConfig[]>([]);
  useEffect(() => {
    const load = () => api.outputConfigs().then(setAll).catch(() => {});
    load();
    let off = () => {};
    let gone = false;
    onSettingsChanged(load).then((x) => (gone ? x() : (off = x)));
    return () => ((gone = true), off());
  }, []);
  return all.map((c) => ({ ...c, look: c.look || defaultLook(c.role) })).filter((c) => c.look !== "stage" && c.look !== "board");
}

export type TitleRequest = { id?: number; design?: string };

export function TitlesTab({ state, rehearsal, onEdit }: { state: LiveState | null; rehearsal: boolean; onEdit: (r: TitleRequest) => void }) {
  const on = state?.title ?? null;
  const all = useTitles(on?.id);
  const screens = useScreens();
  const [chosen, setChosen] = useState<number | null>(() => Number(localStorage.getItem("wp-title")) || null);
  const [q, setQ] = useState("");
  const [extra, setExtra] = useState<string[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const now = useNow(!!on?.until_ms, 200);
  const saving = useRef<Promise<unknown>>(Promise.resolve());
  const title = all?.find((t) => t.id === chosen) ?? all?.[0] ?? null;
  const pick = (id: number) => (setChosen(id), localStorage.setItem("wp-title", String(id)), setQ(""), setExtra([]));
  const rows = useMemo(() => (title ? findIn(title.rows.map((row, i) => ({ row, i })), q, (r) => r.row.join(" ")) : []), [title, q]);
  const run = (p: Promise<unknown>) => void p.then(() => setProblem(null)).catch((e) => setProblem(String(e instanceof Error ? e.message : e)));

  if (!all) return null;
  if (!all.length)
    return (
      <div className="ttab ttab--none">
        <p>
          <strong>Names on the lower third</strong>
          Choose a design, type your list of names once, then click a name during the service. It moves in over the picture and leaves again.
        </p>
        <div className="ttab__designs">
          {DESIGNS.map((d) => (
            <button key={d.key} onClick={() => onEdit({ design: d.key })}>
              <DesignPic d={d} />
              {d.name}
            </button>
          ))}
        </div>
      </div>
    );

  const t = title!;
  const live = on?.id === t.id;
  const to = titleScreens(t, screens);
  const show = (row: string[]) => {
    if (rehearsal) return setProblem("This is a rehearsal: titles stay off the screens.");
    run(live && same(on!.row, row) ? api.setTitle(null) : api.setTitle(t.id, row));
  };
  // one change after another, each on what the last one saved: two quick clicks both count
  const change = (p: (now: Title) => Partial<Title>) => {
    const next = saving.current.then(async () => {
      const now = (await api.titlesList()).find((x) => x.id === t.id);
      if (!now) throw new Error("That title was deleted.");
      const v = p(now);
      await api.titleSave({ ...now, ...v });
      // while it shows, a new screen or time counts from now
      if (live && ("screens" in v || "stay" in v)) await api.setTitle(t.id, on!.row);
    });
    saving.current = next.catch(() => {});
    run(next);
    return saving.current;
  };
  const words = t.fields.map((_, i) => (extra[i] ?? "").trim());
  const showNew = () => {
    if (!words.some(Boolean)) return;
    void change((now) => (now.rows.some((r) => same(r, words)) ? {} : { rows: [...now.rows, words] })).then(() => !(live && same(on!.row, words)) && show(words));
    setExtra([]);
  };
  // going live without reaching anyone is worse than saying so
  const nowhere = screens.length > 0 && !to.some((r) => screens.some((s) => s.role === r));

  return (
    <div className="ttab">
      <nav className="ttab__list" aria-label="Titles">
        {all.map((x) => (
          <button key={x.id} className={x.id === t.id ? "is-current" : ""} aria-pressed={x.id === t.id} onClick={() => pick(x.id!)} onDoubleClick={() => onEdit({ id: x.id! })}>
            <span>{x.name}</span>
            <em>{on?.id === x.id ? "Live" : x.rows.length || ""}</em>
          </button>
        ))}
        <button className="ttab__new" onClick={() => onEdit({})}>
          <Icon name="plus" /> New title
        </button>
      </nav>
      <div className="ttab__main">
        {t.rows.length > 12 && (
          <input className="wp-input ttab__find" type="search" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Escape" && q && (e.stopPropagation(), setQ(""))} placeholder="Find a name" aria-label="Find a name" />
        )}
        <div className="ttab__names" role="group" aria-label="Names">
          {rows.map(({ row, i }) => {
            const is = live && same(on!.row, row);
            const left = is && on!.until_ms ? Math.max(0, on!.until_ms - now) : null;
            return (
              <button key={i} className={is ? "is-on" : ""} aria-pressed={is} onClick={() => show(row)} title={is ? "On the screens. Click to send it out" : "Click to show"}>
                <strong>{row[0] || row.find(Boolean)}</strong>
                <span>{row.slice(1).filter(Boolean).join(", ")}</span>
                {left != null && t.stay && <i style={{ width: `${Math.min(100, (left / (t.stay * 1000)) * 100)}%` }} />}
              </button>
            );
          })}
          {!t.rows.length && <p className="wp-note">No names yet. Type one below, or press Edit to paste your whole list.</p>}
          {!!t.rows.length && !rows.length && <p className="wp-note">No name has those letters.</p>}
        </div>
        <form className="ttab__add" onSubmit={(e) => (e.preventDefault(), showNew())}>
          {t.fields.map((f, i) => (
            <input key={i} className="wp-input" placeholder={f} aria-label={f} value={extra[i] ?? ""} onChange={(e) => setExtra(t.fields.map((_, j) => (j === i ? e.target.value : extra[j] ?? "")))} />
          ))}
          <button className="wp-btn" type="submit" disabled={!words.some(Boolean)} title="Shows it, and keeps it in the list">
            Show now
          </button>
        </form>
      </div>
      <aside className="ttab__side">
        <div className="ttab__top">
        <div className="ttl-shot">
          <Scene />
          {live ? <TitleStage on={{ t, row: on!.row }} /> : <TitleParts title={t} row={t.rows[0] ?? DESIGNS[0].sample} />}
          {!live && <span className="ttl-shot__say">Not showing</span>}
        </div>
        <div className="ttab__acts">
          <button className="wp-btn" onClick={() => onEdit({ id: t.id! })}>
            <Icon name="edit" /> Edit
          </button>
          <button
            className="wp-icon-btn"
            aria-label={`Delete ${t.name}`}
            title="Delete this title and its names"
            onClick={async () => {
              if (await askYes(`Delete “${t.name}” and its ${t.rows.length === 1 ? "name" : `${t.rows.length} names`}?`)) run(api.titleDelete(t.id!));
            }}
          >
            <Icon name="trash" />
          </button>
        </div>
        </div>
        {(problem || nowhere) && <span className="ttab__bad" role="status">{problem ?? "Choose a screen: it shows nowhere now."}</span>}
        <div className="ttab__chips" role="group" aria-label="Shows on">
          <span>On</span>
          {screens.map((s) => {
            const is = to.includes(s.role);
            return (
              <button key={s.role} aria-pressed={is} className={is ? "is-on" : ""} onClick={() => void change((now) => { const at = titleScreens(now, screens); return { screens: at.includes(s.role) ? at.filter((r) => r !== s.role) : [...at, s.role] }; })} disabled={is && to.length === 1} title={is && to.length === 1 ? "The only screen it shows on: choose another first" : undefined}>
                {s.name}
              </button>
            );
          })}
        </div>
        <div className="ttab__chips" role="radiogroup" aria-label="Stays">
          <span>Stays</span>
          {[...new Set([5, 8, 15, ...(t.stay ? [t.stay] : [])])].sort((a, b) => a - b).map((n) => (
            <button key={n} role="radio" aria-checked={t.stay === n} className={t.stay === n ? "is-on" : ""} onClick={() => void change(() => ({ stay: n }))}>
              {n} s
            </button>
          ))}
          <button role="radio" aria-checked={t.stay == null} className={t.stay == null ? "is-on" : ""} onClick={() => void change(() => ({ stay: null }))}>
            Until I click
          </button>
        </div>
      </aside>
    </div>
  );
}

/** The line in the Live panel while a title is on, whichever tab is open. */
export function TitleLine({ state }: { state: LiveState | null | undefined }) {
  const on = state?.title;
  const now = useNow(!!on?.until_ms, 250);
  if (!on) return null;
  return (
    <div className="ttl-line" role="status">
      <span className="ttl-line__tag">Title</span>
      <strong>{on.row.filter(Boolean).join(", ") || "On the screens"}</strong>
      {on.until_ms != null && <span className="wp-num">leaves in {Math.max(0, Math.ceil((on.until_ms - now) / 1000))} s</span>}
      <button className="wp-btn" onClick={() => void api.setTitle(null)}>
        Send out
      </button>
    </div>
  );
}
