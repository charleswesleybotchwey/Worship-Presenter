import { fromSheet, sheetName } from "./sheet";
import { useEffect, useMemo, useRef, useState } from "react";
import { api, onSettingsChanged, pickTitleOpen, type LiveState, type OutputConfig, type Title } from "../api";
import { askYes } from "../ask";
import { fmtLeft, useNow } from "../Cues";
import { Icon } from "../Icon";
import { defaultLook } from "../live/outputs";
import { find as findIn } from "../match";
import { DESIGNS, type Design } from "./designs";
import { Scene } from "./Scene";
import { ownCountdown } from "./edit";
import { lineName, moveLayer } from "./motion";
import { LibraryPick, libRef } from "../theme/ThemeEditor";
import { NO_PHOTO, TickContext, TitleParts, TitleStage, titleScreens, useTitles } from "./TitleView";

// The Titles tab of the library: the names, ready to click. A click brings one on; the
// same click takes it off; another name changes the words.

const kept = () => Number(localStorage.getItem("wp-title")) || null;

/** A line's words, without its pictures. */
const wordsIn = (t: Title, row: string[]) => row.filter((x, i) => x && !t.pictures?.includes(i));
const same = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);

/** A design in small, with the part that matters in view. */
export function DesignPic({ d, scene }: { d: Pick<Design, "layers" | "sample" | "look">; scene?: boolean }) {
  const [zoom, x, y] = d.look;
  const parts = useRef(new Map<string, HTMLElement>());
  const running = useRef<Animation[]>([]);
  // under the pointer, it comes in as it would on the screens
  const play = () => {
    running.current.forEach((a) => a.cancel());
    running.current = d.layers.flatMap((l) => {
      const el = parts.current.get(l.id);
      return el ? moveLayer(el, l, "in") : [];
    });
  };
  return (
    <span className="ttl-pic" aria-hidden="true" onPointerEnter={play}>
      {scene && <Scene />}
      <span className="ttl-pic__zoom" style={{ width: `${zoom * 100}%`, left: `${-(zoom - 1) * x}%`, top: `${-(zoom - 1) * y}%`, height: `${zoom * 100}%` }}>
        <TitleParts title={d} row={d.sample} parts={parts.current} calm />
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

/** The first few, shown while there is no title yet. */
const SOME = ["gold-edge", "white-card", "kente-edge", "round-photo", "slanted-pair", "serif-line", "verse-card", "sermon-title", "event-date", "momo", "scoreboard", "starting-soon"];

export type TitleRequest = { id?: number; design?: string };

/** The titles as the operator works them: which one is chosen, its names, and showing them.
 *  The tab and the card at the bottom right share it, and the choice. */
export function useTitleDesk(state: LiveState | null, rehearsal: boolean) {
  const on = state?.title ?? null;
  const all = useTitles(on?.id);
  const screens = useScreens();
  const [chosen, setChosen] = useState<number | null>(kept);
  const [q, setQ] = useState("");
  const [extra, setExtra] = useState<string[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const now = useNow(!!on?.until_ms, 200);
  const saving = useRef<Promise<unknown>>(Promise.resolve());
  const title = all?.find((t) => t.id === chosen) ?? all?.[0] ?? null;
  const pick = (id: number) => (localStorage.setItem("wp-title", String(id)), setChosen(id), setQ(""), setExtra([]), window.dispatchEvent(new Event("wp-title-chosen")));
  useEffect(() => {
    const f = () => setChosen((c) => (c === kept() ? c : (setQ(""), setExtra([]), kept())));
    window.addEventListener("wp-title-chosen", f);
    return () => window.removeEventListener("wp-title-chosen", f);
  }, []);
  const rows = useMemo(() => (title ? findIn(title.rows.map((row, i) => ({ row, i })), q, (r) => wordsIn(title, r.row).join(" ")) : []), [title, q]);
  const run = (p: Promise<unknown>) => void p.then(() => setProblem(null)).catch((e) => setProblem(String(e instanceof Error ? e.message : e)));
  if (!all || !title) return { all, on, screens, pick, run, problem, setProblem, t: null };
  const t = title;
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
  const numbers = t.numbers ?? [];
  const words = t.fields.map((_, i) => (extra[i] ?? "").trim() || (numbers.includes(i) ? "0" : ""));
  const typed = words.some((w, i) => w && !numbers.includes(i) && !t.pictures?.includes(i));
  const showNew = () => {
    if (!typed) return;
    void change((now) => (now.rows.some((r) => same(r, words)) ? {} : { rows: [...now.rows, words] })).then(() => !(live && same(on!.row, words)) && show(words));
    setExtra([]);
  };
  // going live without reaching anyone is worse than saying so
  const nowhere = screens.length > 0 && !to.some((r) => screens.some((s) => s.role === r));
  return { all, on, screens, pick, run, problem, setProblem, t, live, to, rows, q, setQ, extra, setExtra, now, numbers, typed, show, change, showNew, nowhere };
}
type Desk = Extract<ReturnType<typeof useTitleDesk>, { t: Title }>;

/** The names of the chosen title: a click brings one on, the same click takes it off. */
export function TitleNames({ d, card }: { d: Desk; card?: boolean }) {
  const { t, live, on, rows, numbers, show, run, now } = d;
  return (
    <div className={`${card ? "tcard__names" : "ttab__names"} ${numbers.length ? "ttab__names--scores" : ""}`} role="group" aria-label={card ? "Names in the card" : "Names"}>
      {!t.fields.length && (
        <button className={live ? "is-on" : ""} aria-pressed={live} onClick={() => show([])} title={live ? "On the screens. Click to send it out" : "Click to show"}>
          <strong>{t.name}</strong>
          <span>{live ? "Click to send it out" : "Click to show"}</span>
        </button>
      )}
      {!!numbers.length &&
        rows.map(({ row, i }) => {
          const is = live && same(on!.row, row);
          return (
            <div key={i} className={`ttab__score ${is ? "is-on" : ""}`} role="group" aria-label={lineName(t, row)}>
              <button className="ttab__match" aria-pressed={is} onClick={() => show(row)} title={is ? "On the screens. Click to send it out" : "Click to show"}>
                <strong>{lineName(t, row).replace(/, /g, " and ") || "Score"}</strong>
                <span>{is ? "On the screens" : "Click to show"}</span>
              </button>
              {numbers.map((f) => (
                <span key={f} className="ttab__num" role="group" aria-label={t.fields[f]}>
                  <em>{(f > 0 && !numbers.includes(f - 1) && row[f - 1]) || t.fields[f]}</em>
                  <button aria-label={`${t.fields[f]} down`} onClick={() => run(api.titleScore(t.id!, i, f, -1))} disabled={!Number(row[f])}>
                    <Icon name="minus" />
                  </button>
                  <output>{row[f] || 0}</output>
                  <button aria-label={`${t.fields[f]} up`} onClick={() => run(api.titleScore(t.id!, i, f, 1))}>
                    <Icon name="plus" />
                  </button>
                </span>
              ))}
              <button
                className="ttab__zero"
                disabled={numbers.every((f) => !Number(row[f]))}
                onClick={() => run(numbers.reduce((p, f) => p.then(() => api.titleScore(t.id!, i, f, null, 0)), Promise.resolve()))}
              >
                Set to 0
              </button>
            </div>
          );
        })}
      {!numbers.length && rows.map(({ row, i }) => {
        const is = live && same(on!.row, row);
        const left = is && on!.until_ms ? Math.max(0, on!.until_ms - now) : null;
        return (
          <button key={i} className={is ? "is-on" : ""} aria-pressed={is} onClick={() => show(row)} title={is ? "On the screens. Click to send it out" : "Click to show"}>
            <strong>{wordsIn(t, row)[0] ?? "Photo"}</strong>
            <span>{wordsIn(t, row).slice(1).join(", ")}</span>
            {left != null && t.stay && <i style={{ width: `${Math.min(100, (left / (t.stay * 1000)) * 100)}%` }} />}
          </button>
        );
      })}
      {!t.rows.length && !!t.fields.length && <p className="wp-note">No names yet. Type one below, or press Edit to paste your whole list.</p>}
      {!!t.rows.length && !rows.length && <p className="wp-note">No name has those letters.</p>}
    </div>
  );
}

/** Typed once: it shows, and is kept in the list. */
export function TitleAdd({ d, card }: { d: Desk; card?: boolean }) {
  const { t, extra, setExtra, numbers, typed, showNew } = d;
  // a new match is typed in the tab: the card keeps the room for the scores
  if (!t.fields.length || (card && numbers.length && t.rows.length)) return null;
  return (
    <form className={card ? "tcard__add" : "ttab__add"} onSubmit={(e) => (e.preventDefault(), showNew())}>
      {t.fields.map((f, i) => t.pictures?.includes(i) ? (
        <span key={i} className={`ttab__photo ${extra[i] ? "is-on" : ""}`}>
          <LibraryPick label={extra[i] ? `${f} chosen` : f} kind="image" onPick={(m) => setExtra(t.fields.map((_, j) => (j === i ? libRef(m) : extra[j] ?? "")))} />
        </span>
      ) : (
        <input key={i} className="wp-input" inputMode={numbers.includes(i) ? "numeric" : undefined} placeholder={f} aria-label={f} value={extra[i] ?? ""} onChange={(e) => setExtra(t.fields.map((_, j) => (j === i ? (numbers.includes(i) ? e.target.value.replace(/\D/g, "").slice(0, 4) : e.target.value) : extra[j] ?? "")))} />
      ))}
      <button className="wp-btn" type="submit" disabled={!typed} title="Shows it, and keeps it in the list">
        {card ? "Show" : "Show now"}
      </button>
    </form>
  );
}

export function TitlesTab({ state, rehearsal, onEdit }: { state: LiveState | null; rehearsal: boolean; onEdit: (r: TitleRequest) => void }) {
  const desk = useTitleDesk(state, rehearsal);
  const [reading, setReading] = useState(false);
  const { all, on, screens, pick, run, problem, setProblem } = desk;

  if (!all) return null;
  if (!desk.t)
    return (
      <div className="ttab ttab--none">
        <p>
          <strong>Names, verses, notices and countdowns over the picture</strong>
          Choose a design, type your list once, then click a line during the service. It moves in and leaves again.
        </p>
        <span className="ttab__more">
        <button className="wp-btn wp-btn--primary" onClick={() => onEdit({})}>
          See all {DESIGNS.length} designs
        </button>
        <button className="wp-btn ttab__open" onClick={async () => { const path = await pickTitleOpen(); if (path) run(api.titleImport(path).then((x) => pick(x.id))); }}>
          <Icon name="import" /> Open a title file
        </button>
        </span>
        <div className="ttab__designs">
          {SOME.map((k) => DESIGNS.find((d) => d.key === k)!).map((d) => (
            <button key={d.key} onClick={() => onEdit({ design: d.key })}>
              <DesignPic d={d} />
              {d.name}
            </button>
          ))}
        </div>
        {problem && <span className="ttab__bad" role="status">{problem}</span>}
      </div>
    );

  const { t, live, to, q, setQ, change, nowhere } = desk;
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
        <button
          className="ttab__new"
          title="A title that another church or computer saved to a file (.wptitle)"
          onClick={async () => {
            const path = await pickTitleOpen();
            if (path) run(api.titleImport(path).then((x) => pick(x.id)));
          }}
        >
          <Icon name="import" /> Open a title file
        </button>
      </nav>
      <div className="ttab__main">
        {t.rows.length > 12 && (
          <input className="wp-input ttab__find" type="search" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Escape" && q && (e.stopPropagation(), setQ(""))} placeholder="Find a name" aria-label="Find a name" />
        )}
        <TitleNames d={desk} />
        <TitleAdd d={desk} />
      </div>
      <aside className="ttab__side">
        <div className="ttab__top">
        <div className="ttl-shot">
          <Scene />
          {live ? <TickContext.Provider value={{ timer: state?.timer ?? null, countTo: on!.count_to_ms ?? null }}><TitleStage on={{ t, row: on!.row }} /></TickContext.Provider> : <TitleParts title={t} row={t.rows[0] ?? t.fields.map((f, i) => (t.pictures?.includes(i) ? NO_PHOTO : f))} />}
          {!live && <span className="ttl-shot__say">Not showing</span>}
        </div>
        <div className="ttab__acts">
          <button className="wp-btn" onClick={() => onEdit({ id: t.id! })}>
            <Icon name="edit" /> Edit
          </button>
          {t.sheet && (
            <button
              className="wp-btn"
              disabled={reading}
              title={`Read the names again from ${sheetName(t.sheet)}`}
              onClick={async () => {
                setReading(true);
                setProblem(null);
                try {
                  const cells = await api.tableRead(t.sheet!.at);
                  await change((now) => {
                    const rows = now.sheet ? fromSheet(now, cells, now.sheet) : [];
                    if (!rows.length) throw new Error("The sheet has no names in those columns now. The list was left as it is.");
                    return { rows };
                  });
                } catch (e) {
                  setProblem(String(e instanceof Error ? e.message : e));
                } finally {
                  setReading(false);
                }
              }}
            >
              <Icon name="loop" /> {reading ? "Reading…" : "Update the names"}
            </button>
          )}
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
          {ownCountdown(t) && (
            <button role="radio" aria-checked={!!t.ends} className={t.ends ? "is-on" : ""} onClick={() => void change(() => ({ ends: true, stay: null }))}>
              Until 0:00
            </button>
          )}
          {[...new Set([5, 8, 15, ...(t.stay ? [t.stay] : [])])].sort((a, b) => a - b).map((n) => (
            <button key={n} role="radio" aria-checked={t.stay === n} className={t.stay === n ? "is-on" : ""} onClick={() => void change(() => ({ stay: n, ends: false }))}>
              {n} s
            </button>
          ))}
          <button role="radio" aria-checked={t.stay == null && !t.ends} className={t.stay == null && !t.ends ? "is-on" : ""} onClick={() => void change(() => ({ stay: null, ends: false }))}>
            Until I click
          </button>
        </div>
      </aside>
    </div>
  );
}

const left = (ms: number) => (ms > 60_000 ? fmtLeft(ms) : `${Math.max(0, Math.ceil(ms / 1000))} s`);

/** The line in the Live panel while a title is on, whichever tab is open. */
export function TitleLine({ state }: { state: LiveState | null | undefined }) {
  const on = state?.title;
  const now = useNow(!!on?.until_ms, 250);
  if (!on) return null;
  return (
    <div className="ttl-line" role="status">
      <span className="ttl-line__tag">Title</span>
      <strong>{on.row.filter((x) => x && !x.startsWith("media:")).join(", ") || "On the screens"}</strong>
      {on.until_ms != null && <span className="wp-num">leaves in {left(on.until_ms - now)}</span>}
      <button className="wp-btn" onClick={() => void api.setTitle(null)}>
        Send out
      </button>
    </div>
  );
}

/** Titles at the bottom right, under Live: one click brings a name on, whatever the library
 *  shows. Making and setting up titles stays in the Titles tab. */
export function TitlesCard({ state, rehearsal, onEdit, onHide }: { state: LiveState | null; rehearsal: boolean; onEdit: (r: TitleRequest) => void; onHide: () => void }) {
  const d = useTitleDesk(state, rehearsal);
  const { all, on } = d;
  const other = on && d.t && on.id !== d.t.id ? all?.find((x) => x.id === on.id) : null;
  const time = on?.until_ms != null && d.t ? left(on.until_ms - d.now) : null;
  return (
    <aside className="tcard" aria-label="Titles card">
      <header className="tcard__head">
        <h2>Titles</h2>
        <span className="wp-spacer" />
        {d.t && (
          <button className="wp-icon-btn" title={`Edit “${d.t.name}” and its names`} aria-label="Edit this title" onClick={() => onEdit({ id: d.t!.id! })}>
            <Icon name="edit" />
          </button>
        )}
        <button className="wp-icon-btn" title="Make a new title" aria-label="Make a new title" onClick={() => onEdit({})}>
          <Icon name="plus" />
        </button>
        <button className="wp-icon-btn" title="Hide this card. The strip at the right edge brings it back" aria-label="Hide the titles card" onClick={onHide}>
          <Icon name="caretright" />
        </button>
      </header>
      {all && !d.t && (
        <div className="tcard__none">
          <p className="wp-note">Names, verses and notices over the picture. Choose a design, type your list once, then click a name here during the service.</p>
          <button className="wp-btn wp-btn--primary" onClick={() => onEdit({})}>
            Choose a design
          </button>
        </div>
      )}
      {d.t && (
        <>
          <div className="tcard__pick">
            <span className="ttl-shot" aria-hidden="true">
              <Scene />
              <TitleParts title={d.t} row={(d.live ? on!.row : d.t.rows[0]) ?? d.t.fields.map((f, i) => (d.t!.pictures?.includes(i) ? NO_PHOTO : f))} calm />
            </span>
            <span className="tcard__which">
              <select className="wp-input" aria-label="Which title" value={d.t.id!} onChange={(e) => d.pick(Number(e.target.value))}>
                {all!.map((x) => (
                  <option key={x.id} value={x.id!}>
                    {x.name}
                  </option>
                ))}
              </select>
              {on ? (
                <button className="tcard__out" onClick={() => d.run(api.setTitle(null))} title={other ? `“${other.name}” is on the screens` : "Take the title off the screens"}>
                  Send out{other ? <em> · {other.name}</em> : time ? <em> · {time}</em> : null}
                </button>
              ) : (
                <span className="wp-note">Not showing</span>
              )}
            </span>
          </div>
          {(d.problem || d.nowhere) && <span className="ttab__bad" role="status">{d.problem ?? "It shows on no screen. Choose one in the Titles tab."}</span>}
          {d.t.rows.length > 8 && (
            <input className="wp-input tcard__find" type="search" value={d.q} onChange={(e) => d.setQ(e.target.value)} onKeyDown={(e) => e.key === "Escape" && d.q && (e.stopPropagation(), d.setQ(""))} placeholder="Find a name" aria-label="Find a name in the card" />
          )}
          <TitleNames d={d} card />
          <TitleAdd d={d} card />
        </>
      )}
    </aside>
  );
}

/** The card put away: a strip at the edge, red while a title is on. */
export function TitlesStrip({ on, onShow }: { on: boolean; onShow: () => void }) {
  return (
    <button className={`tstrip ${on ? "is-on" : ""}`} onClick={onShow} title={on ? "A title is on the screens. Click to open the titles card" : "Open the titles card"} aria-label="Open the titles card">
      <Icon name="prev" />
      <span>Titles</span>
    </button>
  );
}
