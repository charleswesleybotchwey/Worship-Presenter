import { useEffect, useRef } from "react";
import type { LiveState, MediaItem } from "./api";
import { useMediaUrl } from "./theme/media";

// A picture or video shown full screen as a live item. The video follows the core's
// play/pause and restart state; only the main output plays sound.

/** The live video's clock from the core: where it is, the operator's jumps, sound and loop. */
export interface MediaClock {
  at: number;
  since: number;
  seek: number;
  volume: number;
  muted: boolean;
  loop: boolean | null;
}

export function MediaView({ item, playing = true, restart = 0, muted = true, still = false, clock }: { item: MediaItem; playing?: boolean; restart?: number; muted?: boolean; still?: boolean; clock?: MediaClock }) {
  const url = useMediaUrl();
  const v = useRef<HTMLVideoElement>(null);
  // where the core says the video is now
  const position = () => (clock ? (clock.at + (playing && clock.since > 0 ? Math.max(0, Date.now() - clock.since) : 0)) / 1000 : 0);
  const place = (el: HTMLVideoElement) => {
    let t = position();
    const d = el.duration;
    if (isFinite(d) && d > 0) t = (clock?.loop ?? item.repeat === "loop") ? t % d : Math.min(t, d);
    if (Math.abs(el.currentTime - t) > 0.4) el.currentTime = t;
  };
  // the operator moved the position (and a window opened mid-video joins in step)
  useEffect(() => {
    const el = v.current;
    if (!el || !clock) return;
    if (el.readyState >= 1) place(el);
    else el.addEventListener("loadedmetadata", () => place(el), { once: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clock?.seek, item.id]);
  useEffect(() => {
    const el = v.current;
    if (!el || !clock) return;
    el.volume = Math.min(1, Math.max(0, clock.volume));
  }, [clock?.volume]);

  useEffect(() => {
    const el = v.current;
    if (!el) return;
    if (playing) el.play().catch(() => {});
    else el.pause();
    if (clock && el.readyState >= 1) place(el);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing]);

  useEffect(() => {
    const el = v.current;
    if (!el) return;
    el.currentTime = 0;
    if (playing) el.play().catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restart]);

  const src = url(`media:${item.path}`);
  // EasyWorship's Aspect Ratio and Repeating, chosen per item from its right-click menu
  const fit = item.fit === "fill" ? "cover" : item.fit === "stretch" ? "fill" : "contain";
  const loop = clock?.loop ?? item.repeat === "loop";
  const silent = muted || !!clock?.muted;
  const thumb = item.thumb ? url(item.thumb.startsWith("data:") ? item.thumb : `media:${item.thumb}`) : undefined;
  return (
    <div className="tv tv--media">
      {item.kind === "image" && <img className="tv__bg" src={src} alt="" style={{ objectFit: fit }} />}
      {item.kind === "video" && (still ? thumb && <img className="tv__bg" src={thumb} alt="" style={{ objectFit: fit }} /> : <video ref={v} className="tv__bg" src={src} style={{ objectFit: fit }} autoPlay loop={loop} muted={silent} playsInline />)}
      {item.kind === "audio" && !still && <audio ref={v as unknown as React.RefObject<HTMLAudioElement>} src={src} autoPlay loop={loop} muted={silent} />}
      {item.kind === "audio" && <div className="media-audio">♪ {item.title}</div>}
    </div>
  );
}

/** The core's media clock for a window that shows the live item. */
export function mediaClock(st: LiveState | undefined): MediaClock | undefined {
  if (!st) return undefined;
  return { at: st.media_at_ms ?? 0, since: st.media_since_ms ?? 0, seek: st.media_seek ?? 0, volume: st.media_volume ?? 1, muted: !!st.media_muted, loop: st.media_loop ?? null };
}
