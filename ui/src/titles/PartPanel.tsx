import type { Title, TitleLayer, TitleTicking } from "../api";
import { Icon } from "../Icon";
import { FontPicker } from "../theme/FontPicker";
import { Check, Color, LibraryPick, Num, Select, libRef } from "../theme/ThemeEditor";
import { setGrowing, setPictured, setSays, saysOf, type Says } from "./edit";
import { lineUp, type Line } from "./look";
import { COMES, EASES, GOES, ROUNDS, STAGE, WORDY } from "./motion";
import { SHAPES, cutFor, hasCut } from "./shapes";

// Everything about one part of a title, in sections that fold away.

const clamp = (n: number, a: number, b: number) => Math.max(a, Math.min(b, n));
type Countdown = Extract<TitleTicking, { kind: "countdown" }>;

const folded = new Set<string>(JSON.parse(localStorage.getItem("wp-title-folded") || '["Shadow and outline","While it shows"]'));
export function Section({ name, children }: { name: string; children: React.ReactNode }) {
  return (
    <details
      className="tsec"
      open={!folded.has(name)}
      onToggle={(e) => {
        if ((e.currentTarget as HTMLDetailsElement).open) folded.delete(name);
        else folded.add(name);
        localStorage.setItem("wp-title-folded", JSON.stringify([...folded]));
      }}
    >
      <summary>
        {name}
        <Icon name="caret" />
      </summary>
      <div>{children}</div>
    </details>
  );
}

const LINES: [Line, string, string][] = [
  ["left", "alignleft", "Left edges"],
  ["center", "aligncenter", "Middle, across"],
  ["right", "alignright", "Right edges"],
  ["top", "aligntop", "Tops"],
  ["middle", "alignmiddle", "Middle, down"],
  ["bottom", "alignbottom", "Feet"],
];
/** Lines parts up with each other, or one with the picture. */
export function LineUp({ t, ids, row, change }: { t: Title; ids: string[]; row: string[]; change: (t: Title) => void }) {
  const one = ids.length < 2;
  return (
    <div className="prop">
      <span>{one ? "On the picture" : "Line up"}</span>
      <span className="tline">
        {LINES.map(([k, icon, name]) => (
          <button key={k} className="wp-icon-btn" title={one ? name.replace("edges", "edge").replace("Tops", "Top").replace("Feet", "Foot") : name} aria-label={name} onClick={() => change(lineUp(t, ids, k, row))}>
            <Icon name={icon} />
          </button>
        ))}
      </span>
    </div>
  );
}

export function PartPanel({ t, l, row, change, setL, setNow, play }: {
  t: Title;
  l: TitleLayer;
  row: string[];
  change: (t: Title) => void;
  setL: (p: Partial<TitleLayer>) => void;
  /** the words of the name on the picture */
  setNow: (field: number, v: string) => void;
  play: (dir: "in" | "out") => void;
}) {
  const word = l.kind === "text";
  const says = word ? saysOf(t, l) : null;
  const scrolls = l.round_way?.how === "scroll";
  const moves = (all: [string, string][]) => all.filter(([k]) => word || !WORDY.includes(k)).map(([value, label]) => ({ value, label }));
  const shade = l.shade ?? (l.shadow ? { x: 0, y: 3, blur: 14, color: "#000000bf" } : null);
  const glow = !!shade && !shade.x && !shade.y;
  return (
    <>
      {word && (
        <div className="tte__field">
          <Select
            label="Says"
            value={says!}
            options={(
              [
                ["changes", "Words that change with every name"],
                ["fixed", "Always the same words"],
                ["score", "A score"],
                ["countdown", "A countdown"],
                ["clock", "The time now"],
              ] as [Says, string][]
            ).map(([value, label]) => ({ value, label }))}
            onChange={(s) => change(setSays(t, l.id, s, row))}
          />
          {l.live?.kind === "clock" ? (
            <Check label="With seconds" value={l.live.seconds} onChange={(seconds) => setL({ live: { kind: "clock", seconds } })} />
          ) : l.live ? (
            <>
              <Select
                label="Counts down"
                value={l.live.to}
                options={[
                  { value: "minutes", label: "From when it comes on" },
                  { value: "time", label: "To a time of day" },
                  { value: "timer", label: "With the timer in Live" },
                ]}
                onChange={(to) => setL({ live: { ...(l.live as Countdown), to } })}
              />
              {l.live.to === "minutes" && <Num label="Minutes" value={l.live.minutes} step={1} min={0.5} max={1440} onChange={(minutes) => setL({ live: { ...(l.live as Countdown), minutes: clamp(minutes, 0.1, 1440) } })} />}
              {l.live.to === "time" && (
                <label className="prop">
                  <span>Time</span>
                  <input type="time" value={l.live.at} onChange={(e) => e.target.value && setL({ live: { ...(l.live as Countdown), at: e.target.value } })} />
                </label>
              )}
              {l.live.to === "timer" && <p className="wp-note">Start it with Timer at the top. With no timer running, this part is empty.</p>}
            </>
          ) : l.field != null ? (
            <>
              <label className="prop">
                <span>Called</span>
                <input value={t.fields[l.field]} onChange={(e) => change({ ...t, fields: t.fields.map((f, i) => (i === l.field ? e.target.value : f)) })} />
              </label>
              <label className="prop">
                <span>Now</span>
                <input value={row[l.field] ?? ""} onChange={(e) => setNow(l.field!, says === "score" ? e.target.value.replace(/\D/g, "").slice(0, 4) : e.target.value)} />
              </label>
            </>
          ) : (
            <label className="prop">
              <span>Always says</span>
              {l.lines ? <textarea rows={3} value={l.text ?? ""} onChange={(e) => setL({ text: e.target.value })} /> : <input value={l.text ?? ""} onChange={(e) => setL({ text: e.target.value })} />}
            </label>
          )}
        </div>
      )}

      {l.kind === "image" && (
        <div className="tte__field">
          <Select label="Picture" value={l.field != null ? "own" : "same"} options={[{ value: "same", label: "Always the same" }, { value: "own", label: "Another for every name" }]} onChange={(v) => change(setPictured(t, l.id, v === "own"))} />
          {l.field != null && <p className="wp-note">Choose each person's photo in Names. Someone without one shows {l.src ? "the picture below" : "their initials"}.</p>}
          <div className="prop-buttons">
            <LibraryPick label={l.src ? "Change picture" : "Choose a picture"} kind="image" onPick={(m) => setL({ src: libRef(m) })} />
            {l.src && l.field != null && (
              <button className="btn" onClick={() => setL({ src: "" })}>
                Take out
              </button>
            )}
          </div>
        </div>
      )}

      {word && (
        <Section name="Words">
          <FontPicker value={l.font || "Noto Sans"} onChange={(font) => setL({ font })} />
          <Num label="Size" value={l.size ?? 40} step={1} min={8} max={500} slide={[16, 200]} onChange={(size) => setL({ size: clamp(size, 8, 500) })} />
          <Select label="Weight" value={l.weight ?? 400} options={[300, 400, 500, 600, 700, 800, 900].map((w) => ({ value: w, label: { 300: "Light", 400: "Regular", 500: "Medium", 600: "Semibold", 700: "Bold", 800: "Heavy", 900: "Heaviest" }[w]! }))} onChange={(weight) => setL({ weight })} />
          <Color label="Colour" value={l.color ?? "#ffffff"} onChange={(color) => setL({ color })} />
          <Check label="Blended with a second colour" value={!!l.color2} onChange={(on) => setL({ color2: on ? "#f2b705" : undefined, angle: on ? 180 : l.angle })} />
          {l.color2 && (
            <>
              <Color label="Second colour" value={l.color2} onChange={(color2) => setL({ color2 })} />
              <Num label="Direction" value={l.angle ?? 180} step={15} min={0} max={360} suffix="°" onChange={(angle) => setL({ angle: clamp(angle, 0, 360) })} />
            </>
          )}
          <Select label="Across" value={l.align || "left"} options={[{ value: "left", label: "Left" }, { value: "center", label: "Centre" }, { value: "right", label: "Right" }]} onChange={(align) => setL({ align })} />
          <Select label="Up and down" value={l.valign ?? "middle"} options={[{ value: "top", label: "Top" }, { value: "middle", label: "Middle" }, { value: "bottom", label: "Foot" }]} onChange={(v) => setL({ valign: v === "middle" ? undefined : v })} />
          <Num label="Room between letters" value={l.spacing ?? 0} step={0.5} min={-20} max={200} slide={[-4, 30]} onChange={(v) => setL({ spacing: v ? clamp(v, -20, 200) : undefined })} />
          <div className="prop-row">
            <Check label="Italic" value={!!l.italic} onChange={(italic) => setL({ italic })} />
            <Check label="Capitals" value={!!l.capitals} onChange={(capitals) => setL({ capitals })} />
          </div>
          <div className="prop-row">
            <Check label="Underlined" value={!!l.underline} onChange={(on) => setL({ underline: on || undefined })} />
            <Check label="Several lines" value={!!l.lines} onChange={(on) => setL(on ? { lines: true, h: Math.max(l.h, Math.round((l.size ?? 40) * 2.6)) } : { lines: undefined, line_height: undefined })} />
          </div>
          {l.lines && <Num label="Room between lines" value={l.line_height ?? 1.2} step={0.05} min={0.6} max={3} slide={[0.8, 2]} onChange={(v) => setL({ line_height: clamp(v, 0.6, 3) })} />}
        </Section>
      )}

      {l.kind === "box" && (
        <Section name="Shape and colour">
          <Shapes l={l} setL={setL} />
          <Select
            label="Filled with"
            value={l.strips?.length ? (l.strip_way === "weave" ? "weave" : "strips") : l.fill2 ? "two" : "one"}
            options={[
              { value: "one", label: "One colour" },
              { value: "two", label: "Two colours, blended" },
              { value: "strips", label: "Strips of colour" },
              { value: "weave", label: "Woven cloth" },
            ]}
            onChange={(v) => setL({ strips: v === "strips" || v === "weave" ? (l.strips?.length ? l.strips : ["#d9992b", "#1c6b78", "#b3342b", "#17130f"]) : [], strip_way: v === "weave" ? "weave" : undefined, fill2: v === "two" ? l.fill2 ?? "#0d1424" : null, angle: v === "two" ? 90 : l.angle })}
          />
          {!l.strips?.length && <Color label="Colour" value={l.fill ?? "#000000"} onChange={(fill) => setL({ fill })} />}
          {l.fill2 && !l.strips?.length && (
            <>
              <Color label="Second colour" value={l.fill2} onChange={(fill2) => setL({ fill2 })} />
              <Num label="Direction" value={l.angle ?? 90} step={15} min={0} max={360} suffix="°" onChange={(angle) => setL({ angle: clamp(angle, 0, 360) })} />
            </>
          )}
          {!!l.strips?.length && (
            <>
              <div className="prop">
                <span>Colours</span>
                <span className="tte__strips">
                  {l.strips.map((c, i) => (
                    <input key={i} type="color" value={c.slice(0, 7)} aria-label={`Strip ${i + 1}`} onChange={(e) => setL({ strips: l.strips!.map((x, j) => (j === i ? e.target.value : x)) })} />
                  ))}
                  {l.strips.length < 8 && (
                    <button className="wp-icon-btn" aria-label="Add a colour" title="Add a colour" onClick={() => setL({ strips: [...l.strips!, "#f6d27a"] })}>
                      <Icon name="plus" />
                    </button>
                  )}
                  {l.strips.length > 2 && (
                    <button className="wp-icon-btn" aria-label="Remove the last colour" title="Remove the last colour" onClick={() => setL({ strips: l.strips!.slice(0, -1) })}>
                      <Icon name="minus" />
                    </button>
                  )}
                </span>
              </div>
              {l.strip_way !== "weave" && <Select label="Strips lie" value={l.strip_way ?? "across"} options={[{ value: "across", label: "Side by side" }, { value: "down", label: "One under another" }, { value: "slant", label: "On a slant" }]} onChange={(v) => setL({ strip_way: v === "across" ? undefined : v })} />}
              <Num label={l.strip_way === "weave" ? "Size of the weave" : "Width of a strip"} value={l.strip ?? 44} step={1} min={4} max={600} slide={[8, 160]} onChange={(strip) => setL({ strip: clamp(strip, 4, 600) })} />
            </>
          )}
          <Check label="Grows with the words on it" value={!!l.grow} onChange={(on) => change(setGrowing(t, l.id, on, row))} />
        </Section>
      )}

      {l.kind === "image" && (
        <Section name="Shape and fit">
          <Shapes l={l} setL={setL} />
          <Select label="Fit" value={l.fit ?? "contain"} options={[{ value: "contain", label: "All of it shows" }, { value: "cover", label: "Fills its space" }]} onChange={(v) => setL({ fit: v })} />
        </Section>
      )}

      <Section name="Shadow and outline">
        <Select
          label="Shadow"
          value={!shade ? "none" : glow ? "glow" : "shadow"}
          options={[
            { value: "none", label: "None" },
            { value: "shadow", label: "A shadow" },
            { value: "glow", label: "A glow" },
          ]}
          onChange={(v) => setL({ shadow: false, shade: v === "none" ? undefined : v === "glow" ? { x: 0, y: 0, blur: 30, color: "#57b8ffcc" } : { x: 0, y: word ? 3 : 8, blur: word ? 14 : 28, color: word ? "#000000bf" : "#00000073" } })}
        />
        {shade && (
          <>
            <Color label="Its colour" value={shade.color} onChange={(color) => setL({ shadow: false, shade: { ...shade, color } })} />
            <Num label="Softness" value={shade.blur} step={1} min={0} max={400} slide={[0, 80]} onChange={(blur) => setL({ shadow: false, shade: { ...shade, blur: clamp(blur, 0, 400) } })} />
            {!glow && (
              <div className="prop-row">
                <Num label="Right" value={shade.x} step={1} onChange={(x) => setL({ shadow: false, shade: { ...shade, x: clamp(x, -400, 400) } })} />
                <Num label="Down" value={shade.y} step={1} onChange={(y) => setL({ shadow: false, shade: { ...shade, y: clamp(y, -400, 400) } })} />
              </div>
            )}
          </>
        )}
        <Num label="Outline" value={l.edge?.width ?? 0} step={1} min={0} max={200} slide={[0, 24]} onChange={(w) => setL({ edge: w > 0 ? { width: clamp(w, 0, 200), color: l.edge?.color ?? (word ? "#000000" : "#ffffff") } : undefined })} />
        {l.edge && <Color label="Its colour" value={l.edge.color} onChange={(color) => setL({ edge: { ...l.edge!, color } })} />}
        <label className="prop">
          <span>Opacity</span>
          <input type="range" min={0} max={100} value={Math.round((l.opacity ?? 1) * 100)} onChange={(e) => setL({ opacity: Number(e.target.value) / 100 })} />
        </label>
      </Section>

      <Section name="Movement">
        {(
          [
            ["in", "Comes in", COMES],
            ["out", "Goes out", GOES],
          ] as const
        ).map(([d, label, all]) => {
          const m = l[d];
          const set = (p: Partial<typeof m>) => (setL({ [d]: { ...m, ...p } }), play(d));
          return (
            <div key={d} className="tmove">
              <Select label={label} value={m.how} options={moves(all)} onChange={(how) => set({ how })} />
              <div className="prop-row">
                <Num label="Starts" suffix="s" value={m.start / 1000} step={0.05} min={0} max={5} onChange={(v) => setL({ [d]: { ...m, start: clamp(Math.round(v * 1000), 0, 5000 - m.len) } })} />
                <Num label="Takes" suffix="s" value={m.len / 1000} step={0.05} min={0.05} max={5} onChange={(v) => setL({ [d]: { ...m, len: clamp(Math.round(v * 1000), 50, 5000 - m.start) } })} />
              </div>
              <Select label="Speed" value={m.ease ?? "usual"} options={[{ value: "usual", label: "As usual" }, ...EASES.map(([value, name]) => ({ value, label: name }))]} onChange={(v) => set({ ease: v === "usual" ? undefined : v })} />
              {m.how.startsWith("slide") && <Num label="How far" value={m.by ?? (word ? (/(up|down)$/.test(m.how) ? 70 : 90) : /(up|down)$/.test(m.how) ? 300 : 560)} step={10} min={0} max={2400} slide={[0, 1200]} onChange={(by) => setL({ [d]: { ...m, by: clamp(by, 0, 4000) } })} />}
            </div>
          );
        })}
      </Section>

      <Section name="While it shows">
        <Select
          label="It goes on to"
          value={l.round_way?.how ?? "none"}
          options={[{ value: "none", label: "Stay still" }, ...ROUNDS.filter(([k]) => (k === "scroll" ? word && !l.live : k === "shine" ? !word : true)).map(([value, label]) => ({ value, label }))]}
          onChange={(how) => setL({ round_way: how === "none" ? undefined : { how, every: ROUNDS.find(([k]) => k === how)![2] }, ...(how === "scroll" ? { in: { ...l.in, how: "none" }, lines: undefined } : {}) })}
        />
        {l.round_way && <Num label={scrolls ? "Crosses in" : "Once in"} suffix="s" value={l.round_way.every / 1000} step={0.5} min={0.2} max={120} slide={scrolls ? [5, 60] : [0.5, 15]} onChange={(v) => setL({ round_way: { ...l.round_way!, every: clamp(Math.round(v * 1000), 200, 120_000) } })} />}
        {scrolls && <p className="wp-note">The words run from right to left across this part's own space, again and again.</p>}
      </Section>

      <Section name="Place and size">
        <LineUp t={t} ids={[l.id]} row={row} change={change} />
        <div className="prop-row">
          <Num label="Left" value={l.x} step={1} onChange={(x) => setL({ x: clamp(x, -3000, 3000) })} />
          <Num label="Top" value={l.y} step={1} onChange={(y) => setL({ y: clamp(y, -2000, 2000) })} />
        </div>
        <div className="prop-row">
          {l.grow ? <Num label="Room around the words" value={l.grow.pad} step={2} min={0} onChange={(pad) => setL({ grow: { ...l.grow!, pad: clamp(pad, 0, 1500) } })} /> : <Num label={word && !l.lines && !scrolls ? "Most width" : "Width"} value={l.w} step={1} min={1} onChange={(w) => setL({ w: clamp(w, 1, 4000) })} />}
          <Num label="Height" value={l.h} step={1} min={1} onChange={(h) => setL({ h: clamp(h, 1, 2000) })} />
        </div>
        <Num label="Turned" value={l.turn ?? 0} step={1} min={-180} max={180} suffix="°" slide={[-180, 180]} onChange={(v) => setL({ turn: v ? clamp(v, -360, 360) : undefined })} />
        <div className="prop-buttons">
          <button className="btn" onClick={() => setL({ x: 0, y: 0, w: STAGE.w, h: STAGE.h, grow: null, turn: undefined })}>
            Fill the screen
          </button>
        </div>
      </Section>
    </>
  );
}

function Shapes({ l, setL }: { l: TitleLayer; setL: (p: Partial<TitleLayer>) => void }) {
  const shape = l.shape ?? "rect";
  const own = !!l.corners;
  const four = l.corners ?? Array(4).fill(l.round ?? 0);
  return (
    <>
      <Select label="Shape" value={shape} options={SHAPES.map(([value, label]) => ({ value, label }))} onChange={(v) => setL({ shape: v === "rect" ? undefined : v, cut: undefined })} />
      {hasCut(shape) && <Num label={shape === "cross" ? "Thickness" : shape === "wave" ? "Height of the wave" : "Depth"} value={l.cut ?? cutFor(l)} step={2} min={0} max={2000} slide={[0, Math.max(60, Math.round(Math.min(l.w, l.h) / (shape === "cross" ? 1 : 0.9)))]} onChange={(cut) => setL({ cut: clamp(cut, 0, 2000) })} />}
      {shape === "rect" && (
        <>
          {!own && <Num label="Round corners" value={l.round ?? 0} step={1} min={0} max={1200} slide={[0, 120]} onChange={(round) => setL({ round: clamp(round, 0, 1200) })} />}
          <Check label="Each corner of its own" value={own} onChange={(on) => setL({ corners: on ? four.map(Number) : undefined })} />
          {own && (
            <div className="tcorners">
              {["Top left", "Top right", "Foot left", "Foot right"].map((name, k) => {
                const i = [0, 1, 3, 2][k];
                return <Num key={name} label={name} value={four[i]} step={1} min={0} max={1200} onChange={(v) => setL({ corners: four.map((x, j) => (j === i ? clamp(v, 0, 1200) : x)) })} />;
              })}
            </div>
          )}
        </>
      )}
    </>
  );
}
