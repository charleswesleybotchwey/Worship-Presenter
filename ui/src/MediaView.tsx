import { Icon } from "./Icon";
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
  // the cue: where the video starts and stops in the file (ProPresenter's trim)
  const from = (item.cue?.start_ms ?? 0) / 1000;
  const to = () => {
    const e = item.cue?.end_ms;
    const d = v.current?.duration ?? NaN;
    return e != null ? (isFinite(d) ? Math.min(e / 1000, d) : e / 1000) : d;
  };
  const looping = clock?.loop ?? item.repeat === "loop";
  // where the core says the video is now (from the cue's start)
  const position = () => (clock ? (clock.at + (playing && clock.since > 0 ? Math.max(0, Date.now() - clock.since) : 0)) / 1000 : 0);
  const place = (el: HTMLVideoElement) => {
    let t = position();
    const d = to() - from;
    if (isFinite(d) && d > 0) t = looping ? t % d : Math.min(t, d);
    if (Math.abs(el.currentTime - (from + t)) > 0.4) el.currentTime = from + t;
  };
  // a trimmed video: begin at the start, and at the end loop back or stop
  useEffect(() => {
    const el = v.current;
    if (!el || !item.cue) return;
    const begin = () => !clock && el.currentTime < from && (el.currentTime = from);
    const tick = () => {
      const end = to();
      if (isFinite(end) && el.currentTime >= end - 0.05) {
        if (looping) el.currentTime = from;
        else el.pause();
      }
    };
    el.addEventListener("loadedmetadata", begin);
    el.addEventListener("timeupdate", tick);
    if (el.readyState >= 1) begin();
    return () => (el.removeEventListener("loadedmetadata", begin), el.removeEventListener("timeupdate", tick));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item.id, item.cue?.start_ms, item.cue?.end_ms, looping]);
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
    el.currentTime = from;
    if (playing) el.play().catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restart]);

  const src = url(`media:${item.path}`);
  // EasyWorship's Aspect Ratio and Repeating, chosen per item from its right-click menu
  const fit = item.fit === "fill" ? "cover" : item.fit === "stretch" ? "fill" : "contain";
  // a trimmed video loops by hand (the browser's loop would play the whole file)
  const loop = looping && !item.cue;
  const c = item.cue;
  const filter = c && (c.brightness !== 100 || c.contrast !== 100 || c.saturation !== 100 || c.blur) ? `brightness(${c.brightness}%) contrast(${c.contrast}%) saturate(${c.saturation}%)${c.blur ? ` blur(${c.blur}px)` : ""}` : undefined;
  const silent = muted || !!clock?.muted;
  const thumb = item.thumb ? url(item.thumb.startsWith("data:") ? item.thumb : `media:${item.thumb}`) : undefined;
  return (
    <div className="tv tv--media">
      {item.kind === "image" && <img className="tv__bg" src={src} alt="" style={{ objectFit: fit, filter }} />}
      {item.kind === "video" && (still ? thumb && <img className="tv__bg" src={thumb} alt="" style={{ objectFit: fit, filter }} /> : <video ref={v} className="tv__bg" src={src} style={{ objectFit: fit, filter }} autoPlay loop={loop} muted={silent} playsInline />)}
      {item.kind === "audio" && !still && <audio ref={v as unknown as React.RefObject<HTMLAudioElement>} src={src} autoPlay loop={loop} muted={silent} />}
      {item.kind === "audio" && <div className="media-audio"><Icon name="music" /> {item.title}</div>}
    </div>
  );
}

/** The core's media clock for a window that shows the live item. */
export function mediaClock(st: LiveState | undefined): MediaClock | undefined {
  if (!st) return undefined;
  return { at: st.media_at_ms ?? 0, since: st.media_since_ms ?? 0, seek: st.media_seek ?? 0, volume: st.media_volume ?? 1, muted: !!st.media_muted, loop: st.media_loop ?? null };
}
