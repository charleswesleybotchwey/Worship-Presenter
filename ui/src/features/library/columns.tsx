import { useState } from "react";
import { Icon } from "../../Icon";
import { ContextMenu } from "../service/panes";

// Which columns a list shows: right-click its header and tick them. Kept on this computer.

export type SongColumn = "number" | "title" | "first_line" | "langs" | "author" | "copyright";
type Column<T extends string> = { id: T; label: string; /** the list means nothing without it */ always?: boolean };

export const SONG_COLUMNS: (Column<SongColumn> & { width: string })[] = [
  { id: "number", label: "Number", width: "100px" },
  { id: "title", label: "Title", always: true, width: "minmax(120px, 1.1fr)" },
  { id: "first_line", label: "First line", width: "minmax(120px, 1.5fr)" },
  { id: "langs", label: "Languages", width: "minmax(84px, 120px)" },
  { id: "author", label: "Author", width: "minmax(80px, .9fr)" },
  { id: "copyright", label: "Copyright", width: "minmax(76px, .7fr)" },
];

export const songGrid = (shown: SongColumn[]) => SONG_COLUMNS.filter((c) => shown.includes(c.id)).map((c) => c.width).join(" ");

/** What was kept, made safe: only columns there are, and always the title. */
export function readColumns(raw: string | null): SongColumn[] {
  const all = SONG_COLUMNS.map((c) => c.id);
  try {
    // the hidden ones are kept, so a column added later shows by itself
    const hidden = JSON.parse(raw ?? "[]") as string[];
    return all.filter((c) => c === "title" || !hidden.includes(c));
  } catch {
    return all;
  }
}

const KEY = "wp-song-columns-hidden";
export function useSongColumns(): [SongColumn[], (c: SongColumn[]) => void] {
  const [shown, setShown] = useState(() => readColumns(localStorage.getItem(KEY)));
  return [shown, (c) => (localStorage.setItem(KEY, JSON.stringify(SONG_COLUMNS.map((x) => x.id).filter((x) => !c.includes(x)))), setShown(c))];
}

/** Ticks for the columns. It stays open, so several can be changed at once. */
export function ColumnMenu<T extends string>({ at, onClose, columns, shown, onChange }: { at: { x: number; y: number }; onClose: () => void; columns: Column<T>[]; shown: NoInfer<T>[]; onChange: (shown: T[]) => void }) {
  return (
    <ContextMenu x={at.x} y={at.y} onClose={onClose}>
      <p className="lt-cols__say">Columns to show</p>
      <div className="lt-cols">
        {columns.map((c) => {
          const on = shown.includes(c.id);
          return (
            <button key={c.id} role="menuitemcheckbox" aria-checked={on} disabled={c.always} title={c.always ? "This one always shows" : undefined} onClick={() => onChange(on ? shown.filter((x) => x !== c.id) : [...shown, c.id])}>
              <span className="lt-cols__box">{on && <Icon name="check" />}</span>
              {c.label}
            </button>
          );
        })}
      </div>
      {/* always there: the menu keeps its size, and its place on a small screen */}
      <button role="menuitem" disabled={shown.length === columns.length} onClick={() => (onChange(columns.map((c) => c.id)), onClose())}>
        Show them all
      </button>
    </ContextMenu>
  );
}
