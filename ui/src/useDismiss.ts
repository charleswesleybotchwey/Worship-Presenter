import { useEffect, useRef } from "react";

/** A popover that gets out of the way: Esc or a click anywhere outside it closes it. The
 *  button that opens it (marked data-opens-popover) toggles it itself, and menus, pickers
 *  and dialogs opened from inside it do not count as outside. */
export function useDismiss<T extends HTMLElement>(onClose: () => void) {
  const ref = useRef<T>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      e.preventDefault();
      e.stopPropagation();
      close.current();
    };
    const down = (e: PointerEvent) => {
      const el = ref.current;
      const t = e.target as Element | null;
      if (!el || !t || !t.isConnected || el.contains(t)) return;
      if (t.closest("[data-opens-popover], [role=menu], [role=dialog][aria-modal=true], .wp-ctxmenu, .ctx-menu")) return;
      close.current();
    };
    window.addEventListener("keydown", key, true);
    window.addEventListener("pointerdown", down, true);
    return () => {
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("pointerdown", down, true);
    };
  }, []);
  return ref;
}
