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

// The Titles card at the bottom right: the names, ready to click. A click brings one on; the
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
 *  Which one is chosen is remembered. */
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
export function TitleNames({ d }: { d: Desk }) {
  const { t, live, on, rows, numbers, show, run, now } = d;
  return (
    <div className={`tcard__names ${numbers.length ? "ttab__names--scores" : ""}`} role="group" aria-label="Names in the card">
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
export function TitleAdd({ d }: { d: Desk }) {
  const { t, extra, setExtra, numbers, typed, showNew } = d;
  if (!t.fields.length) return null;
  return (
    <form className="tcard__add" onSubmit={(e) => (e.preventDefault(), showNew())}>
      {t.fields.map((f, i) => t.pictures?.includes(i) ? (
        <span key={i} className={`ttab__photo ${extra[i] ? "is-on" : ""}`}>
          <LibraryPick label={extra[i] ? `${f} chosen` : f} kind="image" onPick={(m) => setExtra(t.fields.map((_, j) => (j === i ? libRef(m) : extra[j] ?? "")))} />
        </span>
      ) : (
        <input key={i} className="wp-input" inputMode={numbers.includes(i) ? "numeric" : undefined} placeholder={f} aria-label={f} value={extra[i] ?? ""} onChange={(e) => setExtra(t.fields.map((_, j) => (j === i ? (numbers.includes(i) ? e.target.value.replace(/\D/g, "").slice(0, 4) : e.target.value) : extra[j] ?? "")))} />
      ))}
      <button className="wp-btn" type="submit" disabled={!typed} title="Shows it, and keeps it in the list">
        Show
      </button>
    </form>
  );
}

/** Where the chosen title shows: Main, the lower third, or several at once. */
function TitleWhere({ d }: { d: Desk }) {
  const { to, screens, change } = d;
  return (
    <div className="ttab__chips tcard__where" role="group" aria-label="Shows on">
      <span>On</span>
      {screens.map((s) => {
        const is = to.includes(s.role);
        return (
          <button key={s.role} aria-pressed={is} className={is ? "is-on" : ""} onClick={() => void change((now) => { const at = titleScreens(now, screens); return { screens: at.includes(s.role) ? at.filter((r) => r !== s.role) : [...at, s.role] }; })} disabled={is && to.length === 1} title={is && to.length === 1 ? "The only screen it shows on: choose another first" : s.name}>
            {s.name}
          </button>
        );
      })}
    </div>
  );
}

/** What the chosen title is set to, in the card in place of its names. */
function TitleSettings({ d, onGone }: { d: Desk; onGone: () => void }) {
  const { t, change, run, setProblem } = d;
  const [reading, setReading] = useState(false);
  return (
    <div className="tcard__set" role="group" aria-label={`Settings of ${t.name}`}>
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
      {!!d.numbers.length && !!t.rows.length && (
        <div className="tcard__match">
          <span>Add another match</span>
          <TitleAdd d={d} />
        </div>
      )}
      <div className="tcard__acts">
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
        <OpenTitle d={d} onOpened={onGone} />
        <button
          className="wp-btn tcard__del"
          title="Delete this title and its names"
          onClick={async () => {
            if (await askYes(`Delete “${t.name}” and its ${t.rows.length === 1 ? "name" : `${t.rows.length} names`}?`)) run(api.titleDelete(t.id!).then(onGone));
          }}
        >
          <Icon name="trash" /> Delete “{t.name}”
        </button>
      </div>
    </div>
  );
}

/** A title that another church or computer saved to a file (.wptitle). */
function OpenTitle({ d, onOpened }: { d: Pick<Desk, "run" | "pick">; onOpened?: () => void }) {
  return (
    <button
      className="wp-btn"
      title="A title that another church or computer saved to a file (.wptitle)"
      onClick={async () => {
        const path = await pickTitleOpen();
        if (path) d.run(api.titleImport(path).then((x) => (d.pick(x.id), onOpened?.())));
      }}
    >
      <Icon name="import" /> Open a title file
    </button>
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
 *  shows, and where: Main, the lower third or both. How long it stays and the rest are behind its settings button. */
export function TitlesCard({ state, rehearsal, onEdit, onHide }: { state: LiveState | null; rehearsal: boolean; onEdit: (r: TitleRequest) => void; onHide: () => void }) {
  const d = useTitleDesk(state, rehearsal);
  const { all, on } = d;
  const [setting, setSetting] = useState(false);
  const set = setting && !!d.t;
  const other = on && d.t && on.id !== d.t.id ? all?.find((x) => x.id === on.id) : null;
  const time = on?.until_ms != null && d.t ? left(on.until_ms - d.now) : null;
  return (
    <aside className="tcard" aria-label="Titles card">
      <header className="tcard__head">
        {set ? (
          <button className="tcard__back" aria-label="Back to the names" onClick={() => setSetting(false)}>
            <Icon name="prev" /> Names
          </button>
        ) : (
          <h2>Titles</h2>
        )}
        <span className="wp-spacer" />
        {d.t && (
          <button className="wp-icon-btn" title={`Edit “${d.t.name}” and its names`} aria-label="Edit this title" onClick={() => onEdit({ id: d.t!.id! })}>
            <Icon name="edit" />
          </button>
        )}
        {d.t && (
          <button className={`wp-icon-btn ${set ? "is-on" : ""}`} title={set ? "Back to the names" : "How long it stays, open a title file, delete"} aria-label="Title settings" aria-pressed={set} onClick={() => setSetting(!set)}>
            <Icon name="settings" />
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
          <span className="tcard__start">
            <button className="wp-btn wp-btn--primary" onClick={() => onEdit({})}>
              See all {DESIGNS.length} designs
            </button>
            <OpenTitle d={d} />
          </span>
          {d.problem && <span className="ttab__bad" role="status">{d.problem}</span>}
          <div className="ttab__designs">
            {SOME.map((k) => DESIGNS.find((x) => x.key === k)!).map((x) => (
              <button key={x.key} onClick={() => onEdit({ design: x.key })}>
                <DesignPic d={x} />
                {x.name}
              </button>
            ))}
          </div>
        </div>
      )}
      {d.t && (
        <>
          <div className="tcard__pick">
            <span className="ttl-shot" aria-hidden="true">
              <Scene />
              {d.live ? <TickContext.Provider value={{ timer: state?.timer ?? null, countTo: on!.count_to_ms ?? null }}><TitleStage on={{ t: d.t, row: on!.row }} /></TickContext.Provider> : <TitleParts title={d.t} row={d.t.rows[0] ?? d.t.fields.map((f, i) => (d.t!.pictures?.includes(i) ? NO_PHOTO : f))} calm />}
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
          {(d.screens.length > 1 || d.nowhere) && <TitleWhere d={d} />}
          {(d.problem || d.nowhere) && <span className="ttab__bad" role="status">{d.problem ?? "It shows on no screen. Choose one above."}</span>}
          {set ? (
            <>
              <TitleSettings d={d} onGone={() => setSetting(false)} />
            </>
          ) : (
            <>
          {d.t.rows.length > 8 && (
            <input className="wp-input tcard__find" type="search" value={d.q} onChange={(e) => d.setQ(e.target.value)} onKeyDown={(e) => e.key === "Escape" && d.q && (e.stopPropagation(), d.setQ(""))} placeholder="Find a name" aria-label="Find a name in the card" />
          )}
              <TitleNames d={d} />
              {!(d.numbers.length && d.t.rows.length) && <TitleAdd d={d} />}
            </>
          )}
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
