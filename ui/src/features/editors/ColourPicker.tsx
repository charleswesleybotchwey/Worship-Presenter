import { Icon } from "../../Icon";
import { useEffect, useRef, useState } from "react";

// A fuller colour choice for words in the lyrics: a palette, the colours used lately,
// any colour from the system picker, or a typed #hex.

const PALETTE = [
  "#ffffff", "#d9d9d9", "#a6a6a6", "#000000", "#ffd966", "#ffc000", "#f4b183", "#ed7d31",
  "#ff0000", "#c00000", "#ff66cc", "#d63384", "#b4a7d6", "#7030a0", "#9dc3e6", "#00b0f0",
  "#0070c0", "#002060", "#a9d18e", "#00b050", "#375623", "#c9a227", "#806000", "#7f6000",
];
const KEY = "wp.lyricColours";

function recent(): string[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "[]") as string[];
  } catch {
    return [];
  }
}
function remember(c: string) {
  try {
    localStorage.setItem(KEY, JSON.stringify([c, ...recent().filter((x) => x !== c)].slice(0, 8)));
  } catch {
    /* private window: no memory */
  }
}

export function ColourPicker({ onPick }: { onPick: (colour: string) => void }) {
  const [open, setOpen] = useState(false);
  const [hex, setHex] = useState("#ffd966");
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const off = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", off);
    document.addEventListener("keydown", esc);
    return () => (document.removeEventListener("mousedown", off), document.removeEventListener("keydown", esc));
  }, [open]);
  const pick = (c: string) => {
    remember(c);
    onPick(c);
    setOpen(false);
  };
  const valid = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(hex);
  const last = recent();
  return (
    <div className="cpick" ref={box}>
      {/* mousedown kept from the lyrics box, so the selected words stay selected */}
      <button className="char-btn cpick__btn" onMouseDown={(e) => e.preventDefault()} onClick={() => setOpen((o) => !o)} aria-expanded={open} title="Colour the selected words">
        <span className="cpick__a" style={{ borderColor: last[0] ?? "#ffd966" }}>A</span> <Icon name="caret" />
      </button>
      {open && (
        <div className="cpick__pop" role="dialog" aria-label="Colour for the selected words" onMouseDown={(e) => (e.target as HTMLElement).tagName !== "INPUT" && e.preventDefault()}>
          <div className="cpick__grid">
            {PALETTE.map((c) => (
              <button key={c} className="cpick__sw" style={{ background: c }} title={c} aria-label={`Colour ${c}`} onClick={() => pick(c)} />
            ))}
          </div>
          {last.length > 0 && (
            <>
              <span className="cpick__head">Used lately</span>
              <div className="cpick__grid">
                {last.map((c) => (
                  <button key={c} className="cpick__sw" style={{ background: c }} title={c} aria-label={`Colour ${c}`} onClick={() => pick(c)} />
                ))}
              </div>
            </>
          )}
          <div className="cpick__any">
            <input type="color" value={valid && hex.length === 7 ? hex : "#ffd966"} onChange={(e) => setHex(e.target.value)} aria-label="Any colour" />
            <input className="wp-input" value={hex} onChange={(e) => setHex(e.target.value.trim())} onKeyDown={(e) => e.key === "Enter" && valid && pick(hex.toLowerCase())} aria-label="Colour as #hex" maxLength={7} />
            <button className="wp-btn" disabled={!valid} onClick={() => pick(hex.toLowerCase())}>
              Apply
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
