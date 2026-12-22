import { useCallback, useEffect, useRef, useState } from "react";

/** Undo and redo for an editor's whole document. It watches the document, so every way of
 *  changing it counts; changes that follow each other closely (a drag, a slider, typing) are
 *  one step. Call `fresh()` when another document is opened. */
export function useUndo<T>(value: T, put: (v: T) => void, gap = 600) {
  const past = useRef<string[]>([]);
  const future = useRef<string[]>([]);
  const last = useRef(JSON.stringify(value));
  const at = useRef(0);
  const skip = useRef(true);
  const [, redraw] = useState(0);
  const json = JSON.stringify(value);
  useEffect(() => {
    if (json === last.current) return;
    if (!skip.current) {
      const now = Date.now();
      if (now - at.current > gap || !past.current.length) past.current = [...past.current.slice(-99), last.current];
      at.current = now;
      future.current = [];
    }
    skip.current = false;
    last.current = json;
    redraw((n) => n + 1);
  }, [json, gap]);
  const go = useCallback(
    (d: 1 | -1) => {
      const [from, to] = d < 0 ? [past, future] : [future, past];
      const v = from.current.pop();
      if (v == null) return;
      to.current = [...to.current, last.current];
      last.current = v;
      at.current = 0;
      put(JSON.parse(v) as T);
      redraw((n) => n + 1);
    },
    [put],
  );
  /** The next change is a document just opened, not an edit. */
  const fresh = useCallback(() => {
    past.current = [];
    future.current = [];
    skip.current = true;
  }, []);
  /** The next change is an edit (when what was opened is already in place). */
  const settled = useCallback(() => void (skip.current = false), []);
  return { undo: () => go(-1), redo: () => go(1), canUndo: past.current.length > 0, canRedo: future.current.length > 0, fresh, settled };
}

/** Ctrl+Z / Ctrl+Y (not while typing in a box: that has its own undo). True when it was one of them. */
export function undoKeys(e: React.KeyboardEvent, u: { undo: () => void; redo: () => void }): boolean {
  if (!(e.ctrlKey || e.metaKey) || (e.target as HTMLElement).closest("input:not([type=range], [type=checkbox], [type=color]), textarea, select")) return false;
  const k = e.key.toLowerCase();
  if (k !== "z" && k !== "y") return false;
  e.preventDefault();
  e.stopPropagation();
  if (k === "y" || e.shiftKey) u.redo();
  else u.undo();
  return true;
}

/** A moved box pulled onto the middle of the screen when it is near: its place, and whether it caught. */
export function catchMiddle(at: number, size: number, near = 1.4): [number, boolean] {
  return Math.abs(at + size / 2 - 50) < near ? [50 - size / 2, true] : [at, false];
}
