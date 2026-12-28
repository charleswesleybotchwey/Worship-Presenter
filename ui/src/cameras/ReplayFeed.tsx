import { useEffect, useRef, useState } from "react";
import type { ReplayClip } from "../api";
import { useMediaUrl } from "../theme/media";

/** The replay on a screen: from its first moment, at its speed, holding its last picture. */
export function ReplayFeed({ clip }: { clip: ReplayClip }) {
  const url = useMediaUrl();
  const v = useRef<HTMLVideoElement>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const el = v.current;
    if (!el) return;
    let t = 0;
    const end = (clip.from_ms + clip.len_ms) / 1000;
    const go = () => {
      setReady(true);
      el.playbackRate = clip.rate;
      void el.play().catch(() => {});
      t = window.setInterval(() => el.currentTime >= end - 0.02 && (el.pause(), window.clearInterval(t)), 30);
    };
    const place = () => {
      el.addEventListener("seeked", go, { once: true });
      // at its very beginning there is nothing to move to
      if (clip.from_ms < 50) el.currentTime = 0.001;
      else el.currentTime = clip.from_ms / 1000;
    };
    if (el.readyState >= 1) place();
    else el.addEventListener("loadedmetadata", place, { once: true });
    return () => (window.clearInterval(t), el.removeEventListener("seeked", go), el.removeEventListener("loadedmetadata", place));
  }, [clip.src, clip.from_ms, clip.len_ms, clip.rate]);
  return (
    <div className="camfeed" data-feed={ready ? "ready" : "wait"}>
      <video ref={v} src={url(clip.src)} muted playsInline preload="auto" onError={() => setReady(true)} />
    </div>
  );
}
