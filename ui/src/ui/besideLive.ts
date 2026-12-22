import { useLayoutEffect } from "react";

/** Puts an open box beside the Live pane when there is room, so the words on the screens, the
 *  monitors and Go live all stay in sight while it is used. */
export function useBesideLive(ref: { current: HTMLElement | null }, open = true) {
  useLayoutEffect(() => {
    const box = ref.current;
    const pane = box?.closest(".ew-cell")?.getBoundingClientRect();
    if (!open || !box || !pane) return;
    const w = box.offsetWidth;
    if (pane.left < w + 20) return;
    Object.assign(box.style, { position: "fixed", left: `${pane.left - w - 10}px`, right: "auto", top: `${pane.top + 8}px`, bottom: "auto", maxHeight: `${window.innerHeight - pane.top - 24}px`, overflowY: "auto" });
    return () => void ["position", "left", "right", "top", "bottom", "maxHeight", "overflowY"].forEach((k) => ((box.style as unknown as Record<string, string>)[k] = ""));
  }, [ref, open]);
}
