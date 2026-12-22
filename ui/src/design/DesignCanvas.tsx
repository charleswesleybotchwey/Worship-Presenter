import { useEffect, useRef, useState } from "react";
import { ObjectBody, objectStyle } from "./CanvasView";
import { newObject, restack, tidy, type SlideObject } from "./objects";
import { catchMiddle } from "../ui/useUndo";

// The slide editor's canvas: click to select, drag to move (the middle of the slide catches
// it), pull an edge or a corner to resize, double-click words to type them there; arrow keys
// nudge (Shift: further), Delete removes, Ctrl+D duplicates, Esc deselects.

type Drag = { id: string; /** "move", or the edges being pulled: "n", "se"… */
  mode: string; x0: number; y0: number; o: SlideObject };

export function DesignCanvas({ objects, selected, onSelect, onChange }: { objects: SlideObject[]; selected: string | null; onSelect: (id: string | null) => void; onChange: (list: SlideObject[]) => void }) {
  const stage = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [mid, setMid] = useState<[boolean, boolean]>([false, false]);
  const [typing, setTyping] = useState<string | null>(null);
  const set = (id: string, p: Partial<SlideObject>) => onChange(objects.map((o) => (o.id === id ? tidy({ ...o, ...p }) : o)));

  useEffect(() => {
    if (!drag) return;
    const move = (e: PointerEvent) => {
      const r = stage.current!.getBoundingClientRect();
      const dx = ((e.clientX - drag.x0) / r.width) * 100;
      const dy = ((e.clientY - drag.y0) / r.height) * 100;
      const snap = (n: number) => (e.altKey ? n : Math.round(n * 2) / 2);
      // a click that shakes a little is not a move
      if (Math.abs(e.clientX - drag.x0) + Math.abs(e.clientY - drag.y0) < 3) return;
      const { o, mode } = drag;
      if (mode === "move") {
        const [x, cx] = e.altKey ? [o.x + dx, false] : catchMiddle(snap(o.x + dx), o.w);
        const [y, cy] = e.altKey ? [o.y + dy, false] : catchMiddle(snap(o.y + dy), o.h, 2);
        setMid([cx, cy]);
        return set(drag.id, { x, y });
      }
      const p = { x: o.x, y: o.y, w: o.w, h: o.h };
      if (mode.includes("e")) p.w = snap(Math.max(2, o.w + dx));
      if (mode.includes("s")) p.h = snap(Math.max(2, o.h + dy));
      if (mode.includes("w")) (p.x = Math.min(o.x + o.w - 2, snap(o.x + dx))), (p.w = o.x + o.w - p.x);
      if (mode.includes("n")) (p.y = Math.min(o.y + o.h - 2, snap(o.y + dy))), (p.h = o.y + o.h - p.y);
      set(drag.id, p);
    };
    const up = () => (setDrag(null), setMid([false, false]));
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    return () => (window.removeEventListener("pointermove", move), window.removeEventListener("pointerup", up));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drag]);

  const onKey = (e: React.KeyboardEvent) => {
    const o = objects.find((x) => x.id === selected);
    if (!o) return;
    const step = e.shiftKey ? 5 : 0.5;
    const nudge: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    if (nudge[e.key]) {
      e.preventDefault();
      set(o.id, { x: o.x + nudge[e.key][0], y: o.y + nudge[e.key][1] });
    } else if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      onChange(objects.filter((x) => x.id !== o.id));
      onSelect(null);
    } else if (e.ctrlKey && e.key.toLowerCase() === "d") {
      e.preventDefault();
      const copy = tidy({ ...structuredClone(o), id: newObject(o.kind).id, x: o.x + 3, y: o.y + 3 });
      onChange([...objects, copy]);
      onSelect(copy.id);
    } else if (e.key === "Escape") onSelect(null);
  };

  return (
    <div
      ref={stage}
      className="dz"
      tabIndex={0}
      role="application"
      aria-label="Slide design: arrow keys move the selected object, Delete removes it"
      onKeyDown={onKey}
      onPointerDown={(e) => e.target === e.currentTarget && onSelect(null)}
    >
      <div className="cv">
        {objects.map((o) => (
          <div
            key={o.id}
            className={`cv-obj dz-obj ${o.id === selected ? "is-selected" : ""}`}
            style={objectStyle(o)}
            data-object={o.kind}
            onPointerDown={(e) => {
              e.stopPropagation();
              stage.current?.focus();
              onSelect(o.id);
              setDrag({ id: o.id, mode: "move", x0: e.clientX, y0: e.clientY, o });
            }}
            onDoubleClick={() => o.kind === "text" && setTyping(o.id)}
            title={o.kind === "text" ? "Double-click to type" : undefined}
          >
            {typing === o.id && o.kind === "text" ? (
              <textarea
                className="dz-type"
                autoFocus
                aria-label="The words of this box"
                value={o.text ?? ""}
                style={{ fontSize: `${o.size ?? 8}cqh`, color: o.color ?? "#fff", background: o.fill ?? undefined, fontWeight: o.bold ? 700 : 400, fontStyle: o.italic ? "italic" : undefined, fontFamily: o.font || undefined, textAlign: o.align ?? "center" }}
                onFocus={(e) => e.currentTarget.select()}
                onPointerDown={(e) => e.stopPropagation()}
                onKeyDown={(e) => (e.stopPropagation(), e.key === "Escape" && (e.preventDefault(), setTyping(null), stage.current?.focus()))}
                onChange={(e) => set(o.id, { text: e.target.value })}
                onBlur={() => setTyping(null)}
              />
            ) : (
              <ObjectBody o={o} />
            )}
            {o.id === selected &&
              typing !== o.id &&
              ["n", "s", "e", "w", "ne", "nw", "sw", "se"].map((h) => (
                <span
                  key={h}
                  className={`dz-handle dz-handle--${h}`}
                  aria-hidden="true"
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    setDrag({ id: o.id, mode: h, x0: e.clientX, y0: e.clientY, o });
                  }}
                />
              ))}
          </div>
        ))}
        {mid[0] && <span className="mid-line mid-line--v" aria-hidden="true" />}
        {mid[1] && <span className="mid-line mid-line--h" aria-hidden="true" />}
        {!objects.length && <p className="dz-empty">Add text, a shape or a picture from the bar above.</p>}
      </div>
    </div>
  );
}

export { restack };
