import { inServiceNote } from "../../inService";
import { useUnsaved } from "../../unsaved";
import { useEffect, useRef, useState } from "react";
import { askYes } from "../../ask";
import { api, type Deck, type DeckSlide, type Slide } from "../../api";
import { SlideView } from "../../SlideView";
import { MediaGrid } from "../../MediaLibrary";
import { Icon } from "../../Icon";
import { DesignCanvas } from "../../design/DesignCanvas";
import { undoKeys, useUndo } from "../../ui/useUndo";
import { newObject, parseObjects, restack, type SlideObject } from "../../design/objects";
import { ColourPicker } from "./ColourPicker";

// Announcements editor (design brief §5): slide list left, true-aspect canvas centre,
// properties right. Saving never changes what is on the screens.

const CHARS = ["ɛ", "ɔ", "Ɛ", "Ɔ", "ŋ", "Ŋ"];

const toSlide = (s: DeckSlide, i: number): Slide => ({
  label: s.title.trim() || `Slide ${i + 1}`,
  occurrence: i,
  first_key: i,
  last_key: i,
  primary: s.kind === "text" ? s.body.split("\n").filter((l) => l.trim()) : [],
  second: [],
  image: s.kind === "picture" ? s.image : null,
  canvas: s.kind === "design" ? s.objects : undefined,
});

// ProPresenter's Reflow: every text slide in one box — "# Title" starts a slide; picture and
// designed slides show as a [bracketed] line that keeps them where they are.
export function toReflow(slides: DeckSlide[]): string {
  return slides.map((s, i) => (s.kind === "text" ? `# ${s.title}\n${s.body.trim()}` : `[${s.kind === "picture" ? "Picture" : "Designed"} slide ${i + 1}${s.title.trim() ? `: ${s.title.trim()}` : ""}]`)).join("\n\n");
}
export function fromReflow(text: string, before: DeckSlide[]): DeckSlide[] {
  const out: DeckSlide[] = [];
  let cur: DeckSlide | null = null;
  for (const line of text.split("\n")) {
    const kept = line.trim().match(/^\[(?:Picture|Designed) slide (\d+)/);
    if (kept) {
      const s = before[Number(kept[1]) - 1];
      if (s) out.push(s);
      cur = null;
    } else if (line.startsWith("# ")) {
      cur = { kind: "text", title: line.slice(2).trim(), body: "", image: null, seconds: null };
      out.push(cur);
    } else if (cur) cur.body += (cur.body ? "\n" : "") + line;
    else if (line.trim()) {
      cur = { kind: "text", title: "", body: line, image: null, seconds: null };
      out.push(cur);
    }
  }
  // a picture or designed slide whose line was deleted by accident is kept (at the end):
  // those are removed from the slide list, where they can be seen
  for (const s of before) if (s.kind !== "text" && !out.includes(s)) out.push(s);
  // the times each text slide had stay with it, in order
  const oldText = before.filter((s) => s.kind === "text");
  let k = 0;
  return out.map((s) => (s.kind === "text" ? { ...s, body: s.body.replace(/\s+$/, ""), seconds: oldText[k++]?.seconds ?? null } : s));
}

export function AnnouncementEditor({ deckId, template, onClose, onSaved }: { deckId: number | null; template: Deck | null; onClose: () => void; onSaved: (id: number, title: string) => void }) {
  const [deck, setDeck] = useState<Deck | null>(template ? structuredClone(template) : deckId == null ? { id: null, title: "New announcements", looping: false, seconds: 0, slides: [{ kind: "text", title: "", body: "", image: null, seconds: null }] } : null);
  const [sel, setSel] = useState(0);
  const [dirty, setDirty] = useState(!!template);
  useUnsaved(dirty);
  const [problem, setProblem] = useState<string | null>(null);
  const [picking, setPicking] = useState<false | "slide" | "object">(false);
  const [obj, setObj] = useState<string | null>(null);
  const [reflow, setReflow] = useState<string | null>(null);
  const body = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (deckId != null && !template) api.getAnnouncement(deckId).then(setDeck).catch((e) => setProblem(String(e)));
  }, [deckId, template]);

  const steps = useUndo(deck, (d) => (setDeck(d), setDirty(true), setSel((i) => Math.min(i, (d?.slides.length ?? 1) - 1))));
  // a new or ready-made presentation is in place from the start: its first change is an edit
  useEffect(() => {
    if (deckId == null || template) steps.settled();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!deck) return <div className="wp-page">{problem ? <p className="wp-banner wp-banner--bad">{problem}</p> : <p className="wp-note">Opening…</p>}</div>;

  const change = (d: Deck) => (setDeck(d), setDirty(true), setProblem(null));
  const slide = deck.slides[sel];
  const setSlide = (p: Partial<DeckSlide>) => change({ ...deck, slides: deck.slides.map((s, i) => (i === sel ? { ...s, ...p } : s)) });
  const add = (kind: DeckSlide["kind"]) => {
    const slides = [...deck.slides];
    slides.splice(sel + 1, 0, { kind, title: "", body: "", image: null, seconds: null });
    change({ ...deck, slides });
    setSel(sel + 1);
    if (kind === "picture") setPicking("slide");
  };
  const objects = parseObjects(slide?.objects);
  const setObjects = (list: SlideObject[]) => setSlide({ objects: list });
  const cur = objects.find((o) => o.id === obj) ?? null;
  const setCur = (p: Partial<SlideObject>) => cur && setObjects(objects.map((o) => (o.id === cur.id ? { ...o, ...p } : o)));
  const addObject = (o: SlideObject) => (setObjects([...objects, o]), setObj(o.id));
  const move = (d: number) => {
    const j = sel + d;
    if (j < 0 || j >= deck.slides.length) return;
    const slides = [...deck.slides];
    [slides[sel], slides[j]] = [slides[j], slides[sel]];
    change({ ...deck, slides });
    setSel(j);
  };
  const insertChar = (c: string) => {
    const el = body.current;
    if (!el || !slide) return;
    const s = el.selectionStart, e = el.selectionEnd;
    setSlide({ body: slide.body.slice(0, s) + c + slide.body.slice(e) });
    requestAnimationFrame(() => (el.focus(), el.setSelectionRange(s + c.length, s + c.length)));
  };
  const save = async () => {
    try {
      const id = await api.saveAnnouncement(deck);
      setDirty(false);
      onSaved(id, deck.title);
      onClose();
    } catch (e) {
      setProblem(String(e instanceof Error ? e.message : e));
    }
  };
  const close = async () => (!dirty || await askYes("Close without saving your changes?")) && onClose();

  return (
    <div
      className="wp-page"
      onKeyDown={(e) => {
        if (undoKeys(e, steps)) return;
        if (e.ctrlKey && e.key.toLowerCase() === "s") e.preventDefault(), void save();
      }}
    >
      <header className="wp-editor-head">
        <h1 className="wp-editor-title">{deck.title || "Announcements"}</h1>
        {dirty && <span className="wp-note wp-note--inline">Unsaved changes</span>}
      </header>
      <div className="ann">
        <aside className="ann__list">
          <ol className="wp-rows" role="listbox" aria-label="Slides">
            {deck.slides.map((s, i) => (
              <li key={i} role="option" aria-selected={i === sel} tabIndex={i === sel ? 0 : -1} className={`wp-row ${i === sel ? "is-selected" : ""}`} onClick={() => setSel(i)}>
                <span className="wp-row__num">{String(i + 1).padStart(2, "0")}</span>
                <Icon name={s.kind === "picture" ? "image" : s.kind === "design" ? "layers" : "slides"} />
                <span className="wp-row__title">{s.title.trim() || (s.kind === "picture" ? "Picture" : s.kind === "design" ? "Designed slide" : s.body.split("\n")[0] || "Empty slide")}</span>
              </li>
            ))}
          </ol>
          <div className="wp-actions">
            <button className="wp-btn wp-btn--quiet" onClick={() => add("text")}>
              + Text
            </button>
            <button className="wp-btn wp-btn--quiet" onClick={() => add("picture")}>
              + Picture
            </button>
            <button className="wp-btn wp-btn--quiet" onClick={() => add("design")} title="Place text, shapes and pictures anywhere (as ProPresenter's slide editor)">
              + Designed
            </button>
          </div>
          <div className="wp-actions wp-actions--bare">
            <button className="wp-icon-btn" title="Move up" aria-label="Move slide up" onClick={() => move(-1)} disabled={sel === 0}>
              <Icon name="up" />
            </button>
            <button className="wp-icon-btn" title="Move down" aria-label="Move slide down" onClick={() => move(1)} disabled={sel === deck.slides.length - 1}>
              <Icon name="down" />
            </button>
            <button className="wp-btn wp-btn--quiet" onClick={() => slide && (change({ ...deck, slides: [...deck.slides.slice(0, sel + 1), structuredClone(slide), ...deck.slides.slice(sel + 1)] }), setSel(sel + 1))}>
              Duplicate
            </button>
            <button
              className="wp-btn wp-btn--quiet btn-danger"
              disabled={deck.slides.length < 2}
              onClick={() => (change({ ...deck, slides: deck.slides.filter((_, i) => i !== sel) }), setSel(Math.max(0, sel - 1)))}
            >
              Remove
            </button>
          </div>
        </aside>

        <main className="ann__canvas">
          <div className="dz-bar">
            <button className="wp-btn wp-btn--quiet" disabled={!steps.canUndo} onClick={steps.undo} title="Undo (Ctrl+Z)">
              Undo
            </button>
            <button className="wp-btn wp-btn--quiet" disabled={!steps.canRedo} onClick={steps.redo} title="Redo (Ctrl+Y)">
              Redo
            </button>
            <button className={`wp-btn wp-btn--quiet ${reflow != null ? "is-on" : ""}`} aria-pressed={reflow != null} onClick={() => setReflow(reflow == null ? toReflow(deck.slides) : null)} title="Every text slide in one box: type freely, # Title starts a new slide">
              Reflow
            </button>
            {reflow == null && slide?.kind === "design" && (
              <>
                <span className="wp-spacer" />
                <span className="dz-bar__label">Add to the slide:</span>
                <button className="wp-btn" onClick={() => addObject(newObject("text"))}>
                  Text box
                </button>
                <button className="wp-btn" onClick={() => addObject(newObject("shape"))}>
                  Box
                </button>
                <button className="wp-btn" onClick={() => addObject(newObject("shape", { shape: "ellipse", fill: "#c9a227" }))}>
                  Oval
                </button>
                <button className="wp-btn" onClick={() => (addObject(newObject("image")), setPicking("object"))}>
                  Picture box
                </button>
                <button className="wp-btn wp-btn--quiet" title="A colour behind everything" onClick={() => (setObjects([newObject("shape", { x: 0, y: 0, w: 100, h: 100, fill: "#0b1f3a" }), ...objects]))}>
                  Background
                </button>
              </>
            )}
          </div>
          {reflow != null ? (
            <textarea
              className="ann__reflow"
              aria-label="Reflow: every text slide"
              value={reflow}
              onChange={(e) => {
                setReflow(e.target.value);
                const slides = fromReflow(e.target.value, deck.slides);
                if (slides.length) change({ ...deck, slides }), setSel((i) => Math.min(i, slides.length - 1));
              }}
              spellCheck
            />
          ) : slide?.kind === "design" ? (
            <div className="ann__frame ann__frame--design">
              <DesignCanvas objects={objects} selected={obj} onSelect={setObj} onChange={setObjects} />
            </div>
          ) : (
            <div className="ann__frame">{slide && <SlideView slide={toSlide(slide, sel)} kind="announcement" />}</div>
          )}
          <p className="wp-note">
            Slide {sel + 1} of {deck.slides.length}
            {deck.seconds > 0 || slide?.seconds ? ` · shows for ${slide?.seconds ?? deck.seconds} s when advancing by itself` : " · moves on when you press Next"}
          </p>
        </main>

        <aside className="ann__props">
          {slide && (
            <section className="prop-group">
              <h3>Slide</h3>
              <label className="prop">
                <span>Type</span>
                <select value={slide.kind} onChange={(e) => setSlide({ kind: e.target.value as DeckSlide["kind"] })}>
                  <option value="text">Title and text</option>
                  <option value="picture">Picture</option>
                  <option value="design">Designed (place anything)</option>
                </select>
              </label>
              <label className="prop">
                <span>Title</span>
                <input value={slide.title} onChange={(e) => setSlide({ title: e.target.value })} placeholder={slide.kind === "picture" ? "Name in the list (not shown)" : "Offering"} />
              </label>
              {slide.kind === "design" ? (
                cur ? (
                  <ObjectInspector o={cur} set={setCur} onPicture={() => setPicking("object")} onArrange={(d) => setObjects(restack(objects, cur.id, d))} onDelete={() => (setObjects(objects.filter((x) => x.id !== cur.id)), setObj(null))} />
                ) : (
                  <p className="wp-note">Click an object on the slide to change it, or add one from the bar above the slide.</p>
                )
              ) : slide.kind === "text" ? (
                <>
                  <label className="prop prop--block">
                    <span>Text</span>
                    <textarea ref={body} rows={6} value={slide.body} onChange={(e) => setSlide({ body: e.target.value })} />
                  </label>
                  <div className="prop-buttons">
                    {CHARS.map((c) => (
                      <button key={c} className="char-btn" onClick={() => insertChar(c)} title={`Type ${c}`}>
                        {c}
                      </button>
                    ))}
                  </div>
                </>
              ) : (
                <div className="prop-buttons">
                  <button className="wp-btn" onClick={() => setPicking("slide")}>
                    {slide.image ? "Change picture…" : "Choose picture…"}
                  </button>
                </div>
              )}
              <label className="prop">
                <span>Shows for</span>
                <select value={slide.seconds ?? ""} onChange={(e) => setSlide({ seconds: e.target.value ? Number(e.target.value) : null })}>
                  <option value="">Same as the others</option>
                  {[5, 8, 10, 12, 15, 20, 30, 45, 60].map((n) => (
                    <option key={n} value={n}>
                      {n} seconds
                    </option>
                  ))}
                </select>
              </label>
            </section>
          )}
          <section className="prop-group">
            <h3>These announcements</h3>
            <label className="prop">
              <span>Name</span>
              <input value={deck.title} onChange={(e) => change({ ...deck, title: e.target.value })} />
            </label>
            <label className="prop">
              <span>Moves on</span>
              <select value={deck.seconds} onChange={(e) => change({ ...deck, seconds: Number(e.target.value) })}>
                <option value={0}>When I press Next</option>
                {[5, 8, 10, 12, 15, 20, 30].map((n) => (
                  <option key={n} value={n}>
                    By itself every {n} s
                  </option>
                ))}
              </select>
            </label>
            <label className="prop prop--check">
              <input type="checkbox" checked={deck.looping} onChange={(e) => change({ ...deck, looping: e.target.checked })} />
              <span>Start again after the last slide (loop before the service)</span>
            </label>
          </section>
          {problem && <p className="wp-banner wp-banner--bad">{problem}</p>}
        </aside>
      </div>
      <footer className="dialog__foot">
        {deck.id != null && (
          <button
            className="btn-quiet btn-danger"
            onClick={async () => {
              if (!await askYes(`Delete “${deck.title}”?${inServiceNote("deck", [deck.id!])}`)) return;
              try {
                await api.deleteAnnouncement(deck.id!);
                onSaved(-1, "");
                onClose();
              } catch (e) {
                setProblem(String(e instanceof Error ? e.message : e));
              }
            }}
          >
            Delete
          </button>
        )}
        <span className="wp-spacer" />
        <button className="btn-quiet" onClick={close}>
          Cancel
        </button>
        <button className="btn" onClick={save} title="Save for every service. Never changes what is on the screens.">
          Save to library <kbd>Ctrl+S</kbd>
        </button>
      </footer>
      {picking && (
        <div className="wp-scrim" onMouseDown={(e) => e.target === e.currentTarget && setPicking(false)}>
          <div className="wp-dialog dialog--picker" role="dialog" aria-label="Choose a picture">
            <header className="wp-dialog__head">
              <h2>Choose a picture</h2>
              <button className="wp-btn wp-btn--quiet" onClick={() => setPicking(false)}>
                Cancel
              </button>
            </header>
            <MediaGrid kind="image" onPick={(m) => (picking === "object" ? setCur({ image: m.path }) : setSlide({ image: m.path, title: slide?.title || m.title }), setPicking(false))} />
          </div>
        </div>
      )}
    </div>
  );
}

const FONTS = ["", "Noto Sans", "Georgia", "Arial Black", "Trebuchet MS", "Courier New"];

/** The selected object's properties (ProPresenter's inspector). */
function ObjectInspector({ o, set, onPicture, onArrange, onDelete }: { o: SlideObject; set: (p: Partial<SlideObject>) => void; onPicture: () => void; onArrange: (d: 1 | -1 | "front" | "back") => void; onDelete: () => void }) {
  const num = (k: keyof SlideObject, label: string, min: number, max: number, step = 1) => (
    <label className="prop">
      <span>{label}</span>
      <input type="number" min={min} max={max} step={step} value={Number(o[k] ?? 0)} onChange={(e) => set({ [k]: Number(e.target.value) } as Partial<SlideObject>)} aria-label={label} />
    </label>
  );
  const colour = (k: "color" | "fill" | "stroke", label: string, none = false) => (
    <div className="prop">
      <span>{label}</span>
      <span className="obj-colour">
        <input type="color" value={(o[k] as string) || "#000000"} onChange={(e) => set({ [k]: e.target.value })} aria-label={label} />
        <ColourPicker onPick={(c) => set({ [k]: c })} />
        {none && (
          <button className={`btn-quiet ${!o[k] ? "is-on" : ""}`} onClick={() => set({ [k]: null })}>
            None
          </button>
        )}
      </span>
    </div>
  );
  return (
    <>
      <h3>{o.kind === "text" ? "Text box" : o.kind === "image" ? "Picture" : o.shape === "ellipse" ? "Oval" : "Box"}</h3>
      {o.kind === "text" && (
        <>
          <label className="prop prop--block">
            <span>Text</span>
            <textarea rows={4} value={o.text ?? ""} onChange={(e) => set({ text: e.target.value })} aria-label="Object text" />
          </label>
          {num("size", "Size (% of height)", 1, 40, 0.5)}
          {colour("color", "Colour")}
          {colour("fill", "Background", true)}
          <label className="prop">
            <span>Font</span>
            <select value={o.font ?? ""} onChange={(e) => set({ font: e.target.value || undefined })}>
              {FONTS.map((f) => (
                <option key={f} value={f}>
                  {f || "The slide font"}
                </option>
              ))}
            </select>
          </label>
          <div className="prop-buttons">
            <button className={`char-btn ${o.bold ? "is-on" : ""}`} aria-pressed={!!o.bold} onClick={() => set({ bold: !o.bold })}>
              <b>B</b>
            </button>
            <button className={`char-btn ${o.italic ? "is-on" : ""}`} aria-pressed={!!o.italic} onClick={() => set({ italic: !o.italic })}>
              <i>I</i>
            </button>
            {(["left", "center", "right"] as const).map((a) => (
              <button key={a} className={`char-btn ${(o.align ?? "center") === a ? "is-on" : ""}`} aria-label={`Align ${a}`} onClick={() => set({ align: a })}>
                <Icon name={`align${a}`} />
              </button>
            ))}
            {(["top", "middle", "bottom"] as const).map((a) => (
              <button key={a} className={`char-btn ${(o.valign ?? "middle") === a ? "is-on" : ""}`} aria-label={`Text at the ${a}`} onClick={() => set({ valign: a })}>
                <Icon name={`align${a}`} />
              </button>
            ))}
          </div>
        </>
      )}
      {o.kind === "shape" && (
        <>
          {colour("fill", "Fill", true)}
          {colour("stroke", "Outline", true)}
          {o.stroke && num("strokeWidth", "Outline width", 0, 5, 0.1)}
        </>
      )}
      {o.kind === "image" && (
        <>
          <div className="prop-buttons">
            <button className="wp-btn" onClick={onPicture}>
              {o.image ? "Change picture…" : "Choose picture…"}
            </button>
          </div>
          <label className="prop">
            <span>Fit</span>
            <select value={o.fit ?? "cover"} onChange={(e) => set({ fit: e.target.value as "cover" | "contain" })}>
              <option value="cover">Fill the box</option>
              <option value="contain">Whole picture</option>
            </select>
          </label>
        </>
      )}
      {o.shape !== "ellipse" && num("radius", "Round corners", 0, 50)}
      {num("opacity", "Opacity", 0, 1, 0.05)}
      {num("rotate", "Turn (degrees)", -180, 180)}
      <label className="prop prop--check">
        <input type="checkbox" checked={!!o.shadow} onChange={(e) => set({ shadow: e.target.checked })} />
        <span>Shadow</span>
      </label>
      <div className="obj-pos">
        {num("x", "Left %", -100, 100, 0.5)}
        {num("y", "Top %", -100, 100, 0.5)}
        {num("w", "Width %", 1, 200, 0.5)}
        {num("h", "Height %", 1, 200, 0.5)}
      </div>
      <div className="prop-buttons">
        <button className="wp-btn wp-btn--quiet" onClick={() => onArrange("front")} title="In front of everything">
          To front
        </button>
        <button className="wp-btn wp-btn--quiet" onClick={() => onArrange(1)}>
          Forward
        </button>
        <button className="wp-btn wp-btn--quiet" onClick={() => onArrange(-1)}>
          Backward
        </button>
        <button className="wp-btn wp-btn--quiet" onClick={() => onArrange("back")} title="Behind everything">
          To back
        </button>
        <button className="wp-btn wp-btn--quiet btn-danger" onClick={onDelete}>
          Delete
        </button>
      </div>
    </>
  );
}
