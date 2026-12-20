import { Icon } from "../../Icon";
import { useRef, useState } from "react";
import { api, type MediaCue, type MediaItem } from "../../api";
import { useMediaUrl } from "../../theme/media";

// ProPresenter's media cue inspector: where a video starts and stops (trim), and its look
// (brightness, contrast, saturation, blur), seen as it will be on the screens.

const PLAIN: MediaCue = { start_ms: 0, end_ms: null, brightness: 100, contrast: 100, saturation: 100, blur: 0 };
const fmt = (ms: number) => {
  const s = ms / 1000;
  return `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, "0")}`;
};
/** "1:05.5", "65.5" or "65" into ms; null if not a time. */
export function parseTime(t: string): number | null {
  const m = t.trim().match(/^(?:(\d+):)?(\d+(?:\.\d+)?)$/);
  if (!m) return null;
  return Math.round(((m[1] ? Number(m[1]) * 60 : 0) + Number(m[2])) * 1000);
}

export function CueEditor({ item, onClose, onSaved }: { item: MediaItem; onClose: () => void; onSaved: () => void }) {
  const url = useMediaUrl();
  const v = useRef<HTMLVideoElement>(null);
  const [cue, setCue] = useState<MediaCue>(item.cue ?? PLAIN);
  const [startText, setStartText] = useState(fmt(cue.start_ms));
  const [endText, setEndText] = useState(cue.end_ms != null ? fmt(cue.end_ms) : "");
  const [problem, setProblem] = useState<string | null>(null);
  const [now, setNow] = useState(0);
  const [len, setLen] = useState(item.duration_ms ?? 0);
  const [playing, setPlaying] = useState(false);
  const filter = `brightness(${cue.brightness}%) contrast(${cue.contrast}%) saturate(${cue.saturation}%)${cue.blur ? ` blur(${cue.blur}px)` : ""}`;
  const video = item.kind === "video";
  const here = () => Math.round((v.current?.currentTime ?? 0) * 1000);
  const setStart = (ms: number) => (setCue((c) => ({ ...c, start_ms: ms })), setStartText(fmt(ms)));
  const setEnd = (ms: number | null) => (setCue((c) => ({ ...c, end_ms: ms })), setEndText(ms == null ? "" : fmt(ms)));
  const slider = (k: "brightness" | "contrast" | "saturation" | "blur", label: string, max: number, unit: string) => (
    <label className="cue-ed__row">
      <span>{label}</span>
      <input type="range" min={0} max={max} value={cue[k]} onChange={(e) => setCue({ ...cue, [k]: Number(e.target.value) })} aria-label={label} />
      <span className="wp-num cue-ed__val">
        {cue[k]}
        {unit}
      </span>
    </label>
  );
  const save = async () => {
    try {
      await api.setMediaCue(item.id, cue);
      onSaved();
      onClose();
    } catch (e) {
      setProblem(String(e instanceof Error ? e.message : e));
    }
  };
  return (
    <div className="wp-scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="wp-dialog wp-dialog--wide cue-ed" role="dialog" aria-modal="true" aria-label={`Cue: ${item.title}`}>
        <header className="wp-dialog__head">
          <h2>{item.title}</h2>
        </header>
        <div className="cue-ed__body">
          <div className="cue-ed__left">
          <div className="cue-ed__pic">
            {video ? <video ref={v} src={url(`media:${item.path}`)} muted style={{ filter }} onTimeUpdate={(e) => setNow(e.currentTarget.currentTime * 1000)} onLoadedMetadata={(e) => setLen(e.currentTarget.duration * 1000)} onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} /> : <img src={url(`media:${item.path}`)} alt="" style={{ filter }} />}
          </div>
          {video && (
            <div className="cue-ed__scrub">
              <button className="wp-btn" onClick={() => (v.current?.paused ? void v.current.play() : v.current?.pause())} aria-label={playing ? "Pause" : "Play"}>
                <Icon name={playing ? "pause" : "play"} />
              </button>
              <input type="range" min={0} max={len || 0} step={100} value={now} onChange={(e) => v.current && (v.current.currentTime = Number(e.target.value) / 1000)} aria-label="Position in the video" />
              <span className="wp-num">{fmt(now)}</span>
            </div>
          )}
          </div>
          <div className="cue-ed__side">
            {video && (
              <fieldset className="cue-ed__set">
                <legend>Trim</legend>
                <label className="cue-ed__row">
                  <span>Starts at</span>
                  <input className="wp-input wp-num" value={startText} onChange={(e) => setStartText(e.target.value)} onBlur={() => setStart(parseTime(startText) ?? 0)} aria-label="Starts at" />
                  <button className="wp-btn" onClick={() => setStart(here())} title="Where the video above is now">
                    Here
                  </button>
                </label>
                <label className="cue-ed__row">
                  <span>Stops at</span>
                  <input className="wp-input wp-num" value={endText} placeholder="the end" onChange={(e) => setEndText(e.target.value)} onBlur={() => setEnd(endText.trim() ? parseTime(endText) : null)} aria-label="Stops at" />
                  <button className="wp-btn" onClick={() => setEnd(here())} title="Where the video above is now">
                    Here
                  </button>
                </label>
                <p className="oo-note">
                  Plays {fmt(cue.start_ms)} to {cue.end_ms != null ? fmt(cue.end_ms) : "the end"}
                  {item.duration_ms ? ` of ${fmt(item.duration_ms)}` : ""}. Repeating loops this part.
                </p>
              </fieldset>
            )}
            <fieldset className="cue-ed__set">
              <legend>Look</legend>
              {slider("brightness", "Brightness", 200, "%")}
              {slider("contrast", "Contrast", 200, "%")}
              {slider("saturation", "Colour", 200, "%")}
              {slider("blur", "Blur", 30, " px")}
              <p className="oo-note">A darker, softer background makes the words easier to read.</p>
            </fieldset>
          </div>
        </div>
        {problem && <p className="form-error">{problem}</p>}
        <div className="oo-actions">
          <button className="btn-quiet" onClick={() => (setCue(PLAIN), setStartText(fmt(0)), setEndText(""))}>
            As filmed
          </button>
          <span className="wp-spacer" />
          <button className="wp-btn wp-btn--quiet" onClick={onClose}>
            Cancel
          </button>
          <button className="wp-btn wp-btn--primary" onClick={() => void save()}>
            Save
          </button>
        </div>
      </div>
    </div>
  );
}
