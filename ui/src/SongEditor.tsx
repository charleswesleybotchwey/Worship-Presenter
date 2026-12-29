import { useEffect, useMemo, useRef, useState } from "react";
import { askYes, askText } from "./ask";
import { BUILT_IN, addLanguage, langName, useLanguages } from "./languages";
import { ArrangementEditor } from "./features/editors/ArrangementEditor";
import { sectionsOf } from "./groups";
import { capitaliseLines, dropBlankLines, tidySpaces, trimLineEnds } from "./songTidy";
import { api, type Slide, type SongDoc } from "./api";
import { SlideView } from "./SlideView";
import { inServiceNote } from "./inService";
import { useUnsaved } from "./unsaved";
import { ColourPicker } from "./features/editors/ColourPicker";
import { sectionName } from "./features/service/SlideList";
import { dropFromOrder, dropPart, rowLabels, SideBySideLyrics, type Focused } from "./features/editors/SideBySide";

// Edit or create a song. Lyrics are plain text per language with [V1] / [C] labels;
// the right side shows the slides exactly as they will project, updated as you type.

// the app's one language list, plus any the church types in
export const LANGS = BUILT_IN;

// Most keyboards here cannot type these directly.
const CHARS = ["ɛ", "ɔ", "Ɛ", "Ɔ", "ŋ", "Ŋ", "ɣ", "ʒ"];
import { keyFor, TONE_MARKS } from "./ghanaKeys";

const EMPTY: SongDoc = { id: null, title: "", author: null, copyright: null, ccli: null, numbers: [], lyrics: [{ lang: "en", body: "[V1]\n" }], sequence: "", lines_per_slide: null, key: null };

function numbersToText(n: SongDoc["numbers"]) {
  return n.map((x) => `${x.hymnal} ${x.number}`).join(", ");
}
/** "MHB 1, PAN 12" — also "MHB1", "ph 12a" or ";" between them. */
export function textToNumbers(t: string): SongDoc["numbers"] {
  return t
    .split(/[,;]/)
    .map((x) => x.trim().match(/^(.*?)\s*(\d+[A-Za-z]?)$/))
    .filter((m): m is RegExpMatchArray => !!m && !!m[1].trim())
    .map((m) => ({ hymnal: m[1].trim().replace(/\s+/g, " ").toUpperCase(), number: m[2] }));
}

/** Lines of one language per section, for the pairing view. */
function sections(body: string) {
  const out: { label: string; lines: string[] }[] = [];
  for (const raw of body.split("\n")) {
    const t = raw.trim();
    if (!t) continue;
    const m = t.match(/^\[(.+)\]$/);
    if (m) out.push({ label: m[1].trim(), lines: [] });
    else (out[out.length - 1] ?? out[out.push({ label: "P1", lines: [] }) - 1]).lines.push(t);
  }
  return out.filter((x) => x.lines.length && x.label.toUpperCase() !== "TITLE");
}

const TIDY: Record<string, (b: string) => string> = { caps: capitaliseLines, ends: trimLineEnds, spaces: tidySpaces, blank: dropBlankLines };

export function SongEditor({
  songId,
  onClose,
  onSaved,
  onDeleted,
  serviceItem,
  onApply,
}: {
  songId: number | null;
  onClose: () => void;
  onSaved: (id: number, title: string, live: boolean) => void;
  onDeleted: (id: number) => void;
  /** Present when this song is in the open service: "Apply to this service" changes only that item. */
  serviceItem?: { title?: string; lyrics?: { lang: string; body: string }[] | null } | null;
  onApply?: (lyrics: { lang: string; body: string }[] | null) => void;
}) {
  // the language list (a hook: before any early return)
  const languages = useLanguages();
  // spelling for a language without a dictionary, against the library's own songs
  const [spell, setSpell] = useState<{ line: number; word: string; suggestion: string; count: number }[] | null>(null);
  const [view, setView] = useState<"slides" | "pairing">("slides");
  // songId 0: a song kept in the service only (from an EasyWorship schedule), opened with
  // its own words; saving it adds it to the library
  const [doc, setDoc] = useState<SongDoc | null>(
    songId == null ? EMPTY : songId === 0 ? { ...EMPTY, title: serviceItem?.title ?? "", lyrics: serviceItem?.lyrics?.length ? serviceItem.lyrics : EMPTY.lyrics } : null,
  );
  const [numbers, setNumbers] = useState("");
  const [tab, setTab] = useState(0);
  const [slides, setSlides] = useState<Slide[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  // why the last save did not go through (kept apart from the words' own problems, so the
  // Save button stays usable to try again)
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  useUnsaved(dirty);
  // the part just deleted, to bring it back (until something else is typed)
  const [taken, setTaken] = useState<{ label: string; lyrics: SongDoc["lyrics"]; sequence: string } | null>(null);
  const area = useRef<HTMLTextAreaElement | null>(null);
  // the box the tools act on: the whole lyrics, or one part in the side-by-side view
  const focused = useRef<Focused | null>(null);
  const [side, setSide] = useState(() => {
    try {
      return localStorage.getItem("wp.songSideBySide") !== "0";
    } catch {
      return true;
    }
  });
  const chooseSide = (on: boolean) => {
    setSide(on);
    focused.current = null;
    try {
      localStorage.setItem("wp.songSideBySide", on ? "1" : "0");
    } catch {
      /* fine */
    }
  };

  useEffect(() => {
    if (songId == null || songId === 0) return;
    api
      .getSong(songId)
      .then((d) => {
        // a song already changed for this service opens with those words
        if (serviceItem?.lyrics?.length) d = { ...d, lyrics: serviceItem.lyrics };
        setDoc(d);
        setNumbers(numbersToText(d.numbers));
      })
      .catch((e) => setProblem(String(e)));
  }, [songId]);

  const full = useMemo(() => (doc ? { ...doc, numbers: textToNumbers(numbers) } : null), [doc, numbers]);

  // live preview, debounced
  useEffect(() => {
    if (!full) return;
    const t = setTimeout(() => {
      api
        .previewSongDoc(full)
        .then((s) => (setSlides(s), setProblem(null)))
        .catch((e) => (setSlides([]), setProblem(String(e instanceof Error ? e.message : e))));
    }, 250);
    return () => clearTimeout(t);
  }, [full]);

  if (!doc || !full) {
    return (
      <div className="wp-page">
        <p className="empty">{problem ?? "Opening the song…"}</p>
      </div>
    );
  }

  const sideOn = side && doc.lyrics.length > 1;
  // always on the newest words (a tool clicked right after typing must not undo the typing)
  const update = (p: Partial<SongDoc>) => (setTaken(null), setDoc((d) => (d ? { ...d, ...p } : d)), setDirty(true));
  const setBody = (body: string) => (setDoc((d) => (d ? { ...d, lyrics: d.lyrics.map((l, i) => (i === tab ? { ...l, body } : l)) } : d)), setDirty(true));

  /** A verse, chorus… out of the song, in every language and in the play order. */
  const removePart = (label: string) => {
    focused.current = null;
    update({ lyrics: doc.lyrics.map((l) => ({ ...l, body: dropPart(l.body, label) })), sequence: dropFromOrder(doc.sequence, label) });
    setTaken({ label, lyrics: doc.lyrics, sequence: doc.sequence });
  };
  const partLabels = rowLabels(doc.lyrics.map((l) => l.body));

  // rich text: wrap the selected words in markers (**bold**, *italic*, __underline__, {gold}…{/})
  const target = () => {
    const f = sideOn && focused.current?.el.isConnected ? focused.current : null;
    if (f) return { el: f.el, value: f.el.value, set: f.set };
    return { el: area.current, value: doc.lyrics[tab].body, set: setBody };
  };
  const stillHere = (el: HTMLElement) => {
    const a = document.activeElement as HTMLElement | null;
    return !a || a === el || a === document.body || !!a.closest(".editor__tools, .char-btn");
  };
  const wrap = (before: string, after: string) => {
    const { el, value, set } = target();
    const s = el?.selectionStart ?? value.length;
    const e = el?.selectionEnd ?? value.length;
    if (s === e) return;
    set(value.slice(0, s) + before + value.slice(s, e) + after + value.slice(e));
    // the caret back where it was, unless the operator has already gone to another box
    requestAnimationFrame(() => {
      if (!el || !stillHere(el)) return;
      el.focus();
      el.setSelectionRange(s + before.length, e + before.length);
    });
  };
  const insert = (text: string) => {
    const { el, value, set } = target();
    const s = el?.selectionStart ?? value.length;
    const e = el?.selectionEnd ?? value.length;
    set(value.slice(0, s) + text + value.slice(e));
    requestAnimationFrame(() => {
      if (!el || !stillHere(el)) return;
      el.focus();
      el.setSelectionRange(s + text.length, s + text.length);
    });
  };
  /** Canticles, prayers, spoken words: the verses become plain parts (no "Verse" name on the
   *  screens), in every language and in the play order. */
  const versesToParts = () => {
    const re = (b: string) => b.replace(/^\[\s*(?:V|Verse)\s*(\d*)\s*\]\s*$/gim, (_m, n: string) => `[P${n || ""}]`);
    update({ lyrics: doc.lyrics.map((l) => ({ ...l, body: re(l.body) })), sequence: doc.sequence.replace(/(^|[\s,])V(\d*)(?=$|[\s,])/g, "$1P$2") });
  };
  const insertSection = (kind: "V" | "C" | "B" | "P") => {
    const body = doc.lyrics[tab].body;
    if (sideOn) {
      // a new row: the label in every language
      const first = doc.lyrics[0].body;
      const label = kind === "V" || kind === "P" ? `${kind}${(first.match(new RegExp(`^\\[${kind}\\d*\\]`, "gm"))?.length ?? 0) + 1}` : kind;
      const add = (b: string) => (b.trim() ? b.replace(/\s+$/, "") + "\n\n" : "") + `[${label}]\n`;
      update({ lyrics: doc.lyrics.map((l) => ({ ...l, body: add(l.body) })) });
      return;
    }
    const label = kind === "V" || kind === "P" ? `${kind}${(body.match(new RegExp(`^\\[${kind}\\d*\\]`, "gm"))?.length ?? 0) + 1}` : kind;
    const lead = body.length && !body.endsWith("\n\n") ? (body.endsWith("\n") ? "\n" : "\n\n") : "";
    insert(`${lead}[${label}]\n`);
  };

  const save = async () => {
    if (saving) return;
    if (!full.title.trim()) return setSaveError("Give the song a title first.");
    if (problem) return setSaveError(`Not saved: ${problem}`);
    setSaving(true);
    setSaveError(null);
    try {
      const r = await api.saveSong(full);
      setDirty(false);
      onSaved(r.id, full.title.trim(), r.live);
      onClose();
    } catch (e) {
      setSaveError(`Not saved: ${String(e instanceof Error ? e.message : e)}`);
    } finally {
      setSaving(false);
    }
  };

  const close = async () => {
    if (dirty && !await askYes("Close without saving your changes?")) return;
    onClose();
  };

  const remove = async () => {
    if (doc.id == null || !await askYes(`Delete “${doc.title}” from the library? Service orders that use it will skip it.${inServiceNote("song", [doc.id])}`)) return;
    try {
      await api.deleteSong(doc.id);
      onDeleted(doc.id);
      onClose();
    } catch (e) {
      setSaveError(`Not deleted: ${String(e instanceof Error ? e.message : e)}`);
    }
  };

  const unused = languages.filter((l) => !doc.lyrics.some((x) => x.lang === l.code));

  // pairing view: the same even sharing-out the slides use
  const pairs = (() => {
    if (doc.lyrics.length < 2) return { rows: [], unpaired: 0 };
    const A = sections(doc.lyrics[0].body);
    const B = sections(doc.lyrics[1].body);
    let unpaired = 0;
    const rows = A.map((sa) => {
      const sb = B.find((x) => x.label.toUpperCase() === sa.label.toUpperCase());
      const a = sa.lines.length;
      const b = sb?.lines.length ?? 0;
      const n = Math.max(a, b);
      const lines: [string, string][] = Array.from({ length: n }, (_, i) => [
        sa.lines.filter((_, j) => Math.floor((j * n) / a) === i).join(" / "),
        (sb?.lines ?? []).filter((_, j) => Math.floor((j * n) / Math.max(1, b)) === i).join(" / "),
      ]);
      const uneven = !!sb && a !== b;
      if (uneven || !sb) unpaired++;
      return { label: sa.label, a, b, uneven, missing: !sb, lines };
    });
    return { rows, unpaired };
  })();

  /** Opens the language tab and selects that part's text, so the editor can fix it. */
  const fixIn = (langIdx: number, label: string) => {
    setTab(langIdx);
    requestAnimationFrame(() => {
      const el = area.current;
      if (!el) return;
      const body = doc.lyrics[langIdx].body;
      const start = body.search(new RegExp(`^\\[${label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\]`, "mi"));
      if (start < 0) return;
      const next = body.slice(start + 1).search(/^\[/m);
      el.focus();
      el.setSelectionRange(start, next < 0 ? body.length : start + 1 + next);
    });
  };

  return (
    <div className="wp-page">
      <div
        className="editor"
        role="region"
        aria-label={doc.id == null ? "New song" : `Edit ${doc.title}`}
        onKeyDown={(e) => {
          if (e.ctrlKey && e.key.toLowerCase() === "s") e.preventDefault(), void save();
          if (e.key === "Escape") e.stopPropagation(), close();
        }}
      >
        <div className="dialog__head">
          <h1 className="wp-editor-title">{doc.id == null ? "New song" : doc.title || "Edit song"}</h1>
        </div>
        <div className="editor__body">
          <div className="editor__form">
            <div className="fields fields--meta">
              <label className="field field--wide field--title">
                <span>Title</span>
                <input value={doc.title} spellCheck lang="en" onChange={(e) => update({ title: e.target.value })} autoFocus={doc.id == null} />
              </label>
              <label className="field">
                <span>Hymn numbers</span>
                <input value={numbers} placeholder="MHB 1, PAN 12" onChange={(e) => (setNumbers(e.target.value), setDirty(true))} />
              </label>
              <label className="field">
                <span>Author</span>
                <input value={doc.author ?? ""} onChange={(e) => update({ author: e.target.value })} />
              </label>
              <label className="field">
                <span>Copyright</span>
                <input value={doc.copyright ?? ""} onChange={(e) => update({ copyright: e.target.value })} />
              </label>
              <label className="field">
                <span>CCLI number</span>
                <input value={doc.ccli ?? ""} onChange={(e) => update({ ccli: e.target.value })} />
              </label>
              <label className="field" title="For the musicians' stage view. Write chords in the lyrics in brackets before the syllable: [G]Amazing [C]grace">
                <span>Key</span>
                <input value={doc.key ?? ""} placeholder="e.g. G" maxLength={6} onChange={(e) => update({ key: e.target.value || null })} />
              </label>
            </div>

            <div className="tabs tabs--editor" role="tablist">
              {doc.lyrics.map((l, i) => (
                <button key={l.lang} role="tab" aria-selected={i === tab} onClick={() => setTab(i)}>
                  {langName(l.lang)}
                  {i === 0 ? "" : i === 1 ? " (second)" : ` (${i + 1})`}
                </button>
              ))}
              {doc.lyrics[tab] && (
                <select
                  className="add-lang tab-lang"
                  value={doc.lyrics[tab].lang}
                  aria-label="This tab's language"
                  title="The language of these lyrics"
                  onChange={async (e) => {
                    let code = e.target.value;
                    if (code === "__other") {
                      const name = await askText("The language's name (e.g. Kasem, Gonja, Italian)");
                      if (!name?.trim()) return;
                      code = await addLanguage(name);
                    }
                    if (doc.lyrics.some((x, k) => k !== tab && x.lang === code)) return;
                    update({ lyrics: doc.lyrics.map((x, k) => (k === tab ? { ...x, lang: code } : x)) });
                  }}
                >
                  {[...languages, ...(languages.some((l) => l.code === doc.lyrics[tab].lang) ? [] : [{ code: doc.lyrics[tab].lang, name: langName(doc.lyrics[tab].lang) }])].map((l) => (
                    <option key={l.code} value={l.code} disabled={doc.lyrics.some((x, k) => k !== tab && x.lang === l.code)}>
                      Language: {l.name}
                    </option>
                  ))}
                  <option value="__other">Another language (type its name)…</option>
                </select>
              )}
              {unused.length > 0 && (
                <select
                  className="add-lang"
                  value=""
                  aria-label={doc.lyrics.length < 2 ? "Add a second language" : "Add another language"}
                  onChange={async (e) => {
                    let code = e.target.value;
                    if (!code) return;
                    if (code === "__other") {
                      const name = await askText("The language's name (e.g. Kasem, Gonja, Italian)");
                      if (!name?.trim()) return;
                      code = await addLanguage(name);
                    }
                    const labels = doc.lyrics[0].body.match(/^\[.+\]$/gm) ?? ["[V1]"];
                    update({ lyrics: [...doc.lyrics, { lang: code, body: labels.join("\n\n") + "\n" }] });
                    setTab(doc.lyrics.length);
                  }}
                >
                  <option value="">Add a language…</option>
                  {unused.map((l) => (
                    <option key={l.code} value={l.code}>
                      {l.name}
                    </option>
                  ))}
                  <option value="__other">Another language (type its name)…</option>
                </select>
              )}
              {doc.lyrics.length > 1 && (
                <label className="editor__layout wp-check wp-check--inline" title="Every language in its own column, part by part, to check they correspond">
                  <input type="checkbox" checked={side} onChange={(e) => chooseSide(e.target.checked)} /> Side by side
                </label>
              )}
              {tab > 0 && (
                <button
                  className="btn-quiet"
                  onClick={async () => {
                    if (!await askYes(`Remove the ${langName(doc.lyrics[tab].lang)} lyrics from this song?`)) return;
                    update({ lyrics: doc.lyrics.filter((_, i) => i !== tab) });
                    setTab(0);
                  }}
                >
                  Remove {langName(doc.lyrics[tab].lang)}
                </button>
              )}
            </div>

            <div className="editor__tools">
              {/* the side-by-side view has a bin on every part */}
              {!sideOn && partLabels.length > 1 && (
                <select
                  className="add-lang"
                  aria-label="Delete a part"
                  value=""
                  onChange={(e) => e.target.value !== "" && removePart(partLabels[Number(e.target.value)])}
                >
                  <option value="">Delete a part…</option>
                  {partLabels.map((l, i) => (
                    <option key={l} value={i}>
                      {l ? sectionName(l) : "The words before the first label"}
                    </option>
                  ))}
                </select>
              )}
              <button className="btn-quiet" onClick={() => insertSection("V")}>
                + Verse
              </button>
              <button className="btn-quiet" onClick={() => insertSection("C")}>
                + Chorus
              </button>
              <button className="btn-quiet" onClick={() => insertSection("B")}>
                + Bridge
              </button>
              <button className="btn-quiet" onClick={() => insertSection("P")} title="A part that is not a verse (a canticle, a prayer, a reading): no name on the screens">
                + Part
              </button>
              {doc.lyrics[tab] && !doc.lyrics[tab].lang.startsWith("en") && (
                <button
                  className="btn-quiet"
                  title="Words that your other songs in this language spell differently"
                  onClick={() => void api.spellingCheck(doc.lyrics[tab].lang, doc.lyrics[tab].body).then(setSpell).catch(() => setSpell([]))}
                >
                  Check spelling
                </button>
              )}
              <select
                className="wp-input editor__tidy"
                value=""
                aria-label="Tidy the words"
                title="Tidy the words in this language"
                onChange={(e) => {
                  if (e.target.value === "parts") return versesToParts();
                  const f = TIDY[e.target.value];
                  if (f) update({ lyrics: doc.lyrics.map((l, i) => (i === tab ? { ...l, body: f(l.body) } : l)) });
                }}
              >
                <option value="">Tidy…</option>
                <option value="caps">Capitalise the first letter of each line</option>
                <option value="ends">Remove punctuation at line ends</option>
                <option value="spaces">Remove extra spaces</option>
                <option value="blank">Remove blank lines inside sections</option>
                <option value="parts">Not verses (a canticle, a prayer): make them plain parts</option>
              </select>
              <span className="editor__sep" />
              <button className="char-btn" style={{ fontWeight: 800 }} onMouseDown={(e) => e.preventDefault()} onClick={() => wrap("**", "**")} title="Bold: select words, then click (shown on the screens)">
                B
              </button>
              <button className="char-btn" style={{ fontStyle: "italic" }} onMouseDown={(e) => e.preventDefault()} onClick={() => wrap("*", "*")} title="Italic">
                I
              </button>
              <button className="char-btn" style={{ textDecoration: "underline" }} onMouseDown={(e) => e.preventDefault()} onClick={() => wrap("__", "__")} title="Underline">
                U
              </button>
<ColourPicker onPick={(c) => wrap(`{${c}}`, "{/}")} />
              <span className="editor__sep" />
              {CHARS.map((c) => (
                <button key={c} className="char-btn" onMouseDown={(e) => e.preventDefault()} onClick={() => insert(c)} title={`Type ${c}${keyFor(c) ? ` (or ${keyFor(c)} in any text box)` : ""}`}>
                  {c}
                </button>
              ))}
              {TONE_MARKS.map(([m, name]) => (
                <button key={m} className="char-btn" onMouseDown={(e) => e.preventDefault()} onClick={() => insert(m)} title={`Put a ${name} on the letter before the cursor (or ${keyFor(m)})`}>
                  {"\u25CC" + m}
                </button>
              ))}
            </div>
            {taken && (
              <div className="wp-note sbs__undo" role="status">
                {taken.label ? sectionName(taken.label) : "The words"} deleted{doc.lyrics.length > 1 ? " in every language" : ""}.
                <button className="btn-quiet" onClick={() => (update({ lyrics: taken.lyrics, sequence: taken.sequence }), setTaken(null))}>
                  Undo
                </button>
              </div>
            )}
            {sideOn ? (
              <SideBySideLyrics
                lyrics={doc.lyrics}
                onRemove={removePart}
                onFocus={(f) => ((focused.current = f), f.lang !== tab && setTab(f.lang))}
                onChange={(i, body) => (setTaken(null), setDoc((d) => (d ? { ...d, lyrics: d.lyrics.map((l, k) => (k === i ? { ...l, body } : l)) } : d)), setDirty(true))}
              />
            ) : (
              <textarea
                ref={area}
                className="lyrics"
                // Windows' spell check for English words; off for Ghanaian languages,
                // which it has no dictionary for (everything would be underlined)
                spellCheck={doc.lyrics[tab].lang.startsWith("en")}
                lang={doc.lyrics[tab].lang}
                value={doc.lyrics[tab].body}
                onChange={(e) => setBody(e.target.value)}
                aria-label={`${langName(doc.lyrics[tab].lang)} lyrics`}
              />
            )}
            {spell && (
              <div className="spell" role="status">
                {spell.length === 0 ? (
                  <span className="wp-note">Nothing looks misspelt against your other songs in {langName(doc.lyrics[tab]?.lang ?? "")}.</span>
                ) : (
                  spell.map((x, n) => (
                    <div key={n} className="spell__row">
                      <span>
                        Line {x.line + 1}: <strong>{x.word}</strong> → <strong>{x.suggestion}</strong> <small className="wp-note">({x.count.toLocaleString()} times in your songs)</small>
                      </span>
                      <button
                        className="btn-quiet"
                        onClick={() => {
                          // the word on that line, keeping a capital first letter
                          const lines = doc.lyrics[tab].body.split("\n");
                          lines[x.line] = lines[x.line].replace(new RegExp(`(^|[^\\p{L}'’])(${x.word})(?=$|[^\\p{L}'’])`, "iu"), (_m, pre: string, w: string) => pre + (w[0] === w[0].toUpperCase() ? x.suggestion[0].toUpperCase() + x.suggestion.slice(1) : x.suggestion));
                          update({ lyrics: doc.lyrics.map((l, i2) => (i2 === tab ? { ...l, body: lines.join("\n") } : l)) });
                          setSpell((all) => all?.filter((_, m) => m !== n) ?? null);
                        }}
                      >
                        Fix
                      </button>
                    </div>
                  ))
                )}
              </div>
            )}
            <p className="hint hint--tight">
              Start each part with a label in square brackets: [V1], [V2], [C] for chorus, [B] for bridge, [P1] for a part that is not a verse (a canticle, a prayer). Words with no label are one plain part. The second language uses the same labels; its lines are paired with the first
              language part by part.
            </p>
            <div className="fields fields--two">
              <label className="field">
                <span>Play order</span>
                <input value={doc.sequence} placeholder="As written. Or e.g. V1 C V2 C" onChange={(e) => update({ sequence: e.target.value })} />
              </label>
              <div className="field field--wide">
                <ArrangementEditor sections={sectionsOf(doc.lyrics[0]?.body ?? "")} order={doc.sequence} onChange={(sequence) => update({ sequence })} />
              </div>
              <label className="field">
                <span>Lines per slide</span>
                <select value={doc.lines_per_slide ?? ""} onChange={(e) => update({ lines_per_slide: e.target.value ? Number(e.target.value) : null })}>
                  <option value="">Use the Live setting</option>
                  {[1, 2, 3, 4, 5, 6].map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </div>

          <div className="editor__preview" aria-label="Slide preview">
            <div className="editor__preview-head">
              <div className="wp-tabs" role="tablist" aria-label="Right side">
                <button role="tab" aria-selected={view === "slides"} onClick={() => setView("slides")}>
                  Slides
                </button>
                <button role="tab" aria-selected={view === "pairing"} onClick={() => setView("pairing")} disabled={doc.lyrics.length < 2}>
                  Pairing {pairs.unpaired ? `(${pairs.unpaired} to check)` : ""}
                </button>
              </div>
              <span className="wp-spacer" />
              {problem ? <span className="editor__problem">{problem}</span> : <span className="hint hint--inline">{slides.length === 1 ? "1 slide" : `${slides.length} slides`}</span>}
            </div>
            {view === "slides" || doc.lyrics.length < 2 ? (
              <div className="grid grid--editor">
                {slides.map((s, i) => (
                  <div key={i} className="thumb">
                    <span className="thumb__label">{s.label}</span>
                    <SlideView slide={s} />
                  </div>
                ))}
              </div>
            ) : (
              <div className="pairing">
                <p className="hint hint--tight">
                  Each {langName(doc.lyrics[0].lang)} line and the {langName(doc.lyrics[1].lang)} line beside it show together. Where a part has a different number of lines, the
                  lines are shared out evenly; add or remove a line to pair them one to one.
                </p>
                {pairs.rows.map((sec) => (
                  <section key={sec.label} className={`pairing__sec ${sec.uneven ? "is-uneven" : ""}`}>
                    <header>
                      <strong>[{sec.label}]</strong>
                      {sec.uneven && (
                        <>
                          <span className="pairing__flag">
                            {sec.a} {langName(doc.lyrics[0].lang)} lines, {sec.b} {langName(doc.lyrics[1].lang)} lines
                          </span>
                          <button className="btn-quiet" onClick={() => fixIn(sec.a > sec.b ? 1 : 0, sec.label)}>
                            Fix in {langName(doc.lyrics[sec.a > sec.b ? 1 : 0].lang)}
                          </button>
                        </>
                      )}
                      {sec.missing && <span className="pairing__flag">No {langName(doc.lyrics[1].lang)} for this part</span>}
                    </header>
                    {sec.lines.map(([x, y], i) => (
                      <div key={i} className="pairing__row">
                        <span>{x}</span>
                        <span lang={doc.lyrics[1].lang}>{y}</span>
                      </div>
                    ))}
                  </section>
                ))}
              </div>
            )}
          </div>
        </div>
        <div className="dialog__foot">
          {doc.id != null && (
            <button className="btn-quiet btn-danger" onClick={remove}>
              Delete song
            </button>
          )}
          <span className="topbar__spacer" />
          {(saveError || problem || !doc.title.trim()) && (
            <span className="editor__problem" role="alert">
              {saveError ?? (!doc.title.trim() ? "Give the song a title to save it." : `Fix this to save: ${problem}`)}
            </span>
          )}
          <button className="btn-quiet" onClick={close}>
            Cancel
          </button>
          {onApply && (
            <>
              {serviceItem?.lyrics && (
                <button className="btn-quiet" onClick={() => (onApply(null), setDirty(false), onClose())} title="Use the library words for this service again">
                  Use library words
                </button>
              )}
              <button
                className="btn-quiet"
                disabled={!!problem}
                onClick={() => (onApply(full.lyrics), setDirty(false), onClose())}
                title="Use these words in this service only. The library and other services keep theirs."
              >
                Apply to this service
              </button>
            </>
          )}
          <button className="wp-btn wp-btn--primary se-save" onClick={save} disabled={saving || !!problem || !doc.title.trim()} title="Save for every service. Never changes what is on the screens.">
            {saving ? "Saving…" : "Save to library"} <kbd>Ctrl+S</kbd>
          </button>
        </div>
      </div>
    </div>
  );
}
