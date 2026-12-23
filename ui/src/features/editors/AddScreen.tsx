import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { api, type Display, type OutputConfig } from "../../api";
import { Icon } from "../../Icon";

export const LOOK_NAMES: Record<string, string> = { full: "Full slides", lower: "Lower third", stage: "Stage display", words: "Words only", media: "Media only", board: "Hymn board", canvas: "Canvas: several views" };
export const LOOK_NOTES: Record<string, string> = {
  full: "Everything: backgrounds, videos, words and the logo (the congregation's screens).",
  lower: "The words in a lower-third band, see-through elsewhere: for the livestream and keying.",
  stage: "The stage display for the pulpit and the band (Settings → Stage display).",
  words: "The words on black: no backgrounds, pictures or video (overflow rooms, confidence monitors).",
  media: "Backgrounds and videos without the words (side screens, walls).",
  board: "The day's hymn numbers in large type, the one being sung lit, like the boards on church walls.",
  canvas: "The screen split into views: the words, pictures, videos, cameras, text and a clock side by side (an LED wall, picture-in-picture, a composed stream).",
};
export const NDI_START = { width: 1920, height: 1080, fps: 30 };

/** A small drawing of what a look puts on the screen. */
function LookPic({ look }: { look: string }) {
  const line = (x: number, y: number, w: number, o = 1) => <rect key={`${x}-${y}`} x={x} y={y} width={w} height={5} rx={2.5} fill="#fff" opacity={o} />;
  const hills = (
    <>
      <rect width={160} height={90} fill="#24508f" />
      <circle cx={122} cy={24} r={9} fill="#f4d58a" />
      <path d="M0 90V66l34-22 30 20 34-30 62 40v16z" fill="#173762" />
    </>
  );
  return (
    <svg className="addscr__pic" viewBox="0 0 160 90" aria-hidden="true">
      <rect width={160} height={90} fill="#000" />
      {look === "full" && <>{hills}{line(38, 34, 84)}{line(48, 46, 64)}</>}
      {look === "media" && hills}
      {look === "words" && <>{line(38, 34, 84)}{line(48, 46, 64)}</>}
      {look === "lower" && (
        <>
          {Array.from({ length: 160 }, (_, i) => ((i % 16) + Math.floor(i / 16)) % 2 === 0 && <rect key={i} x={(i % 16) * 10} y={Math.floor(i / 16) * 10} width={10} height={10} fill="#3d4553" />)}
          <rect x={10} y={62} width={140} height={20} rx={3} fill="#0d1524" />
          {line(20, 66, 90)}
          {line(20, 74, 60, 0.7)}
        </>
      )}
      {look === "stage" && <>{line(12, 14, 104)}{line(12, 25, 84)}{line(12, 52, 80, 0.45)}{line(12, 62, 60, 0.45)}<text x={148} y={82} textAnchor="end" fontSize={15} fontWeight={700} fill="#f0c07a">10:42</text></>}
      {look === "board" && ["121", "37", "408"].map((n, i) => <text key={n} x={80} y={28 + i * 24} textAnchor="middle" fontSize={22} fontWeight={700} fill="#fff" opacity={i === 1 ? 1 : 0.4}>{n}</text>)}
      {look === "canvas" && (
        <>
          <svg x={6} y={6} width={96} height={54} viewBox="0 0 160 90">{hills}</svg>
          <rect x={108} y={6} width={46} height={54} rx={2} fill="#3d4553" />
          <rect x={6} y={66} width={148} height={18} rx={2} fill="#0d1524" stroke="#3d4553" />
          {line(16, 72, 90)}
        </>
      )}
    </svg>
  );
}

/** One window for a new screen: its name, what it shows, and where it goes. */
export function AddScreen({ screens, onClose, onAdded }: { screens: OutputConfig[]; onClose: () => void; onAdded: (role: string, text: string, bad: boolean) => void }) {
  const [name, setName] = useState("");
  const [look, setLook] = useState("full");
  // "": later, "ndi", or a monitor's number
  const [to, setTo] = useState("");
  const [picked, setPicked] = useState(false);
  const [displays, setDisplays] = useState<Display[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    input.current?.focus();
    api.displays().then(setDisplays).catch(() => {});
  }, []);
  const choose = (l: string) => {
    setLook(l);
    // a lower third is nearly always for the stream; his own choice stays
    if (!picked) setTo(l === "lower" ? "ndi" : "");
  };
  const same = screens.find((s) => s.name.trim().toLowerCase() === name.trim().toLowerCase());
  const usedBy = (d: Display) => screens.find((s) => !s.ndi && s.display_index === d.index)?.name;
  const add = async () => {
    if (!name.trim()) return void (setProblem("Give the screen a name."), input.current?.focus());
    if (same) return void (setProblem(`There is already a screen called “${same.name}”. Choose another name.`), input.current?.focus());
    setBusy(true);
    let role: string;
    try {
      role = await api.outputAdd(name.trim(), look);
    } catch (e) {
      setBusy(false);
      return setProblem(String(e instanceof Error ? e.message : e));
    }
    // the screen exists from here on: a problem now is told beside it, not in this window
    try {
      if (!to) return onAdded(role, "Added. Choose its Output monitor when you are ready.", false);
      const c = await api.outputConfig(role);
      const d = displays.find((x) => String(x.index) === to);
      const remark = await api.saveOutputConfig(to === "ndi" ? { ...c, ndi: NDI_START } : { ...c, display_index: d?.index ?? null, display_name: d?.name ?? null });
      if (remark) onAdded(role, `Added. ${remark}`, true);
      else onAdded(role, to === "ndi" ? `Added. Sending over NDI as “${name.trim()}”.` : `Added. Press Open to show it on ${d?.name ?? "its monitor"}.`, false);
    } catch (e) {
      onAdded(role, `Added, but where it goes was not saved: ${e instanceof Error ? e.message : e}`, true);
    }
  };
  return createPortal(
    <div
      className="wp-scrim addscr-scrim"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
      onKeyDown={(e) => {
        if (e.key === "Escape") (e.preventDefault(), onClose());
        if (e.key === "Enter" && e.target === input.current) (e.preventDefault(), void add());
        e.stopPropagation(); // no key typed here drives the screens
      }}
    >
      <div className="wp-dialog addscr" role="dialog" aria-modal="true" aria-label="Add a screen">
        <header className="wp-dialog__head">
          <h2>Add a screen</h2>
          <button className="wp-icon-btn" aria-label="Close" onClick={onClose}>
            <Icon name="close" />
          </button>
        </header>
        <div className="addscr__body">
          <label className="addscr__field">
            <span>Name</span>
            <input ref={input} className="wp-input" value={name} onChange={(e) => (setName(e.target.value), setProblem(null))} placeholder="Overflow room, Livestream, Side screens" aria-label="Name of the new screen" />
          </label>
          <div className="addscr__field">
            <span id="addscr-look">What it shows</span>
            <div className="addscr__looks" role="radiogroup" aria-labelledby="addscr-look">
              {Object.entries(LOOK_NAMES).map(([k, l]) => (
                <button key={k} type="button" role="radio" aria-checked={look === k} className={`addscr__look ${look === k ? "is-on" : ""}`} title={LOOK_NOTES[k]} onClick={() => choose(k)}>
                  <LookPic look={k} />
                  {l.replace(": several views", "")}
                </button>
              ))}
            </div>
            <p className="oo-note">{LOOK_NOTES[look]}</p>
          </div>
          <label className="addscr__field">
            <span>Where it goes</span>
            <select className="wp-input" value={to} onChange={(e) => (setTo(e.target.value), setPicked(true))} aria-label="Where the new screen goes">
              <option value="">Choose later</option>
              {displays.map((d) => (
                <option key={d.index} value={d.index}>
                  Monitor {d.index + 1}: {d.name}
                  {d.primary ? ", this screen" : usedBy(d) ? `, used by ${usedBy(d)}` : ""}
                </option>
              ))}
              <option value="ndi">NDI Stream, for OBS or vMix</option>
            </select>
          </label>
          {problem && <p className="wp-banner wp-banner--bad" role="alert">{problem}</p>}
        </div>
        <footer className="ask__foot">
          <button className="wp-btn" onClick={onClose}>
            Cancel
          </button>
          <button className="wp-btn wp-btn--primary" disabled={busy} onClick={() => void add()}>
            Add screen
          </button>
        </footer>
      </div>
    </div>,
    document.querySelector(".wp-control") ?? document.body,
  );
}
