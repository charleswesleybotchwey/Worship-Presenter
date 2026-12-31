import { booksFor, songFor, toChapter } from "../../complete";
import { useThemes } from "../../theme/store";
import { KeptPane, useKept } from "../../ui/kept";
import { CompleteInput } from "../../ui/CompleteInput";
import { useBooks } from "../../useBooks";
import { ColumnMenu, SONG_COLUMNS, songGrid, useSongColumns, type SongColumn } from "./columns";
import { TreeGap } from "../../ui/TreeGap";
import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { markParts } from "../../match";
import { inServiceNote } from "../../inService";
import { askYes, askText, tell } from "../../ask";
import { pickFolder, pickThemeOpen, pickThemeSave, type ForeignDesign, type ItemCollection } from "../../api";
import { ForeignThemeImport } from "../../theme/ForeignThemeImport";
import { ThemeRules } from "../../theme/ThemeRules";
import { BibleStore } from "../../BibleStore";
import { SmartCollection } from "./SmartCollection";
import { Gallery } from "../../theme/Gallery";
import { recolorToBrand } from "../../theme/brand";
import { api, type ChapterView, type VerseHit, type MediaItem, type ProgramItem, type SongRow, type SongScope, type SongTree, type Version } from "../../api";
import { Icon } from "../../Icon";
import { MediaLibrary } from "../../MediaLibrary";
import { DRAG_TYPE, dragItem, useGoLive } from "../../dnd";
import { PopupMenu, type MenuEntry } from "../../PopupMenu";
import { printChordChart, printSongWords } from "../../print";
import { AnnouncementList, ContextMenu } from "../service/panes";
import { langName } from "../../languages";
import { onListKey } from "../../listKeys";
import { SAMPLE as THEME_SAMPLES } from "../../theme/samples";
import { ThemeView } from "../../theme/ThemeView";
import { KIND_NAMES, type ThemeKind, type ThemeRow } from "../../theme/types";
import type { Deck } from "../../api";

// The library across the bottom of the window, as in EasyWorship: tabs, a folder
// tree on the left, a sortable table on the right. Choosing never transmits:
// a click previews, double-click previews, drag puts an item in the schedule.

export type LibTab = "songs" | "scripture" | "media" | "presentations" | "themes";

export { DRAG_TYPE } from "../../dnd";
const ROW_H = 28;

/** Puts text on the Windows clipboard (falls back to the older copy command). */
async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const t = document.createElement("textarea");
    t.value = text;
    document.body.appendChild(t);
    t.select();
    document.execCommand("copy");
    t.remove();
  }
}

/** Draws only the rows in view, so 5,000 songs scroll smoothly. */
function useWindow(count: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [range, setRange] = useState({ from: 0, to: 60 });
  const update = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const from = Math.max(0, Math.floor(el.scrollTop / ROW_H) - 10);
    setRange({ from, to: Math.min(count, from + Math.ceil(el.clientHeight / ROW_H) + 20) });
  }, [count]);
  useEffect(update, [update]);
  return { ref, range, onScroll: update };
}

// ---------- Songs ----------

type Sort = { col: "number" | "title" | "first_line" | "langs" | "author" | "copyright"; dir: 1 | -1 };

const LANG_NAMES = new Proxy({} as Record<string, string>, { get: (_t, k: string) => langName(k) });
const langNames = (l: string[]) => l.map((x) => LANG_NAMES[x] ?? x.toUpperCase()).join(" + ");

function SongsTab({
  searchRef,
  version,
  onPreview,
  onAdd,
  onEdit,
  onNew,
  liveSong,
  previewSong,
}: {
  searchRef: React.RefObject<HTMLInputElement>;
  version: number;
  onPreview: (i: ProgramItem, start?: string) => void;
  onAdd: (i: ProgramItem) => void;
  onEdit: (id: number) => void;
  onNew: () => void;
  /** the song on the screens, and the one in Preview (as EasyWorship marks them) */
  liveSong?: number | null;
  previewSong?: number | null;
}) {
  const live = useGoLive();
  const [tree, setTree] = useState<SongTree | null>(null);
  const [scope, setScope] = useKept<SongScope>("songs.scope", { kind: "all" });
  const [open, setOpen] = useKept("songs.open", { collections: true, mine: true });
  const [q, setQ] = useKept("songs.q", "");
  const [rows, setRows] = useKept<SongRow[]>("songs.rows", []);
  const [sort, setSort] = useKept<Sort | null>("songs.sort", null);
  const [sel, setSel] = useKept<number | null>("songs.sel", null);
  // several songs at once: Ctrl+click adds or removes one, Shift+click takes a range
  const [multi, setMulti] = useState<Set<number>>(new Set());
  const anchorIdx = useRef<number | null>(null);
  const picked = (id: number) => multi.has(id) || (multi.size === 0 && sel === id);
  const [menu, setMenu] = useState<{ x: number; y: number; row?: SongRow; folder?: { id: number; name: string; smart?: boolean } } | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [columns, setColumns] = useSongColumns();
  const [columnsAt, setColumnsAt] = useState<{ x: number; y: number } | null>(null);
  const closeColumns = useCallback(() => setColumnsAt(null), []);
  const shows = (c: SongColumn) => columns.includes(c);
  const [bump, setBump] = useState(0);

  useEffect(() => {
    api.songTree().then(setTree).catch(() => {});
  }, [version, bump]);
  useEffect(() => {
    // an older search that answers late must not replace the newer one's songs
    let gone = false;
    const t = setTimeout(() => api.browseSongs(scope, q).then((r) => gone || setRows(r)).catch(() => gone || setRows([])), 120);
    return () => ((gone = true), clearTimeout(t));
  }, [scope, q, version, bump]);

  const sorted = useMemo(() => {
    if (!sort) return rows;
    const k = (r: SongRow) => (sort.col === "number" ? r.sort_key : sort.col === "langs" ? langNames(r.langs) : (r[sort.col] ?? "").toLowerCase());
    return [...rows].sort((a, b) => (k(a) < k(b) ? -sort.dir : k(a) > k(b) ? sort.dir : 0));
  }, [rows, sort]);
  const win = useWindow(sorted.length);
  const filled = useMemo(() => songFor(q, rows), [q, rows]);

  const item = (r: SongRow): ProgramItem => ({ kind: "song", song_id: r.id, title: r.title });
  const scopeKey = scope.kind === "all" ? "all" : scope.kind === "hymnal" ? `hymnal:${scope.code}` : `mine:${scope.id}`;
  // "mine:3", or "mine:3:smart" for a collection kept by rules
  const mineId = (key: string) => parseInt(key.slice(5), 10);
  const pick = (key: string) => setScope(key === "all" ? { kind: "all" } : key.startsWith("hymnal:") ? { kind: "hymnal", code: key.slice(7) } : { kind: "mine", id: mineId(key) });
  const [smartEdit, setSmartEdit] = useState<{ id: number | null; name: string } | null>(null);
  const head = (col: Sort["col"], label: string) => (
    <button className="lt-th" onClick={() => setSort(sort?.col === col ? (sort.dir === 1 ? { col, dir: -1 } : null) : { col, dir: 1 })} aria-sort={sort?.col === col ? (sort.dir === 1 ? "ascending" : "descending") : "none"}>
      {label} {sort?.col === col && <Icon name={sort.dir === 1 ? "caretup" : "caret"} />}
    </button>
  );
  const act = async (f: () => Promise<unknown>, ok?: string) => {
    try {
      await f();
      setNote(ok ?? null);
      setBump((b) => b + 1);
    } catch (e) {
      setNote(String(e instanceof Error ? e.message : e));
    }
  };

  return (
    <div className="lt" style={{ "--song-cols": songGrid(columns) } as React.CSSProperties}>
      <aside className="lt-tree" aria-label="Song folders">
        <label className="wp-search lt-search">
          <Icon name="search" />
          <CompleteInput
            ref={searchRef}
            value={q}
            fill={filled?.full}
            placeholder="Title, a line, MHB 50 or 50"
            title="Words in any order, in any language; spelling slips are fine"
            aria-label="Search songs"
            onValue={setQ}
            onKey={(e, full) => {
              // the song filled in, else the first of the list
              const s = full !== q && filled ? filled.song : sorted[0];
              if (e.key === "Enter" && s) e.preventDefault(), setQ(full), setSel(s.id), onPreview(item(s));
            }}
          />
        </label>
        <div className="lt-group">Songs</div>
        <button className={`lt-node ${scopeKey === "all" ? "is-selected" : ""}`} onClick={() => pick("all")}>
          <Icon name="note" /> All songs <span className="lt-count">{tree?.all ?? ""}</span>
        </button>
        <button className="lt-group lt-group--btn" onClick={() => setOpen({ ...open, collections: !open.collections })} aria-expanded={open.collections}>
          <Icon name={open.collections ? "caret" : "caretright"} /> Collections
        </button>
        {open.collections &&
          tree?.collections.map((f) => (
            <button key={f.key} className={`lt-node lt-node--sub ${scopeKey === f.key ? "is-selected" : ""}`} onClick={() => pick(f.key)} title={f.name}>
              <span className="lt-node__name">{f.name}</span> <span className="lt-count">{f.count}</span>
            </button>
          ))}
        <div className="lt-grouprow">
          <button className="lt-group lt-group--btn" onClick={() => setOpen({ ...open, mine: !open.mine })} aria-expanded={open.mine}>
            <Icon name={open.mine ? "caret" : "caretright"} /> My collections {tree?.mine.length ? <span className="lt-count">{tree.mine.length}</span> : null}
          </button>
          <button
            className="wp-icon-btn lt-grouprow__add"
            aria-label="New collection"
            title="New collection"
            onClick={async () => {
              const name = await askText("Name for the new collection", "Sunday favourites");
              if (name?.trim()) void act(() => api.collectionCreate(name), `Collection “${name.trim()}” made. Right-click songs to add them, or drag them onto it.`);
            }}
          >
            <Icon name="plus" />
          </button>
        </div>
        {open.mine && (
          <>
            {tree?.mine.map((f) => (
              <button
                key={f.key}
                className={`lt-node lt-node--sub ${scopeKey === `mine:${mineId(f.key)}` ? "is-selected" : ""}`}
                onClick={() => pick(f.key)}
                onContextMenu={(e) => (e.preventDefault(), setMenu({ x: e.clientX, y: e.clientY, folder: { id: mineId(f.key), name: f.name, smart: f.key.endsWith(":smart") } }))}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  if (f.key.endsWith(":smart")) return void act(async () => undefined, `“${f.name}” fills itself from its rules: right-click it → Edit rules.`);
                  const raw = e.dataTransfer.getData(DRAG_TYPE);
                  const v = raw ? (JSON.parse(raw) as ProgramItem | ProgramItem[]) : null;
                  const ids = (Array.isArray(v) ? v : v ? [v] : []).flatMap((it) => (it.kind === "song" ? [it.song_id] : []));
                  if (ids.length) void act(() => api.collectionAdd(mineId(f.key), ids), `Added to “${f.name}”.`);
                }}
                title={f.key.endsWith(":smart") ? `${f.name}: a smart collection (the songs matching its rules)` : `${f.name}: right-click to rename, edit or remove; drop songs here to add them`}
              >
                {f.key.endsWith(":smart") && <span aria-hidden="true" className="lt-node__mark"><Icon name="settings" /></span>}
                <span className="lt-node__name">{f.name}</span> <span className="lt-count">{f.count}</span>
              </button>
            ))}
            {!tree?.mine.length && <p className="lt-empty">Your own lists of songs: Christmas, Easter, the youth service… Click + to make one.</p>}
            <button className="lt-node lt-node--sub lt-node--add" onClick={() => setSmartEdit({ id: null, name: "Wesley hymns" })} title="A collection that fills itself: songs matching rules you set">
              + Smart collection
            </button>
            {smartEdit && (
              <SmartCollection
                id={smartEdit.id}
                name={smartEdit.name}
                onClose={() => setSmartEdit(null)}
                onSaved={() => (setSmartEdit(null), void act(async () => undefined, "Collection saved."))}
              />
            )}
          </>
        )}
      </aside>
      <TreeGap />
      <div className="lt-main">
        <div className="lt-header lt-header--songs" role="row" title="Click to sort. Right-click to choose the columns" onContextMenu={(e) => (e.preventDefault(), setColumnsAt({ x: e.clientX, y: e.clientY }))}>
          {SONG_COLUMNS.filter((c) => shows(c.id)).map((c) => (
            <Fragment key={c.id}>{head(c.id, c.label)}</Fragment>
          ))}
        </div>
        <div
          className="lt-body"
          ref={win.ref}
          onScroll={win.onScroll}
          role="grid"
          aria-rowcount={sorted.length}
          aria-multiselectable
          tabIndex={0}
          onKeyDown={onListKey({
            ids: sorted.map((x) => x.id),
            sel,
            multi,
            setSel,
            setMulti,
            anchor: anchorIdx,
            onOpen: (id) => {
              const r = sorted.find((x) => x.id === id);
              if (r) onPreview(item(r));
            },
            onAdd: (ids) => sorted.filter((x) => ids.includes(x.id)).forEach((r) => onAdd(item(r))),
            onDelete: async (ids) => {
              const names = sorted.filter((x) => ids.includes(x.id)).map((x) => x.title);
              if (!await askYes(ids.length === 1 ? `Delete “${names[0]}” from the library? A backup is made first.${inServiceNote("song", ids)}` : `Delete these ${ids.length} songs from the library? A backup is made first.${inServiceNote("song", ids)}`)) return;
              void act(async () => {
                await api.backupNow();
                for (const id of ids) await api.deleteSong(id);
                setMulti(new Set());
              }, ids.length === 1 ? `“${names[0]}” deleted.` : `${ids.length} songs deleted.`);
            },
            reveal: (i) => {
              const el = win.ref.current;
              if (!el) return;
              if (i * ROW_H < el.scrollTop) el.scrollTop = i * ROW_H;
              else if ((i + 1) * ROW_H > el.scrollTop + el.clientHeight) el.scrollTop = (i + 1) * ROW_H - el.clientHeight;
            },
          })}
        >
          <div style={{ height: sorted.length * ROW_H, position: "relative" }}>
            {sorted.slice(win.range.from, win.range.to).map((r, k) => (
              <div
                key={r.id}
                role="row"
                aria-selected={picked(r.id)}
                className={`lt-row lt-row--songs ${picked(r.id) ? "is-selected" : ""} ${r.id === liveSong ? "is-on-air" : r.id === previewSong ? "is-in-preview" : ""}`}
                data-state={r.id === liveSong ? "Live" : r.id === previewSong ? "Preview" : undefined}
                style={{ top: (win.range.from + k) * ROW_H }}
                draggable
                onDragStart={(e) => dragItem(e, multi.size > 1 && multi.has(r.id) ? sorted.filter((x) => multi.has(x.id)).map(item) : item(r))}
                onClick={(e) => {
                  const idx = win.range.from + k;
                  if (e.ctrlKey || e.metaKey) {
                    const m = new Set(multi.size ? multi : sel != null ? [sel] : []);
                    if (m.has(r.id)) m.delete(r.id);
                    else m.add(r.id);
                    anchorIdx.current = idx;
                    return setMulti(m);
                  }
                  if (e.shiftKey && anchorIdx.current != null) {
                    const [a, b] = [Math.min(anchorIdx.current, idx), Math.max(anchorIdx.current, idx)];
                    return setMulti(new Set(sorted.slice(a, b + 1).map((x) => x.id)));
                  }
                  anchorIdx.current = idx;
                  setMulti(new Set());
                  setSel(r.id);
                  // a triple-click: straight to the screens
                  if (e.detail === 3) return live(item(r));
                  if (e.detail === 1) onPreview(item(r));
                }}
                onContextMenu={(e) => (e.preventDefault(), multi.has(r.id) || (setMulti(new Set()), setSel(r.id)), setMenu({ x: e.clientX, y: e.clientY, row: r }))}
                title={r.first_line ?? r.title}
              >
                {shows("number") && <span className="wp-num">{r.number ?? ""}</span>}
                <span>{r.title}</span>
                {shows("first_line") && <span>{r.first_line ?? ""}</span>}
                {shows("langs") && <span className={r.langs.length > 1 ? "lt-langs lt-langs--two" : "lt-langs"}>{langNames(r.langs)}</span>}
                {shows("author") && <span>{r.author ?? ""}</span>}
                {shows("copyright") && <span>{r.copyright ?? ""}</span>}
                <button className="lt-row__add" tabIndex={-1} title="Add this song to the end of the service order" onClick={(e) => (e.stopPropagation(), onAdd(item(r)))} onDoubleClick={(e) => e.stopPropagation()}>
                  Add to service
                </button>
              </div>
            ))}
          </div>
          {!sorted.length && <p className="wp-empty wp-empty--inline">{q ? `No songs match “${q}”.` : "No songs here yet."}</p>}
        </div>
        <footer className="lt-foot">
          <span className="wp-num">
            {sorted.length.toLocaleString()} song{sorted.length === 1 ? "" : "s"}
          </span>
          {note && <span className="lt-note">{note}</span>}
          <span className="wp-spacer" />
          <button className="wp-btn wp-btn--quiet" onClick={onNew}>
            + New song
          </button>
        </footer>
      </div>
      {columnsAt && <ColumnMenu at={columnsAt} onClose={closeColumns} columns={SONG_COLUMNS} shown={columns} onChange={setColumns} />}
      {menu?.row && (
        // EasyWorship's song menu, then this app's extras
        <PopupMenu
          x={menu.x}
          y={menu.y}
          onClose={() => setMenu(null)}
          entries={(() => {
            const row = menu.row!;
            const by = (col: Sort["col"], label: string): MenuEntry => ({ label, checked: sort?.col === col, run: () => setSort({ col, dir: 1 }) });
            const several = multi.size > 1 && multi.has(row.id) ? sorted.filter((x) => multi.has(x.id)) : [];
            return [
              ...(several.length
                ? ([{ label: `&Add ${several.length} songs to the service`, run: () => several.forEach((x) => onAdd(item(x))) }, "-"] as MenuEntry[])
                : []),
              { label: "&New song…", run: onNew },
              { label: "Find lyrics &online...", run: () => window.dispatchEvent(new CustomEvent("wp-lyrics")) },
              { label: "Find and &replace in songs...", run: () => window.dispatchEvent(new CustomEvent("wp-replace")) },
              { label: "&Edit song…", run: () => onEdit(row.id) },
              "-",
              {
                label: "&Delete",
                run: async () => {
                  if (await askYes(`Delete “${row.title}” from the library? A backup is made first.${inServiceNote("song", [row.id])}`)) void act(() => api.backupNow().then(() => api.deleteSong(row.id)), `“${row.title}” deleted.`);
                },
              },
              "-",
              // the schedule always shows the library's current words, so nothing to update
              { label: "&Refresh it in this service", disabled: true },
              "-",
              {
                label: "Sor&t by",
                sub: [by("number", "&Number"), by("title", "&Title"), by("first_line", "&First line"), by("author", "&Author"), by("copyright", "&Copyright"), by("langs", "&Languages"), "-", { label: "&Unsorted", checked: !sort, run: () => setSort(null) }],
              },
              { label: "&Refresh", run: () => setBump((x) => x + 1) },
              "-",
              { label: "Pri&nt", sub: [{ label: "&Words (every language)…", run: () => void printSongWords(row.id) }, { label: "&Chord chart…", run: () => void printChordChart(row.id) }] },
              {
                label: several.length > 1 ? `E&xport ${several.length} songs…` : "E&xport…",
                run: () => window.dispatchEvent(new CustomEvent("wp-song-export", { detail: several.length > 1 ? several.map((x) => x.id) : [row.id] })),
              },
              ...(rows.length > 1 ? [{ label: `Export all ${rows.length.toLocaleString()} songs in this list…`, run: () => window.dispatchEvent(new CustomEvent("wp-song-export", { detail: rows.map((x) => x.id) })) } as MenuEntry] : []),
              "-",
              { label: "&Preview", run: () => onPreview(item(row)) },
              { label: "&Go live", run: () => live(item(row)) },
              { label: "Add to &schedule", run: () => onAdd(item(row)) },
              {
                label: "Add to my &collection",
                disabled: !tree?.mine.length,
                sub: (tree?.mine ?? []).map((f) => ({ label: f.name, run: () => void act(() => api.collectionAdd(Number(f.key.slice(5)), [row.id]), `Added to “${f.name}”.`) })),
              },
              ...(scope.kind === "mine" ? [{ label: "Remove from this collection", run: () => void act(() => api.collectionRemove(scope.id, [row.id]), "Removed from this collection.") } as MenuEntry] : []),
            ];
          })()}
        />
      )}
      {menu?.folder && (
        <ContextMenu x={menu.x} y={menu.y} onClose={() => setMenu(null)}>
          <button role="menuitem" onClick={() => (setMenu(null), setSmartEdit({ id: menu.folder!.id, name: menu.folder!.name }))}>
            {menu.folder.smart ? "Edit rules…" : "Make smart (rules)…"}
          </button>
          <button
            role="menuitem"
            onClick={async () => {
              setMenu(null);
              const n = await askText("New name", menu.folder!.name);
              if (n?.trim()) void act(() => api.collectionRename(menu.folder!.id, n));
            }}
          >
            Rename
          </button>
          <button
            role="menuitem"
            className="btn-danger"
            onClick={async () => {
              setMenu(null);
              if (await askYes(`Delete the collection “${menu.folder!.name}”? The songs stay in the library.`)) void act(() => api.collectionDelete(menu.folder!.id).then(() => setScope({ kind: "all" })));
            }}
          >
            Delete collection
          </button>
        </ContextMenu>
      )}
    </div>
  );
}

// ---------- Scriptures ----------

type Showing = { item: ProgramItem | null | undefined; label: string | null | undefined };

function ScripturesTab({ version, refInput, onPreview, onAdd, onAir, inPreview }: { refInput: React.RefObject<HTMLInputElement>; onPreview: (i: ProgramItem, start?: string) => void; onAdd: (i: ProgramItem) => void; onAir?: Showing; inPreview?: Showing; version: number }) {
  const [versions, setVersions] = useKept<Version[]>("bible.versions", []);
  // the Bibles ticked, in the order ticked (as Bible Show): the first is the one browsed and
  // the main words; the others go under it on the screens
  const [ticked, setTicked] = useKept<string[]>("bible.ticked", []);
  const primary = ticked[0] ?? "";
  const [typed, setTyped] = useKept("bible.typed", "");
  const [full, setFull] = useKept("bible.full", typed);
  const [view, setView] = useKept<ChapterView | null>("bible.view", null);
  const [problem, setProblem] = useState<string | null>(null);
  const [range, setRange] = useKept<{ from: number; to: number } | null>("bible.range", null);
  const anchor = useRef<number | null>(null);

  // the Bible chosen last time (kept between sessions), else the first
  const reloadVersions = () =>
    api
      .versions()
      .then((v) => {
        setVersions(v);
        let saved: string[] = [];
        try {
          const v: unknown = JSON.parse(localStorage.getItem("wp-bible-ticked") || "[]");
          if (Array.isArray(v)) saved = v.filter((c): c is string => typeof c === "string");
        } catch {
          /* none */
        }
        if (!saved.length && localStorage.getItem("wp-bible-primary")) saved = [localStorage.getItem("wp-bible-primary")!];
        setTicked((t) => {
          const keep = (t.length ? t : saved).filter((c) => v.some((x) => x.code === c));
          return keep.length ? keep : v[0] ? [v[0].code] : [];
        });
      })
      .catch(() => {});
  useEffect(() => {
    if (ticked.length) localStorage.setItem("wp-bible-ticked", JSON.stringify(ticked));
  }, [ticked]);
  const tick = (code: string) => setTicked((t) => (t.includes(code) ? (t.length > 1 ? t.filter((c) => c !== code) : t) : [...t, code]));
  // a click on a Bible's row changes the translation: it takes the place of the main one
  // (the other ticked Bibles stay under it). Only the tick box adds a Bible.
  const makeMain = (code: string) => setTicked((t) => (t.includes(code) ? [code, ...t.filter((c) => c !== code)] : [code, ...t.slice(1)]));
  // the verse on the screens / in Preview, when it is in this chapter
  const verseOf = (w?: Showing) => {
    if (!view || w?.item?.kind !== "scripture" || !w.item.reference.startsWith(`${view.book} ${view.chapter}:`)) return null;
    const m = /^(\d+):(\d+)$/.exec(w.label ?? "");
    return m && Number(m[1]) === view.chapter ? Number(m[2]) : null;
  };
  const liveVerse = verseOf(onAir);
  const previewVerse = verseOf(inPreview);
  useEffect(() => {
    void reloadVersions();
  }, [version]);
  // a reference opens its chapter; anything else is searched as words
  const [hits, setHits] = useKept<VerseHit[] | null>("bible.hits", null);
  const [verseMenu, setVerseMenu] = useState<{ x: number; y: number; item: ProgramItem; text: string; version: string; several?: ProgramItem[] } | null>(null);
  // word-search results chosen together
  const [hitSel, setHitSel] = useState<Set<number>>(new Set());
  const hitAnchor = useRef<number | null>(null);
  const hitItem = (h: { reference: string; version: string }): ProgramItem => ({ kind: "scripture", reference: h.reference, versions: [h.version, ...ticked.filter((c) => c !== h.version)] });
  // EasyWorship's View and Sort by for the verse table (remembered)
  const [cols, setColsRaw] = useState<{ ver: boolean; ref: boolean }>(() => JSON.parse(localStorage.getItem("wp-scripture-cols") || '{"ver":true,"ref":true}'));
  const [columnsAt, setColumnsAt] = useState<{ x: number; y: number } | null>(null);
  const closeColumns = useCallback(() => setColumnsAt(null), []);
  const setCols = (c: { ver: boolean; ref: boolean }) => (setColsRaw(c), localStorage.setItem("wp-scripture-cols", JSON.stringify(c)));
  const [hitSort, setHitSort] = useKept<"reference" | "translation" | null>("bible.hitSort", null);
  const [refreshN, setRefreshN] = useState(0);
  // "My collections": Christmas readings and the like
  const [colls, setColls] = useState<ItemCollection[]>([]);
  const [store, setStore] = useState(false);
  const [openColl, setOpenColl] = useKept<number | null>("bible.openColl", null);
  const [collItems, setCollItems] = useKept<ProgramItem[]>("bible.collItems", []);
  const loadColls = () => api.itemCollections("scripture").then(setColls).catch(() => {});
  useEffect(() => void loadColls(), [version]);
  useEffect(() => {
    if (openColl == null) return setCollItems([]);
    api.itemCollectionItems(openColl).then(setCollItems).catch(() => {});
  }, [openColl, colls]);
  const newColl = async (item?: ProgramItem) => {
    const name = await askText("Name of the new collection (e.g. Christmas readings)");
    if (!name?.trim()) return;
    const id = await api.itemCollectionCreate("scripture", name);
    if (item) await api.itemCollectionAdd(id, item);
    void loadColls();
  };
  const [everyBible, setEveryBible] = useKept("bible.everyBible", false);
  // what the chapter on show was opened for (Enter may come before the typed one has opened)
  const viewFor = useRef(view ? full.trim() : "");
  const rangeNow = useRef(range);
  rangeNow.current = range;
  // the book being typed is filled in; the chapter opens for what the box says with it
  const books = useBooks(versions.length);
  const book = useMemo(() => booksFor(typed, books)[0], [typed, books]);
  // the list goes to the verse typed (or its top). Coming back to the page changes nothing;
  // with another Bible it stays at the verse chosen
  const body = useRef<HTMLDivElement>(null);
  const goTo = useRef<number | null>(null);
  // typing the same words again is a look again
  const [looks, setLooks] = useState(0);
  const lastLook = useRef(view || hits ? { full, primary } : null);
  const toVerse = (verse: number) => {
    const el = body.current;
    const row = el?.querySelector(`[data-verse="${verse}"]`);
    if (!el) return;
    if (!row) return void (el.scrollTop = 0);
    const [r, b] = [row.getBoundingClientRect(), el.getBoundingClientRect()];
    // a verse or two before it stay in view
    el.scrollTop += r.top - b.top - Math.max(0, Math.min(b.height * 0.3, b.height - r.height));
  };
  useLayoutEffect(() => {
    if (goTo.current == null) return;
    toVerse(goTo.current);
    goTo.current = null;
  }, [view, hits]);
  useEffect(() => {
    if (!primary) return setView(null), setHits(null);
    // what the list shows already, when nothing was typed since
    const same = () => {
      const was = lastLook.current;
      lastLook.current = { full, primary };
      return was?.full === full ? was : null;
    };
    // nothing typed: the last chapter opened, or Genesis 1 (as EasyWorship opens)
    const asked = full.trim() || localStorage.getItem("wp-scripture-last") || "Genesis 1";
    let gone = false; // an older look that answers late is dropped
    const t = setTimeout(
      () =>
        api
          .browseChapter(primary, asked)
          .then((v) => {
            if (gone) return;
            if (full.trim()) localStorage.setItem("wp-scripture-last", full.trim());
            viewFor.current = full.trim();
            setView(v);
            setHits(null);
            setProblem(null);
            const sel = v.rows.filter((r) => r.selected).map((r) => r.verse);
            const was = same();
            if (was) return void (was.primary !== primary && (goTo.current = rangeNow.current?.from ?? sel[0] ?? 0));
            goTo.current = sel[0] ?? 0;
            setRange(sel.length ? { from: sel[0], to: sel[sel.length - 1] } : null);
          })
          .catch((e) => {
            if (gone) return;
            const words = full.replace(/"/g, "").trim();
            if (words.length < 3 || /^\d/.test(words)) return setProblem(String(e instanceof Error ? e.message : e)), setHits(null);
            setView(null);
            api
              .searchBible(everyBible ? [] : [primary], full)
              .then((h) => gone || (same() || (goTo.current = 0), setHits(h), setProblem(h.length ? null : `No verse contains “${words}”.`)))
              .catch((e2) => setProblem(String(e2 instanceof Error ? e2.message : e2)));
          }),
      250,
    );
    return () => ((gone = true), clearTimeout(t));
  }, [primary, full, everyBible, refreshN, looks]);
  // the words found, marked as the search found them ("nyankopon" marks "Nyankopɔn")
  const mark = (text: string) => markParts(text, typed.replace(/"/g, "")).map((part, i) => (i % 2 ? <mark key={i}>{part.normalize("NFC")}</mark> : part.normalize("NFC")));

  const live = useGoLive();
  const shownHits = hitSort && hits ? [...hits].sort((x, y) => (hitSort === "translation" ? x.version.localeCompare(y.version) : 0) || 0) : hits;
  useEffect(() => setHitSel(new Set()), [hits]);
  const vers = ticked;
  const refFor = (from: number, to: number) => (view ? `${view.book} ${view.chapter}:${from}${to > from ? "-" + to : ""}` : "");
  /** What is taken by one of its verses: all that are chosen together, else that verse alone. */
  const refAt = (verse: number) => (range && verse >= range.from && verse <= range.to ? refFor(range.from, range.to) : refFor(verse, verse));
  const show = (from: number, to: number) => {
    setRange({ from, to });
    onPreview({ kind: "scripture", reference: refFor(from, to), versions: vers });
  };
  // one verse chosen: the whole chapter goes to Preview, on that verse (as EasyWorship)
  const chapterItem = (): ProgramItem | null => {
    if (!view?.rows.length) return null;
    const last = view.rows[view.rows.length - 1].verse;
    return { kind: "scripture", reference: `${view.book} ${view.chapter}:${view.rows[0].verse}-${last}`, versions: vers };
  };
  const showChapter = (verse: number) => {
    const it = chapterItem();
    setRange({ from: verse, to: verse });
    if (it) onPreview(it, `${view!.chapter}:${verse}`);
  };
  const goChapter = (d: number) => view && setTyped(`${view.book} ${Math.max(1, Math.min(view.chapters, view.chapter + d))}`);

  return (
    <div className={`lt ${cols.ver ? "" : "lt--hide-ver"} ${cols.ref ? "" : "lt--hide-ref"}`}>
      <aside className="lt-tree" aria-label="Bibles">
        <label className="wp-search lt-search">
          <Icon name="book" />
          <CompleteInput
            ref={refInput}
            value={typed}
            keeps
            fill={book ? `${book.name} ` : null}
            onFull={setFull}
            placeholder="Yohane 3:16, or words: living water"
            aria-label="Scripture reference"
            onValue={(now, was) => ((lastLook.current = null), setLooks((n) => n + 1), setOpenColl(null), setTyped((now.length > was.length && toChapter(now, books)) || now))}
            onKey={(e, whole) => {
              if (e.key !== "Enter") return;
              // a book not typed to its end is filled in, ready for the chapter
              if (whole !== typed) return e.preventDefault(), setTyped(whole);
              // typed quickly: the chapter has not opened yet, so the reference as typed
              if ((!view || viewFor.current !== typed.trim()) && /\d/.test(typed)) {
                e.preventDefault();
                onPreview({ kind: "scripture", reference: typed.trim(), versions: vers });
                return;
              }
              if (view) {
                e.preventDefault();
                const sel = view.rows.filter((r) => r.selected);
                if (sel.length) toVerse(sel[0].verse), show(sel[0].verse, sel[sel.length - 1].verse);
                else onPreview({ kind: "scripture", reference: /\d/.test(typed) ? typed : `${view.book} ${view.chapter}`, versions: vers });
              }
            }}
          />
        </label>
        <div className="lt-group">Scriptures</div>
        {versions.map((v) => {
          const at = ticked.indexOf(v.code);
          return (
            <div key={v.code} className={`lt-node lt-node--bible ${at === 0 ? "is-selected" : at > 0 ? "is-ticked" : ""}`} title={v.name} onClick={() => makeMain(v.code)}>
              <input type="checkbox" checked={at >= 0} onClick={(e) => e.stopPropagation()} onChange={() => tick(v.code)} aria-label={`Show ${v.code}`} title={at >= 0 ? (ticked.length > 1 ? `Take ${v.code} off the screens` : "One Bible at least stays ticked") : `Show ${v.code} too`} />
              <button className="lt-node__name" title={`${v.name}: change to this translation`}>
                {v.code} <span className="lt-count lt-count--name">{v.name}</span>
              </button>
              {at >= 0 && ticked.length > 1 && <span className="lang-switch__n lt-order">{at + 1}</span>}
            </div>
          );
        })}
        {!versions.length && <p className="wp-note">No Bibles yet. Import one with Ctrl+K, Import.</p>}
        {versions.length > 1 && <p className="lt-hint">Click a Bible to change the translation. Tick more to show them together; the numbers are their order on the screens.</p>}
        <button className="lt-node lt-node--add" onClick={() => setStore(true)} title="Free Bibles from eBible.org">
          More available…
        </button>
        {store && <BibleStore onClose={() => setStore(false)} onAdded={(t) => (setStore(false), reloadVersions(), void tell(`“${t}” is now in your Bibles.`))} />}
        <div className="lt-group">My collections</div>
        {colls.map((c) => (
          <button
            key={c.id}
            className={`lt-node ${openColl === c.id ? "is-current" : ""}`}
            onClick={() => setOpenColl(openColl === c.id ? null : c.id)}
            onContextMenu={async (e) => {
              e.preventDefault();
              const n = await askText("Rename the collection (leave empty to delete it)", c.name);
              if (n === null) return;
              void (n.trim() ? api.itemCollectionRename(c.id, n) : await askYes(`Delete “${c.name}”?`) ? api.itemCollectionDelete(c.id) : Promise.resolve()).then(() => (setOpenColl(null), loadColls()));
            }}
          >
            <span className="lt-node__name" title={c.name}>{c.name}</span> <span className="lt-count">{c.count}</span>
          </button>
        ))}
        <button className="lt-node lt-node--add" onClick={() => void newColl()}>
          + New collection
        </button>
      </aside>
      <TreeGap />
      <div className="lt-main">
        {openColl != null && (
          <div className="lt-coll">
            <div className="lt-coll__head">
              {colls.find((c) => c.id === openColl)?.name} <button className="btn-quiet" onClick={() => setOpenColl(null)}>Back to the Bible</button>
            </div>
            {collItems.length === 0 && <p className="wp-note">Empty. Right-click a verse → Add to collection.</p>}
            {collItems.map((it, i) => (
              <div
                key={i}
                className="lt-row lt-row--coll"
                draggable
                onDragStart={(e) => dragItem(e, it)}
                onClick={(e) => (e.detail === 3 ? live(it) : e.detail === 1 && onPreview(it))}
                onContextMenu={async (e) => (e.preventDefault(), await askYes("Remove this reading from the collection?") && void api.itemCollectionRemove(openColl, it).then(loadColls))}
                title="Click to preview, triple-click to go live, drag to the schedule; right-click to remove"
              >
                {it.kind === "scripture" ? `${it.reference} · ${it.versions.join(" + ")}` : "title" in it ? it.title : ""}
              </div>
            ))}
          </div>
        )}
        {columnsAt && (
          <ColumnMenu
            at={columnsAt}
            onClose={closeColumns}
            columns={[{ id: "ver", label: "Translation" }, { id: "ref", label: "Reference" }, { id: "text", label: "Scripture", always: true }]}
            shown={["text", ...(cols.ver ? ["ver" as const] : []), ...(cols.ref ? ["ref" as const] : [])]}
            onChange={(c) => setCols({ ver: c.includes("ver"), ref: c.includes("ref") })}
          />
        )}
        <div className="lt-header lt-header--verses" role="row" hidden={openColl != null} title="Right-click to choose the columns" onContextMenu={(e) => (e.preventDefault(), setColumnsAt({ x: e.clientX, y: e.clientY }))}>
          <span className="lt-th">Trans.</span>
          <span className="lt-th">Reference</span>
          <span className="lt-th">Scripture</span>
        </div>
        <div
          ref={body}
          className="lt-body"
          role="grid"
          tabIndex={0}
          onKeyDown={onListKey({
            ids: (shownHits ?? []).map((_, k) => k),
            sel: hitSel.size === 1 ? [...hitSel][0] : null,
            multi: hitSel.size > 1 ? hitSel : new Set(),
            setSel: (k) => setHitSel(k == null ? new Set() : new Set([k])),
            setMulti: (m) => setHitSel(m),
            anchor: hitAnchor,
            onOpen: (k) => shownHits?.[k] && onPreview(hitItem(shownHits[k])),
            onAdd: (ks) => ks.forEach((k) => shownHits?.[k] && onAdd(hitItem(shownHits[k]))),
          })}
        >
          {shownHits?.map((h, hi) => (
            <div
              key={h.version + h.reference}
              role="row"
              aria-selected={hitSel.has(hi)}
              className={`lt-row lt-row--verses lt-row--flow ${hitSel.has(hi) ? "is-selected" : ""}`}
              draggable
              onDragStart={(e) => dragItem(e, hitSel.size > 1 && hitSel.has(hi) ? [...hitSel].sort((a, b) => a - b).map((k) => hitItem(shownHits![k])) : hitItem(h))}
              onClick={(e) => {
                // several results at once: Ctrl+click adds or removes one, Shift+click a range
                if (e.ctrlKey || e.metaKey) {
                  const m = new Set(hitSel);
                  if (m.has(hi)) m.delete(hi);
                  else m.add(hi);
                  hitAnchor.current = hi;
                  return setHitSel(m);
                }
                if (e.shiftKey && hitAnchor.current != null) {
                  const [a, b] = [Math.min(hitAnchor.current, hi), Math.max(hitAnchor.current, hi)];
                  return setHitSel(new Set(Array.from({ length: b - a + 1 }, (_, k) => a + k)));
                }
                hitAnchor.current = hi;
                setHitSel(new Set([hi]));
                if (e.detail === 3) return live(hitItem(h));
                if (e.detail === 1) onPreview(hitItem(h));
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                const several = hitSel.size > 1 && hitSel.has(hi) ? [...hitSel].sort((a, b) => a - b).map((k) => hitItem(shownHits![k])) : [];
                if (!several.length) setHitSel(new Set([hi]));
                setVerseMenu({ x: e.clientX, y: e.clientY, text: h.text, version: h.version, item: hitItem(h), several });
              }}
              title="Click to preview; drag to the schedule; right-click for more"
            >
              <span>{h.version}</span>
              <span className="wp-num">
                {h.reference}
                {h.found_in && (
                  <em className="lt-via" title={`Your words were found in ${h.found_in}; the verse is shown from ${h.version}`}>
                    {" "}via {h.found_in}
                  </em>
                )}
              </span>
              <span className="lt-verse">{mark(h.text)}</span>
            </div>
          ))}
          {view?.rows.map((r) => (
            <div key={r.verse}>
              {r.heading && <div className="lt-heading">{r.heading}</div>}
              <div
                role="row"
                data-verse={r.verse}
                aria-selected={!!range && r.verse >= range.from && r.verse <= range.to}
                className={`lt-row lt-row--verses lt-row--flow ${range && r.verse >= range.from && r.verse <= range.to ? "is-selected" : ""} ${r.verse === liveVerse ? "is-on-air" : r.verse === previewVerse ? "is-in-preview" : ""}`}
                data-state={r.verse === liveVerse ? "Live" : r.verse === previewVerse ? "Preview" : undefined}
                draggable
                onDragStart={(e) => dragItem(e, { kind: "scripture", reference: refAt(r.verse), versions: vers })}
                onClick={(e) => {
                  // a triple-click: the chapter straight to the screens, on this verse
                  if (e.detail === 3 && !e.shiftKey) {
                    const it = chapterItem();
                    if (it) live(it, `${view.chapter}:${r.verse}`);
                    return;
                  }
                  if (e.detail > 1) return;
                  if (e.shiftKey && anchor.current != null) show(Math.min(anchor.current, r.verse), Math.max(anchor.current, r.verse));
                  else (anchor.current = r.verse), showChapter(r.verse);
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  // right-clicking inside the chosen verses uses them all; elsewhere, that verse
                  const inside = range && r.verse >= range.from && r.verse <= range.to;
                  const ref = refAt(r.verse);
                  const chosen = view.rows.filter((v) => (inside ? v.verse >= range!.from && v.verse <= range!.to : v.verse === r.verse));
                  setVerseMenu({ x: e.clientX, y: e.clientY, text: chosen.map((v) => (chosen.length > 1 ? `${v.verse} ${v.text}` : v.text)).join(" "), version: view.version, item: { kind: "scripture", reference: ref, versions: vers } });
                }}
              >
                <span>{view.version}</span>
                <span className="wp-num">{r.reference}</span>
                <span className="lt-verse">{r.text}</span>
              </div>
            </div>
          ))}
          {!view && !hits?.length && <p className="wp-empty wp-empty--inline">{problem ?? "Type a reference (a book, a chapter or verses) to see the whole chapter, or some words to find the verses that contain them."}</p>}
        </div>
        <footer className="lt-foot">
          {hits ? (
            <>
              <span className="wp-num">
                {hits.length} verse{hits.length === 1 ? "" : "s"} contain “{typed.replace(/"/g, "")}”{hits.length === 200 ? " (first 200)" : ""}
              </span>
              <label className="wp-check">
                <input type="checkbox" checked={everyBible} onChange={(e) => setEveryBible(e.target.checked)} /> Search every Bible
              </label>
              <span className="lt-note">Put words in "quotes" for an exact phrase.</span>
            </>
          ) : view ? (
            <>
              <button className="wp-icon-btn" aria-label="Previous chapter" onClick={() => goChapter(-1)} disabled={view.chapter <= 1}>
                <Icon name="prev" />
              </button>
              <span className="wp-num">
                {view.book} {view.chapter}
              </span>
              <button className="wp-icon-btn" aria-label="Next chapter" onClick={() => goChapter(1)} disabled={view.chapter >= view.chapters}>
                <Icon name="next" />
              </button>
              <span className="lt-note">Click a verse to preview it, triple-click to go live; shift-click for several, then drag them together. Right-click adds to the schedule.</span>
            </>
          ) : (
            <span />
          )}
          <span className="wp-spacer" />
          {range && view && (
            <button className="wp-btn wp-btn--quiet" onClick={() => onAdd({ kind: "scripture", reference: refFor(range.from, range.to), versions: vers })}>
              Add {refFor(range.from, range.to)} to schedule
            </button>
          )}
        </footer>
      </div>
      {verseMenu && (
        // EasyWorship's scripture menu, then this app's extras
        <PopupMenu
          x={verseMenu.x}
          y={verseMenu.y}
          onClose={() => setVerseMenu(null)}
          entries={[
            ...(verseMenu.several?.length
              ? ([
                  { label: `&Add ${verseMenu.several.length} readings to the service`, run: () => verseMenu.several!.forEach((it) => onAdd(it)) },
                  { label: "Select none", run: () => setHitSel(new Set()) },
                  "-",
                ] as MenuEntry[])
              : []),
            {
              label: "&View",
              sub: [
                { label: "&Translation column", checked: cols.ver, run: () => setCols({ ...cols, ver: !cols.ver }) },
                { label: "&Reference column", checked: cols.ref, run: () => setCols({ ...cols, ref: !cols.ref }) },
              ],
            },
            {
              label: "&Sort by",
              disabled: !hits,
              sub: [
                { label: "&Best match", checked: hitSort !== "translation", run: () => setHitSort(null) },
                { label: "&Translation", checked: hitSort === "translation", run: () => setHitSort("translation") },
              ],
            },
            { label: "&Refresh", run: () => setRefreshN((n) => n + 1) },
            "-",
            {
              label: "Add to co&llection",
              sub: [
                ...colls.map((c) => ({ label: c.name, run: () => void api.itemCollectionAdd(c.id, verseMenu.item).then(loadColls) })),
                ...(colls.length ? ["-" as const] : []),
                { label: "New collection…", run: () => void newColl(verseMenu.item) },
              ],
            },
            { label: "&Copy the verses", run: () => void copyText(`${verseMenu.text}\n${(verseMenu.item as { reference: string }).reference} (${verseMenu.version})`) },
            "-",
            { label: "&Preview", run: () => onPreview(verseMenu.item) },
            { label: "&Go live", run: () => live(verseMenu.item) },
            { label: "Add to sc&hedule", run: () => onAdd(verseMenu.item) },
          ]}
        />
      )}
    </div>
  );
}

// ---------- Themes ----------

// scripture layouts belong to a theme (its Scripture page in the editor), not a list of their own
const THEME_KINDS: ThemeKind[] = ["song", "lower_third", "announcement"];
// a theme's picture shows words of its own kind (a scripture theme, a verse)
const sampleFor = (kind: string) => THEME_SAMPLES[kind] ?? THEME_SAMPLES.song;

export type ThemeEditRequest = { id?: number; newKind?: ThemeKind };

function ThemesTab({ version, previewKind, onUseForItem, onEdit }: { version: number; previewKind: ProgramItem["kind"] | null; onUseForItem: (id: number) => void; onEdit: (req?: ThemeEditRequest) => void }) {
  const [rows, setRows] = useKept<ThemeRow[]>("themes.rows", []);
  const [kind, setKind] = useKept<ThemeKind>("themes.kind", "song");
  const [sel, setSel] = useKept<number | null>("themes.sel", null);
  // several themes at once (Ctrl+click, Shift+click): delete, move, copy, export, re-colour
  const [multi, setMulti] = useState<Set<number>>(new Set());
  const anchor = useRef<number | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; row: ThemeRow | null } | null>(null);
  const [foreign, setForeign] = useState<{ path: string; designs: ForeignDesign[] } | null>(null);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [view, setViewRaw] = useState<"pictures" | "list">(() => (localStorage.getItem("wp-themes-view") as "pictures" | "list") || "pictures");
  const setView = (v: "pictures" | "list") => (setViewRaw(v), localStorage.setItem("wp-themes-view", v));
  const [order, setOrder] = useKept<"title" | "newest">("themes.order", "title");
  const load = () => api.listThemes().then(setRows).catch(() => {});
  const { rev } = useThemes(); // saved, made or deleted anywhere
  useEffect(() => void load(), [version, rev]);
  const list = rows.filter((r) => r.kind === kind).sort((x, y) => (order === "newest" ? y.id - x.id : x.name.localeCompare(y.name, undefined, { numeric: true })));
  // EasyWorship's wording: "New Song Theme...", "Set As Default Presentation Theme"
  const kindName = ({ song: "Song", scripture: "Scripture", lower_third: "Lower Third", announcement: "Presentation" } as Record<string, string>)[kind] ?? KIND_NAMES[kind] ?? kind;
  const chosenMany = (r: ThemeRow | null) => (r && multi.size > 1 && multi.has(r.id) ? list.filter((x) => multi.has(x.id)) : []);
  // the same action on every chosen theme; reports what was done and what was skipped
  const batch = async (rs: ThemeRow[], verb: string, f: (r: ThemeRow) => Promise<unknown>, skip?: (r: ThemeRow) => string | null) => {
    let done = 0;
    const skipped: string[] = [];
    for (const r of rs) {
      const why = skip?.(r);
      if (why) {
        skipped.push(`“${r.name}” (${why})`);
        continue;
      }
      try {
        await f(r);
        done++;
      } catch (e) {
        skipped.push(`“${r.name}” (${String(e instanceof Error ? e.message : e)})`);
      }
    }
    setMulti(new Set());
    setNote(`${verb} ${done} theme${done === 1 ? "" : "s"}.${skipped.length ? ` Skipped: ${skipped.join(", ")}.` : ""}`);
    load();
  };
  const moveTo = (rs: ThemeRow[], to: ThemeKind) =>
    batch(rs, `Moved to ${KIND_NAMES[to] ?? to}:`, (r) => api.saveTheme(r.id, { ...r.theme, kind: to }), (r) => (r.kind === to ? "already there" : r.is_default ? "the default theme stays" : null));
  const manyEntries = (rs: ThemeRow[]): MenuEntry[] => [
    { label: `&Delete ${rs.length} themes`, run: async () => await askYes(`Delete ${rs.length} themes? Default themes are kept.`) && void batch(rs, "Deleted", (r) => api.deleteTheme(r.id), (r) => (r.is_default ? "the default theme" : null)) },
    { label: `&Move ${rs.length} themes to`, sub: THEME_KINDS.filter((k) => k !== kind).map((k) => ({ label: KIND_NAMES[k] ?? k, run: () => void moveTo(rs, k) })) },
    { label: `D&uplicate ${rs.length} themes`, run: () => void batch(rs, "Copied", (r) => api.duplicateTheme(r.id)) },
    {
      label: `E&xport ${rs.length} themes...`,
      run: async () => {
        const folder = await pickFolder();
        if (folder) void batch(rs, "Exported", (r) => api.exportTheme(r.id, `${folder}/${r.name.replace(/[\\/:*?"<>|]/g, "_")}.wptheme`));
      },
    },
    { label: `Re-colour ${rs.length} themes to &Brand`, run: async () => await askYes(`Re-colour ${rs.length} themes with the brand kit?`) && void batch(rs, "Re-coloured", (r) => api.saveTheme(r.id, recolorToBrand(r.theme))) },
    "-",
    { label: "Select none", run: () => setMulti(new Set()) },
  ];
  const menuEntries = (r: ThemeRow | null): MenuEntry[] => (chosenMany(r).length ? manyEntries(chosenMany(r)) : singleEntries(r));
  const singleEntries = (r: ThemeRow | null): MenuEntry[] => [
    { label: `&New ${kindName.toLowerCase()} theme…`, run: () => onEdit({ newKind: kind }) },
    { label: `&Edit ${kindName.toLowerCase()} theme…`, disabled: !r, run: () => r && onEdit({ id: r.id }) },
    "-",
    {
      label: "&Import a theme…",
      run: async () => {
        const path = await pickThemeOpen();
        if (!path) return;
        try {
          // EasyWorship and ProPresenter themes go through the review of their designs
          if (/\.(ewtx|protheme)$/i.test(path)) return setForeign({ path, designs: await api.foreignThemeReview(path) });
          const t = await api.importTheme(path);
          setNote(`Imported “${t.name}”.`);
          load();
        } catch (e) {
          setNote(String(e instanceof Error ? e.message : e));
        }
      },
    },
    {
      label: "E&xport Theme File...",
      disabled: !r,
      run: async () => {
        if (!r) return;
        const path = await pickThemeSave(r.name);
        if (!path) return;
        try {
          await api.exportTheme(r.id, path);
          setNote(`Exported “${r.name}”.`);
        } catch (e) {
          setNote(String(e instanceof Error ? e.message : e));
        }
      },
    },
    "-",
    {
      label: `Se&t As Default ${kindName} Theme`,
      checked: !!r?.is_default,
      disabled: !r,
      run: () => r && void api.setDefaultTheme(r.kind, r.id).then(() => (setNote(`“${r.name}” is now used for every ${kindName.toLowerCase()}.`), load())),
    },
    "-",
    {
      label: "&Delete",
      disabled: !r || r.is_default,
      run: async () => {
        if (!r) return;
        if (await askYes(`Delete the theme “${r.name}”?`)) void api.deleteTheme(r.id).then(() => (setNote(`“${r.name}” deleted.`), load()), (e) => setNote(String(e instanceof Error ? e.message : e)));
      },
    },
    "-",
    // items use the library's themes directly, so nothing to update
    { label: "&Refresh the themes in this service", disabled: true },
    "-",
    {
      label: "&View",
      sub: [
        { label: "&Pictures", checked: view === "pictures", run: () => setView("pictures") },
        { label: "&List", checked: view === "list", run: () => setView("list") },
      ],
    },
    {
      label: "&Sort by",
      sub: [
        { label: "&Title", checked: order === "title", run: () => setOrder("title") },
        { label: "&Newest", checked: order === "newest", run: () => setOrder("newest") },
      ],
    },
    { label: "&Refresh", run: load },
    "-",
    { label: "Add from &Gallery...", run: () => setGalleryOpen(true) },
    { label: "Theme Ru&les...", run: () => setRulesOpen(true) },
    {
      label: "Re-colour to &Brand",
      disabled: !r,
      run: async () => {
        if (!r || !await askYes(`Re-colour “${r.name}” with the brand kit? Its colours and fonts will follow Settings → Brand kit.`)) return;
        void api.saveTheme(r.id, recolorToBrand(r.theme)).then(() => (setNote(`“${r.name}” now uses the brand kit.`), load()), (e) => setNote(String(e instanceof Error ? e.message : e)));
      },
    },
    { label: "D&uplicate", disabled: !r, run: () => r && void api.duplicateTheme(r.id).then((id) => (setNote(`Copied “${r.name}”.`), load(), onEdit({ id }))) },
  ];
  const chosen = rows.find((r) => r.id === sel);
  const fits = chosen && previewKind && (chosen.kind === previewKind || (chosen.kind === "song" && previewKind === "song"));
  return (
    <div className="lt">
      <aside className="lt-tree" aria-label="Theme kinds">
        <div className="lt-group">Themes</div>
        {THEME_KINDS.map((k) => (
          <button
            key={k}
            className={`lt-node ${kind === k ? "is-selected" : ""}`}
            onClick={() => (setKind(k), setMulti(new Set()))}
            // drop themes here to move them to this kind
            onDragOver={(e) => e.dataTransfer.types.includes("application/x-wp-themes") && e.preventDefault()}
            onDrop={(e) => {
              const ids = JSON.parse(e.dataTransfer.getData("application/x-wp-themes") || "[]") as number[];
              const rs = rows.filter((x) => ids.includes(x.id));
              if (rs.length) void moveTo(rs, k);
            }}
          >
            <Icon name="theme" /> {KIND_NAMES[k] ?? k} <span className="lt-count">{rows.filter((r) => r.kind === k).length}</span>
          </button>
        ))}
      </aside>
      <TreeGap />
      <div className="lt-main">
        <div
          className={`lt-themes ${view === "list" ? "lt-themes--list" : ""}`}
          tabIndex={0}
          onKeyDown={onListKey({
            ids: list.map((r) => r.id),
            sel,
            multi,
            setSel,
            setMulti,
            anchor,
            onOpen: (id) => onEdit({ id }),
            onDelete: async (ids) => {
              const rs = list.filter((r) => ids.includes(r.id));
              if (rs.length === 1) {
                const r = rs[0];
                if (r.is_default) return setNote(`“${r.name}” is the default theme: choose another default first.`);
                if (await askYes(`Delete the theme “${r.name}”?`)) void api.deleteTheme(r.id).then(() => (setNote(`“${r.name}” deleted.`), load()), (e) => setNote(String(e instanceof Error ? e.message : e)));
                return;
              }
              if (await askYes(`Delete ${rs.length} themes? Default themes are kept.`)) void batch(rs, "Deleted", (r) => api.deleteTheme(r.id), (r) => (r.is_default ? "the default theme" : null));
            },
          })}
          onContextMenu={(e) => {
            if ((e.target as HTMLElement).closest(".lt-theme")) return;
            e.preventDefault();
            setMenu({ x: e.clientX, y: e.clientY, row: null });
          }}
        >
          {list.map((r) => (
            <button
              key={r.id}
              className={`lt-theme ${(multi.size ? multi.has(r.id) : sel === r.id) ? "is-selected" : ""}`}
              aria-pressed={multi.size ? multi.has(r.id) : sel === r.id}
              draggable
              onDragStart={(e) => {
                const ids = multi.size > 1 && multi.has(r.id) ? [...multi] : [r.id];
                e.dataTransfer.setData("application/x-wp-themes", JSON.stringify(ids));
                e.dataTransfer.setData("text/plain", ids.length > 1 ? `${ids.length} themes` : r.name);
              }}
              onClick={(e) => {
                const idx = list.findIndex((x) => x.id === r.id);
                if (e.ctrlKey || e.metaKey) {
                  const m = new Set(multi.size ? multi : sel != null ? [sel] : []);
                  if (m.has(r.id)) m.delete(r.id);
                  else m.add(r.id);
                  anchor.current = idx;
                  return setMulti(m);
                }
                if (e.shiftKey && anchor.current != null) {
                  const [a, b] = [Math.min(anchor.current, idx), Math.max(anchor.current, idx)];
                  return setMulti(new Set(list.slice(a, b + 1).map((x) => x.id)));
                }
                anchor.current = idx;
                setMulti(new Set());
                setSel(r.id);
              }}
              onDoubleClick={() => onEdit({ id: r.id })}
              onContextMenu={(e) => (e.preventDefault(), multi.has(r.id) || (setMulti(new Set()), setSel(r.id)), setMenu({ x: e.clientX, y: e.clientY, row: r }))}
              title="Double-click to edit; right-click for more"
            >
              <div className="lt-theme__pic">
                <ThemeView theme={r.theme} data={sampleFor(r.kind)} still />
              </div>
              <span>
                {r.name}
                {r.is_default ? " · in use" : ""}
              </span>
            </button>
          ))}
        </div>
        <footer className="lt-foot">
          <span className="wp-num">
            {list.length} theme{list.length === 1 ? "" : "s"}
          </span>
          {note && <span className="lt-note">{note}</span>}
          <span className="wp-spacer" />
          <button className="wp-btn wp-btn--quiet" disabled={!fits} title={fits ? "Use this theme for the item in Preview only" : "Preview a song or reading of this kind first"} onClick={() => chosen && (onUseForItem(chosen.id), setNote(`Preview item uses “${chosen.name}”.`))}>
            Use for this item
          </button>
          <button
            className="wp-btn wp-btn--quiet"
            disabled={!chosen || chosen.is_default}
            onClick={() => chosen && api.setDefaultTheme(chosen.kind, chosen.id).then(() => (setNote(`“${chosen.name}” is now used for every ${KIND_NAMES[chosen.kind]?.toLowerCase() ?? chosen.kind}.`), load()))}
          >
            Use for all
          </button>
          <button className="wp-btn wp-btn--quiet" disabled={!chosen} onClick={() => chosen && onEdit({ id: chosen.id })}>
            Edit…
          </button>
          <button className="wp-btn wp-btn--quiet" onClick={() => onEdit({ newKind: kind })}>
            New {kindName.toLowerCase()} theme
          </button>
          <button className="wp-btn wp-btn--quiet" title="Ready themes for songs, readings, announcements and lower thirds, in any colours" onClick={() => setGalleryOpen(true)}>
            Gallery…
          </button>
          <button className="wp-btn wp-btn--quiet" title="Choose themes automatically by hymnbook, language, service or Bible" onClick={() => setRulesOpen(true)}>
            Rules…
          </button>
        </footer>
      </div>
      {menu && <PopupMenu x={menu.x} y={menu.y} entries={menuEntries(menu.row)} onClose={() => setMenu(null)} />}
      {galleryOpen && <Gallery start={kind === "lower_third" ? "low" : "worship"} onClose={() => setGalleryOpen(false)} onAdded={(n) => (setNote(`Added “${n}”.`), load())} />}
      {rulesOpen && <ThemeRules onClose={(saved) => (setRulesOpen(false), saved && setNote("Theme rules saved."))} />}
      {foreign && (
        <ForeignThemeImport
          path={foreign.path}
          designs={foreign.designs}
          onCancel={() => setForeign(null)}
          onDone={(text) => (setForeign(null), setNote(text), load())}
        />
      )}
    </div>
  );
}

// ---------- the dock ----------

export function LibraryDock(p: {
  tab: LibTab;
  setTab: (t: LibTab) => void;
  version: number;
  songSearch: React.RefObject<HTMLInputElement>;
  refInput: React.RefObject<HTMLInputElement>;
  previewKind: ProgramItem["kind"] | null;
  onPreview: (i: ProgramItem, start?: string) => void;
  onAdd: (i: ProgramItem) => void;
  onEditSong: (id: number) => void;
  onNewSong: () => void;
  onMediaPreview: (m: MediaItem) => void;
  onEditDeck: (id: number) => void;
  onNewDeck: (t: Deck | null) => void;
  onDeckDeleted: (id: number) => void;
  onUseTheme: (id: number) => void;
  onEditThemes: (req?: ThemeEditRequest) => void;
  extraTab?: { label: string; node: React.ReactNode };
  /** what is on the screens and in Preview (item and current slide label) */
  onAir?: Showing;
  inPreview?: Showing;
}) {
  // tabs once opened stay alive (hidden), keeping their scroll, selection, chapter and Bible
  const [visited, setVisited] = useState<Set<LibTab>>(() => new Set([p.tab]));
  useEffect(() => setVisited((v) => (v.has(p.tab) ? v : new Set([...v, p.tab]))), [p.tab]);
  const songId = (w?: Showing) => (w?.item?.kind === "song" ? w.item.song_id : null);
  const tabs: [LibTab, string][] = [
    ["songs", "Songs"],
    ["scripture", "Scriptures"],
    ["media", "Media"],
    ["presentations", "Presentations"],
    ["themes", "Themes"],
  ];
  const [extra, setExtra] = useState(false);
  return (
    <section className="wp-pane lib-dock" aria-label="Library" data-region="library">
      <div className="lib-tabs" role="tablist" aria-label="Library">
        {p.extraTab && (
          <button role="tab" aria-selected={extra} onClick={() => setExtra(true)}>
            {p.extraTab.label}
          </button>
        )}
        {tabs.map(([t, label]) => (
          <button key={t} role="tab" aria-selected={!extra && p.tab === t} onClick={() => (setExtra(false), p.setTab(t))}>
            {label}
          </button>
        ))}
      </div>
      <div className="lib-body">
        {extra && p.extraTab ? (
          p.extraTab.node
        ) : null}
        {[
          ["songs", <SongsTab key="songs" searchRef={p.songSearch} version={p.version} onPreview={p.onPreview} onAdd={p.onAdd} onEdit={p.onEditSong} onNew={p.onNewSong} liveSong={songId(p.onAir)} previewSong={songId(p.inPreview)} />],
          ["scripture", <ScripturesTab key="scripture" version={p.version} refInput={p.refInput} onPreview={p.onPreview} onAdd={p.onAdd} onAir={p.onAir} inPreview={p.inPreview} />],
          [
            "media",
            <div key="media" className="lt lt--single">
              <MediaLibrary version={p.version} onPreview={p.onMediaPreview} onAdd={(m) => p.onAdd({ kind: "media", media_id: m.id, title: m.title })} />
            </div>,
          ],
          [
            "presentations",
            <div key="presentations" className="lt lt--single">
              <AnnouncementList
                version={p.version}
                onPreview={(d) => p.onPreview({ kind: "announcement", presentation_id: d.id, title: d.title })}
                onAdd={(d) => p.onAdd({ kind: "announcement", presentation_id: d.id, title: d.title })}
                onEdit={p.onEditDeck}
                onNew={p.onNewDeck}
                onDeleted={p.onDeckDeleted}
              />
            </div>,
          ],
          ["themes", <ThemesTab key="themes" version={p.version} previewKind={p.previewKind} onUseForItem={p.onUseTheme} onEdit={p.onEditThemes} />],
        ]
          .filter(([t]) => visited.has(t as LibTab))
          .map(([t, node]) => (
            <KeptPane key={t as string} id={t as string} hidden={extra || p.tab !== t}>
              {node}
            </KeptPane>
          ))}
      </div>
    </section>
  );
}
