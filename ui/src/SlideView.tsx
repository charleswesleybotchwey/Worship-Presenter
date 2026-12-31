import { Icon } from "./Icon";
import { useLayoutEffect, useRef, useState } from "react";
import type { MediaItem, Slide } from "./api";
import { screenSectionName } from "./features/service/SlideList";
import { CanvasView } from "./design/CanvasView";
import { MediaView, type MediaClock } from "./MediaView";
import { Crossfade, useMediaFadeMs } from "./fade";
import { useTheme } from "./theme/store";
import { ThemeView, type Phase } from "./theme/ThemeView";
import { useMediaUrl } from "./theme/media";
import { WebFeed } from "./live/WebFeed";

function PictureSlide({ path, cleared }: { path: string; cleared?: boolean }) {
  const url = useMediaUrl();
  return (
    <div className="tv tv--media">
      <img className="tv__bg" src={url(`media:${path}`)} alt="" style={{ objectFit: "contain", opacity: cleared ? 0 : 1, transition: "opacity .3s ease" }} />
    </div>
  );
}

// A slide drawn with the default theme for its kind, or a picture/video item.
// Thumbnails, Preview, Live and the outputs all go through here, so they always match.

export interface SlideLook {
  /** Lower-third theme (alternate output) instead of the full-screen one. */
  lowerThird?: boolean;
  /** Words only (a screen's look): black, no backgrounds, pictures or video. */
  wordsOnly?: boolean;
  /** a lower third whose media layer is on: videos and pictures go full on the stream */
  mediaOnLower?: boolean;
}

const BLACK = { kind: "color" as const, color: "#000000", image: null, fit: "cover" as const, dim: 0 };
const CLEAR = { ...BLACK, kind: "transparent" as const };

export function SlideView({
  sound,
  allSlides,
  slide,
  kind = "song",
  caption,
  media,
  look,
  blank,
  hideText,
  cleared,
  still,
  phase = "static",
  showKey,
  textKey,
  playing,
  restart,
  clock,
  transition,
  muted = true,
  themeId,
  screenThemeId,
  background,
  alpha,
  position,
  adjust,
  copyright,
  webUrl,
  webRole,
}: {
  /** A web page item, shown as the page itself (the app's monitors; the screen has its own window). */
  webUrl?: string;
  /** The screen that shows it ("monitor": the operator's): the page's moving picture. */
  webRole?: string;
  /** May play a background video's sound (the main output). */
  sound?: boolean;
  /** The item's other slides (for "the same size on every slide"). */
  allSlides?: Slide[];
  /** The song's copyright line, for a theme's copyright layer. */
  copyright?: string | null;
  /** The Live pane's quick change for this item (words larger/smaller, up/down). */
  adjust?: { scale: number; shift: number };
  slide?: Slide;
  /** Whether this is its item's first / last slide (layers shown only there). */
  position?: { first: boolean; last: boolean };
  kind?: "song" | "scripture" | "media" | "announcement" | "header" | "web";
  caption?: string | null;
  media?: MediaItem | null;
  look?: SlideLook;
  blank?: boolean;
  hideText?: boolean;
  /** Clear: all but the background plays out. */
  cleared?: boolean;
  still?: boolean;
  phase?: Phase;
  showKey?: number;
  textKey?: string;
  playing?: boolean;
  restart?: number;
  /** the live video's clock (position, jumps, sound, loop) */
  clock?: MediaClock;
  /** the operator's transition for every screen */
  transition?: { kind: string; ms: number } | null;
  muted?: boolean;
  /** A per-item look (the main screen only), which wins over the screen's theme. */
  themeId?: number | null;
  /** The screen's one theme (its scripture layout for readings). */
  screenThemeId?: number | null;
  /** A background from the Backgrounds panel, in place of the theme's own. */
  background?: { kind: "image" | "video"; src: string; poster: string | null } | null;
  /** Alpha channel: the theme's background is left out so the output is see-through. */
  alpha?: boolean;
}) {
  const fade = useMediaFadeMs();
  // a reading on a lower-third screen: the screen's scripture layout when it has one
  // a lower-third screen: its own theme, else the service's lower third (no item looks)
  const picked = useTheme(
    kind === "scripture" && (!look?.lowerThird || screenThemeId != null) ? "scripture" : look?.lowerThird ? "lower_third" : kind === "announcement" ? "announcement" : "song",
    look?.lowerThird ? null : themeId,
    screenThemeId,
    kind === "scripture",
  );
  // the media layer off (this screen's own tick, or Media in Live): no picture or video behind
  // the words either. A lower third keeps its band and is see-through where the picture was,
  // never black: black would cover the stream's camera
  const lowerBare = !!look?.lowerThird && (!!look.wordsOnly || look.mediaOnLower === false);
  const base: typeof picked = background && !lowerBare && kind !== "announcement" && kind !== "media" ? { ...picked, background: { ...picked.background, kind: background.kind, image: background.kind === "image" ? background.src : picked.background.image, video: background.kind === "video" ? background.src : null, poster: background.poster, set: undefined } } : picked;
  const plain = look?.lowerThird ? (lowerBare && ["image", "video", "art"].includes(base.background.kind) ? { ...base, background: CLEAR } : base) : look?.wordsOnly ? { ...base, background: BLACK, layers: base.layers.filter((l) => l.kind !== "image") } : base;
  // over a stream a picture without its words says nothing: a lower third keeps a plain colour
  // only (the green that is keyed out)
  const lowerLeft = !!cleared && !!look?.lowerThird && ["image", "video", "art"].includes(plain.background.kind);
  const themed = alpha || lowerLeft ? { ...plain, background: CLEAR } : plain;
  // the operator's transition (Live → Transition) for every screen
  const theme = transition ? { ...themed, transition: { kind: transition.kind as typeof themed.transition.kind, ms: transition.ms } } : themed;

  if (blank || !slide || (look?.wordsOnly && (kind === "media" || slide.image))) {
    // Blank: black on screens, see-through on keyed outputs. No background video.
    return <ThemeView theme={{ ...theme, background: look?.lowerThird || alpha ? CLEAR : BLACK, layers: [] }} data={{ primary: [], second: [] }} />;
  }
  if (kind === "web" && webUrl) return webRole ? <WebFeed role={webRole} other={webRole === "monitor" ? <WebPreview url={webUrl} /> : undefined} /> : <WebPreview url={webUrl} />;
  // a screen that does not take the page shows nothing of it (not its name as if it were words)
  if (kind === "web" && webRole) return <ThemeView theme={{ ...theme, background: look?.lowerThird || alpha ? CLEAR : BLACK, layers: [] }} data={{ primary: [], second: [] }} />;
  if (kind === "announcement") {
    // announcements are for the screens; the stream's lower third stays clear
    if (look?.lowerThird && !look.mediaOnLower) return <ThemeView theme={{ ...theme, background: CLEAR, layers: [] }} data={{ primary: [], second: [] }} />;
    if (slide.image) return <PictureSlide path={slide.image} cleared={cleared} />;
    if (slide.canvas) return <CanvasView objects={slide.canvas} hideText={hideText} cleared={cleared} />;
    return <ThemeView theme={theme} data={{ primary: slide.primary, second: [], title: slide.label }} phase={phase} showKey={showKey} textKey={textKey} hideText={hideText} cleared={cleared} still={still} />;
  }
  if (kind === "media") {
    // Pictures and videos are for the screens, not the lower third (unless its media layer is on).
    if ((look?.lowerThird && !look.mediaOnLower) || !media) return <ThemeView theme={{ ...theme, background: CLEAR, layers: [] }} data={{ primary: [], second: [] }} />;
    return (
      <Crossfade k={`m${media.id}`} ms={still ? 0 : fade}>
        <MediaView item={media} playing={playing} restart={restart} muted={muted} still={still} clock={clock} />
      </Crossfade>
    );
  }
  // only the second language (Live: Fante only): it takes the main text's place and size,
  // unless the theme keeps it in its own place
  const alone = kind === "song" && slide.primary.length === 0 && slide.second.length > 0 && theme.secondFills !== false;
  const data = { sound, allPrimary: allSlides?.map((x) => (alone ? x.second : x.primary)), allSecond: allSlides?.map((x) => (alone ? [] : x.second)), primary: alone ? slide.second : slide.primary, second: alone ? [] : slide.second, reference: kind === "scripture" ? (slide.reference != null ? slide.reference || null : caption) : null, title: kind === "song" ? caption : null, section: kind === "song" ? screenSectionName(slide.label) : null, first: position?.first, last: position?.last, textScale: adjust?.scale, textShift: adjust?.shift, rotateKey: caption ?? slide.label, copyright: kind === "song" ? copyright ?? null : null };
  return <ThemeView theme={theme} data={data} phase={phase} showKey={showKey} textKey={textKey} hideText={hideText} cleared={cleared} still={still} />;
}

/** A web page in a monitor: laid out at 1920×1080 like the screen, scaled down to fit, silent
 *  and not clickable. Some sites refuse to be shown inside another app; the note says so. */
function WebPreview({ url }: { url: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.2);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const fit = () => setScale(el.clientWidth / 1920 || 0.2);
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  let host = url;
  try {
    host = new URL(url).host;
  } catch {
    /* shown as typed */
  }
  return (
    <div ref={box} className="tv tv--web" title={`${url}\nIf this stays blank, the site does not allow being shown inside another app. It still shows on the main screen.`}>
      <iframe
        src={url}
        title="Web page"
        tabIndex={-1}
        // its own sandbox: no pop-ups, no taking over the app; no autoplaying sound in a monitor
        sandbox="allow-scripts allow-same-origin allow-forms"
        allow="autoplay 'none'; camera 'none'; microphone 'none'; geolocation 'none'"
        referrerPolicy="no-referrer"
        style={{ width: 1920, height: 1080, transform: `scale(${scale})` }}
      />
      <span className="tv-web__tag"><Icon name="globe" /> {host}</span>
    </div>
  );
}
