import { useEffect, useRef, useState } from "react";
import { Icon } from "../../Icon";
import { langName } from "../../languages";
import { sectionName } from "../service/SlideList";

// The song editor's side-by-side view: every language in its own column, each part
// ([V1], [C]…) on one row, so a volunteer sees at a glance that the Fante verse 2 is
// opposite the English verse 2, and types into either without switching tabs.

export interface Part {
  label: string;
  text: string;
}

/** A lyrics body into its parts, in order (words before the first label: label ""). */
export function splitParts(body: string): Part[] {
  const out: { label: string; lines: string[] }[] = [];
  for (const line of body.replace(/\r\n?/g, "\n").split("\n")) {
    const m = line.trim().match(/^\[(.+)\]$/);
    if (m) out.push({ label: m[1].trim(), lines: [] });
    else {
      if (!out.length) out.push({ label: "", lines: [] });
      out[out.length - 1].lines.push(line);
    }
  }
  return out.map((p) => ({ label: p.label, text: p.lines.join("\n").replace(/^\n+/, "").replace(/\s+$/, "") })).filter((p) => p.label || p.text);
}

export function joinParts(parts: Part[]): string {
  return parts.map((p) => (p.label ? `[${p.label}]\n${p.text}` : p.text)).join("\n\n") + "\n";
}

/** The rows: the first language's order, then any part only another language has. */
export function rowLabels(bodies: string[]): string[] {
  const seen: string[] = [];
  for (const b of bodies) for (const p of splitParts(b)) if (!seen.includes(p.label)) seen.push(p.label);
  return seen;
}

/** One part's words in one language. */
export function setPart(body: string, label: string, text: string): string {
  const parts = splitParts(body);
  const i = parts.findIndex((p) => p.label === label);
  if (i >= 0) parts[i] = { label, text: text.replace(/\s+$/, "") };
  else if (text.trim()) parts.push({ label, text: text.replace(/\s+$/, "") });
  return joinParts(parts);
}

/** A whole part taken out of one language's words. */
export function dropPart(body: string, label: string): string {
  return joinParts(splitParts(body).filter((p) => p.label !== label));
}

/** The play order without a part that is gone ("V1 C V2 C" without V2: "V1 C C"). */
export function dropFromOrder(order: string, label: string): string {
  const gone = label.trim().toLowerCase();
  return order.split(/[\s,]+/).filter((x) => x && x.toLowerCase() !== gone).join(" ");
}

export type Focused = { el: HTMLTextAreaElement; set: (v: string) => void; lang: number };

function PartArea({ text, lang, label, langIdx, onChange, onFocus, empty }: { text: string; lang: string; label: string; langIdx: number; onChange: (v: string) => void; onFocus: (f: Focused) => void; empty: boolean }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  // typed words stay as typed while the box has the cursor (a new line at the end is kept)
  const [v, setV] = useState(text);
  useEffect(() => {
    if (document.activeElement !== ref.current) setV(text);
  }, [text]);
  const rows = Math.max(2, v.split("\n").length);
  const set = (x: string) => (setV(x), onChange(x));
  return (
    <textarea
      ref={ref}
      className={`sbs__area ${empty ? "is-missing" : ""}`}
      rows={rows}
      value={v}
      lang={lang}
      spellCheck={lang.startsWith("en")}
      placeholder={empty ? `No ${langName(lang)} words for ${label ? sectionName(label) : "this part"} yet` : undefined}
      aria-label={`${langName(lang)}, ${label ? sectionName(label) : "words"}`}
      onFocus={(e) => onFocus({ el: e.currentTarget, set, lang: langIdx })}
      onChange={(e) => set(e.target.value)}
    />
  );
}

export function SideBySideLyrics({ lyrics, onChange, onFocus, onRemove }: { lyrics: { lang: string; body: string }[]; /** the whole part, in every language */ onRemove: (label: string) => void; onChange: (langIdx: number, body: string) => void; onFocus: (f: Focused) => void }) {
  const parts = lyrics.map((l) => splitParts(l.body));
  const rows = rowLabels(lyrics.map((l) => l.body));
  const cols = { gridTemplateColumns: `88px repeat(${lyrics.length}, minmax(0, 1fr))` };
  return (
    <div className="sbs" role="group" aria-label="Lyrics side by side">
      <div className="sbs__row sbs__row--head" style={cols}>
        <span />
        {lyrics.map((l, i) => (
          <strong key={l.lang}>
            {langName(l.lang)}
            {i === 0 ? "" : i === 1 ? " (second)" : ` (${i + 1})`}
          </strong>
        ))}
      </div>
      {rows.map((label) => {
        const lines = parts.map((p) => (p.find((x) => x.label === label)?.text ?? "").split("\n").filter(Boolean).length);
        const uneven = lines.some((n) => n > 0) && lines.some((n) => n !== lines[0]);
        return (
          <div key={label || "_"} className="sbs__row" style={cols}>
            <span className="sbs__label" title={uneven ? `The languages have different numbers of lines here (${lines.join(" / ")})` : undefined}>
              <span className="sbs__name">
                {label ? sectionName(label) : "Words"}
                {rows.length > 1 && (
                  <button type="button" className="wp-icon-btn sbs__del" aria-label={`Delete ${label ? sectionName(label) : "these words"}`} title={`Delete ${label ? sectionName(label) : "these words"}${lyrics.length > 1 ? ", in every language" : ""}`} onClick={() => onRemove(label)}>
                    <Icon name="trash" />
                  </button>
                )}
              </span>
              {uneven && <small className="sbs__warn">{lines.join(" / ")} lines</small>}
            </span>
            {lyrics.map((l, i) => {
              const part = parts[i].find((x) => x.label === label);
              return <PartArea key={l.lang} text={part?.text ?? ""} lang={l.lang} label={label} langIdx={i} empty={!part} onFocus={onFocus} onChange={(v) => onChange(i, setPart(l.body, label, v))} />;
            })}
          </div>
        );
      })}
    </div>
  );
}
