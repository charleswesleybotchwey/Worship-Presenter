import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { api, type LiveState, type MediaItem, type SweepLook } from "../api";
import { MediaView } from "../MediaView";
import { useLogoMedia } from "../live/feeds";
import { brandColor, useBrand } from "../theme/brand";

// The logo sweep: bands of the church's two colours cross the screen with its logo. They
// cover it completely around the middle of the movement, when the picture behind changes.

/** Whether it crosses this screen. A lower third only when it is named (it has a camera). */
export function sweepPlays(s: LiveState["sweep"], role: string, look: string): boolean {
  if (!s || look === "stage" || look === "board") return false;
  return s.screens.length ? s.screens.includes(role) : look !== "lower";
}

export function LiveSweep({ state, role, look }: { state: LiveState | null | undefined; role: string; look: string }) {
  const s = state?.sweep;
  const [done, setDone] = useState(0);
  if (!s || s.at_ms === done || !sweepPlays(s, role, look) || Date.now() - s.at_ms > s.ms) return null;
  return <SweepView key={s.at_ms} look={s} atMs={s.at_ms} onDone={() => setDone(s.at_ms)} />;
}

// in % of the strip, which is 1.7 screens wide: in from the left, a slow drift while it
// covers the screen, out to the right
const PATH: Keyframe[] = [
  { transform: "translateX(-108%)", offset: 0, easing: "cubic-bezier(.3, 0, .25, 1)" },
  { transform: "translateX(-22.5%)", offset: 0.4, easing: "linear" },
  { transform: "translateX(-18.7%)", offset: 0.62, easing: "cubic-bezier(.75, 0, .7, 1)" },
  { transform: "translateX(67%)", offset: 1 },
];
const LOGO: Keyframe[] = [
  { opacity: 0, transform: "scale(.82)", offset: 0 },
  { opacity: 0, transform: "scale(.82)", offset: 0.26, easing: "cubic-bezier(.2, .8, .3, 1)" },
  { opacity: 1, transform: "scale(1)", offset: 0.42 },
  { opacity: 1, transform: "scale(1.02)", offset: 0.6, easing: "ease-in" },
  { opacity: 0, transform: "scale(1.07)", offset: 0.72 },
  { opacity: 0, transform: "scale(1.07)", offset: 1 },
];

export function SweepView({ look, atMs, onDone }: { look: SweepLook; atMs: number; onDone?: () => void }) {
  const brand = useBrand();
  const church = useLogoMedia();
  const [own, setOwn] = useState<MediaItem | null>(null);
  const strip = useRef<HTMLDivElement>(null);
  const logo = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!look.media_id) return setOwn(null);
    api.listMedia(null, "").then((all) => setOwn(all.find((m) => m.id === look.media_id && !m.missing) ?? null)).catch(() => {});
  }, [look.media_id]);
  const done = useRef(onDone);
  done.current = onDone;
  useLayoutEffect(() => {
    // from the same moment on every screen
    const late = Math.max(0, Date.now() - atMs);
    const play = [strip.current?.animate(PATH, { duration: look.ms, fill: "both" }), logo.current?.animate(LOGO, { duration: look.ms, fill: "both" })];
    play.forEach((a) => a && (a.currentTime = late));
    const t = window.setTimeout(() => done.current?.(), Math.max(0, look.ms - late) + 40);
    return () => (window.clearTimeout(t), play.forEach((a) => a?.cancel()));
  }, [atMs, look.ms]);
  const [a, b] = [brandColor(look.color1, brand), brandColor(look.color2, brand)];
  const pic = look.logo ? (look.media_id ? own : church) : null;
  return (
    <div className="sweep" aria-hidden="true">
      <div ref={strip} className="sweep__strip">
        <span style={{ left: 0, width: "2.4%", background: a }} />
        <span style={{ left: "4.4%", width: "6.4%", background: b }} />
        <span style={{ left: "10.6%", width: "78.8%", background: a }} />
        <span style={{ left: "89.2%", width: "6.4%", background: b }} />
        <span style={{ left: "97.6%", width: "2.4%", background: a }} />
      </div>
      <div ref={logo} className="sweep__logo">
        {pic && <MediaView item={{ ...pic, repeat: "loop", fit: "fit" }} muted still={pic.kind !== "video"} />}
      </div>
    </div>
  );
}
