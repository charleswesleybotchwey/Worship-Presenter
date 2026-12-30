import { useEffect, useRef, useState } from "react";
import { api, onHeartbeat, onLive, onOutputConfigChanged, onSettingsChanged, type LiveState, type OutputConfig } from "./api";
import { screenCamera, useCameraSetup } from "./cameras/setup";
import { defaultLook, lookLayers } from "./live/outputs";
import { Overlays } from "./live/Overlays";
import { PropsLayer } from "./PropsLayer";

// A live web page has a window of its own over the main screen, so it covered the titles,
// alerts, timer and props. This see-through window lies over the page and draws only those.
// The app keeps it hidden until there is something to show.

/** Something is really drawn: words, a picture, a video. */
export function hasInk(root: HTMLElement): boolean {
  for (const el of root.querySelectorAll<HTMLElement>("*")) {
    const ink = /^(img|video|canvas|svg)$/i.test(el.tagName) || [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && !!n.textContent?.trim());
    if (!ink) continue;
    const r = el.getBoundingClientRect();
    if (r.width > 1 && r.height > 1 && getComputedStyle(el).visibility !== "hidden") return true;
  }
  return false;
}

export function OverPage({ role }: { role: string }) {
  const [s, setS] = useState<LiveState | null>(null);
  const [cfg, setCfg] = useState<OutputConfig | null>(null);
  const [lowSpec, setLowSpec] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const setup = useCameraSetup();
  useEffect(() => {
    document.body.classList.add("output-body", "output-body--over");
    const stops: (() => void)[] = [];
    let gone = false;
    let rev = 0;
    let beat = Date.now();
    const on = (p: Promise<() => void>) => void p.then((u) => (gone ? u() : stops.push(u)));
    on(onLive((x) => {
      beat = Date.now();
      if (x.state.revision >= rev) (rev = x.state.revision), setS(x.state);
    }));
    on(onHeartbeat(() => void (beat = Date.now())));
    const load = () => api.outputConfig(role).then((c) => !gone && setCfg(c)).catch(() => {});
    const settings = () => api.getSettings().then((x) => !gone && setLowSpec(x.low_spec_mode === "true")).catch(() => {});
    void load(), void settings();
    on(onOutputConfigChanged((r) => r === role && load()));
    on(onSettingsChanged(settings));
    api.resync().catch(() => {});
    // the app went silent: nothing old stays over the page
    const t = setInterval(() => Date.now() - beat > 3000 && setS(null), 500);
    return () => ((gone = true), clearInterval(t), stops.forEach((u) => u()));
  }, [role]);

  // the window shows only while something is on it
  useEffect(() => {
    let told: boolean | null = null;
    let empty = 0;
    const look = () => {
      const ink = !!root.current && hasInk(root.current);
      // it comes at once and goes a moment later, after its way out
      empty = ink ? 0 : empty + 1;
      const want = ink || (told === true && empty < 3);
      if (want !== told) (told = want), void api.webOver(want).catch(() => (told = null));
    };
    const mo = new MutationObserver(look);
    if (root.current) mo.observe(root.current, { childList: true, subtree: true, characterData: true });
    const t = setInterval(look, 250);
    look();
    return () => (mo.disconnect(), clearInterval(t));
  }, []);

  const look = cfg?.look ?? defaultLook(role);
  const layers = cfg?.layers ?? lookLayers(look);
  const { cam } = screenCamera(setup, s ?? undefined, role, look, !s);
  return (
    <div className="output output--keyed" ref={root}>
      {!!s?.props?.length && layers.props && <PropsLayer showing={s.props} stream={look === "lower"} />}
      <Overlays lowSpec={lowSpec} role={role} look={look} layers={layers} state={s} cam={look === "canvas" ? null : cam} />
    </div>
  );
}
