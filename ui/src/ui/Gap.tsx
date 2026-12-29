import { useRef } from "react";

/** The space between two cards, held to resize them. The whole gap is the handle, with a small
 *  grip in its middle; double-click puts it back, arrow keys move it, Esc while dragging undoes. */
export function Gap({
  axis,
  label,
  hint,
  begin,
  show,
  keep,
  back,
}: {
  /** "x": between two cards side by side; "y": one above the other */
  axis: "x" | "y";
  label: string;
  hint?: string;
  /** Called when it is picked up: gives back what a move of `d` pixels from there means. */
  begin: () => (d: number) => object;
  /** While moving: only drawn. `null`: as it was. */
  show: (v: object | null) => void;
  keep: (v: object) => void;
  back: () => void;
}) {
  const stop = useRef<(() => void) | null>(null);
  const step = (d: number) => keep(begin()(d));
  return (
    <div
      className={`wp-gap wp-gap--${axis}`}
      role="separator"
      aria-orientation={axis === "x" ? "vertical" : "horizontal"}
      aria-label={label}
      title={hint ?? "Drag to resize. Double-click to put it back."}
      tabIndex={0}
      onDoubleClick={back}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        stop.current?.();
        const el = e.currentTarget;
        // (not focused by the mouse: the arrows go on turning the slides after a drag)
        // the pointer stays with the gap, over pictures and web pages too
        el.setPointerCapture(e.pointerId);
        const at = (m: { clientX: number; clientY: number }) => (axis === "x" ? m.clientX : m.clientY);
        const from = at(e);
        const to = begin();
        let v: object | null = null;
        let frame = 0;
        const move = (m: PointerEvent) => {
          // a click is not a move
          if (!v && Math.abs(at(m) - from) < 2) return;
          v = to(at(m) - from);
          frame ||= requestAnimationFrame(() => ((frame = 0), v && show(v)));
        };
        const end = (save: boolean) => {
          stop.current = null;
          cancelAnimationFrame(frame);
          el.classList.remove("is-held");
          el.removeEventListener("pointermove", move);
          el.removeEventListener("pointerup", up);
          el.removeEventListener("pointercancel", cancel);
          window.removeEventListener("keydown", esc, true);
          if (save && v) keep(v);
          else show(null);
        };
        const up = () => end(true);
        const cancel = () => end(false);
        const esc = (k: KeyboardEvent) => k.key === "Escape" && (k.preventDefault(), k.stopPropagation(), end(false));
        stop.current = cancel;
        el.classList.add("is-held");
        el.addEventListener("pointermove", move);
        el.addEventListener("pointerup", up);
        el.addEventListener("pointercancel", cancel);
        window.addEventListener("keydown", esc, true);
      }}
      onKeyDown={(e) => {
        const [less, more] = axis === "x" ? ["ArrowLeft", "ArrowRight"] : ["ArrowUp", "ArrowDown"];
        if (e.key !== less && e.key !== more) return;
        // these keys turn slides elsewhere
        e.preventDefault();
        e.stopPropagation();
        step((e.key === less ? -1 : 1) * (e.shiftKey ? 40 : 10));
      }}
    />
  );
}
