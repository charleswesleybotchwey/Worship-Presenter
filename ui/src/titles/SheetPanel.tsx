import { useState } from "react";
import { api, pickSheetOpen, type Title } from "../api";
import { Icon } from "../Icon";
import { fromSheet, guessSheet, type SheetLink } from "./sheet";

/** The list of a title from an Excel file or a Google Sheet, with each column's place. */
export function SheetPanel({ t, onUse, onClose }: { t: Title; onUse: (p: Pick<Title, "rows" | "sheet">) => void; onClose: () => void }) {
  const [link, setLink] = useState(t.sheet?.at.startsWith("https://") ? t.sheet.at : "");
  const [got, setGot] = useState<{ cells: string[][]; sheet: SheetLink } | null>(null);
  const [busy, setBusy] = useState(false);
  const [bad, setBad] = useState<string | null>(null);
  const read = async (at: string) => {
    setBusy(true);
    setBad(null);
    try {
      const cells = await api.tableRead(at);
      setGot({ cells, sheet: t.sheet?.at === at && t.sheet.columns.length === t.fields.length ? t.sheet : guessSheet(at, cells, t) });
    } catch (e) {
      setBad(String(e instanceof Error ? e.message : e));
    } finally {
      setBusy(false);
    }
  };
  const words = t.fields.map((f, i) => ({ f, i })).filter(({ i }) => !t.pictures?.includes(i));
  const set = (p: Partial<SheetLink>) => got && setGot({ ...got, sheet: { ...got.sheet, ...p } });
  const rows = got ? fromSheet(t, got.cells, got.sheet) : [];
  const head = got?.cells[0] ?? [];
  const name = (c: number) => (got?.sheet.heads && head[c] ? head[c] : `Column ${String.fromCharCode(65 + (c % 26))}`);
  return (
    <div className="tsheet">
      {!got ? (
        <>
          <button className="wp-btn" autoFocus disabled={busy} onClick={async () => { const at = await pickSheetOpen(); if (at) void read(at); }}>
            <Icon name="import" /> Choose an Excel or CSV file
          </button>
          <form onSubmit={(e) => (e.preventDefault(), link.trim() && void read(link.trim()))}>
            <label>
              Or a Google Sheets link
              <input className="wp-input" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://docs.google.com/spreadsheets/…" aria-label="Google Sheets link" />
            </label>
            <button className="wp-btn" disabled={busy || !link.trim()}>
              {busy ? "Reading…" : "Read it"}
            </button>
          </form>
          <p className="wp-note">In Google Sheets press Share and choose “Anyone with the link”, then copy the link. The first sheet, or the one that was open, is read.</p>
        </>
      ) : (
        <>
          <label className="wp-check">
            <input type="checkbox" checked={got.sheet.heads} onChange={(e) => set({ heads: e.target.checked })} /> The first row holds headings
          </label>
          {words.map(({ f, i }) => (
            <label key={i} className="tsheet__col">
              <span>{f}</span>
              <select className="wp-input" aria-label={`Column for ${f}`} value={got.sheet.columns[i] ?? ""} onChange={(e) => set({ columns: got.sheet.columns.map((c, k) => (k === i ? (e.target.value === "" ? null : Number(e.target.value)) : c)) })}>
                <option value="">Not in the sheet</option>
                {head.map((_, c) => (
                  <option key={c} value={c}>
                    {name(c)}
                  </option>
                ))}
              </select>
            </label>
          ))}
          <ol className="tsheet__rows" aria-label="What was found">
            {rows.slice(0, 6).map((r, i) => (
              <li key={i}>{words.map(({ i: k }) => r[k]).filter(Boolean).join(", ")}</li>
            ))}
            {rows.length > 6 && <li>and {rows.length - 6} more</li>}
          </ol>
          <button className="wp-btn wp-btn--primary" disabled={!rows.length} onClick={() => onUse({ rows, sheet: got.sheet })}>
            Use {rows.length === 1 ? "this name" : `these ${rows.length}`}
          </button>
        </>
      )}
      {bad && <p className="ttab__bad">{bad}</p>}
      <button className="wp-btn wp-btn--quiet" onClick={onClose}>
        Cancel
      </button>
    </div>
  );
}
