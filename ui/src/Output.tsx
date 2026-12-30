import { gradient } from "./live/viewStyle";
import { defaultLook, lookLayers } from "./live/outputs";
import { PropsLayer } from "./PropsLayer";
import { Crossfade, useMediaFadeMs } from "./fade";
import { blendGradient, pinTransform } from "./live/geometry";
import type { StageLayout } from "./StageView";
import { useEffect, useRef, useState } from "react";
import { api, type CameraLive, onHeartbeat, onIdentify, onLive, onOutputConfigChanged, onSettingsChanged, type Broadcast, type LiveState, type OutputConfig, type CanvasView } from "./api";
import { stepsAside } from "./titles/TitleView";
import { SlideView } from "./SlideView";
import { mediaClock } from "./MediaView";
import { useLogoMedia } from "./live/feeds";
import { CameraStage } from "./cameras/CameraStage";
import { screenCamera, useCameraSetup, useCamerasOpen } from "./cameras/setup";
import { HymnBoard, LogoLayer, Overlays, slideLook, takesPage } from "./live/Overlays";
import { CanvasViews, SqueezeFrame, TimeLeftContext, type TimeLeft, squeezeFor, useSqueezes } from "./live/CanvasPieces";
import { useThemes } from "./theme/store";
import { StageView } from "./StageView";

// An output window. It draws only what the core sends, ignores anything older than
// what it already shows, acknowledges every frame (a silent output is rebuilt), and
// switches to its fallback picture when the heartbeat stops.
//
// Going on air plays each layer's in-animation; going blank plays the out-animations
// on the last picture and then clears; a slide change cross-fades the text only.

type Rule = { onLogo: "logo" | "blank" | "transparent"; lowerThird: boolean; keyed: boolean };
/** What each look of a screen shows (as ProPresenter's looks). */
const LOOK_RULES: Record<string, Rule> = {
  full: { onLogo: "logo", lowerThird: false, keyed: false },
  lower: { onLogo: "transparent", lowerThird: true, keyed: true },
  stage: { onLogo: "blank", lowerThird: false, keyed: false },
  board: { onLogo: "blank", lowerThird: false, keyed: false },
  words: { onLogo: "blank", lowerThird: false, keyed: false },
  media: { onLogo: "logo", lowerThird: false, keyed: false },
  canvas: { onLogo: "logo", lowerThird: false, keyed: false },
};
const RULES: Record<string, Rule> = {
  main: { onLogo: "logo", lowerThird: false, keyed: false },
  alternate: { onLogo: "transparent", lowerThird: true, keyed: true },
  foldback: { onLogo: "blank", lowerThird: false, keyed: false },
};

/** An output window; views that count down (a canvas, a squeeze back) are told the time left. */
/** `camera`: drawn once more for the virtual camera (it answers under a name of its own, and
 *  leaves out what only corrects a real display). */
export function Output(p: { role: string; keyed?: boolean; camera?: boolean }) {
  const [now, setNow] = useState<TimeLeft>({ timer: null, back: null });
  return (
    <TimeLeftContext.Provider value={now}>
      <OutputPage {...p} onState={(s) => setNow((o) => (o.back === (s.squeeze?.until_ms ?? null) && JSON.stringify(o.timer) === JSON.stringify(s.timer) ? o : { timer: s.timer, back: s.squeeze?.until_ms ?? null }))} />
    </TimeLeftContext.Provider>
  );
}

function OutputPage({ role, keyed = false, camera = false, onState }: { role: string; keyed?: boolean; camera?: boolean; onState: (s: LiveState) => void }) {
  const fade = useMediaFadeMs();
  const [win, setWin] = useState({ w: window.innerWidth, h: window.innerHeight });
  useEffect(() => {
    const on = () => setWin({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);
  const themes = useThemes();
  const [b, setB] = useState<Broadcast | null>(null);
  const [lost, setLost] = useState(false);
  const [phase, setPhase] = useState<"in" | "out" | "off">("off");
  const [shown, setShown] = useState<Broadcast | null>(null); // what is drawn, held through the out-animation
  const [showKey, setShowKey] = useState(0);
  const rev = useRef(0);
  const beat = useRef(Date.now());
  const lastItem = useRef<string>("");
  const [lowSpec, setLowSpec] = useState(false);
  // drawn backgrounds stand still on a slow computer
  useEffect(() => void document.documentElement.toggleAttribute("data-still", lowSpec), [lowSpec]);
  // this output's own options (EasyWorship's Options dialog)
  const [cfg, setCfg] = useState<OutputConfig | null>(null);
  // the screen's look (as ProPresenter): full, lower third, stage, words only, media only
  const look = cfg?.look ?? defaultLook(role);
  const rule = LOOK_RULES[look] ?? RULES.main;
  // the screen's layers (as ProPresenter's looks and FreeShow's styles)
  const layers = cfg?.layers ?? lookLayers(look);
  useEffect(() => {
    // two changes in quick succession: a late answer to the first never replaces the second
    let asked = 0;
    const load = () => {
      const n = ++asked;
      return api.outputConfig(role).then((c) => void (n === asked && setCfg(c))).catch(() => {});
    };
    load();
    let stop = () => {};
    let stopGone = false;
    onOutputConfigChanged((r) => r === role && load()).then((u) => (stopGone ? u() : (stop = u)));
    return () => ((stopGone = true), stop());
  }, [role]);
  const [identify, setIdentify] = useState(false);

  // low-spec projection: cuts instead of animations (core setting, brief §4)
  useEffect(() => {
    const load = () => api.getSettings().then((x) => setLowSpec(x.low_spec_mode === "true")).catch(() => {});
    load();
    let a = () => {},
      c = () => {},
      gone = false;
    onSettingsChanged(load).then((u) => (gone ? u() : (a = u)));
    // explicit identify from Output setup: a test pattern for a few seconds
    onIdentify((r) => {
      if (r !== role) return;
      setIdentify(true);
      setTimeout(() => setIdentify(false), 4000);
    }).then((u) => (gone ? u() : (c = u)));
    return () => ((gone = true), a(), c());
  }, [role]);

  useEffect(() => {
    document.body.classList.add("output-body", `output-body--${role}`);
    // captured for NDI: the key green behind everything see-through (see ndi/key.rs)
    document.body.classList.toggle("output-body--ndi", keyed);
    let stop1 = () => {},
      stop2 = () => {},
      gone = false;
    onLive((x) => {
      if (x.state.revision < rev.current) return; // stale
      rev.current = x.state.revision;
      beat.current = Date.now();
      setLost(false);
      setB(x);
      onState(x.state);
      api.outputAck(camera ? "camera" : role, x.state.revision).catch(() => {});
    }).then((u) => (gone ? u() : (stop1 = u)));
    onHeartbeat(() => {
      beat.current = Date.now();
      setLost(false);
      api.outputAck(camera ? "camera" : role, rev.current).catch(() => {});
    }).then((u) => (gone ? u() : (stop2 = u)));
    api.resync().catch(() => {});
    const t = setInterval(() => setLost(Date.now() - beat.current > 3000), 500);
    return () => ((gone = true), stop1(), stop2(), clearInterval(t));
  }, [role, keyed, camera]);

  // a display that came back after being lost stays black until the operator resumes it
  const isHeld = !camera && !!b?.held?.includes(role);
  // "ignore": this output keeps showing the slide when Blank or Logo is pressed
  const ignores = (b?.state.mode === "blank" && cfg?.on_blank === "ignore") || (b?.state.mode === "logo" && cfg?.on_logo === "ignore");
  const onAir = !!b && !lost && !isHeld && (b.state.mode === "live" || b.state.mode === "clear" || ignores) && b.slides.length > 0;

  useEffect(() => {
    if (onAir) {
      const itemKey = JSON.stringify(b!.item);
      if (phase !== "in" || itemKey !== lastItem.current) setShowKey((k) => k + 1); // play in-animations
      lastItem.current = itemKey;
      setShown(b);
      setPhase("in");
    } else if (phase === "in") {
      setPhase("out");
      const k = shown?.item?.kind;
      const theme = rule.lowerThird ? themes.lower_third : k === "scripture" ? themes.scripture : k === "announcement" ? themes.announcement : themes.song;
      const longest = shown?.item?.kind === "media" || lowSpec ? 0 : Math.max(0, ...theme.layers.map((l) => (l.animOut.kind === "none" ? 0 : l.animOut.ms + l.animOut.delay)));
      const t = setTimeout(() => setPhase("off"), longest + 30);
      return () => clearTimeout(t);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onAir, b]);

  const mode = b?.state.mode ?? "blank";
  const logoMedia = useLogoMedia();
  const showLogo = !lost && !isHeld && !onAir && mode === "logo" && (cfg ? cfg.on_logo === "logo" : rule.onLogo === "logo");
  // with the alpha channel on, nothing is drawn where the theme would show its background
  const seeThrough = !!cfg?.alpha || (!onAir && ((mode === "blank" && cfg?.on_blank === "transparent") || (mode === "logo" && cfg?.on_logo === "transparent")));
  useEffect(() => {
    // the window itself is see-through only when the alpha channel is on
    document.body.style.background = cfg?.alpha ? "transparent" : "";
  }, [cfg?.alpha]);
  const kindNow = shown?.item?.kind;
  void kindNow;
  // margins correct a physical screen's edges: not for an NDI picture
  const m = keyed || camera ? undefined : cfg?.margins;
  const camSetup = useCameraSetup();
  const { cam, warm, offMs, covers, over: camOver } = screenCamera(camSetup, b?.state, role, look, lost || isHeld);
  useCamerasOpen(camSetup, b?.state, role, look, lost || isHeld || lowSpec);
  // behind the words: the slide's own background goes once the camera has its picture
  const [camFront, setCamFront] = useState<CameraLive | null>(null);
  const camBehind = !!camFront && !covers(camFront);
  const s = shown?.state;
  const slide = phase === "off" ? undefined : shown?.slides[s?.slide_idx ?? 0];

  // corner pin (keystone) over the whole window, and this screen's part of a wall
  const pinCss = camera ? undefined : pinTransform(cfg?.pin, win.w, win.h);
  const pinStyle: React.CSSProperties = pinCss ? { transform: pinCss, transformOrigin: "0 0" } : {};
  const r = camera ? undefined : cfg?.region;
  const regionStyle: React.CSSProperties | undefined =
    r && (r.w < 100 || r.h < 100) ? { position: "absolute", left: `${(-r.x / r.w) * 100}%`, top: `${(-r.y / r.h) * 100}%`, width: `${(100 / r.w) * 100}%`, height: `${(100 / r.h) * 100}%` } : undefined;
  const blend = camera ? undefined : cfg?.blend;
  // a stage screen's own layout (else the shared one from Settings → Stage display)
  const ownStage = (() => {
    try {
      return cfg?.stage_layout ? (JSON.parse(cfg.stage_layout) as StageLayout) : undefined;
    } catch {
      return undefined;
    }
  })();
  // the slides as one screen or one canvas view shows them
  const mainLook = slideLook(look, cfg, b?.state);
  type Lk = typeof mainLook;
  const slides = (lk: Lk, o: { sound: boolean; alpha: boolean; themed: number | null; backgrounds: boolean }) => (
        <Crossfade k={shown?.item?.kind === "media" ? `media:${shown.item.media_id}` : "slides"} ms={lowSpec ? 0 : fade}>
    <SlideView
      slide={slide}
      allSlides={shown?.slides}
      sound={o.sound}
      adjust={{ scale: (shown?.state.text_scale ?? 1) * (cfg?.large_print ? 1.35 : 1), shift: shown?.state.text_shift ?? 0 }}
      copyright={shown?.song_copyright}
      position={{ first: (shown?.state.slide_idx ?? 0) === 0, last: (shown?.state.slide_idx ?? 0) >= (shown?.slides.length ?? 1) - 1 }}
      kind={shown?.item?.kind ?? "song"}
      caption={shown?.caption}
      media={shown?.media}
      // an item's own theme (or the rules') on the main screen only; every screen has its one theme
      themeId={role === "main" ? ((shown?.item && (shown.item.kind === "song" || shown.item.kind === "scripture") ? shown.item.theme_id : null) ?? shown?.rule_theme_id ?? null) : null}
      screenThemeId={o.themed}
      background={o.backgrounds ? (b?.state.background ?? null) : null}
      playing={b?.state.media_playing}
      restart={b?.state.media_restart}
      clock={mediaClock(b?.state)}
      transition={b?.state.transition}
      muted={!o.sound}
      look={lk}
      blank={phase === "off"}
      hideText={!layers.words}
      cleared={b?.state.mode === "clear"}
      alpha={o.alpha}
      webUrl={shown?.item?.kind === "web" && b?.state.mode !== "clear" && takesPage(lk) ? shown.item.url : undefined}
      webRole={camera ? "camera" : role}
      phase={lowSpec ? "static" : phase === "out" ? "out" : "in"}
      showKey={showKey}
      textKey={`${s?.slide_idx}-${s?.lines_per_slide}-${s?.lang_mode}-${shown?.slides.length}`}
    />
    </Crossfade>
  );
  // squeezed back: the picture in its box, panels around it (hidden while the screens are
  // held on Blank or Logo; with nothing live yet it can already show)
  const heldBack = !!b?.item && ((mode === "blank" && cfg?.on_blank !== "ignore") || (mode === "logo" && cfg?.on_logo !== "ignore"));
  const squeezes = useSqueezes(b?.state.squeeze?.id);
  const squeeze = !lost && !isHeld && !heldBack ? squeezeFor(squeezes, b?.state, role, look) : null;
  const propsNow = !!b?.state.props?.length && layers.props && <PropsLayer showing={b.state.props} stream={look === "lower"} />;
  if (look === "canvas") {
    const views = cfg?.canvas?.views?.length ? cfg.canvas.views : [{ id: "main", name: "Main", x: 0, y: 0, w: 100, h: 100, content: { kind: "words", part: "full" }, background: null, opacity: 1, border: null, radius: 0 } as CanvasView];
    // one view plays the sound: the first with the whole slide
    const loud = role === "main" ? views.find((v) => v.content.kind === "words" && v.content.part === "full")?.id : undefined;
    // pictures, cameras, text and the clock stay up except on Blank (or a lost screen)
    const piecesOn = !lost && !isHeld && !(mode === "blank" && cfg?.on_blank !== "ignore");
    return (
      <div className={`output output--canvas ${seeThrough ? "output--keyed" : ""}`} style={{ ...(m ? { padding: `${m.top}px ${m.right}px ${m.bottom}px ${m.left}px` } : {}), ...pinStyle }}>
        <div className="output__frame cv" style={{ ...maskStyle(cfg?.mask), background: seeThrough ? "transparent" : cfg?.canvas ? gradient(cfg.canvas.background, cfg.canvas.background2, cfg.canvas.angle) : "#000" }}>
          <SqueezeFrame on={squeeze} logo={logoMedia} clear={seeThrough}>
          <CanvasViews
            views={views}
            piecesOn={piecesOn}
            logo={logoMedia}
            words={(v, part) =>
              slides(
                part === "lower" ? { lowerThird: true, wordsOnly: false, mediaOnLower: false } : part === "words" ? { lowerThird: false, wordsOnly: true, mediaOnLower: false } : { ...mainLook, lowerThird: false, mediaOnLower: false },
                { sound: v.id === loud, alpha: part !== "full", themed: part === "lower" ? null : cfg?.theme_id ?? null, backgrounds: part === "full" && (cfg?.takes_backgrounds ?? true) },
              )
            }
          />
          </SqueezeFrame>
          {!!b?.state.props?.length && layers.props && <PropsLayer showing={b.state.props} stream={false} />}
          {cfg?.grid && <AlignGrid />}
        </div>
        {showLogo && <LogoLayer logo={logoMedia} />}
        {!lost && !isHeld && <Overlays lowSpec={lowSpec} role={role} look={look} layers={layers} state={b?.state} cam={null} />}
      </div>
    );
  }
  if (look === "board")
    return (
      <div className="output output--stage" style={pinStyle}>
        <HymnBoard revision={b?.state.revision ?? 0} itemKey={JSON.stringify(b?.item ?? null)} />
      </div>
    );
  if (look === "stage")
    return (
      <div className="output output--stage" style={pinStyle}>
        <StageView b={b} lost={lost} layout={ownStage} page={role} />
        {cfg?.grid && <AlignGrid />}
      </div>
    );

  return (
    <div data-aside={stepsAside(b?.state, role, look)} className={`output ${rule.keyed || seeThrough ? "output--keyed" : ""} ${cfg?.large_print ? "output--large" : ""}`} style={{ ...(m ? { padding: `${m.top}px ${m.right}px ${m.bottom}px ${m.left}px` } : {}), ...pinStyle }}>
      <div className={`output__frame ${seeThrough ? "output__frame--alpha" : ""}`} style={maskStyle(cfg?.mask)}>
        {/* a projector wall: this screen shows its part of the whole picture */}
        <div className="output__region" style={regionStyle}>
        <SqueezeFrame on={squeeze} logo={logoMedia} clear={rule.keyed || seeThrough}>
        <CameraStage
          cam={cam && cam.mode !== "corner" ? cam : null}
          warm={warm}
          // behind the words the slide's background gives way at once, so the first camera does too
          ms={lowSpec || (cam && !camOver && look !== "lower" && !camFront) ? 0 : cam?.ms ?? 0}
          offMs={lowSpec || (camBehind && look !== "lower") ? 0 : offMs}
          covers={covers}
          logo={logoMedia}
          onFront={setCamFront}
          words={(_, part) =>
            slides(
              part === "lower" ? { lowerThird: true, wordsOnly: false, mediaOnLower: false } : part === "words" ? { lowerThird: false, wordsOnly: true, mediaOnLower: false } : { ...mainLook, lowerThird: false, mediaOnLower: false },
              { sound: false, alpha: part !== "full", themed: part === "lower" ? null : cfg?.theme_id ?? null, backgrounds: part === "full" },
            )
          }
        />
        {slides(mainLook, { sound: role === "main", alpha: seeThrough || camBehind, themed: cfg?.theme_id ?? null, backgrounds: cfg?.takes_backgrounds ?? look === "full" })}
        {/* props: graphics over the slides, independently of them; squeezed with the picture */}
        {!regionStyle && propsNow}
        </SqueezeFrame>
        </div>
        {/* a projector wall: once on each screen, not cut through the overlap */}
        {regionStyle && propsNow}
        {/* the soft edges where this projector overlaps its neighbours */}
        {blend && blend.left > 0 && <div className="output__blend" style={{ left: 0, top: 0, bottom: 0, width: `${blend.left}%`, background: blendGradient("left", blend.gamma) }} />}
        {blend && blend.right > 0 && <div className="output__blend" style={{ right: 0, top: 0, bottom: 0, width: `${blend.right}%`, background: blendGradient("right", blend.gamma) }} />}
        {blend && blend.top > 0 && <div className="output__blend" style={{ left: 0, right: 0, top: 0, height: `${blend.top}%`, background: blendGradient("top", blend.gamma) }} />}
        {blend && blend.bottom > 0 && <div className="output__blend" style={{ left: 0, right: 0, bottom: 0, height: `${blend.bottom}%`, background: blendGradient("bottom", blend.gamma) }} />}
        {cfg?.grid && <AlignGrid />}
      </div>
      {showLogo && <LogoLayer logo={logoMedia} />}
      {identify && (
        <div className="identify" aria-label="Test pattern">
          <div className="identify__bars">
            {["#c0c0c0", "#c0c000", "#00c0c0", "#00c000", "#c000c0", "#c00000", "#0000c0"].map((c) => (
              <span key={c} style={{ background: c }} />
            ))}
          </div>
          <div className="identify__name">{cfg?.name ?? (role === "main" ? "Main" : role === "alternate" ? "Lower third" : "Stage")}</div>
          <div className="identify__size">
            {window.screen.width}×{window.screen.height}
          </div>
        </div>
      )}
      {!lost && !isHeld && <Overlays lowSpec={lowSpec} role={role} look={look} layers={layers} state={b?.state} cam={cam} />}
    </div>
  );
}





/** A grid over the picture for lining up projectors: tenths, the centre, the edges. */
function AlignGrid() {
  return (
    <svg className="output__grid" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      {Array.from({ length: 9 }, (_, i) => (i + 1) * 10).map((v) => (
        <g key={v}>
          <line x1={v} y1={0} x2={v} y2={100} />
          <line x1={0} y1={v} x2={100} y2={v} />
        </g>
      ))}
      <rect x={0.2} y={0.2} width={99.6} height={99.6} className="output__grid-edge" />
      <line x1={0} y1={0} x2={100} y2={100} className="output__grid-x" />
      <line x1={100} y1={0} x2={0} y2={100} className="output__grid-x" />
      <circle cx={50} cy={50} r={8} className="output__grid-edge" />
    </svg>
  );
}



/** ProPresenter's mask: the part of the screen that shows; the rest is the background (black). */
function maskStyle(m: OutputConfig["mask"]): React.CSSProperties | undefined {
  if (!m) return undefined;
  const clip =
    m.shape === "ellipse"
      ? `ellipse(${(100 - m.left - m.right) / 2}% ${(100 - m.top - m.bottom) / 2}% at ${m.left + (100 - m.left - m.right) / 2}% ${m.top + (100 - m.top - m.bottom) / 2}%)`
      : `inset(${m.top}% ${m.right}% ${m.bottom}% ${m.left}%${m.radius ? ` round ${m.radius}vmin` : ""})`;
  return { clipPath: clip };
}

