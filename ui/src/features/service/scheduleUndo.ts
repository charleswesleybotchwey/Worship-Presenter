import { useCallback, useEffect, useRef, useState } from "react";
import type { ProgramItem } from "../../api";

type Items = ProgramItem[];
const same = (a: Items, b: Items) => a.length === b.length && a.every((x, i) => x === b[i]);
const MOST = 60;

/** What changed between two service orders, in a few words. */
export function changeName(from: Items, to: Items): string {
  const gone = from.filter((x) => !to.includes(x)).length;
  const come = to.filter((x) => !from.includes(x)).length;
  if (gone && !come) return gone === 1 ? "an item taken out" : `${gone} items taken out`;
  if (come && !gone) return come === 1 ? "an item added" : `${come} items added`;
  if (!come && !gone) return "a move";
  return "a change";
}

/** Undo and redo for the service order. `opened` counts the services opened: another service
 *  starts afresh, so an item never crosses into it. */
export function useScheduleUndo(schedule: Items, setSchedule: React.Dispatch<React.SetStateAction<Items>>, opened: React.RefObject<number>) {
  const past = useRef<Items[]>([]);
  const future = useRef<Items[]>([]);
  const last = useRef<{ items: Items; of: number }>({ items: schedule, of: opened.current ?? 0 });
  const [, draw] = useState(0);

  useEffect(() => {
    const was = last.current;
    if (was.items === schedule) return;
    const of = opened.current ?? 0;
    last.current = { items: schedule, of };
    if (of !== was.of) (past.current = []), (future.current = []);
    else if (!same(was.items, schedule)) {
      past.current = [...past.current.slice(1 - MOST), was.items];
      future.current = [];
    }
    draw((n) => n + 1);
  }, [schedule, opened]);

  /** Put in place without making a step of it (the effect above finds it there already). */
  const put = useCallback(
    (items: Items) => {
      last.current = { ...last.current, items };
      setSchedule(items);
      draw((n) => n + 1);
    },
    [setSchedule],
  );

  const go = (back: boolean): string | null => {
    const [from, to] = back ? [past, future] : [future, past];
    const items = from.current[from.current.length - 1];
    // another service is on its way in: nothing of the old one goes into it
    if (!items || last.current.of !== opened.current) return null;
    const now = last.current.items;
    from.current = from.current.slice(0, -1);
    to.current = [...to.current, now];
    put(items);
    return back ? changeName(items, now) : changeName(now, items);
  };

  /** A change that follows from the library (a new title, a song deleted there): made in the
   *  service order and in every step kept, so that undo never brings the old one back. */
  const follow = useCallback(
    (f: (items: Items) => Items) => {
      past.current = past.current.map(f);
      future.current = future.current.map(f);
      const next = f(last.current.items);
      if (!same(next, last.current.items)) put(next);
    },
    [put],
  );

  return {
    undo: () => go(true),
    redo: () => go(false),
    canUndo: past.current.length > 0,
    canRedo: future.current.length > 0,
    /** The newest step led to exactly this order: undoing it is taking that change back. */
    justMade: (items: Items) => last.current.items === items && past.current.length > 0,
    follow,
  };
}
