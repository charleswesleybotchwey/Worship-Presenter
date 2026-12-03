import { useEffect, useRef, useState } from "react";
import { ObjectBody, objectStyle } from "./CanvasView";
import { newObject, restack, tidy, type SlideObject } from "./objects";

// The slide editor's canvas: click to select, drag to move, the corner to resize; arrow
// keys nudge (Shift: further), Delete removes, Ctrl+D duplicates, Esc deselects.

type Drag = { id: string; mode: "move" | "size"; x0: number; y0: number; o: SlideObject };

export function DesignCanvas({ objects, selected, onSelect, onChange }: { objects: SlideObject[]; selected: string | null; onSelect: (id: string | null) => void; onChange: (list: SlideObject[]) => void }) {
  const stage = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const set = (id: string, p: Partial<SlideObject>) => onChange(objects.map((o) => (o.id === id ? tidy({ ...o, ...p }) : o)));

  useEffect(() => {
    if (!drag) return;
    const move = (e: PointerEvent) => {
      const r = stage.current!.getBoundingClientRect();
      const dx = ((e.clientX - drag.x0) / r.width) * 100;
      const dy = ((e.clientY - drag.y0) / r.height) * 100;
      const snap = (n: number) => (e.altKey ? n : Math.round(n * 2) / 2);
      if (drag.mode === "move") set(drag.id, { x: snap(drag.o.x + dx), y: snap(drag.o.y + dy) });
      else set(drag.id, { w: snap(Math.max(2, drag.o.w + dx)), h: snap(Math.max(2, drag.o.h + dy)) });
    };
    const up = () => setDrag(null);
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
          >
            <ObjectBody o={o} />
            {o.id === selected && (
              <span
                className="dz-handle"
                aria-hidden="true"
                onPointerDown={(e) => {
                  e.stopPropagation();
                  setDrag({ id: o.id, mode: "size", x0: e.clientX, y0: e.clientY, o });
                }}
              />
            )}
          </div>
        ))}
        {!objects.length && <p className="dz-empty">Add text, a shape or a picture from the bar above.</p>}
      </div>
    </div>
  );
}

export { restack };
