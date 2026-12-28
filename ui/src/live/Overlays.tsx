import { useEffect, useState } from "react";
import { api, onCaption, type CameraLive, type LiveState, type MediaItem, type OutputConfig } from "../api";
import { AlertOverlay, TimerOverlay } from "../Cues";
import { MediaView } from "../MediaView";
import { LiveTitle } from "../titles/TitleView";
import { CameraStage } from "../cameras/CameraStage";
import { LiveSweep } from "../cameras/Sweep";
import { lookLayers, type Layers } from "./outputs";

// What lies over the slides: the timer, a camera in the corner, subtitles, alerts and the
// logo. The screens and the operator's monitors draw it with the same code, so a monitor
// never shows less than its screen.

/** How a look draws the slides: words only, as a lower third, with or without pictures. */
export function slideLook(look: string, cfg: Partial<OutputConfig> | null | undefined, state: LiveState | null | undefined) {
  const lowerThird = look === "lower";
  const layers = cfg?.layers ?? lookLayers(look);
  return { lowerThird, wordsOnly: (look === "words" && !cfg?.layers) || !!state?.media_off || !!cfg?.large_print || (!lowerThird && !layers.media), mediaOnLower: lowerThird && layers.media };
}

/** Whether a screen, or a view of one, with this look shows a web page (it is media). */
export const takesPage = (l: { lowerThird?: boolean; wordsOnly?: boolean; mediaOnLower?: boolean }) => !l.wordsOnly && (!l.lowerThird || !!l.mediaOnLower);

export function LogoLayer({ logo, still }: { logo: MediaItem | null; still?: boolean }) {
  return (
    <div className="output__logo" aria-label="Logo">
      {logo && <MediaView item={{ ...logo, repeat: "loop", fit: logo.fit ?? "fill" }} muted still={still} />}
    </div>
  );
}

export function Overlays({ role, look, layers, state: s, cam, nameCamera, lowSpec }: { lowSpec?: boolean; role: string; look: string; layers: Layers; state: LiveState | null | undefined; cam: CameraLive | null; nameCamera?: boolean }) {
  if (!s) return null;
  const lower = look === "lower";
  const alert = layers.messages && s.alert && (lower ? s.alert.on_stream : s.alert.on_screens) ? s.alert : null;
  return (
    <>
    <LiveTitle role={role} state={s} still={lowSpec} />
    <div className={`cue-layer ${alert?.position === "bottom" ? "has-bottom-alert" : ""}`}>
      {role === "main" && s.timer && s.timer.on_screens !== "off" && <TimerOverlay t={s.timer} full={s.timer.on_screens === "full"} />}
      <CameraStage corner cam={cam?.mode === "corner" ? cam : null} ms={lowSpec ? 0 : cam?.ms ?? 0} offMs={0} name={nameCamera} logo={null} words={() => null} />
      {layers.messages && s.subtitles && s.subtitles !== (lower ? "screens" : "stream") && <Subtitles />}
      {alert && <AlertOverlay a={alert} />}
    </div>
    {!lowSpec && <LiveSweep state={s} role={role} look={look} />}
    </>
  );
}

/** Live sermon subtitles: the last finished sentence and what is being said now, two
 *  lines at most; they fade when the preacher pauses. */
function Subtitles() {
  const [done, setDone] = useState("");
  const [now, setNow] = useState("");
  const [at, setAt] = useState(0);
  const [, tick] = useState(0);
  useEffect(() => {
    let stop = () => {};
    let stopGone = false;
    onCaption((c) => {
      setAt(Date.now());
      if (c.final) (setDone(c.text), setNow(""));
      else setNow(c.text);
    }).then((u) => (stopGone ? u() : (stop = u)));
    const t = setInterval(() => tick((x) => x + 1), 1000);
    return () => ((stopGone = true), stop(), clearInterval(t));
  }, []);
  const quiet = Date.now() - at > 6000;
  const text = (now || done).split(" ").slice(-22).join(" ");
  if (!text) return null;
  return (
    <div className={`subtitles ${quiet ? "subtitles--quiet" : ""}`} aria-live="off">
      <span>{text}</span>
    </div>
  );
}

/** The hymn board (like the boards on church walls): the day's hymn numbers, the one being
 *  sung lit. Asks again when the live item changes, and every few seconds for edits. */
export function HymnBoard({ revision, itemKey }: { revision: number; itemKey: string }) {
  const [rows, setRows] = useState<{ number: string; title: string; live: boolean }[]>([]);
  useEffect(() => {
    const load = () => api.hymnBoard().then(setRows).catch(() => {});
    load();
    const t = setInterval(load, 4000);
    return () => clearInterval(t);
  }, [revision, itemKey]);
  return (
    <div className="hymn-board">
      <div className="hymn-board__head">Hymns</div>
      {rows.length === 0 && <div className="hymn-board__empty">No hymns in this service yet</div>}
      <ol className="hymn-board__list">
        {rows.map((r, i) => (
          <li key={i} className={r.live ? "is-live" : ""}>
            <span className="hymn-board__num">{r.number || r.title}</span>
            {r.number && <span className="hymn-board__title">{titleAfter(r.title, r.number)}</span>}
          </li>
        ))}
      </ol>
    </div>
  );
}

/** "MHB 1, ENG&FANTE" after its number "MHB 1" → "ENG&FANTE" (the number is shown large). */
function titleAfter(title: string, number: string): string {
  return title.toLowerCase().startsWith(number.toLowerCase()) ? title.slice(number.length).replace(/^[\s,:.-]+/, "") : title;
}
