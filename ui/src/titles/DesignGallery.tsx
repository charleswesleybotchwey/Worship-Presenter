import { useEffect, useMemo, useState } from "react";
import { api, type Title } from "../api";
import { Icon } from "../Icon";
import { find } from "../match";
import { brandColor, useBrand } from "../theme/brand";
import { DESIGNS, GROUPS, titleFrom, type Design } from "./designs";
import { COLOURS, dress } from "./look";
import { anchor, fullHeight } from "./motion";
import { DesignPic } from "./TitlesTab";
import { NO_PHOTO } from "./TitleView";

// Every ready design, by what it is for, in any of the colour sets, and the church's own
// titles to start another from.

/** The part of the picture worth showing small. */
const lookOf = (t: Title): Design["look"] => {
  const whole = t.layers.some((l) => !l.hidden && fullHeight(l));
  const x = Math.min(...t.layers.map((l) => l.x));
  return whole || x > 300 ? [1, 0, 0] : [1.6, 0, { top: 0, middle: 50, bottom: 100 }[anchor(t)]];
};
const mine = (t: Title): Design => ({ key: `mine-${t.id}`, group: "mine", name: t.name, fields: t.fields, numbers: t.numbers, pictures: t.pictures, layers: t.layers, sample: t.rows[0] ?? t.fields.map((f, i) => (t.pictures?.includes(i) ? NO_PHOTO : f)), look: lookOf(t), also: { stay: t.stay, ends: t.ends, swap: t.swap, aside: t.aside, screens: t.screens } });

/** Nothing but one line of words, to build a title from the beginning. */
export const EMPTY: Design = {
  key: "empty", group: "empty", name: "Empty", fields: ["Name"], sample: ["Your words"], look: [1.6, 0, 100],
  layers: [{ id: "words", name: "Name", kind: "text", field: 0, text: "", x: 110, y: 860, w: 1500, h: 100, size: 64, weight: 700, color: "#ffffff", font: "Noto Sans", align: "left", opacity: 1, in: { how: "fade", start: 0, len: 500 }, out: { how: "fade", start: 0, len: 300 } }],
};

export function DesignGallery({ onPick, onClose }: { onPick: (d: Design) => void; onClose: () => void }) {
  const [group, setGroup] = useState("people");
  const [q, setQ] = useState("");
  const [set, setSet] = useState<string | null>(null);
  const [own, setOwn] = useState<Design[]>([]);
  const brand = useBrand();
  useEffect(() => {
    api.titlesList().then((all) => setOwn(all.map(mine))).catch(() => {});
  }, []);
  const colours = COLOURS.find((c) => c.key === set) ?? null;
  const shown = useMemo(() => {
    const from = q.trim() ? find([...DESIGNS, ...own], q, (d) => `${d.name} ${GROUPS.find(([k]) => k === d.group)?.[1] ?? "Your titles"} ${d.fields.join(" ")}`) : group === "mine" ? own : DESIGNS.filter((d) => d.group === group);
    if (!colours) return from;
    const real = (c: string) => brandColor(c, brand);
    return from.map((d) => ({ ...d, layers: dress({ ...titleFrom(d), layers: d.layers }, colours, real).layers }));
  }, [group, q, own, colours, brand]);
  const groups = [...GROUPS, ...(own.length ? [["mine", "Your titles"] as [string, string]] : [])];
  return (
    <div className="wp-scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()} onKeyDown={(e) => e.key === "Escape" && !e.defaultPrevented && (e.stopPropagation(), q ? setQ("") : onClose())}>
      <div className="wp-dialog dgal" role="dialog" aria-modal="true" aria-label="Choose a design">
        <header className="wp-dialog__head">
          <h2>Choose a design</h2>
          <input className="wp-input dgal__find" type="search" autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Find in ${DESIGNS.length} designs`} aria-label="Find a design" />
          <button className="wp-btn wp-btn--quiet" onClick={onClose}>
            Close
          </button>
        </header>
        <div className="dgal__colours" role="radiogroup" aria-label="Colours">
          <button role="radio" aria-checked={!set} className={!set ? "is-on" : ""} onClick={() => setSet(null)}>
            As drawn
          </button>
          {COLOURS.map((c) => (
            <button key={c.key} role="radio" aria-checked={set === c.key} aria-label={c.name} title={c.name} className={`dgal__set ${set === c.key ? "is-on" : ""}`} onClick={() => setSet(c.key)}>
              <i style={{ background: brandColor(c.main, brand) }} />
              <i style={{ background: brandColor(c.accent, brand) }} />
              {c.key === "brand" && <span>Your brand</span>}
            </button>
          ))}
        </div>
        <div className="dgal__body">
          <nav className="dgal__groups" aria-label="Kinds of design">
            {groups.map(([k, n]) => (
              <button key={k} className={!q && group === k ? "is-current" : ""} aria-pressed={!q && group === k} onClick={() => (setGroup(k), setQ(""))}>
                <span>{n}</span>
                <em>{(k === "mine" ? own : DESIGNS.filter((d) => d.group === k)).length}</em>
              </button>
            ))}
            <button className="dgal__empty" onClick={() => onPick(EMPTY)}>
              <Icon name="plus" /> Start empty
            </button>
          </nav>
          <div className="dgal__grid">
            {shown.map((d) => (
              <button key={d.key} onClick={() => onPick(d)}>
                <DesignPic d={d} scene />
                <strong>{d.name}</strong>
              </button>
            ))}
            {!shown.length && <p className="wp-note">No design with those letters.</p>}
          </div>
        </div>
      </div>
    </div>
  );
}
