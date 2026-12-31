import { useUnsaved } from "../unsaved";
import { Icon } from "../Icon";
import * as React from "react";
import { askYes, tell } from "../ask";
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { api, type MediaItem } from "../api";
import { MediaGrid } from "../MediaLibrary";
import { FontPicker } from "./FontPicker";
import { BRAND_NAMES, brandColor, isBrand, resolveBrand, useBrand } from "./brand";
import { checkReadability, outsideSafe, type ReadIssue } from "./readability";
import { ThemeView, type Phase } from "./ThemeView";
import { useMediaUrl } from "./media";
import { same, withColoursOf } from "./same";
import {
  FIELD_NAMES,
  KIND_NAMES,
  blankTheme,
  newId,
  newLayer,
  asDrawn,
  boxLayer,
  placeOf,
  setPlace,
  type Rect,
  type Anim,
  type AnimKind,
  type Field,
  type Layer,
  type SlideData,
  type TextLayer,
  type TextStyle,
  type Theme,
  type ThemeKind,
  type ThemeRow,
  BOX_DEFAULT,
  type Gradient,
  sectionLook,
  type SectionKind,
  type SectionStyle,
} from "./types";
import { twoLanguagesOf } from "./types";
import { ThemeRules } from "./ThemeRules";
import { STYLE_NAMES, styleTheme, wear } from "./styles";
import { DESIGNS, GROUPS, LOWS, designTheme, lowTheme } from "./designs";
import { ArtProps, ThemeColours, firstArt } from "./ArtPanel";

// Theme editor: ProPresenter-style looks built from vMix-style layers.

const SAMPLES: Record<string, { name: string; data: SlideData }> = {
  bilingual: {
    name: "Hymn, English and Fante",
    data: { primary: ["O for a thousand tongues to sing", "My great Redeemer’s praise,"], second: ["Meenya ngyiramá apem matow ndwom", "Meyi mo Pomfò ayɛw,"], title: "MHB 1", copyright: "Public Domain", section: "Verse 1" },
  },
  single: { name: "Song, one language", data: { primary: ["Great is Thy faithfulness", "O God my Father"], second: [], title: "Great is Thy faithfulness", section: "Chorus" } },
  scripture: {
    name: "Scripture, two versions",
    data: {
      primary: ["For God so loved the world that He gave His only begotten Son, that whoever believes in Him should not perish but have everlasting life."],
      second: ["Na sɛdeɛ Onyankopɔn dɔɔ wiase nie, sɛ ɔde ne Ba a ɔwoo no korɔ no maeɛ, na obiara a ɔgye no die no anyera, na wanya daa nkwa."],
      reference: "Yohane 3:16",
    },
  },
  long: {
    name: "Very long verse",
    data: {
      primary: [
        "Now it came to pass, in the days when the judges ruled, that there was a famine in the land. And a certain man of Bethlehem, Judah, went to dwell in the country of Moab, he and his wife and his two sons. The name of the man was Elimelech, the name of his wife was Naomi.",
      ],
      second: [],
      reference: "Ruth 1:1-2",
    },
  },
};
Object.assign(SAMPLES, {
  chorus: { name: "Chorus", data: { primary: ["This is my story, this is my song,", "Praising my Saviour all the day long."], second: [], title: "MHB 422", section: "Chorus" } },
  bridge: { name: "Bridge", data: { primary: ["Echoes of mercy, whispers of love,", "Filled with His goodness, lost in His love."], second: [], title: "MHB 422", section: "Bridge" } },
  "pre-chorus": { name: "Pre-chorus", data: { primary: ["Watching and waiting,", "Looking above."], second: [], title: "MHB 422", section: "Pre-chorus" } },
  tag: { name: "Tag", data: { primary: ["All the day long."], second: [], title: "MHB 422", section: "Tag" } },
  ending: { name: "Ending", data: { primary: ["This is my story, this is my song."], second: [], title: "MHB 422", section: "Ending" } },
  lines: {
    name: "Four lines, two languages",
    data: {
      primary: ["Jesus! the name that charms our fears,", "That bids our sorrows cease;", "’Tis music in the sinner’s ears,", "’Tis life, and health, and peace."],
      second: ["Jesus! dzin a ɔma suro yi,", "Ɔma awerɛhow gyae;", "Ɔyɛ ndwom wɔ ɔbɔnefo aso,", "Ɔyɛ nkwa, ahoɔden, asomdwee."],
      title: "MHB 1",
      section: "Verse 2",
    },
  },
  few: { name: "Very few words", data: { primary: ["Hallelujah!"], second: [], title: "Hallelujah", section: "Ending" } },
  verse: { name: "One version", data: { primary: ["The LORD is my shepherd; I shall not want."], second: [], reference: "Psalm 23:1" } },
  short: { name: "Shortest verse", data: { primary: ["Jesus wept."], second: [], reference: "John 11:35" } },
  longref: { name: "Long reference", data: { primary: ["Rejoice evermore."], second: [], reference: "1 Thessalonians 5:16" } },
  notice: { name: "Notice", data: { primary: ["Sunday 15 November, 9 am.", "Bring your harvest offering."], second: [], title: "Harvest Thanksgiving" } },
  noticelong: { name: "Long notice", data: { primary: ["The Women’s Fellowship meets on Tuesday at 6 pm in the chapel. Every woman of the church is welcome; bring your Bible and a friend."], second: [], title: "Women’s Fellowship" } },
} satisfies typeof SAMPLES);
/** The words tried under the slide, for each kind of layout. */
const tries = (k: ThemeKind) => (k === "scripture" ? ["scripture", "verse", "long", "short", "longref"] : k === "announcement" ? ["notice", "noticelong"] : ["bilingual", "single", "chorus", "bridge", "lines", "few"]);
const sampleFor = (k: ThemeKind) => (k === "scripture" ? "scripture" : k === "announcement" ? "notice" : "bilingual");
/** The words in the small pictures of styles. */
const picWords = (k: ThemeKind) => SAMPLES[k === "scripture" ? "verse" : k === "announcement" ? "notice" : "bilingual"].data;
/** A reading's reference has no place on a page for songs or notices. */
const notHere = (l: Layer, k: ThemeKind) => k !== "scripture" && l.kind === "text" && l.field === "reference";

const ANIMS: { value: AnimKind; label: string }[] = [
  { value: "none", label: "None" },
  { value: "fade", label: "Fade" },
  { value: "slide-up", label: "Slide up" },
  { value: "slide-down", label: "Slide down" },
  { value: "slide-left", label: "Slide from right" },
  { value: "slide-right", label: "Slide from left" },
  { value: "wipe", label: "Wipe" },
  { value: "scale", label: "Grow" },
];

const r1 = (n: number) => Math.round(n * 10) / 10;
/** A value rounded to as many decimals as its step has (0.25 → two, 0.05 → two, 15 → none). */
export const showStep = (n: number, step: number) => {
  const dec = Math.min(4, (String(step).split(".")[1] ?? "").length);
  return Number(n.toFixed(Math.max(dec, Number.isInteger(n) ? 0 : 1)));
};

const hasSectionLabel = (t: Theme) => t.layers.some((l) => l.kind === "text" && (l as TextLayer).field === "section");

/** Adds a small "Verse 1 / Chorus" label above the words (styled like the lyrics), or removes it. */
function withSectionLabel(t: Theme, on: boolean): Theme {
  if (!on) return { ...t, layers: t.layers.filter((l) => !(l.kind === "text" && (l as TextLayer).field === "section")) };
  if (hasSectionLabel(t)) return t;
  const lyrics = t.layers.find((l) => l.kind === "text" && (l as TextLayer).field === "lyrics") as TextLayer | undefined;
  const base = lyrics ?? (t.layers.find((l) => l.kind === "text") as TextLayer | undefined);
  if (!base) return t;
  const top = Math.max(1, base.y - 9);
  const label: TextLayer = {
    ...structuredClone(base),
    id: `section-${Date.now().toString(36)}`,
    name: "Section label",
    field: "section",
    text: "",
    solo: null,
    x: base.x,
    y: top,
    w: base.w,
    h: 7,
    style: { ...structuredClone(base.style), size: Math.max(2, Math.round(base.style.size * 0.55 * 10) / 10), minSize: 1.5, autoFit: false, weight: 600, italic: false },
  };
  return { ...t, layers: [...t.layers, label] };
}

const hasTitle = (t: Theme) => t.layers.some((l) => l.kind === "text" && l.field === "title" && !l.hidden);

/** NDI keys the green behind the lower third to transparency; strong greens in the
 *  theme itself would turn partly see-through. */
function greenWarning(t: Theme): string | null {
  const greenness = (hex: string) => {
    const m = hex.match(/^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i);
    if (!m) return 0;
    const [r, g, b] = [1, 2, 3].map((i) => parseInt(m[i], 16));
    return g - Math.max(r, b);
  };
  const colours: [string, string][] = [];
  for (const l of t.layers) {
    if (l.kind === "shape") colours.push([l.name, l.fill]);
    if (l.kind === "text" || l.kind === "ticker") colours.push([l.name, l.style.color]);
  }
  const bad = colours.find(([, c]) => greenness(c) > 8);
  return bad ? `“${bad[0]}” uses a strong green; over NDI it would turn partly see-through.` : null;
}

// ---------- small inputs ----------

/** A number; with `slide` (lowest, highest) a slider under it for finding it by eye. */
export function Num({ label, value, onChange, step = 0.5, min, max, suffix, slide }: { slide?: [number, number]; label: string; value: number; onChange: (v: number) => void; step?: number; min?: number; max?: number; suffix?: string }) {
  // what is being typed stays as typed ("1." on the way to 1.5), and only a number within the
  // limits reaches the theme: words of size 0, or a box a mile away, are gone for good
  const [typed, setTyped] = useState<string | null>(null);
  const sent = useRef(value);
  const send = (v: number) => {
    const n = Math.min(max ?? Infinity, Math.max(min ?? -Infinity, v));
    sent.current = n;
    onChange(n);
  };
  return (
    <label className="prop">
      <span>{label}</span>
      <span className="prop__num">
        {/* shown with the step's own decimals: 4.75 stays 4.75 (shown as 4.8, the next step
            down landed on 4.75 again and the arrow seemed to stop) */}
        <input
          type="number"
          value={typed != null && sent.current === value ? typed : showStep(value, step)}
          step={step}
          min={min}
          max={max}
          onChange={(e) => {
            setTyped(e.target.value);
            if (e.target.value === "" || !Number.isFinite(Number(e.target.value))) sent.current = value;
            else send(Number(e.target.value));
          }}
          onBlur={() => setTyped(null)}
        />
        {suffix && <em>{suffix}</em>}
      </span>
      {slide && <input className="prop__slide" type="range" min={slide[0]} max={slide[1]} step={step} value={value} tabIndex={-1} aria-hidden="true" onChange={(e) => (setTyped(null), send(Number(e.target.value)))} />}
    </label>
  );
}

function hexParts(c: string): [string, number] {
  const short = /^#([0-9a-f]{3,4})$/i.exec(c.trim());
  const m = (short ? `#${[...short[1]].map((x) => x + x).join("")}` : c.trim()).match(/^#([0-9a-f]{6})([0-9a-f]{2})?$/i);
  if (!m) return ["#000000", 100];
  return [`#${m[1]}`, m[2] ? Math.round((parseInt(m[2], 16) / 255) * 100) : 100];
}

export function Color({ label, value, onChange, solid }: { label: string; value: string; onChange: (v: string) => void; /** It cannot be see-through. */ solid?: boolean }) {
  // a colour can be linked to the brand kit (it then follows the brand)
  const brand = useBrand();
  const linked = isBrand(value);
  const [hex, alpha] = hexParts(brandColor(value, brand));
  const a2 = (a: number) => Math.round((a / 100) * 255).toString(16).padStart(2, "0");
  const join = (h: string, a: number) => (a >= 100 ? h : `${h}${a2(a)}`);
  const slot = linked ? Number(value.slice(6, 7)) : 0;
  return (
    <label className="prop">
      <span>{label}</span>
      <span className="prop__color">
        <input type="color" value={hex} onChange={(e) => onChange(join(e.target.value, alpha))} title={linked ? `Linked to the brand's ${BRAND_NAMES[slot - 1]} colour; picking a colour unlinks it` : undefined} />
        {!solid && <input type="range" min={0} max={100} value={alpha} onChange={(e) => onChange(linked ? `brand:${slot}${Number(e.target.value) >= 100 ? "" : "/" + a2(Number(e.target.value))}` : join(hex, Number(e.target.value)))} aria-label={`${label} opacity`} />}
        {!solid && <em>{alpha}%</em>}
        <span className="prop__brand" role="group" aria-label="Brand colours">
          {brand.colors.map((c, i) => (
            <button
              key={i}
              type="button"
              className={slot === i + 1 ? "is-on" : ""}
              style={{ background: c }}
              title={`Brand ${BRAND_NAMES[i]} colour (follows the brand kit)`}
              aria-label={`Brand ${BRAND_NAMES[i]}`}
              onClick={(e) => (e.preventDefault(), onChange(`brand:${i + 1}${alpha >= 100 ? "" : "/" + a2(alpha)}`))}
            />
          ))}
        </span>
      </span>
    </label>
  );
}

/** Two colours and an angle (0° = upwards, 90° = to the right). */
function GradientProps({ g, onChange }: { g: Gradient; onChange: (g: Gradient) => void }) {
  return (
    <>
      <Color label="From" value={g.from} onChange={(from) => onChange({ ...g, from })} />
      <Color label="To" value={g.to} onChange={(to) => onChange({ ...g, to })} />
      <Num label="Angle" value={g.angle} step={15} min={0} max={360} suffix="°" onChange={(angle) => onChange({ ...g, angle })} />
    </>
  );
}

export function Select<T extends string | number>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <label className="prop">
      <span>{label}</span>
      <select value={value} onChange={(e) => onChange((typeof value === "number" ? Number(e.target.value) : e.target.value) as T)}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

export function Check({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="prop prop--check">
      <input type="checkbox" checked={value} onChange={(e) => onChange(e.target.checked)} />
      <span>{label}</span>
    </label>
  );
}

/** A section of settings that folds away; each remembers whether it was left open. */
/** What is typed in "Find an option": while it is, every section is open. */
const FindContext = React.createContext(false);

/** What a section holds, before and now: when they differ it offers "Put back". */
interface Back {
  changed: boolean;
  run: () => void;
}
function backTo<T extends object>(was: T | null | undefined, now: T, keys: (keyof T)[], set: (p: Partial<T>) => void): Back | undefined {
  if (!was) return undefined;
  return { changed: keys.some((k) => !same(was[k], now[k])), run: () => set(Object.fromEntries(keys.map((k) => [k, was[k]])) as Partial<T>) };
}

function Group({ title, children, closed, note, back }: { title: string; children: React.ReactNode; closed?: boolean; note?: string; back?: Back }) {
  const finding = React.useContext(FindContext);
  const key = `wp-te-open:${title}`;
  // the less-used sections start folded; each remembers how it was left
  const [open, setOpen] = React.useState(() => {
    const v = localStorage.getItem(key);
    return v == null ? !closed : v !== "0";
  });
  return (
    <details className="prop-group" data-title={title} open={open || finding} onToggle={(e) => !finding && (setOpen(e.currentTarget.open), localStorage.setItem(key, e.currentTarget.open ? "1" : "0"))}>
      <summary>
        <h3>{title}</h3>
        {/* what is switched on inside, so a folded section hides nothing by surprise */}
        {note && <span className="prop-group__note">{note}</span>}
        {back?.changed && (
          <button type="button" className="prop-group__back" title="Put this section back as it was when last saved" onClick={(e) => (e.preventDefault(), back.run())}>
            Put back
          </button>
        )}
      </summary>
      <div className="prop-group__body">{children}</div>
    </details>
  );
}

/** Reads an image file as a data URL, scaled down so themes stay small. */
async function readImage(file: File, maxW = 1920): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const scale = Math.min(1, maxW / img.naturalWidth);
    const c = document.createElement("canvas");
    c.width = Math.round(img.naturalWidth * scale);
    c.height = Math.round(img.naturalHeight * scale);
    c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
    const png = file.type === "image/png" || file.type === "image/webp" || file.type === "image/svg+xml";
    return c.toDataURL(png ? "image/png" : "image/jpeg", 0.88);
  } finally {
    URL.revokeObjectURL(url);
  }
}

function ImagePick({ label, onPick }: { label: string; onPick: (dataUrl: string) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <button className="btn" onClick={() => ref.current?.click()}>
        {label}
      </button>
      <input
        ref={ref}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        hidden
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (!f) return;
          const picture = await readImage(f).catch(() => null);
          if (picture) onPick(picture);
          else void tell(`“${f.name}” could not be read as a picture. Try a JPG or PNG file.`);
        }}
      />
    </>
  );
}

/** Choose a picture or video from the profile's media library. */
export function LibraryPick({ label, kind, onPick }: { label: string; kind: "image" | "video"; onPick: (m: MediaItem) => void }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => e.key === "Escape" && (e.preventDefault(), e.stopPropagation(), setOpen(false));
    window.addEventListener("keydown", esc, true);
    return () => window.removeEventListener("keydown", esc, true);
  }, [open]);
  return (
    <>
      <button className="btn" onClick={() => setOpen(true)}>
        {label}
      </button>
      {open && (
        <div className="scrim" onMouseDown={(e) => e.target === e.currentTarget && setOpen(false)}>
          <div className="dialog dialog--picker" role="dialog" aria-modal="true" aria-label={label}>
            <div className="dialog__head">
              <span className="pane__title">{kind === "video" ? "Choose a video" : "Choose a picture"}</span>
              <button className="btn-quiet" onClick={() => setOpen(false)}>
                Cancel
              </button>
            </div>
            <MediaGrid kind={kind} onPick={(m) => (onPick(m), setOpen(false))} />
          </div>
        </div>
      )}
    </>
  );
}

export const libRef = (m: MediaItem) => `media:${m.path}`;
const thumbRef = (m: MediaItem) => (m.thumb ? (m.thumb.startsWith("data:") ? m.thumb : `media:${m.thumb}`) : null);

function AnimProps({ title, value, was, onChange }: { was?: Anim; title: string; value: Anim; onChange: (a: Anim) => void }) {
  return (
    <Group title={title} closed note={value.kind !== "none" ? value.kind[0].toUpperCase() + value.kind.slice(1).replace("-", " ") : ""} back={backTo(was, value, ["kind", "ms", "delay"], (p) => onChange({ ...value, ...p }))}>
      <Select label="Motion" value={value.kind} options={ANIMS} onChange={(kind) => onChange({ ...value, kind })} />
      {value.kind !== "none" && (
        <div className="prop-row">
          <Num label="Length" value={value.ms} step={50} min={0} max={20000} suffix="ms" onChange={(ms) => onChange({ ...value, ms })} />
          <Num label="Delay" value={value.delay} step={50} min={0} max={20000} suffix="ms" onChange={(delay) => onChange({ ...value, delay })} />
        </div>
      )}
    </Group>
  );
}

function TextStyleProps({ s, was, set }: { was?: TextStyle; s: TextStyle; set: (p: Partial<TextStyle>) => void }) {
  return (
    <>
    <Group title="Text" back={backTo(was, s, ["font", "size", "weight", "color", "align", "valign", "italic", "uppercase", "capitalize"], set)}>
      <Select
        label="Font from"
        value={s.font === "brand" || s.font === "brand-heading" ? s.font : "own"}
        options={[
          { value: "own", label: "This theme" },
          { value: "brand", label: "Brand text font" },
          { value: "brand-heading", label: "Brand heading font" },
        ]}
        onChange={(v) => set({ font: v === "own" ? "Noto Sans" : v })}
      />
      {s.font !== "brand" && s.font !== "brand-heading" && <FontPicker value={s.font} onChange={(font) => set({ font })} />}
      <div className="prop-row">
        <Num label="Size" value={s.size} step={0.25} min={0.5} max={60} suffix="%" slide={[1.5, 24]} onChange={(size) => set({ size })} />
        <Select
          label="Weight"
          value={s.weight}
          options={[300, 400, 500, 600, 700, 800].map((w) => ({ value: w, label: { 300: "Light", 400: "Regular", 500: "Medium", 600: "Semibold", 700: "Bold", 800: "Heavy" }[w]! }))}
          onChange={(weight) => set({ weight })}
        />
      </div>
      <Color label="Colour" value={s.color} onChange={(color) => set({ color })} />
      <div className="prop-row">
        <Select label="Across" value={s.align} options={[{ value: "left", label: "Left" }, { value: "center", label: "Centre" }, { value: "right", label: "Right" }]} onChange={(align) => set({ align })} />
        <Select label="Down" value={s.valign} options={[{ value: "top", label: "Top" }, { value: "middle", label: "Middle" }, { value: "bottom", label: "Bottom" }]} onChange={(valign) => set({ valign })} />
      </div>
      <div className="prop-row">
        <Check label="Italic" value={s.italic} onChange={(italic) => set({ italic })} />
        <Check label="Capitals" value={s.uppercase} onChange={(uppercase) => set({ uppercase })} />
      </div>
      <Select
        label="Capitalise"
        value={s.capitalize ?? "none"}
        options={[
          { value: "none", label: "As written" },
          { value: "words", label: "All words" },
          { value: "lines", label: "First word of each line" },
        ]}
        onChange={(capitalize) => set({ capitalize })}
      />
    </Group>
    <Group title="Fit and spacing" closed note={[s.autoFit && "Shrinks to fit", s.normalize && "Same size", s.balance && "Balanced"].filter(Boolean).join(" · ")} back={backTo(was, s, ["lineHeight", "letterSpacing", "wrap", "margin", "autoFit", "minSize", "normalize", "balance"], set)}>
      <div className="prop-row">
        <Num label="Line height" value={s.lineHeight} step={0.05} min={0.8} max={4} slide={[0.8, 2.4]} onChange={(lineHeight) => set({ lineHeight })} />
        <Num label="Letter spacing" value={s.letterSpacing} step={0.01} min={-0.2} max={2} slide={[-0.05, 0.4]} onChange={(letterSpacing) => set({ letterSpacing })} suffix="em" />
      </div>
      <Check label="Word wrapping" value={s.wrap !== false} onChange={(wrap) => set({ wrap })} />
      <div className="prop-row">
        <Num label="Margin left" value={s.margin?.l ?? 0} step={0.5} min={0} max={45} suffix="%" onChange={(l) => set({ margin: { ...(s.margin ?? { l: 0, r: 0, t: 0, b: 0 }), l } })} />
        <Num label="Right" value={s.margin?.r ?? 0} step={0.5} min={0} max={45} suffix="%" onChange={(r) => set({ margin: { ...(s.margin ?? { l: 0, r: 0, t: 0, b: 0 }), r } })} />
      </div>
      <div className="prop-row">
        <Num label="Top" value={s.margin?.t ?? 0} step={0.5} min={0} max={45} suffix="%" onChange={(t) => set({ margin: { ...(s.margin ?? { l: 0, r: 0, t: 0, b: 0 }), t } })} />
        <Num label="Bottom" value={s.margin?.b ?? 0} step={0.5} min={0} max={45} suffix="%" onChange={(b) => set({ margin: { ...(s.margin ?? { l: 0, r: 0, t: 0, b: 0 }), b } })} />
      </div>
      <Check label="Shrink to fit the box" value={s.autoFit} onChange={(autoFit) => set({ autoFit })} />
      {s.autoFit && <Num label="Smallest size" value={s.minSize} step={0.25} min={0.5} max={60} suffix="%" onChange={(minSize) => set({ minSize })} />}
      <Check label="Same size on every slide" value={!!s.normalize} onChange={(normalize) => set({ normalize })} />
      <Check label="Balance the lines" value={!!s.balance} onChange={(balance) => set({ balance })} />
    </Group>
    <Group
      title="Effects"
      closed
      note={[s.shadow.on && "Shadow", s.outline.on && "Outline", s.box && s.box.mode !== "off" && "Box", s.gradient && "Gradient", s.enter && s.enter !== "none" && "Animated"].filter(Boolean).join(" · ")}
      back={backTo(was, s, ["enter", "gradient", "shadow", "outline", "box"], set)}
    >
      <Select
        label="Words appear"
        value={s.enter ?? "none"}
        options={[
          { value: "none", label: "All at once" },
          { value: "fade", label: "Fade in, line by line" },
          { value: "rise", label: "Rise in, line by line" },
          { value: "fly", label: "Fly in from the left" },
          { value: "type", label: "Typewriter" },
        ]}
        onChange={(enter) => set({ enter })}
      />
      <Check label="Gradient words" value={!!s.gradient} onChange={(on) => set({ gradient: on ? { from: s.color.slice(0, 7), to: "#f2b705", angle: 180 } : null })} />
      {s.gradient && <GradientProps g={s.gradient} onChange={(gradient) => set({ gradient })} />}
      <Check label="Shadow" value={s.shadow.on} onChange={(on) => set({ shadow: { ...s.shadow, on } })} />
      {s.shadow.on && (
        <>
          <Color label="Shadow colour" value={s.shadow.color} onChange={(color) => set({ shadow: { ...s.shadow, color } })} />
          <div className="prop-row">
            <Num label="Blur" value={s.shadow.blur} step={0.1} min={0} max={20} slide={[0, 4]} onChange={(blur) => set({ shadow: { ...s.shadow, blur } })} />
            <Num label="Drop" value={s.shadow.y} step={0.05} min={-20} max={20} slide={[-1.5, 1.5]} onChange={(y) => set({ shadow: { ...s.shadow, y } })} />
          </div>
          <Num label="Sideways" value={s.shadow.x} step={0.05} min={-20} max={20} slide={[-1.5, 1.5]} onChange={(x) => set({ shadow: { ...s.shadow, x } })} />
        </>
      )}
      <Check label="Outline" value={s.outline.on} onChange={(on) => set({ outline: { ...s.outline, on } })} />
      {s.outline.on && (
        <div className="prop-row">
          <Color label="Outline colour" value={s.outline.color} onChange={(color) => set({ outline: { ...s.outline, color } })} />
          <Num label="Width" value={s.outline.width} step={0.05} min={0} max={5} onChange={(width) => set({ outline: { ...s.outline, width } })} />
        </div>
      )}
      {(() => {
        // ProPresenter-style box that grows with the words
        const b = { ...BOX_DEFAULT, ...(s.box ?? {}) };
        const setB = (p: Partial<typeof b>) => set({ box: { ...b, ...p } });
        return (
          <>
            <Select
              label="Box behind text"
              value={b.mode}
              options={[
                { value: "off", label: "Off" },
                { value: "block", label: "Around all the words" },
                { value: "lines", label: "Behind each line" },
              ]}
              onChange={(mode) => setB({ mode })}
            />
            {b.mode !== "off" && (
              <>
                <Color label="Box colour" value={b.color} onChange={(color) => setB({ color })} />
                <div className="prop-row">
                  <Num label="Side padding" value={b.padX} step={0.25} min={0} max={30} suffix="%" onChange={(padX) => setB({ padX })} />
                  <Num label="Top and bottom" value={b.padY} step={0.25} min={0} max={30} suffix="%" onChange={(padY) => setB({ padY })} />
                </div>
                <Num label="Corners" value={b.radius} step={0.1} min={0} max={50} suffix="%" slide={[0, 6]} onChange={(radius) => setB({ radius })} />
                <Num label="Frosted blur" value={b.blur ?? 0} step={0.25} min={0} max={6} suffix="%" slide={[0, 6]} onChange={(blur) => setB({ blur })} />
                {b.mode === "block" && <Check label="Glide to the new size" value={b.animate} onChange={(animate) => setB({ animate })} />}
              </>
            )}
          </>
        );
      })()}
    </Group>
    </>
  );
}

const brightText = (c: string) => {
  const h = c.replace("#", "");
  const v = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2) || "ff", 16));
  return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2] > 128;
};

// ---------- editor ----------

type Drag = { id: string; handle: string | null; px: number; py: number; start: { x: number; y: number; w: number; h: number }; box: DOMRect; moved?: boolean };

// ---------- copying layers between themes and layouts ----------
// kept in localStorage so a layer copied in one theme (or on the Songs page) can be
// pasted after switching to another theme or to the Scripture page
const CLIP = "wp-layer-clipboard";
function copyLayers(ls: Layer[]) {
  try {
    localStorage.setItem(CLIP, JSON.stringify(ls));
  } catch {
    /* storage full or off: nothing to paste later */
  }
}
function readClip(): Layer[] {
  try {
    const v = JSON.parse(localStorage.getItem(CLIP) ?? "null");
    return Array.isArray(v) ? (v as Layer[]) : v && typeof v === "object" ? [v as Layer] : [];
  } catch {
    return [];
  }
}
/** Pasted layers get ids of their own; on top of their twin (same theme) they move down a little. */
function pasteInto(t: Theme, ls: Layer[]): Layer[] {
  return ls.map((l) => {
    const twin = t.layers.some((x) => x.x === l.x && x.y === l.y && x.w === l.w && x.h === l.h && x.kind === l.kind);
    return { ...structuredClone(l), id: newId(l.kind), y: twin ? Math.min(95, l.y + 3) : l.y };
  });
}

const LOOK = "wp-look-clipboard";
/** What makes a layer look as it does, without where it is or what it says. */
function copyLook(l: Layer) {
  const look: Partial<Layer> & Record<string, unknown> = { opacity: l.opacity };
  if (l.kind === "text" || l.kind === "ticker") look.style = l.style;
  if (l.kind === "shape") Object.assign(look, { fill: l.fill, gradient: l.gradient ?? null, radius: l.radius, border: l.border });
  if (l.kind === "ticker") look.fill = l.fill;
  if (l.kind === "image") look.fit = l.fit;
  try {
    localStorage.setItem(LOOK, JSON.stringify({ kind: l.kind, look }));
  } catch {
    /* storage full or off: nothing to paste later */
  }
}
function readLook(): { kind: Layer["kind"]; look: Partial<Layer> } | null {
  try {
    return JSON.parse(localStorage.getItem(LOOK) ?? "null");
  } catch {
    return null;
  }
}

const KIND_USE: Partial<Record<ThemeKind, string>> = { song: "songs", scripture: "readings", lower_third: "lower thirds" };

const PARTS: [SectionKind, string][] = [
  ["chorus", "Chorus"],
  ["bridge", "Bridge"],
  ["pre-chorus", "Pre-chorus"],
  ["tag", "Tag"],
  ["ending", "Ending"],
];
const ownLook = (s: SectionStyle | undefined) => !!s && Object.values(s).some((v) => v !== null && v !== undefined && v !== false);

/** One part of a song at a time: the same as the verses, or a look of its own. */
function PartLooks({ theme, change, show }: { theme: Theme; change: (t: Theme) => void; show: (sample: string) => void }) {
  const [part, setPart] = useState<SectionKind>("chorus");
  const words = theme.layers.find((l): l is TextLayer => l.kind === "text" && l.field === "lyrics");
  const second = theme.layers.find((l): l is TextLayer => l.kind === "text" && l.field === "second");
  if (!words) return null;
  const sec = theme.sections?.[part];
  const s = sectionLook(words, sec).style;
  const put = (v: SectionStyle | undefined) => {
    const all = { ...(theme.sections ?? {}) };
    if (v) all[part] = v;
    else delete all[part];
    change({ ...theme, sections: all });
    show(part);
  };
  const set = (p: Partial<SectionStyle>) => put({ ...(sec ?? {}), ...p });
  const name = PARTS.find(([k]) => k === part)![1];
  const box = { ...BOX_DEFAULT, ...(s.box ?? {}) };
  return (
    <>
      <div className="te__parts" role="radiogroup" aria-label="Part of the song">
        {PARTS.map(([k, n]) => (
          <button key={k} role="radio" aria-checked={part === k} className={`${part === k ? "is-on" : ""} ${ownLook(theme.sections?.[k]) ? "has-look" : ""}`} onClick={() => (setPart(k), show(k))}>
            {n}
          </button>
        ))}
      </div>
      <div className="seg te__pages te__partsame" role="radiogroup" aria-label={`${name} looks`}>
        <button role="radio" aria-checked={!sec} className={!sec ? "is-on" : ""} onClick={() => put(undefined)}>
          Same as verses
        </button>
        <button role="radio" aria-checked={!!sec} className={sec ? "is-on" : ""} onClick={() => !sec && put({ italic: true })}>
          Own look
        </button>
      </div>
      {sec && (
        <>
          <Color label="Colour" value={s.color} onChange={(color) => set({ color })} />
          {second && <Color label="Second language" value={sec.color2 || second.style.color} onChange={(color2) => set({ color2 })} />}
          <Num label="Size beside the verses" value={sec.scale ?? 100} step={5} min={40} max={250} suffix="%" slide={[60, 160]} onChange={(scale) => set({ scale })} />
          <div className="prop-row">
            <Check label="Italic" value={s.italic} onChange={(italic) => set({ italic })} />
            <Check label="Bold" value={s.weight >= 700} onChange={(b) => set({ weight: b ? 700 : words.style.weight >= 700 ? 400 : null })} />
          </div>
          <div className="prop-row">
            <Check label="Capitals" value={s.uppercase} onChange={(uppercase) => set({ uppercase })} />
            <Check label="Its own font" value={!!sec.font} onChange={(on) => set({ font: on ? (words.style.font === "Noto Serif" ? "Noto Sans" : "Noto Serif") : null })} />
          </div>
          {sec.font && <FontPicker value={sec.font} onChange={(font) => set({ font })} />}
          <Select label="Across" value={s.align} options={[{ value: "left", label: "Left" }, { value: "center", label: "Centre" }, { value: "right", label: "Right" }]} onChange={(align) => set({ align })} />
          <Num label="Set in from the left" value={sec.indent ?? 0} step={1} min={0} max={60} suffix="%" slide={[0, 30]} onChange={(indent) => set({ indent: indent || null })} />
          <Select
            label="Box behind the words"
            value={box.mode}
            options={[
              { value: "off", label: "Off" },
              { value: "block", label: "Around all the words" },
              { value: "lines", label: "Behind each line" },
            ]}
            onChange={(mode) => set({ box: { ...box, mode } })}
          />
          {box.mode !== "off" && <Color label="Box colour" value={box.color} onChange={(color) => set({ box: { ...box, color } })} />}
        </>
      )}
    </>
  );
}

/** From where to where the words are drawn (both languages in one box: that box). */
function wordsSpan(t: Theme, words: TextLayer[]): [number, number] {
  const main = words.find((l) => l.field === "lyrics");
  const boxes: Rect[] = twoLanguagesOf(t) !== "boxes" && main ? [placeOf(t, main, true, true).rect] : words;
  return [Math.min(...boxes.map((l) => l.y)), Math.max(...boxes.map((l) => l.y + l.h))];
}
/** Where a reading's reference sits beside its words. */
function referenceAt(t: Theme): "above" | "below" | "hidden" | "own" {
  const [w, f] = (["lyrics", "reference"] as const).map((k) => t.layers.find((l): l is TextLayer => l.kind === "text" && l.field === k));
  if (!f || f.hidden) return "hidden";
  if (!w) return "own";
  const words = t.layers.filter((l): l is TextLayer => l.kind === "text" && !l.hidden && (l.field === "lyrics" || l.field === "second"));
  const [top, end] = wordsSpan(t, words);
  return f.y + f.h <= top + 1 ? "above" : f.y >= end - 1 ? "below" : "own";
}
function placeReference(t: Theme, at: "above" | "below" | "hidden" | "own"): Theme {
  if (at === "own") return t;
  let layers = t.layers;
  let f = layers.find((l): l is TextLayer => l.kind === "text" && l.field === "reference");
  if (at === "hidden") return { ...t, layers: layers.map((l) => (l === f ? { ...l, hidden: true } : l)) };
  const w = layers.find((l): l is TextLayer => l.kind === "text" && l.field === "lyrics");
  if (!w) return t;
  if (!f) {
    f = { ...structuredClone(w), id: newId("text"), name: "Reference", field: "reference", text: "", solo: null, h: 8, style: { ...structuredClone(w.style), size: Math.max(2.5, w.style.size * 0.6), autoFit: false } };
    layers = [...layers, f];
  }
  const h = Math.min(f.h, 12);
  const isWords = (l: Layer): l is TextLayer => l.kind === "text" && !l.hidden && (l.field === "lyrics" || l.field === "second");
  const words = layers.filter(isWords);
  const oneBox = twoLanguagesOf(t) !== "boxes";
  const [top, end] = wordsSpan(t, words);
  // the two boxes of a one-box theme wait unseen; they keep their shares of the same room
  const [top2, end2] = oneBox ? [Math.min(...words.map((l) => l.y)), Math.max(...words.map((l) => l.y + l.h))] : [top, end];
  const seen = placeOf(t, w, true, true).rect;
  // the reference takes its strip of the room they share; the words keep the rest
  const area0 = Math.min(top, f.hidden ? top : f.y);
  const area1 = Math.max(end, f.hidden ? end : f.y + f.h);
  const k = (area1 - area0 - h) / Math.max(1, end2 - top2);
  const from = at === "above" ? area0 + h : area0;
  const move = (r: { x: number; y: number; w: number; h: number }) => ({ ...r, y: r1(from + (r.y - top2) * k), h: r1(r.h * k) });
  return {
    ...t,
    layers: layers.map((l) => {
      if (l === f) return { ...l, hidden: false, solo: null, x: seen.x, w: seen.w, h: r1(h), y: r1(at === "above" ? area0 : area1 - h) }; // one place, with one language or two
      if (!isWords(l)) return l;
      return { ...l, ...move(l), solo: l.solo || (oneBox && l === w) ? { ...(l.solo ?? seen), y: r1(from), h: r1(area1 - area0 - h) } : l.solo };
    }),
  };
}

/** Without what this page does not show. */
const seen = (t: Theme): Theme => (t.layers.some((l) => notHere(l, t.kind)) ? { ...t, layers: t.layers.filter((l) => !notHere(l, t.kind)) } : t);

/** A small picture of a theme, drawn when it first comes into view: there can be a hundred. */
function Pic({ theme, data }: { theme: Theme; data: SlideData }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    if (near || !ref.current) return;
    const io = new IntersectionObserver((e) => e.some((x) => x.isIntersecting) && setNear(true), { rootMargin: "240px" });
    io.observe(ref.current);
    return () => io.disconnect();
  }, [near]);
  return near ? <ThemeView theme={theme} data={data} still /> : <span ref={ref} className="te__soon" />;
}

export function ThemeEditor({ onClose, request }: { onClose: () => void; /** From the library's right-click menu: open this theme, or start a new one of this kind. */ request?: { id?: number; newKind?: ThemeKind; n: number } }) {
  const [rows, setRows] = useState<ThemeRow[]>([]);
  const [clipCount, setClipCount] = useState(() => readClip().length);
  const [currentId, setCurrentId] = useState<number | null>(null);
  const [theme, setTheme] = useState<Theme | null>(null);
  // as it was when last saved: what "Put back" returns to
  const [was, setWas] = useState<Theme | null>(null);
  const [saving, setSaving] = useState(false);
  // the other page of the same theme, with work in it that is not saved
  const other = useRef<{ id: number; theme: Theme; was: Theme | null; history: Theme[]; future: Theme[] } | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [sample, setSample] = useState("bilingual");
  const [phase, setPhase] = useState<Phase>("static");
  const [showKey, setShowKey] = useState(0);
  const [guides, setGuides] = useState<{ x: number[]; y: number[] }>({ x: [], y: [] });
  const [message, setMessage] = useState<{ text: string; bad?: boolean } | null>(null);
  const [safe, setSafe] = useState(() => localStorage.getItem("wp-te-safe") === "1");
  useEffect(() => localStorage.setItem("wp-te-safe", safe ? "1" : "0"), [safe]);
  const [issues, setIssues] = useState<ReadIssue[]>([]);
  const mediaUrl = useMediaUrl();
  const brandNow = useBrand();
  useEffect(() => {
    if (!message || message.bad) return;
    const t = setTimeout(() => setMessage(null), 7000);
    return () => clearTimeout(t);
  }, [message]);
  const hasSecond = SAMPLES[sample].data.second.length > 0;
  // the small pictures under the slide follow when there is time: the slide itself comes first
  const calm = useDeferredValue(theme);
  useEffect(() => {
    if (!theme) return;
    let alive = true;
    const t = setTimeout(() => void checkReadability(resolveBrand(asDrawn(seen(theme), hasSecond), brandNow), mediaUrl).then((x) => alive && setIssues(x)), 250);
    return () => ((alive = false), clearTimeout(t));
  }, [theme, brandNow, mediaUrl, hasSecond]);
  const unsafe = theme ? outsideSafe(asDrawn(seen(theme), hasSecond)) : [];
  const history = useRef<Theme[]>([]);
  // what Undo took back, for Redo; any new change empties it
  const future = useRef<Theme[]>([]);
  const [side, setSideRaw] = useState<"styles" | "layers">(() => (localStorage.getItem("wp-te-side") as "styles" | "layers") || "layers");
  const setSide = (v: "styles" | "layers") => (setSideRaw(v), localStorage.setItem("wp-te-side", v));
  const [wearHow, setWearHow] = useState<"all" | "look">("all");
  const [grid, setGrid] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);
  // two choices that belong to every theme, kept where a person looks for them
  const [core, setCore] = useState<Record<string, string> | null>(null);
  useEffect(() => void api.getSettings().then(setCore).catch(() => {}), []);
  const setCoreKey = (k: string, v: string) =>
    void api
      .setSetting(k, v)
      .then(() => setCore((c) => ({ ...(c ?? {}), [k]: v })))
      .catch((e) => setMessage({ text: String(e instanceof Error ? e.message : e), bad: true }));
  const [find, setFind] = useState("");
  const props = useRef<HTMLElement>(null);
  // "Find an option": only the settings with those words stay, wherever they are
  const lastFind = useRef("");
  useEffect(() => {
    const q = find.trim().toLowerCase();
    if (!q && !lastFind.current) return;
    lastFind.current = q;
    props.current?.querySelectorAll<HTMLElement>(".prop-group").forEach((g) => {
      const whole = !q || (g.dataset.title ?? "").toLowerCase().includes(q);
      let any = whole;
      g.querySelectorAll<HTMLElement>(".prop-group__body > *").forEach((el) => {
        const words = `${el.textContent ?? ""} ${Array.from(el.querySelectorAll("[aria-label], [title]"), (x) => `${x.getAttribute("aria-label") ?? ""} ${x.getAttribute("title") ?? ""}`).join(" ")}`.toLowerCase();
        const on = whole || words.includes(q);
        el.toggleAttribute("data-off", !on);
        any ||= on;
      });
      g.toggleAttribute("data-off", !any);
    });
  });
  const drag = useRef<Drag | null>(null);
  const canvas = useRef<HTMLDivElement>(null);

  const dirtyHere = useMemo(() => theme != null && !same(theme, was), [theme, was]);
  const dirty = dirtyHere || !!other.current;
  useUnsaved(dirty);
  const root = useRef<HTMLDivElement>(null);

  const refresh = useCallback(async (selectId?: number) => {
    const r = await api.listThemes();
    setRows(r);
    const pick = r.find((x) => x.id === selectId) ?? r.find((x) => x.kind === "song" && x.is_default) ?? r[0];
    if (pick && selectId !== undefined) open(pick);
    return r;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!request) return;
    (async () => {
      if (request.newKind) {
        const made = blankTheme(request.newKind);
        const have = (await api.listThemes()).map((r) => r.name);
        let name = made.name;
        for (let n = 2; have.includes(name); n++) name = `${made.name} ${n}`;
        const id = await api.saveTheme(null, { ...made, name });
        await refresh(id);
      } else if (request.id != null) {
        await refresh(request.id);
      }
    })().catch((e) => setFailed(String(e instanceof Error ? e.message : e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request?.n]);

  const open = (row: ThemeRow) => {
    setCurrentId(row.id);
    setTheme(row.theme);
    setWas(row.theme);
    other.current = null;
    setSelected(null);
    setSample(sampleFor(row.kind));
    setMessage(null);
    setPhase("static");
    history.current = [];
    future.current = [];
  };

  useEffect(() => {
    if (request) return; // the requested theme opens instead (see below)
    api.listThemes().then((r) => {
      setRows(r);
      const first = r.find((x) => x.kind === "song" && x.is_default) ?? r[0];
      if (first) open(first);
      else setFailed("There are no themes yet. Close this and choose New theme, or take one from the gallery.");
    }).catch((e) => setFailed(String(e instanceof Error ? e.message : e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const now = useRef<Theme | null>(null);
  now.current = theme;
  /** One step back for one pull of a slider, one colour chosen, one word typed or one held
   *  arrow key, not one for each tick of it. */
  const change = useCallback((next: Theme, by?: string) => {
    const el = document.activeElement;
    const on = by ?? ((el instanceof HTMLInputElement && !["checkbox", "radio"].includes(el.type)) || el instanceof HTMLTextAreaElement ? el : null);
    const at = Date.now();
    const going = !!on && pulling.current.on === on && at - pulling.current.at < 900;
    pulling.current = { on, at };
    if (now.current && !going) history.current = [...history.current.slice(-99), now.current];
    future.current = [];
    now.current = next;
    setPhase("static");
    setTheme(next);
  }, []);
  const pulling = useRef<{ on: Element | string | null; at: number }>({ on: null, at: 0 });
  const stepBack = useCallback((d: 1 | -1) => {
    const [from, to] = d < 0 ? [history, future] : [future, history];
    const t = from.current.pop();
    if (!t) return;
    pulling.current = { on: null, at: 0 };
    if (now.current) to.current = [...to.current, now.current];
    now.current = t;
    setPhase("static");
    setTheme(t);
  }, []);
  const layer = theme?.layers.find((l) => l.id === selected) ?? null;
  const setLayer = (p: Partial<Layer>) => theme && layer && change({ ...theme, layers: theme.layers.map((l) => (l.id === layer.id ? ({ ...l, ...p } as Layer) : l)) });
  // its place: of the box that is drawn (both languages in one box: the words' box)
  const at = theme && layer ? placeOf(theme, boxLayer(theme, layer), hasSecond, true).rect : null;
  const shares = !!theme && !!layer && boxLayer(theme, layer).id !== layer.id;
  const setBox = (p: Partial<Rect>, by?: string) => theme && layer && change(setPlace(theme, layer.id, p, hasSecond), by);
  const setStyle = (p: Partial<TextStyle>) => layer && "style" in layer && setLayer({ style: { ...layer.style, ...p } } as Partial<Layer>);

  const confirmLeave = async () => !dirty || await askYes("Leave without saving your changes to this theme?");

  const busy = useRef(false);
  const save = async () => {
    if (!theme || busy.current || !dirty) return;
    busy.current = true;
    setSaving(true);
    try {
      const o = other.current;
      if (dirtyHere) {
        const id = await api.saveTheme(currentId, theme);
        setCurrentId(id);
        setWas(theme);
      }
      // the other page of this theme was worked on too
      if (o) await api.saveTheme(o.id, o.theme);
      if (other.current === o) other.current = null;
      setMessage({ text: "Saved. Outputs using this theme have updated." });
      setRows(await api.listThemes());
    } catch (e) {
      setMessage({ text: String(e instanceof Error ? e.message : e), bad: true });
    } finally {
      busy.current = false;
      setSaving(false);
    }
  };

  // ---------- canvas dragging with snapping ----------

  const onPointerDown = (e: React.PointerEvent, l: Layer, handle: string | null) => {
    e.preventDefault();
    setSelected(l.id);
    if (l.locked || !canvas.current) return;
    const box = canvas.current.querySelector(".tv")!.getBoundingClientRect();
    // from the box that is drawn, as the theme holds it (a chorus set in has its own left edge)
    const raw = theme?.layers.find((x) => x.id === l.id) ?? l;
    drag.current = { id: l.id, handle, px: e.clientX, py: e.clientY, start: theme ? placeOf(theme, raw, hasSecond, true).rect : raw, box };
  };

  useEffect(() => {
    const move = (e: PointerEvent) => {
      const d = drag.current;
      if (!d || !theme) return;
      if (!e.buttons) return up(); // let go outside the window
      // a click chooses a layer; only a real pull moves it, and only that is a step to undo
      if (!d.moved) {
        if (Math.hypot(e.clientX - d.px, e.clientY - d.py) < 4) return;
        d.moved = true;
        history.current = [...history.current.slice(-99), theme];
        future.current = [];
      }
      const dx = ((e.clientX - d.px) / d.box.width) * 100;
      const dy = ((e.clientY - d.py) / d.box.height) * 100;
      let { x, y, w, h } = d.start;
      const hd = d.handle;
      if (!hd) {
        x += dx;
        y += dy;
      } else {
        if (hd.includes("e")) w = Math.max(1, w + dx);
        if (hd.includes("s")) h = Math.max(1, h + dy);
        if (hd.includes("w")) (x += dx), (w = Math.max(1, w - dx));
        if (hd.includes("n")) (y += dy), (h = Math.max(1, h - dy));
      }
      // snap edges and centres to the canvas and to other layers (hold Alt to place freely)
      const gx: number[] = [];
      const gy: number[] = [];
      if (!e.altKey) {
        const others = asDrawn(theme, hasSecond).layers.filter((l) => l.id !== d.id && !l.hidden && boxLayer(theme, l).id === l.id);
        const tx = [0, 50, 100, ...others.flatMap((l) => [l.x, l.x + l.w / 2, l.x + l.w])];
        const ty = [0, 50, 100, ...others.flatMap((l) => [l.y, l.y + l.h / 2, l.y + l.h])];
        const snap = (vals: [number, (t: number) => void][], targets: number[], out: number[]) => {
          let best: [number, () => void, number] | null = null;
          for (const [v, apply] of vals)
            for (const t of targets) {
              const dist = Math.abs(v - t);
              if (dist < 0.8 && (!best || dist < best[0])) best = [dist, () => apply(t), t];
            }
          if (best) best[1](), out.push(best[2]);
        };
        if (!hd) {
          snap([[x, (t) => (x = t)], [x + w / 2, (t) => (x = t - w / 2)], [x + w, (t) => (x = t - w)]], tx, gx);
          snap([[y, (t) => (y = t)], [y + h / 2, (t) => (y = t - h / 2)], [y + h, (t) => (y = t - h)]], ty, gy);
        } else {
          if (hd.includes("e")) snap([[x + w, (t) => (w = t - x)]], tx, gx);
          if (hd.includes("w")) snap([[x, (t) => ((w = w + x - t), (x = t))]], tx, gx);
          if (hd.includes("s")) snap([[y + h, (t) => (h = t - y)]], ty, gy);
          if (hd.includes("n")) snap([[y, (t) => ((h = h + y - t), (y = t))]], ty, gy);
        }
      }
      // the grid: every edge that did not catch on anything goes to the nearest 2.5 %
      if (grid && !e.altKey) {
        const g = (n: number) => Math.round(n / 2.5) * 2.5;
        if (!hd) {
          if (!gx.length) x = g(x);
          if (!gy.length) y = g(y);
        } else {
          if (!gx.length && hd.includes("e")) w = Math.max(1, g(x + w) - x);
          if (!gy.length && hd.includes("s")) h = Math.max(1, g(y + h) - y);
        }
      }
      setGuides({ x: gx, y: gy });
      setTheme(setPlace(theme, d.id, { x: r1(x), y: r1(y), w: r1(w), h: r1(h) }, hasSecond));
    };
    const up = () => {
      drag.current = null;
      setGuides({ x: [], y: [] });
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    return () => (window.removeEventListener("pointermove", move), window.removeEventListener("pointerup", up), window.removeEventListener("pointercancel", up));
  }, [theme, grid, hasSecond]);

  // keyboard: arrows nudge, Delete removes, Ctrl+Z undo, Ctrl+S save
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (!root.current?.getClientRects().length) return; // kept open behind the service
      // a window over the editor has the keys to itself
      if (document.querySelector("[aria-modal=true], .scrim, .wp-scrim")) return;
      const field = (e.target as HTMLElement).closest?.("input, textarea, select") as HTMLInputElement | null;
      const words = !!field && (field.tagName === "TEXTAREA" || ["text", "search"].includes(field.type));
      if (e.ctrlKey && e.key.toLowerCase() === "s") return e.preventDefault(), void save();
      if (words) return;
      if (e.ctrlKey && e.key.toLowerCase() === "z") {
        e.preventDefault();
        stepBack(e.shiftKey ? 1 : -1);
        return;
      }
      if (e.ctrlKey && e.key.toLowerCase() === "y") return e.preventDefault(), stepBack(1);
      // the other keys belong to the slider, the number or the list they are in
      if (field && !["checkbox", "radio", "color"].includes(field.type)) return;
      if (e.key === "Escape" && layer) return e.preventDefault(), setSelected(null);
      // Ctrl+C / Ctrl+V: copy the chosen layer, paste it here (another theme or layout too)
      if (e.ctrlKey && e.key.toLowerCase() === "v" && theme) {
        if (!readClip().length) return;
        e.preventDefault();
        paste();
        return;
      }
      if (e.ctrlKey && e.key.toLowerCase() === "c" && layer) {
        if (window.getSelection()?.toString()) return; // copying words, not a layer
        e.preventDefault();
        copyLayers([layer]);
        setClipCount(1);
        setMessage({ text: `“${layer.name || layer.kind}” copied. Paste it in any theme or layout (Ctrl+V).`, bad: false });
        return;
      }
      if (!layer || !theme || layer.locked) return;
      const step = e.shiftKey ? 5 : 0.5;
      const nudge: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
      if (nudge[e.key]) {
        e.preventDefault();
        setBox({ x: r1(at!.x + nudge[e.key][0]), y: r1(at!.y + nudge[e.key][1]) }, `nudge ${layer.id} ${e.key}`);
      } else if (e.key === "Delete" || e.key === "Backspace") {
        change({ ...theme, layers: theme.layers.filter((l) => l.id !== layer.id) });
        setSelected(null);
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });

  const play = (p: Phase) => {
    setPhase(p);
    if (p === "in") setShowKey((k) => k + 1);
  };
  // once it has played, the layers can be taken hold of again
  useEffect(() => {
    if (phase === "static" || !now.current) return;
    const ends = now.current.layers.map((l) => {
      const a = phase === "in" ? l.animIn : l.animOut;
      const enter = phase === "in" && l.kind === "text" && l.style.enter && l.style.enter !== "none" ? (l.style.enter === "type" ? 700 : 140) * 4 + 900 : 0;
      return l.hidden ? 0 : (a.kind === "none" ? 0 : a.ms + a.delay) + enter;
    });
    const t = setTimeout(() => setPhase("static"), Math.max(0, ...ends) + 600);
    return () => clearTimeout(t);
  }, [phase, showKey]);
  const paste = () => {
    if (!theme) return;
    const clip = readClip();
    const added = pasteInto(theme, clip.filter((l) => !notHere(l, theme.kind)));
    if (!added.length) return void (clip.length && setMessage({ text: "A reference belongs to readings: paste it on a Scripture page.", bad: true }));
    change({ ...theme, layers: [...theme.layers, ...added] });
    setSelected(added[added.length - 1].id);
    setMessage({ text: added.length === 1 ? "Layer pasted." : `${added.length} layers pasted.`, bad: false });
  };

  const data = useMemo(() => SAMPLES[sample].data, [sample]);
    const kindNow = theme?.kind;
  const ready = useMemo(() => (kindNow ? STYLE_NAMES.map((_, i) => styleTheme(i, kindNow)) : []), [kindNow]);
  // the designed themes, made when the Styles panel first opens
  const designed = useMemo((): [string, Theme[]][] => {
    if (side !== "styles" || !kindNow || kindNow === "foldback") return [];
    if (kindNow === "lower_third") return [["Lower thirds", LOWS.map((d) => lowTheme(d, "lower_third"))]];
    return GROUPS.map(([k, n]) => [n, DESIGNS.filter((d) => d.group === k).map((d) => designTheme(d, kindNow))]);
  }, [kindNow, side]);

  if (!theme) {
    return (
      <div className="te">
        {failed ? (
          <div className="empty">
            <p>{failed}</p>
            <button className="btn" onClick={onClose}>
              Close
            </button>
          </div>
        ) : (
          <p className="empty">Loading themes…</p>
        )}
      </div>
    );
  }

  const moveLayer = (id: string, d: number) => {
    const i = theme.layers.findIndex((l) => l.id === id);
    let j = i + d;
    while (theme.layers[j] && notHere(theme.layers[j], theme.kind)) j += d;
    if (j < 0 || j >= theme.layers.length) return;
    const ls = [...theme.layers];
    [ls[i], ls[j]] = [ls[j], ls[i]];
    change({ ...theme, layers: ls });
  };

  // one theme, two pages: its songs layout and its scripture layout (a theme of its own,
  // linked; made the first time the Scripture page opens)
  const companionOf = (r: ThemeRow | Theme | undefined) => (r ? ((("theme" in r ? r.theme : r) as Theme & { scripture_theme_id?: number | null }).scripture_theme_id ?? null) : null);
  const parentId = theme.kind === "scripture" ? rows.find((r) => r.kind !== "scripture" && companionOf(r) === currentId)?.id ?? null : theme.kind === "song" || theme.kind === "lower_third" ? currentId : null;
  const page: "songs" | "scripture" = theme.kind === "scripture" ? "scripture" : "songs";
  const goPage = async (to: "songs" | "scripture") => {
    if (to === page || parentId == null || busy.current) return;
    try {
      let id = parentId;
      if (to === "scripture") {
        const have = companionOf(theme) ?? companionOf(rows.find((r) => r.id === parentId));
        // it is made from the songs layout as saved
        if ((have == null || !rows.some((r) => r.id === have)) && dirtyHere) {
          if (!(await askYes("The layout for readings is made from this one. Save this one first?", { yes: "Save and go on", no: "Stay here" }))) return;
          await save();
        }
        id = await api.themeScripture(parentId);
      }
      // work that is not saved waits on its page; Save saves both
      const leaving = dirtyHere && currentId != null ? { id: currentId, theme, was, history: history.current, future: future.current } : null;
      const back = other.current?.id === id ? other.current : null;
      const r = await api.listThemes();
      setRows(r);
      const row = r.find((x) => x.id === id);
      if (!row) throw new Error("That layout was deleted.");
      open(row);
      other.current = leaving;
      if (back) {
        setTheme(back.theme);
        setWas(back.was);
        history.current = back.history;
        future.current = back.future;
      }
    } catch (e) {
      setMessage({ text: String(e instanceof Error ? e.message : e), bad: true });
    }
  };
  const layerWas = was?.layers.find((l) => l.id === layer?.id && l.kind === layer?.kind);
  // only the colours: what was moved or added since stays
  const coloursBack: Back | undefined = was ? { changed: !same(withColoursOf(theme, was), theme), run: () => change(withColoursOf(theme, was)) } : undefined;
  const themeBack = (keys: (keyof Theme)[]) => backTo(was, theme, keys, (p) => change({ ...theme, ...p }));
  /** A ready style, or another theme, put on this layout. */
  const putOn = (from: Theme, name: string) => {
    change(wear(theme, from, wearHow));
    setSelected(null);
    setMessage({ text: `${name}${wearHow === "look" ? " (colours and fonts)" : ""}. Save to keep it, or Ctrl+Z to undo.` });
  };
  /** What the theme is for. A songs theme turned into one for readings gets a reference; the
   *  other way round it loses it. */
  const setKind = (kind: ThemeKind) => {
    const next = { ...theme, kind };
    if (kind === "scripture") return change(referenceAt(next) === "hidden" ? placeReference(next, "below") : next);
    change({ ...next, layers: theme.layers.filter((l) => !notHere(l, kind)) });
    setSample(sampleFor(kind));
  };
  const useKinds: ThemeKind[] = theme.kind === "announcement" || theme.kind === "foldback" ? [theme.kind] : companionOf(theme) != null ? ["song", "lower_third"] : ["song", "scripture", "lower_third"];
  const addLayer = (l: Layer) => (change({ ...theme, layers: [...theme.layers, l] }), setSelected(l.id), setSide("layers"));
  /** A text layer that shows a detail of the item, small, in this theme's own letters. */
  const addField = (field: Field, name: string, at: { x: number; y: number; w: number; h: number }, align: "left" | "center" | "right") => {
    const words = theme.layers.find((l): l is TextLayer => l.kind === "text" && l.field === "lyrics");
    const l = newLayer("text") as TextLayer;
    addLayer({ ...l, ...at, name, field, text: "", style: { ...(words?.style ?? l.style), gradient: null, box: undefined, size: 3.6, minSize: 2, weight: 500, align, valign: "middle", autoFit: false } });
  };
  /** A scripture layout goes by the name of the theme it belongs to. */
  const nameOf = (r: ThemeRow) => (r.kind === "scripture" ? rows.find((x) => x.kind !== "scripture" && companionOf(x) === r.id)?.name ?? r.name : r.name);
  const parentName = parentId != null ? rows.find((r) => r.id === parentId)?.name ?? theme.name : theme.name;

  /** Choruses, bridges…: with the whole theme, and with the words layer too. */
  const parts =
    theme.kind === "song" || theme.kind === "lower_third" ? (
      <Group title="Chorus and other parts" note={PARTS.filter(([k]) => ownLook(theme.sections?.[k])).map(([, n]) => n).join(" · ")} back={themeBack(["sections"])}>
        <PartLooks theme={theme} change={change} show={(k) => setSample(k)} />
        {theme.kind === "song" && (
          <Check
            label="Show the song's number or title on every slide"
            value={hasTitle(theme)}
            onChange={(on) => (on ? (addField("title", "Song title", { x: 5, y: 3, w: 60, h: 7 }, "left"), setSelected(null)) : change({ ...theme, layers: theme.layers.filter((l) => !(l.kind === "text" && l.field === "title")) }))}
          />
        )}
        <Check label="Show verse and chorus labels" value={hasSectionLabel(theme)} onChange={(on) => change(withSectionLabel(theme, on))} />
      </Group>
    ) : null;
  /** The chosen layer's look (not its place or words), put on another layer of its kind. */
  const lookClip = readLook();
  const pasteLook = () => {
    if (!layer || !lookClip || lookClip.kind !== layer.kind) return;
    setLayer(structuredClone(lookClip.look) as Partial<Layer>);
    setMessage({ text: "Look pasted. The place and the words stay as they were." });
  };
  const saveAsNew = async () => {
    try {
      const base = `${parentName} copy`;
      let name = base;
      for (let n = 2; rows.some((x) => x.name === name); n++) name = `${base} ${n}`;
      // both of its pages, as they are now
      const songs = page === "scripture" ? (parentId != null ? (other.current?.id === parentId ? other.current.theme : rows.find((r) => r.id === parentId)?.theme) : null) : theme;
      const link = songs ? companionOf(songs) ?? companionOf(rows.find((r) => r.id === parentId)) : null;
      const readings = page === "scripture" ? theme : other.current?.id === link ? other.current?.theme : rows.find((r) => r.id === link)?.theme;
      const readingsId = readings ? await api.saveTheme(null, { ...readings, name }) : null;
      let id = readingsId;
      if (songs) {
        const copy = { ...songs, name } as Theme & { scripture_theme_id?: number | null };
        if (readingsId != null) copy.scripture_theme_id = readingsId;
        else delete copy.scripture_theme_id;
        id = await api.saveTheme(null, copy);
      }
      await refresh(page === "scripture" ? readingsId! : id!);
      setMessage({ text: `Saved as “${name}”. The first theme is as it was.` });
    } catch (e) {
      setMessage({ text: String(e instanceof Error ? e.message : e), bad: true });
    }
  };
  const shown = theme.layers.filter((l) => !notHere(l, theme.kind)).reverse();
  const usedRow = rows.find((x) => x.id === (parentId ?? currentId));

  return (
    <div ref={root} className="te" role="dialog" aria-label="Theme editor">
      <header className="te__head">
        <span className="pane__title">Edit {theme.kind === "lower_third" ? "Lower Third" : theme.kind === "announcement" ? "Presentation" : ""} Theme</span>
        <span className="te__name">{parentName}</span>
        {parentId != null && (
          <div className="seg te__pages" role="tablist" aria-label="Layout">
            <button role="tab" aria-selected={page === "songs"} className={page === "songs" ? "is-on" : ""} onClick={() => void goPage("songs")} title="How songs look with this theme">
              Songs
            </button>
            <button role="tab" aria-selected={page === "scripture"} className={page === "scripture" ? "is-on" : ""} onClick={() => void goPage("scripture")} title="How readings look with this theme (the reference line, verse numbers)">
              Scripture
            </button>
          </div>
        )}
        <select
          className="te__copyfrom"
          aria-label="Copy layout from"
          title="Take the whole layout (background and layers) of another theme or layout. Nothing is saved until you press Save; Ctrl+Z undoes it."
          value=""
          onChange={async (e) => {
            const v = e.target.value;
            if (!v) return;
            const [how, idText] = v.split(":");
            const id = Number(idText);
            const row = rows.find((r) => r.id === id);
            try {
              // on a Scripture page a songs layout is turned into a scripture one (reference line added)
              const src = page === "scripture" && (how === "songs" || row?.kind !== "scripture") ? await api.themeAsScripture(id) : structuredClone(row!.theme);
              if (page !== "scripture") src.layers = src.layers.filter((l) => !notHere(l, theme.kind));
              const keep = theme as Theme & { scripture_theme_id?: number | null };
              change({ ...src, name: theme.name, kind: theme.kind, ...(keep.scripture_theme_id != null ? { scripture_theme_id: keep.scripture_theme_id } : {}) } as Theme);
              setSelected(null);
              setMessage({ text: `Layout copied from ${how === "songs" ? "this theme's songs layout" : row?.name ?? "the theme"}. Save to keep it, or Ctrl+Z to undo.`, bad: false });
            } catch (err) {
              setMessage({ text: String(err instanceof Error ? err.message : err), bad: true });
            }
          }}
        >
          <option value="">Copy layout from…</option>
          {page === "scripture" && parentId != null && <option value={`songs:${parentId}`}>This theme's songs layout</option>}
          {[
            ["Songs layouts", rows.filter((r) => r.kind === "song" && r.id !== currentId && r.id !== parentId)],
            ["Lower thirds", rows.filter((r) => r.kind === "lower_third" && r.id !== currentId && r.id !== parentId)],
            ["Scripture layouts", rows.filter((r) => r.kind === "scripture" && r.id !== currentId)],
          ].map(([title, list]) =>
            (list as ThemeRow[]).length ? (
              <optgroup key={title as string} label={title as string}>
                {(list as ThemeRow[]).map((r) => (
                  <option key={r.id} value={`theme:${r.id}`}>
                    {nameOf(r)}
                    {r.kind === "scripture" ? " (scripture)" : ""}
                  </option>
                ))}
              </optgroup>
            ) : null,
          )}
        </select>
        {dirty && <span className="te__dirty" title={other.current && !dirtyHere ? `On the ${page === "songs" ? "Scripture" : "Songs"} page` : undefined}>Unsaved changes</span>}
        {theme.kind === "lower_third" && greenWarning(theme) && <span className="te__warn" title="NDI keys pure green to transparency">{greenWarning(theme)}</span>}
        <span className="topbar__spacer" />
        {message && <span className={message.bad ? "status__error" : "te__ok"}>{message.text}</span>}
        <button className="btn-quiet" onClick={async () => (await confirmLeave()) && onClose()}>
          Close
        </button>
        <button className="btn-quiet" onClick={() => void saveAsNew()} title="Keep this theme as it was and save what you see as a new theme">
          Save as a new one
        </button>
        <button className="btn" onClick={() => void save()} disabled={!dirty || saving}>
          {saving ? "Saving…" : <>Save <kbd>Ctrl+S</kbd></>}
        </button>
      </header>

      <div className="te__body">
        {/* ---------- left: themes and layers ---------- */}
        <aside className="te__side">
          <div className="seg te__sidetabs" role="tablist" aria-label="Styles or layers">
            {(["styles", "layers"] as const).map((v) => (
              <button key={v} role="tab" aria-selected={side === v} className={side === v ? "is-on" : ""} onClick={() => setSide(v)} title={v === "styles" ? "Ready-made styles to start from" : "Every piece of this layout"}>
                {v === "styles" ? "Styles" : "Layers"}
              </button>
            ))}
          </div>
          {side === "styles" && (
            <section className="te__styles" aria-label="Styles">
              <div className="te__wear" role="radiogroup" aria-label="When I pick a style, change">
                <span>When I pick a style, change</span>
                <div className="seg te__pages">
                  <button role="radio" aria-checked={wearHow === "all"} className={wearHow === "all" ? "is-on" : ""} onClick={() => setWearHow("all")} title="Its layout, colours, fonts and background">
                    Everything
                  </button>
                  <button role="radio" aria-checked={wearHow === "look"} className={wearHow === "look" ? "is-on" : ""} onClick={() => setWearHow("look")} title="Your words stay where you put them, at your size">
                    Colours, fonts
                  </button>
                </div>
              </div>
              <div className="te__stylegrid">
                {designed.map(([n, ts]) => (
                  <React.Fragment key={n}>
                    <h4>{n}</h4>
                    {ts.map((t) => (
                      <button key={t.name} className="te__style" onClick={() => putOn(t, t.name)} title={`Put “${t.name}” on this layout`}>
                        <span className="te__stylepic">
                          <Pic theme={t} data={picWords(theme.kind)} />
                        </span>
                        {t.name}
                      </button>
                    ))}
                  </React.Fragment>
                ))}
                {designed.length > 0 && <h4>Simple</h4>}
                {ready.map((t, i) => (
                  <button key={t.name} className="te__style" onClick={() => putOn(styleTheme(i, theme.kind), t.name)} title={`Put “${t.name}” on this layout`}>
                    <span className="te__stylepic">
                      <Pic theme={t} data={picWords(theme.kind)} />
                    </span>
                    {t.name}
                  </button>
                ))}
                {rows.some((x) => x.kind === theme.kind && x.id !== currentId) && <h4>Your other themes</h4>}
                {rows
                  .filter((x) => x.kind === theme.kind && x.id !== currentId)
                  .map((x) => (
                    <button key={x.id} className="te__style" onClick={() => putOn(x.theme, nameOf(x))} title={`Put the look of “${nameOf(x)}” on this layout`}>
                      <span className="te__stylepic">
                        <Pic theme={x.theme} data={picWords(theme.kind)} />
                      </span>
                      {nameOf(x)}
                    </button>
                  ))}
              </div>
            </section>
          )}
          <section className="te__group te__layers" hidden={side !== "layers"}>
            <button className={`te__wholerow ${layer ? "" : "is-current"}`} aria-pressed={!layer} onClick={() => setSelected(null)}>
              <Icon name="theme" />
              <span>
                Whole theme
                <em>Background, chorus, languages</em>
              </span>
            </button>
            <h3>Layers, front first</h3>
            <ul>
              {shown.map((l, n) => (
                <li key={l.id} className={l.id === selected ? "is-current" : ""}>
                  <button className="te__layer" onClick={() => setSelected(l.id)}>
                    <span className="te__layer-kind"><Icon name={l.kind} /></span>
                    <span className="te__layer-name">{l.name || l.kind}</span>
                  </button>
                  <button className="icon-btn" title={l.hidden ? "Show" : "Hide"} aria-pressed={!l.hidden} onClick={() => change({ ...theme, layers: theme.layers.map((x) => (x.id === l.id ? { ...x, hidden: !x.hidden } : x)) })}>
                    <Icon name={l.hidden ? "eyeoff" : "eye"} />
                  </button>
                  <button className="icon-btn" title="Bring forward" disabled={n === 0} onClick={() => moveLayer(l.id, 1)}>
                    <Icon name="up" />
                  </button>
                  <button className="icon-btn" title="Send back" disabled={n === shown.length - 1} onClick={() => moveLayer(l.id, -1)}>
                    <Icon name="down" />
                  </button>
                </li>
              ))}
            </ul>
            <strong className="te__addhead">Add a layer</strong>
            <div className="te__addrow te__addrow--grid">
              {(["text", "shape", "image", "ticker"] as const).map((k) => (
                <button
                  key={k}
                  className="btn-quiet"
                  onClick={() => {
                    const l = newLayer(k);
                    change({ ...theme, layers: [...theme.layers, l] });
                    setSelected(l.id);
                  }}
                >
                  {k === "text" ? "Text" : k === "shape" ? "Box" : k === "image" ? "Picture" : "Moving text"}
                </button>
              ))}
              <button className="btn-quiet" onClick={() => addLayer({ ...newLayer("shape"), name: "Oval", shape: "oval", fill: "#c9a227", x: 38, y: 30, w: 24, h: 40 } as Layer)}>
                Oval
              </button>
              <button className="btn-quiet" onClick={() => addField("clock", "Clock", { x: 80, y: 3, w: 17, h: 8 }, "right")}>
                Clock
              </button>
              <button className="btn-quiet" onClick={() => addField("title", "Song title", { x: 5, y: 3, w: 60, h: 7 }, "left")}>
                Song title
              </button>
              <button className="btn-quiet" disabled={hasSectionLabel(theme)} onClick={() => change(withSectionLabel(theme, true))}>
                Verse label
              </button>
              <button className="btn-quiet" onClick={() => addField("copyright", "Copyright", { x: 45, y: 93, w: 52, h: 5 }, "right")}>
                Copyright
              </button>
            </div>
            <div className="te__addrow">
              <button
                className="btn-quiet"
                disabled={!clipCount}
                title="Paste the copied layers here (Ctrl+V)"
                onClick={paste}
              >
                Paste {clipCount > 1 ? `${clipCount} layers` : "layer"}
              </button>
              <button
                className="btn-quiet"
                disabled={!theme.layers.length}
                title="Copy every layer of this layout, to paste into another theme or layout"
                onClick={() => {
                  copyLayers(shown.slice().reverse());
                  setClipCount(shown.length);
                  setMessage({ text: `All ${shown.length} layers copied.`, bad: false });
                }}
              >
                Copy all layers
              </button>
            </div>
          </section>
        </aside>

        {/* ---------- centre: canvas ---------- */}
        <main className="te__stage">
          <div className="te__stagebar">
            <button className="btn-quiet" onClick={() => stepBack(-1)} disabled={!history.current.length} title="Undo (Ctrl+Z)">
              Undo
            </button>
            <button className="btn-quiet" onClick={() => stepBack(1)} disabled={!future.current.length} title="Redo (Ctrl+Y)">
              Redo
            </button>
            <span className="topbar__spacer" />
            <label className="wp-check wp-check--inline" title="Layers settle on a grid as you move them (hold Alt to place freely)">
              <input type="checkbox" checked={grid} onChange={(e) => setGrid(e.target.checked)} /> Grid
            </label>
            <label className="wp-check wp-check--inline" title="TV-safe guides: older projectors and LED walls can cut off the outer 5 %">
              <input type="checkbox" checked={safe} onChange={(e) => setSafe(e.target.checked)} /> Safe areas
            </label>
            <button className="btn-quiet" onClick={() => play("in")}>
              <Icon name="play" /> Play in
            </button>
            <button className="btn-quiet" onClick={() => play("out")}>
              Play out
            </button>
            <button className="btn-quiet" onClick={() => setPhase("static")} disabled={phase === "static"}>
              Reset
            </button>
          </div>
          <div className={`te__canvas ${theme.background.kind === "transparent" ? "te__canvas--checker" : ""}`} ref={canvas} onPointerDown={(e) => e.target === e.currentTarget && setSelected(null)}>
            <ThemeView theme={theme} data={data} phase={phase} showKey={showKey} editor={phase === "static" ? { selected: layer ? boxLayer(theme, layer).id : null, onPointerDown, guides } : undefined}>
              {grid && phase === "static" && <div className="te__grid" aria-hidden="true" />}
              {safe && (
                <div className="te__safe" aria-hidden="true">
                  <div className="te__safe-action" />
                  <div className="te__safe-title" />
                </div>
              )}
            </ThemeView>
          </div>
          {(issues.length > 0 || (safe && unsafe.length > 0)) && (
            <div className="te__issues" role="status">
              {issues.map((i) => (
                <div key={i.layerId} className="te__issue">
                  <strong>{i.name}</strong> is hard to read here (contrast {i.ratio.toFixed(1)}:1; aim for 3:1 or more).
                  {i.fix === "dim" ? (
                    <button className="btn-quiet" onClick={() => change({ ...theme, background: { ...theme.background, dim: Math.min(0.85, Math.round((theme.background.dim + 0.15) * 100) / 100) } })}>
                      Darken the picture
                    </button>
                  ) : (
                    <button
                      className="btn-quiet"
                      onClick={() =>
                        change({
                          ...theme,
                          layers: theme.layers.map((l) =>
                            l.id === i.layerId && l.kind === "text"
                              ? { ...l, style: { ...l.style, box: { ...BOX_DEFAULT, mode: "block", color: brightText(l.style.color) ? "#000000b3" : "#ffffffd9" } } }
                              : l,
                          ),
                        })
                      }
                    >
                      Put a box behind the words
                    </button>
                  )}
                </div>
              ))}
              {safe && unsafe.length > 0 && <div className="te__issue">Outside the safe area (may be cut off on some screens): {unsafe.join(", ")}.</div>}
            </div>
          )}
          <div className="te__tries">
            <div className="te__trieshead">
              {!issues.length && theme.background.kind !== "transparent" && <span className="te__easy">Easy to read</span>}
              <span className="topbar__spacer" />
              <span title="Drag to move, pull the handles to resize. Edges catch on the centre, the sides and other layers; hold Alt to place freely. Arrow keys nudge (Shift for bigger steps).">Try it with other words</span>
            </div>
            <div className="te__trierow" role="radiogroup" aria-label="Sample words">
              {tries(theme.kind).map((k) => (
                <button key={k} role="radio" aria-checked={sample === k} className={`te__style ${sample === k ? "is-on" : ""}`} onClick={() => setSample(k)}>
                  <span className="te__stylepic">
                    <ThemeView theme={calm ?? theme} data={SAMPLES[k].data} still />
                  </span>
                  {SAMPLES[k].name}
                </button>
              ))}
            </div>
          </div>
        </main>

        {/* ---------- right: properties ---------- */}
        <aside className="te__props" ref={props}>
          <div className="te__find">
            {layer && (
              <button className="btn-quiet te__whole" onClick={() => setSelected(null)} title="The background, the chorus, two languages, slide changes… (or click an empty part of the picture)">
                <Icon name="back" /> Whole theme
              </button>
            )}
            <strong>{layer ? layer.name || layer.kind : "Whole theme"}</strong>
            <input className="wp-input" type="search" value={find} placeholder="Find an option" aria-label="Find an option" onChange={(e) => setFind(e.target.value)} onKeyDown={(e) => e.key === "Escape" && find && (e.stopPropagation(), setFind(""))} />
          </div>
          <FindContext.Provider value={!!find.trim()}>
          {!layer ? (
            <>
              {/* the page for readings goes by its theme's name */}
              {!(page === "scripture" && parentId != null) && (
              <Group title="Theme">
                <label className="prop">
                  <span>Name</span>
                  <input value={theme.name} onChange={(e) => change({ ...theme, name: e.target.value })} />
                </label>
                <Select label="Used for" value={theme.kind} options={useKinds.map((k) => ({ value: k, label: KIND_NAMES[k] }))} onChange={setKind} />
              </Group>
              )}
              {parts}
              {theme.kind === "song" && (
                <Group title="Title slide" closed back={themeBack(["titleSlide"])}>
                  {core && <Check label="Start each song with a title slide" value={core.song_title_slide === "true"} onChange={(on) => setCoreKey("song_title_slide", String(on))} />}
                  <p className="hint">What a song's first slide says. A detail a song does not have is left out with its separator.</p>
                  <textarea
                    className="te__title-pattern"
                    rows={3}
                    value={theme.titleSlide ?? ""}
                    placeholder={"{number} · {title}\n{author}"}
                    onChange={(e) => change({ ...theme, titleSlide: e.target.value })}
                    aria-label="Title slide pattern"
                  />
                  <div className="te__tokens">
                    {(
                      [
                        ["number", "Number (MHB 422)"],
                        ["hymnal", "Hymnal (MHB)"],
                        ["no", "No. (422)"],
                        ["title", "Title"],
                        ["author", "Author"],
                        ["copyright", "Copyright"],
                        ["ccli", "CCLI"],
                        ["key", "Key"],
                      ] as const
                    ).map(([t, l]) => (
                      <button key={t} className="te__token" title={`Add {${t}}`} onClick={() => change({ ...theme, titleSlide: `${theme.titleSlide ?? ""}{${t}}` })}>
                        {l}
                      </button>
                    ))}
                    <button className="te__token" title="A new line" onClick={() => change({ ...theme, titleSlide: `${theme.titleSlide ?? ""}\n` })}>
                      ↵ New line
                    </button>
                  </div>
                </Group>
              )}
              <Group title="Colours" back={coloursBack}>
                <ThemeColours theme={theme} onChange={change} />
              </Group>
              <Group title="Background" back={themeBack(["background"])}>
                <Select
                  label="Type"
                  value={theme.background.kind}
                  options={[
                    { value: "color", label: "Colour" },
                    { value: "image", label: "Picture" },
                    { value: "video", label: "Moving background (video)" },
                    { value: "art", label: "Drawn by the app" },
                    { value: "gradient", label: "Gradient" },
                    { value: "transparent", label: "See-through (for keying)" },
                  ]}
                  onChange={(kind) => change({ ...theme, background: { ...theme.background, kind, art: kind === "art" ? theme.background.art ?? firstArt(theme) : theme.background.art, gradient: kind === "gradient" ? theme.background.gradient ?? { from: "#1f4e9c", to: "#0d1424", angle: 160 } : theme.background.gradient } })}
                />
                {theme.background.kind === "gradient" && theme.background.gradient && (
                  <GradientProps g={theme.background.gradient} onChange={(gradient) => change({ ...theme, background: { ...theme.background, gradient } })} />
                )}
                {theme.background.kind === "art" && theme.background.art && (
                  <>
                    <ArtProps art={theme.background.art} onChange={(art) => change({ ...theme, background: { ...theme.background, art } })} />
                    <label className="prop">
                      <span>Darken</span>
                      <input type="range" min={0} max={90} value={Math.round(theme.background.dim * 100)} onChange={(e) => change({ ...theme, background: { ...theme.background, dim: Number(e.target.value) / 100 } })} />
                    </label>
                  </>
                )}
                {theme.background.kind === "color" && <Color label="Colour" value={theme.background.color} onChange={(color) => change({ ...theme, background: { ...theme.background, color } })} />}
                {theme.background.kind === "video" && (
                  <>
                    <div className="prop-buttons">
                      <LibraryPick
                        label={theme.background.video ? "Change video…" : "Choose video…"}
                        kind="video"
                        onPick={(m) => change({ ...theme, background: { ...theme.background, video: libRef(m), poster: thumbRef(m) } })}
                      />
                    </div>
                    <p className="hint hint--tight">Plays silently on a loop behind the words and keeps playing through slide changes.</p>
                    <div className="te__set">
                      <span className="te__set-title">More videos that take turns</span>
                      {(theme.background.set ?? []).map((v, i) => (
                        <div key={i} className="te__set-row">
                          <span>{v.video.replace(/^media:/, "").split("/").pop()}</span>
                          <button className="btn-quiet" onClick={() => change({ ...theme, background: { ...theme.background, set: (theme.background.set ?? []).filter((_, j) => j !== i) } })}>
                            Remove
                          </button>
                        </div>
                      ))}
                      <LibraryPick label="Add a video…" kind="video" onPick={(m) => change({ ...theme, background: { ...theme.background, set: [...(theme.background.set ?? []), { video: libRef(m), poster: thumbRef(m) }] } })} />
                      {(theme.background.set ?? []).length > 0 && (
                        <Select
                          label="Change video"
                          value={theme.background.rotate ?? "item"}
                          options={[
                            { value: "item", label: "For each song or reading" },
                            { value: "service", label: "Once per service (day)" },
                          ]}
                          onChange={(rotate) => change({ ...theme, background: { ...theme.background, rotate } })}
                        />
                      )}
                    </div>
                  </>
                )}
                {(theme.background.kind === "image" || theme.background.kind === "video") && (
                  <>
                    {theme.background.kind === "image" && (
                      <div className="prop-buttons">
                        <LibraryPick label="From media library…" kind="image" onPick={(m) => change({ ...theme, background: { ...theme.background, image: libRef(m) } })} />
                        <ImagePick label="From a file…" onPick={(image) => change({ ...theme, background: { ...theme.background, image } })} />
                      </div>
                    )}
                    <Select
                      label="Fit"
                      value={theme.background.fit}
                      options={[
                        { value: "cover", label: "Fill the screen" },
                        { value: "contain", label: "Show all of it" },
                        { value: "fill", label: "Stretch" },
                      ]}
                      onChange={(fit) => change({ ...theme, background: { ...theme.background, fit } })}
                    />
                    <div className="prop-row">
                      <Num label="Turn" value={theme.background.turn ?? 0} step={90} min={-360} max={360} suffix="°" onChange={(turn) => change({ ...theme, background: { ...theme.background, turn } })} />
                      <Check label="Flip sideways" value={!!theme.background.flipH} onChange={(flipH) => change({ ...theme, background: { ...theme.background, flipH } })} />
                      <Check label="Flip upside down" value={!!theme.background.flipV} onChange={(flipV) => change({ ...theme, background: { ...theme.background, flipV } })} />
                    </div>
                    <label className="prop">
                      <span>Opacity</span>
                      <input type="range" min={0} max={100} value={Math.round((theme.background.opacity ?? 1) * 100)} onChange={(e) => change({ ...theme, background: { ...theme.background, opacity: Number(e.target.value) / 100 } })} />
                    </label>
                    {theme.background.kind === "video" && (
                      <label className="prop" title="The video's sound plays from the main output only">
                        <span>Volume</span>
                        <input type="range" min={0} max={100} value={Math.round((theme.background.volume ?? 0) * 100)} onChange={(e) => change({ ...theme, background: { ...theme.background, volume: Number(e.target.value) / 100 } })} />
                      </label>
                    )}
                    <label className="prop">
                      <span>Darken</span>
                      <input type="range" min={0} max={90} value={Math.round(theme.background.dim * 100)} onChange={(e) => change({ ...theme, background: { ...theme.background, dim: Number(e.target.value) / 100 } })} />
                    </label>
                    {theme.background.dim > 0 && (
                      <Select
                        label="Darken where"
                        value={theme.background.dimHow ?? "all"}
                        options={[
                          { value: "all", label: "All over" },
                          { value: "bottom", label: "From the bottom" },
                          { value: "edges", label: "Around the edges" },
                        ]}
                        onChange={(dimHow) => change({ ...theme, background: { ...theme.background, dimHow } })}
                      />
                    )}
                    <div className="prop-row">
                      <Num label="Blur the picture" value={theme.background.blur ?? 0} step={0.25} min={0} max={10} suffix="%" slide={[0, 5]} onChange={(blur) => change({ ...theme, background: { ...theme.background, blur } })} />
                      <Num label="Zoom in" value={Math.round((theme.background.zoom ?? 1) * 100)} step={5} min={100} max={400} suffix="%" slide={[100, 250]} onChange={(z) => change({ ...theme, background: { ...theme.background, zoom: z / 100 } })} />
                    </div>
                    <Check label="Black and white" value={!!theme.background.grey} onChange={(grey) => change({ ...theme, background: { ...theme.background, grey } })} />
                  </>
                )}
              </Group>
              <Group title="Two languages" back={themeBack(["twoLanguages", "pairLines", "pairedSize", "languageGap", "secondFills"])}>
                <Select
                  label="Where they go"
                  value={twoLanguagesOf(theme)}
                  options={[
                    { value: "boxes", label: "Two boxes" },
                    { value: "together", label: "One box: one, then the other" },
                    { value: "lines", label: "One box: line by line" },
                  ]}
                  onChange={(twoLanguages) => change({ ...theme, twoLanguages, pairLines: undefined })}
                />
                {twoLanguagesOf(theme) !== "boxes" &&
                  (() => {
                    // the second language's own look inside the shared box; everything else
                    // (the box, place, shadow, outline, alignment) is the words box's
                    const words = theme.layers.find((x): x is TextLayer => x.kind === "text" && x.field === "lyrics");
                    const second = theme.layers.find((x): x is TextLayer => x.kind === "text" && x.field === "second");
                    const st = second?.style ?? words?.style;
                    const setSecond = (p: Partial<TextStyle>) => {
                      if (second) return change({ ...theme, layers: theme.layers.map((x) => (x === second ? { ...second, style: { ...second.style, ...p } } : x)) });
                      if (!words) return;
                      // no second-language box (deleted): one comes back, hidden, to hold its look
                      const made: TextLayer = { ...structuredClone(words), id: newId("text"), name: "Second language", field: "second", hidden: true, solo: null, style: { ...structuredClone(words.style), italic: true, ...p } };
                      change({ ...theme, layers: [...theme.layers, made] });
                    };
                    if (!st) return null;
                    return (
                      <div className="te__second">
                        <p className="hint hint--tight">Both languages share the words box, so songs in one language and in two sit in the same place. The box, shadow, outline and alignment are the words box's; the second language has its own look:</p>
                        <strong>Second language</strong>
                        <Color label="Colour" value={st.color} onChange={(color) => setSecond({ color })} />
                        <div className="prop-row">
                          <Check label="Italic" value={st.italic !== false} onChange={(italic) => setSecond({ italic })} />
                          <Check label="Bold" value={st.weight >= 600} onChange={(b) => setSecond({ weight: b ? 700 : 400 })} />
                        </div>
                        <Check label="Its own font" value={!!second && second.style.font !== words?.style.font} onChange={(on) => setSecond({ font: on ? (words?.style.font === "Noto Serif" ? "Noto Sans" : "Noto Serif") : (words?.style.font ?? "Noto Sans") })} />
                        {!!second && second.style.font !== words?.style.font && <FontPicker value={second.style.font} onChange={(font) => setSecond({ font })} />}
                        <label className="prop">
                          <span>Size beside the first language: {theme.pairedSize ?? 86}%</span>
                          <input type="range" min={50} max={120} step={2} value={theme.pairedSize ?? 86} onChange={(e) => change({ ...theme, pairedSize: Number(e.target.value) })} aria-label="Second language size" />
                        </label>
                        <label className="prop">
                          <span>
                            {twoLanguagesOf(theme) === "lines" ? "Space between the pairs of lines" : "Space between the two languages"}: {theme.languageGap ?? 0}%
                          </span>
                          <input type="range" min={0} max={200} step={5} value={theme.languageGap ?? 0} onChange={(e) => change({ ...theme, languageGap: Number(e.target.value) || undefined })} aria-label="Space between the languages" />
                        </label>
                      </div>
                    );
                  })()}
                <Check label="Second language alone fills the screen (when only it is shown)" value={theme.secondFills !== false} onChange={(secondFills) => change({ ...theme, secondFills })} />
              </Group>
              <Group title="Between slides" back={themeBack(["transition"])}>
                <Select
                  label="Text change"
                  value={theme.transition.kind}
                  options={[
                    { value: "fade", label: "Fade" },
                    { value: "cut", label: "Cut" },
                    { value: "slide-up", label: "Slide up" },
                    { value: "wipe", label: "Wipe" },
                    { value: "zoom", label: "Zoom" },
                    { value: "push", label: "Push" },
                    { value: "cover", label: "Cover" },
                    { value: "cube", label: "Cube" },
                    { value: "drop", label: "Drop" },
                    { value: "iris", label: "Iris" },
                    { value: "pageflip", label: "Page flip" },
                  ]}
                  onChange={(kind) => change({ ...theme, transition: { ...theme.transition, kind } })}
                />
                {theme.transition.kind !== "cut" && <Num label="Length" value={theme.transition.ms} step={50} min={50} max={10000} suffix="ms" onChange={(ms) => change({ ...theme, transition: { ...theme.transition, ms } })} />}
              </Group>
              {theme.kind === "scripture" && (
                <Group title="Verses and reference">
                  <Select
                    label="Reference"
                    value={referenceAt(theme)}
                    options={[
                      { value: "above", label: "Above the words" },
                      { value: "below", label: "Below the words" },
                      { value: "hidden", label: "Hidden" },
                      ...(referenceAt(theme) === "own" ? [{ value: "own" as const, label: "Where I put it" }] : []),
                    ]}
                    onChange={(at) => change(placeReference(theme, at))}
                  />
                  {core && (
                    <Select
                      label="Verse numbers"
                      value={core.scripture_verse_numbers ?? ""}
                      options={[
                        { value: "", label: "Hidden" },
                        { value: "on", label: "Same size as the words" },
                        { value: "super", label: "Small and raised" },
                      ]}
                      onChange={(v) => setCoreKey("scripture_verse_numbers", v)}
                    />
                  )}
                  <p className="hint hint--tight">Verse numbers are the same for every theme. They change the next time a reading goes to Preview or Live.</p>
                </Group>
              )}
              <Group title="Where it is used">
                {usedRow?.is_default ? (
                  <p className="hint hint--tight">This is the theme for all {KIND_USE[usedRow.kind] ?? "slides"} that have no theme of their own.</p>
                ) : (
                  usedRow &&
                  KIND_USE[usedRow.kind] && (
                    <div className="prop-buttons">
                      <button
                        className="btn"
                        onClick={async () => {
                          try {
                            await api.setDefaultTheme(usedRow.kind, usedRow.id);
                            setRows(await api.listThemes());
                            setMessage({ text: `Now used for all ${KIND_USE[usedRow.kind]}.` });
                          } catch (e) {
                            setMessage({ text: String(e instanceof Error ? e.message : e), bad: true });
                          }
                        }}
                      >
                        Use for all {KIND_USE[usedRow.kind]}
                      </button>
                    </div>
                  )
                )}
                <div className="prop-buttons">
                  <button className="btn" onClick={() => setRulesOpen(true)}>
                    Theme rules
                  </button>
                </div>
                <p className="hint hint--tight">A rule picks the theme by itself, such as “when the hymnbook is MHB, use this one”.</p>
              </Group>
              <p className="hint">Select a layer on the canvas or in the list to change it.</p>
            </>
          ) : (
            <>
              <Group title="Layer" back={backTo(layerWas as Layer | undefined, layer, ["name", "x", "y", "w", "h", "solo" as "x", "opacity", "onlyOn", "turn", "locked"], setLayer)}>
                <div className="te__name-row">
                  <label className="prop">
                    <span>Name</span>
                    <input value={layer.name} onChange={(e) => setLayer({ name: e.target.value })} />
                  </label>
                  {/* the layer's actions, in one row */}
                  <div className="te__acts" role="group" aria-label="Layer actions">
                    <button
                      className="wp-icon-btn"
                      title="Duplicate layer"
                      aria-label="Duplicate layer"
                      onClick={() => {
                        const copy = { ...structuredClone(layer), id: newId(layer.kind), name: `${layer.name} copy`, y: Math.min(95, layer.y + 3), ...(layer.kind === "text" && layer.solo ? { solo: { ...layer.solo, y: Math.min(95, layer.solo.y + 3) } } : null) };
                        change({ ...theme, layers: [...theme.layers, copy] });
                        setSelected(copy.id);
                      }}
                    >
                      <Icon name="duplicate" />
                    </button>
                    <button
                      className="wp-icon-btn"
                      title="Copy layer, to paste into another theme or layout (Ctrl+C)"
                      aria-label="Copy layer"
                      onClick={() => {
                        copyLayers([layer]);
                        setClipCount(1);
                        setMessage({ text: `“${layer.name || layer.kind}” copied. Paste it in any theme or layout (Ctrl+V).`, bad: false });
                      }}
                    >
                      <Icon name="copy" />
                    </button>
                    <button className={`wp-icon-btn ${layer.locked ? "is-on" : ""}`} title={layer.locked ? "Unlock position" : "Lock position"} aria-label="Lock position" aria-pressed={layer.locked} onClick={() => setLayer({ locked: !layer.locked })}>
                      <Icon name={layer.locked ? "lock" : "unlock"} />
                    </button>
                    <button
                      className="wp-icon-btn te__del"
                      title="Delete layer"
                      aria-label="Delete layer"
                      onClick={() => {
                        change({ ...theme, layers: theme.layers.filter((l) => l.id !== layer.id) });
                        setSelected(null);
                      }}
                    >
                      <Icon name="trash" />
                    </button>
                  </div>
                </div>
                <div className="te__looks">
                  <button className="btn-quiet" onClick={() => (copyLook(layer), setMessage({ text: "Look copied. Choose another layer and press Paste look." }))} title="Its letters, colours, box and effects, without its place or words">
                    Copy look
                  </button>
                  <button className="btn-quiet" disabled={!lookClip || lookClip.kind !== layer.kind} onClick={pasteLook}>
                    Paste look
                  </button>
                </div>
                <div className="prop-row">
                  <Num label="Left" value={at!.x} min={-100} max={150} suffix="%" onChange={(x) => setBox({ x })} />
                  <Num label="Top" value={at!.y} min={-100} max={150} suffix="%" onChange={(y) => setBox({ y })} />
                </div>
                <div className="prop-row">
                  <Num label="Width" value={at!.w} min={1} max={300} suffix="%" onChange={(w) => setBox({ w })} />
                  <Num label="Height" value={at!.h} min={1} max={300} suffix="%" onChange={(h) => setBox({ h })} />
                </div>
                {shares && <p className="hint hint--tight">Both languages are in one box here, so this moves the words box.</p>}
                <label className="prop">
                  <span>Opacity</span>
                  <input type="range" min={0} max={100} value={Math.round(layer.opacity * 100)} onChange={(e) => setLayer({ opacity: Number(e.target.value) / 100 })} />
                </label>
                <Num label="Tilt" value={layer.turn ?? 0} step={1} min={-180} max={180} suffix="°" slide={[-45, 45]} onChange={(turn) => setLayer({ turn: turn || undefined })} />
                <Select
                  label="Show on"
                  value={layer.onlyOn ?? "all"}
                  options={[
                    { value: "all", label: "Every slide" },
                    { value: "first", label: "First slide only" },
                    { value: "last", label: "Last slide only" },
                  ]}
                  onChange={(v) => setLayer({ onlyOn: v === "all" ? null : (v as "first" | "last") })}
                />
              </Group>

              {layer.kind === "text" && (
                <>
                  <Group title="Shows">
                    <Select label="Content" value={layer.field} options={(Object.keys(FIELD_NAMES) as Field[]).filter((f) => f !== "reference" || theme.kind === "scripture").map((f) => ({ value: f, label: FIELD_NAMES[f] }))} onChange={(field) => setLayer({ field } as Partial<TextLayer>)} />
                    {layer.field === "free" && (
                      <label className="prop prop--block">
                        <span>Text</span>
                        <textarea value={layer.text} rows={3} onChange={(e) => setLayer({ text: e.target.value } as Partial<TextLayer>)} />
                      </label>
                    )}
                    {layer.field !== "second" && !(layer.field === "lyrics" && twoLanguagesOf(theme) !== "boxes") && (
                      <Check
                        label="Take more room when there is no second language"
                        value={!!layer.solo}
                        onChange={(on) => setLayer({ solo: on ? { x: layer.x, y: layer.y, w: layer.w, h: Math.min(100 - layer.y, layer.h + 25) } : null } as Partial<TextLayer>)}
                      />
                    )}
                    {layer.solo && !(layer.field === "lyrics" && twoLanguagesOf(theme) !== "boxes") && (
                      <div className="prop-row">
                        <Num label="Height then" value={layer.solo.h} min={1} max={300} suffix="%" onChange={(h) => setLayer({ solo: { ...layer.solo!, h } } as Partial<TextLayer>)} />
                        <Num label="Top then" value={layer.solo.y} min={-100} max={150} suffix="%" onChange={(y) => setLayer({ solo: { ...layer.solo!, y } } as Partial<TextLayer>)} />
                      </div>
                    )}
                  </Group>
                  <TextStyleProps s={layer.style} was={(layerWas as TextLayer | undefined)?.style} set={setStyle} />
                  {(layer.field === "lyrics" || layer.field === "second") && parts}
                </>
              )}

              {layer.kind === "shape" && (
                <Group title="Shape" back={backTo(layerWas as typeof layer | undefined, layer, ["shape", "fill", "gradient", "radius", "border"], (p) => setLayer(p as Partial<Layer>))}>
                  <Select label="Form" value={layer.shape} options={[{ value: "rect", label: "Box" }, { value: "oval", label: "Oval" }]} onChange={(shape) => setLayer({ shape } as Partial<Layer>)} />
                  <Select
                    label="Fill style"
                    value={layer.gradient ? "gradient" : "solid"}
                    options={[
                      { value: "solid", label: "One colour" },
                      { value: "gradient", label: "Gradient" },
                    ]}
                    onChange={(v) => setLayer({ gradient: v === "gradient" ? { from: layer.fill.slice(0, 7), to: "#00000000", angle: 90 } : null } as Partial<Layer>)}
                  />
                  {layer.gradient ? (
                    <GradientProps g={layer.gradient} onChange={(gradient) => setLayer({ gradient } as Partial<Layer>)} />
                  ) : (
                    <Color label="Fill" value={layer.fill} onChange={(fill) => setLayer({ fill } as Partial<Layer>)} />
                  )}
                  {layer.shape !== "oval" && <Num label="Rounded corners" value={layer.radius} step={0.25} min={0} max={50} slide={[0, 20]} onChange={(radius) => setLayer({ radius } as Partial<Layer>)} />}
                  <Color label="Border" value={layer.border.color} onChange={(color) => setLayer({ border: { ...layer.border, color } } as Partial<Layer>)} />
                  <Num label="Border width" value={layer.border.width} step={0.05} min={0} max={20} onChange={(width) => setLayer({ border: { ...layer.border, width } } as Partial<Layer>)} />
                </Group>
              )}

              {layer.kind === "image" && (
                <Group title="Image">
                  <div className="prop-buttons">
                    <LibraryPick label="From media library…" kind="image" onPick={(m) => setLayer({ src: libRef(m) } as Partial<Layer>)} />
                    <ImagePick label="From a file…" onPick={(src) => setLayer({ src } as Partial<Layer>)} />
                  </div>
                  <Select label="Fit" value={layer.fit} options={[{ value: "contain", label: "Show all of it" }, { value: "cover", label: "Fill the box" }]} onChange={(fit) => setLayer({ fit } as Partial<Layer>)} />
                </Group>
              )}

              {layer.kind === "ticker" && (
                <>
                  <Group title="Ticker">
                    <label className="prop prop--block">
                      <span>Text</span>
                      <textarea value={layer.text} rows={3} onChange={(e) => setLayer({ text: e.target.value } as Partial<Layer>)} />
                    </label>
                    <Num label="Speed" value={layer.speed} step={1} min={1} max={60} onChange={(speed) => setLayer({ speed } as Partial<Layer>)} />
                    <Color label="Band" value={layer.fill} onChange={(fill) => setLayer({ fill } as Partial<Layer>)} />
                  </Group>
                  <TextStyleProps s={layer.style} was={(layerWas as TextLayer | undefined)?.style} set={setStyle} />
                </>
              )}

              <AnimProps title="Coming on" value={layer.animIn} was={layerWas?.animIn} onChange={(animIn) => setLayer({ animIn })} />
              <AnimProps title="Going off" value={layer.animOut} was={layerWas?.animOut} onChange={(animOut) => setLayer({ animOut })} />
            </>
          )}
          </FindContext.Provider>
          {rulesOpen && <ThemeRules onClose={(ok) => (setRulesOpen(false), ok && setMessage({ text: "Theme rules saved." }))} />}
          <p className="te__none">No option here has those words. Choose another layer, or try a simpler word.</p>
        </aside>
      </div>
    </div>
  );
}
