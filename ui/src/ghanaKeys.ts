// Typing Akan (Twi, Fante), Ga, Ewe and Dagbani letters on any keyboard, in every text box
// of the app: Ctrl+Alt (or AltGr) with E, O, N, G, Z gives ɛ ɔ ŋ ɣ ʒ (Shift for capitals),
// and after a letter, Ctrl+Alt with ' ` or ~ adds a tone mark (é è ẽ).

/** Key (by its place on the keyboard) → [small, capital]. */
export const LETTER_KEYS: Record<string, [string, string]> = {
  KeyE: ["ɛ", "Ɛ"],
  KeyO: ["ɔ", "Ɔ"],
  KeyN: ["ŋ", "Ŋ"],
  KeyG: ["ɣ", "Ɣ"],
  KeyZ: ["ʒ", "Ʒ"],
};

/** Tone marks, put on the letter before the cursor. */
export const MARK_KEYS: Record<string, string> = {
  Quote: "́", // high: é
  Backquote: "̀", // low: è
  "Shift+Backquote": "̃", // nasal: ẽ
};

/** What this key press types, if it is one of ours. */
export function ghanaianKey(e: Pick<KeyboardEvent, "code" | "ctrlKey" | "altKey" | "shiftKey" | "metaKey"> & { altGraph?: boolean }): string | null {
  if (!((e.ctrlKey && e.altKey) || e.altGraph) || e.metaKey) return null;
  const letter = LETTER_KEYS[e.code];
  if (letter) return letter[e.shiftKey ? 1 : 0];
  return MARK_KEYS[`${e.shiftKey ? "Shift+" : ""}${e.code}`] ?? null;
}

const typable = (t: EventTarget | null): t is HTMLInputElement | HTMLTextAreaElement | HTMLElement => {
  const el = t as HTMLElement | null;
  if (!el) return false;
  if (el.isContentEditable) return true;
  if (el instanceof HTMLTextAreaElement) return !el.readOnly;
  return el instanceof HTMLInputElement && !el.readOnly && ["text", "search", "", "url", "email"].includes(el.type);
};

/** Once, for the whole window. */
export function installGhanaianKeys(win: Window = window): () => void {
  const onKey = (e: KeyboardEvent) => {
    if (!typable(e.target)) return;
    const ch = ghanaianKey({ code: e.code, ctrlKey: e.ctrlKey, altKey: e.altKey, shiftKey: e.shiftKey, metaKey: e.metaKey, altGraph: e.getModifierState?.("AltGraph") });
    if (!ch) return;
    e.preventDefault();
    e.stopPropagation();
    // as if typed: the box's own undo and change events work as usual
    if (!win.document.execCommand("insertText", false, ch)) {
      const el = e.target as HTMLInputElement;
      const [a, b] = [el.selectionStart ?? el.value.length, el.selectionEnd ?? el.value.length];
      el.setRangeText(ch, a, b, "end");
      el.dispatchEvent(new Event("input", { bubbles: true }));
    }
  };
  win.addEventListener("keydown", onKey, true);
  return () => win.removeEventListener("keydown", onKey, true);
}

/** "Ctrl+Alt+E" for ɛ, for tooltips. */
export function keyFor(ch: string): string | null {
  for (const [code, [small, cap]] of Object.entries(LETTER_KEYS)) {
    if (ch === small) return `Ctrl+Alt+${code.slice(3)}`;
    if (ch === cap) return `Ctrl+Alt+Shift+${code.slice(3)}`;
  }
  const mark = Object.entries(MARK_KEYS).find(([, m]) => m === ch)?.[0];
  return mark ? `Ctrl+Alt+${mark.replace("Quote", "'").replace("Backquote", "`")}` : null;
}

/** The tone marks, as buttons show them. */
export const TONE_MARKS: [string, string][] = [
  ["\u0301", "high tone (é)"],
  ["\u0300", "low tone (è)"],
  ["\u0303", "nasal (ẽ)"],
];
