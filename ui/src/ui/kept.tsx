import { useLayoutEffect, useRef, useState } from "react";

// The service page is taken down while Settings or an editor is open. What was chosen, typed
// and scrolled to in the library is kept here meanwhile, until the app closes.

const kept = new Map<string, unknown>();

/** As `useState`, but it comes back as it was left. */
export function useKept<T>(key: string, first: T | (() => T)) {
  const s = useState<T>(kept.has(key) ? () => kept.get(key) as T : first);
  useLayoutEffect(() => void kept.set(key, s[0]), [key, s[0]]); // eslint-disable-line react-hooks/exhaustive-deps
  return s;
}

/** A pane of the library: its lists come back scrolled to where they were left, as soon as
 *  they are long enough again. */
export function KeptPane({ id, hidden, children }: { id: string; hidden: boolean; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const at = `scroll:${id}`;
  useLayoutEffect(() => {
    const me = ref.current!;
    const back = new Map((kept.get(at) as Map<string, number> | undefined) ?? []);
    const seen = new MutationObserver(() => put());
    const stop = () => (back.clear(), seen.disconnect());
    const put = () => {
      for (const [list, top] of [...back]) {
        const el = me.querySelector(`.${CSS.escape(list)}`);
        if (!el || el.scrollHeight - el.clientHeight < top - 1) continue;
        el.scrollTop = top;
        back.delete(list);
      }
      if (!back.size) stop();
    };
    seen.observe(me, { childList: true, subtree: true });
    put();
    // whoever scrolls or types meanwhile is already somewhere else
    const t = setTimeout(stop, 4000);
    const by = ["wheel", "pointerdown", "keydown"] as const;
    by.forEach((e) => me.addEventListener(e, stop, { once: true, passive: true }));
    return () => (clearTimeout(t), stop());
  }, [at]);
  return (
    <div
      ref={ref}
      className="lib-pane"
      hidden={hidden}
      onScrollCapture={(e) => {
        const el = e.target as HTMLElement;
        if (!el.classList?.length || !el.offsetParent) return;
        kept.set(at, new Map((kept.get(at) as Map<string, number> | undefined) ?? []).set(el.classList[0], el.scrollTop));
      }}
    >
      {children}
    </div>
  );
}
