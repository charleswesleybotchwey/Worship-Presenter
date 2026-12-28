import { useEffect, useRef, useState } from "react";
import { webFrameUrl } from "../api";

/** The web page that is live, as a moving picture: the page itself is open once (over the
 *  main screen, or off the desktop) and every other screen shows this. `other`: what to
 *  draw while there is no picture. */
export function WebFeed({ role, other }: { role: string; other?: React.ReactNode }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [has, setHas] = useState(false);
  const [none, setNone] = useState(false);
  useEffect(() => {
    let on = true;
    let n = 0;
    let misses = 0;
    let t = 0;
    void webFrameUrl(role).then((base) => {
      if (!base) return setNone(true);
      const next = () => {
        if (!on) return;
        const img = new Image();
        img.onload = () => {
          misses = 0;
          const c = canvas.current;
          if (c) {
            if (c.width !== img.naturalWidth) c.width = img.naturalWidth;
            if (c.height !== img.naturalHeight) c.height = img.naturalHeight;
            c.getContext("2d")?.drawImage(img, 0, 0);
          }
          setHas(true);
          setNone(false);
          t = window.setTimeout(next, 40);
        };
        img.onerror = () => {
          if (++misses > 12) setNone(true);
          t = window.setTimeout(next, 400);
        };
        img.src = `${base}&n=${n++}`;
      };
      next();
    });
    return () => ((on = false), window.clearTimeout(t));
  }, [role]);
  return (
    <div className="webfeed" data-feed={has ? "ready" : "wait"}>
      <canvas ref={canvas} style={{ visibility: has ? undefined : "hidden" }} />
      {none && !has && other}
    </div>
  );
}
