import { booksFor, isReference, plain, songFor, toChapter } from "./complete";
import { CompleteInput } from "./ui/CompleteInput";
import { useBooks } from "./useBooks";
import { isoDay } from "./day";
import { gradient } from "./live/viewStyle";
import { TransitionPicker, AutoPicker } from "./features/service/LiveTiming";
import { askYes, askText, DialogHost, tell } from "./ask";
import { busy, ProgressHost } from "./progress";
import { BackgroundsDock } from "./BackgroundsDock";
import { PcoPanel } from "./PcoPanel";
import { LooksMenu } from "./features/service/LooksMenu";
import { applyLook } from "./live/looks";
import { clearLayers, runClearGroup, type ClearLayer } from "./live/clear";
import { LangChooser, LangModeSwitch, itemMode, modeLangs } from "./features/service/LangChooser";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { type CameraHow, type CameraLive, type OutputConfig, onControlAction, onMenu, onOutputConfigChanged, pickEwsOpen, slideForVerse, type Broadcast } from "./api";
import { StageView } from "./StageView";
import { msUntil, PreServicePanel, type PreServicePlan } from "./PreService";
import { OfferingSlide } from "./OfferingSlide";
import { OutlineDialog } from "./OutlineDialog";
import { printServiceOrder } from "./print";
import { RecordPanel, type RecStatus } from "./RecordPanel";
import { shapeStyle, useShapes } from "./live/aspect";
import { TranscriptPanel } from "./TranscriptPanel";
import { LyricsFinder } from "./LyricsFinder";
import { FindReplace } from "./FindReplace";
import { NdiStatusItems, OutputsPanel } from "./OutputsPanel";
import { StreamMonitor } from "./StreamMonitor";
import { PropsPanel } from "./PropsPanel";
import { SqueezePanel } from "./SqueezePanel";
import { AppMenu } from "./AppMenu";
import { lineName } from "./titles/motion";
import { stepsAside } from "./titles/TitleView";
import { TitleLine, TitlesCard, TitlesStrip, type TitleRequest } from "./titles/TitlesTab";
import { TitlesEditor } from "./titles/TitlesEditor";
import { CanvasViews, SqueezeFrame, TimeLeftContext, squeezeFor, useSqueezes } from "./live/CanvasPieces";
import { takesPage, HymnBoard, LogoLayer, Overlays, slideLook } from "./live/Overlays";
import { PropsLayer } from "./PropsLayer";
import { useLogoMedia } from "./live/feeds";
import { MacrosPanel } from "./MacrosPanel";
import { PackageDialog, SongExportDialog } from "./PackageDialog";
import { LectionaryPanel } from "./LectionaryPanel";
import { GroupButtons } from "./features/service/GroupButtons";
import { TimelineBar } from "./features/service/TimelineBar";
import { TuneBar } from "./features/service/TuneBar";
import { defaultLook, lookLayers } from "./live/outputs";
import { useBesideLive } from "./ui/besideLive";
import { WholeService } from "./features/service/WholeService";
import { GoLive, LiveSwitches, ServiceActions, TimerChip, AutoBar, Clock, ViewToggle, PreviewMedia, LiveMediaBar, MediaTile, useScreensOn, type SlideShow } from "./features/service/LiveControls";
import { mediaClock } from "./MediaView";
import { GoLiveContext } from "./dnd";
import { api, isDesktop, type PulpitNote, type SpeechStatus, onLibraryRestored, onProfileChanged, onSettingsChanged, type LiveState, type Macro, type MediaItem, type Mode, type ProgramItem, type SongHit, type Schedule, type Slide } from "./api";
import { SlideView } from "./SlideView";
import { Icon } from "./Icon";
import { ServiceMenu, niceDate } from "./ServiceMenu";
import { ImportDialog } from "./ImportDialog";
import { SongEditor } from "./SongEditor";
import { BackupsDialog } from "./BackupsDialog";
import { ProfilesDialog } from "./ProfilesDialog";
import { ThemeEditor } from "./theme/ThemeEditor";
import { CanvasEditor } from "./features/editors/CanvasEditor";
import { ShortcutSheet } from "./ShortcutSheet";
import { useDismiss } from "./useDismiss";
import { GettingStarted } from "./GettingStarted";
import { OldThemes } from "./theme/OldThemes";
import { AlertPanel, TimerPanel } from "./CuePanels";
import { MusicPanel, useMusic } from "./MusicPanel";
import { SoundMixer } from "./sound/SoundMixer";
import { useSoundInputs } from "./sound/inputs";
import { replayNow, useReplayKeeper } from "./cameras/replay";
import { CameraBar } from "./cameras/CameraBar";
import { CameraSetupDialog } from "./cameras/CameraSetup";
import { CameraStage } from "./cameras/CameraStage";
import { screenCamera, useCameraSetup } from "./cameras/setup";
import type { ThemeRow } from "./theme/types";
import { Palette, type PaletteCommand } from "./features/commands/Palette";
import { ContextMenu, SchedulePane, SlideGrid, itemTitle, liveRow, sameItem, themeIdOf } from "./features/service/panes";
import { AdvanceBar, AdvanceDialog, nextItem, useAdvance } from "./features/service/Advance";
import { useScheduleUndo } from "./features/service/scheduleUndo";
import { RunOfShow } from "./features/service/RunOfShow";
import { AnnouncementEditor } from "./features/editors/AnnouncementEditor";
import { LibraryDock, type LibTab } from "./features/library/LibraryDock";
import { SlideList } from "./features/service/SlideList";
import type { Deck, OldScripture } from "./api";
import { outputLabel, useLive, ROLE_NAMES, type OutputView } from "./live/outputs";
import { Settings } from "./features/editors/Settings";
import { onLibraryDamaged, settled as answered, wasRefused } from "./api";
import { Gap } from "./ui/Gap";
import { setInService } from "./inService";
import { UnsavedHere } from "./unsaved";
import { OutputOptions } from "./features/editors/OutputOptions";
import { actionFor, usePrefs } from "./ui/prefs";

// The service window (design brief §3). Schedule is the sidebar; Library, Preview
// and Live are the work surface. Selection, typing, tabs and resizing never touch
// public output: only labelled service controls, their scoped shortcuts, and the
// Live pane do.

interface Loaded {
  item: ProgramItem;
  slides: Slide[];
  caption: string | null;
  media?: MediaItem | null;
}

type Tab = { id: "service" } | { id: "themes" } | { id: "settings" } | { id: "canvas"; role?: string } | { id: "squeeze"; squeezeId: number | null } | { id: "camlayout"; layoutId: number | null } | { id: "titles"; request: TitleRequest; n: number } | { id: "song"; songId: number | null; /** a song kept in the service only (songId 0): which one */ own?: string } | { id: "ann"; deckId: number | null; template: Deck | null };

const MEDIA_SLIDE: Slide = { label: "Media", occurrence: 0, first_key: 0, last_key: 0, primary: [], second: [] };

/** What a tab has open: another song in the song tab is another editor. */
const tabKey = (t: Tab) =>
  t.id === "canvas" ? `canvas:${t.role ?? "main"}` : t.id === "squeeze" ? `squeeze:${t.squeezeId}` : t.id === "camlayout" ? `camlayout:${t.layoutId}` : t.id === "titles" ? `titles:${t.n}` : t.id === "song" ? `song:${t.songId}:${t.own ?? ""}` : t.id === "ann" ? `ann:${t.deckId}-${t.template?.title ?? ""}` : t.id;

const tabName = (t: Tab) =>
  t.id === "service" ? "Service" : t.id === "themes" ? "Themes" : t.id === "settings" ? "Settings" : t.id === "canvas" ? "Screen canvas" : t.id === "squeeze" ? "Squeeze back" : t.id === "camlayout" ? "Camera layout" : t.id === "titles" ? "Titles" : t.id === "ann" ? "Announcements" : t.songId == null ? "New song" : "Song editor";

function isTyping(el: EventTarget | null) {
  const t = el as HTMLElement | null;
  return !!t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable);
}

/** Items taken out, back where they were: after the item each one followed; what changed since stays. */
export function putBack(before: ProgramItem[], now: ProgramItem[]): ProgramItem[] {
  const out = [...now];
  before.forEach((it, i) => {
    if (out.includes(it)) return;
    let at = 0;
    for (let k = i - 1; k >= 0; k--) {
      const p = out.indexOf(before[k]);
      if (p >= 0) {
        at = p + 1;
        break;
      }
    }
    out.splice(at, 0, it);
  });
  return out;
}

// ---------- UI theme: Dark, Light or Follow Windows ----------

type UiTheme = "dark" | "light" | "system";
function applyUiTheme(t: UiTheme) {
  const dark = t === "dark" || (t === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  // the Windows title bar and Mica follow the app
  void api.setWindowLook(dark).catch(() => {});
  // and so do the phone remotes
  void api.setSetting("ui_theme", dark ? "dark" : "light").catch(() => {});
}
function useUiTheme(): [UiTheme, (t: UiTheme) => void] {
  const [t, setT] = useState<UiTheme>(() => (localStorage.getItem("wp-ui-theme") as UiTheme) || "dark");
  useEffect(() => {
    applyUiTheme(t);
    localStorage.setItem("wp-ui-theme", t);
    if (t !== "system") return;
    const mq = matchMedia("(prefers-color-scheme: dark)");
    const f = () => applyUiTheme("system");
    mq.addEventListener("change", f);
    return () => mq.removeEventListener("change", f);
  }, [t]);
  return [t, setT];
}

/** How big the cards of the service window are. */
interface Sizes {
  /** px */
  schedule: number;
  /** Preview's share of the room beside Live, 0 to 1 */
  split: number;
  /** the upper row, % */
  top: number;
  /** px; null: as wide as the service order */
  backgrounds: number | null;
  /** the picture under Preview, and the screens under Live: height in px; null: the usual */
  previewPic: number | null;
  livePics: number | null;
  /** the titles card: px, and whether it is open (null: on a wide window) */
  titles: number;
  titlesOpen: boolean | null;
}
const readSizes = (key: string): Sizes => {
  try {
    return { ...SIZES, ...JSON.parse(localStorage.getItem(key) ?? "{}") };
  } catch {
    return SIZES;
  }
};

function useWidth(ref: React.RefObject<HTMLElement>) {
  const [w, setW] = useState(1440);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    setW(el.clientWidth);
    return () => ro.disconnect();
  }, [ref]);
  return w;
}

// ---------- the window ----------

/** "5" → 300, "4:30" → 270, "" → null (none); anything else: undefined. */
function parseLength(t: string): number | null | undefined {
  const x = t.trim().replace(/\s*(min|m|minutes?)\.?$/i, "");
  if (!x) return null;
  const m = /^(\d{1,3})(?::(\d{1,2}))?$/.exec(x) ?? /^(\d{1,3})[.,](\d)$/.exec(x);
  if (!m) return undefined;
  const secs = Number(m[1]) * 60 + (m[2] ? (x.includes(":") ? Number(m[2]) : Number(m[2]) * 6) : 0);
  return secs > 0 ? secs : null;
}

/** A starting guess for an item's length. */
function typicalLength(it: ProgramItem): number {
  switch (it.kind) {
    case "song":
      return 240;
    case "scripture":
      return 180;
    case "announcement":
      return 120;
    case "web":
      return 120;
    default:
      return 60;
  }
}

type Recovered = { schedule_id: number | null; item_idx: number; slide_idx: number; mode?: "live" | "logo" | "clear"; age_secs?: number; item?: ProgramItem | null };

/** What was live: the item saved with it, else (older versions) by its place in the service. */
function recoveredItem(r: Recovered, schedule: ProgramItem[], serviceId: number | null): ProgramItem | null {
  if (r.item) return r.item;
  if (serviceId == null || (r.schedule_id != null && r.schedule_id !== serviceId)) return null;
  return schedule[r.item_idx] ?? null;
}

/** The panes' first share of the height: more on a short laptop screen, where slides are tight. */
const EW_TOP = window.innerHeight < 820 ? 64 : 58;
const SIZES: Sizes = { schedule: 240, split: 0.5, top: EW_TOP, backgrounds: null, previewPic: null, livePics: null, titles: 260, titlesOpen: null };

/** A small popover in the Live tools row (Words, Stage): Esc or a click outside closes it. */
function LivePop({ label, on, title, keep, children }: { label: string; on?: boolean; title: string; keep?: boolean; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <span className="livepop">
      <button data-opens-popover className={`wp-btn wp-btn--quiet ${on ? "is-on" : ""}`} aria-expanded={open} onClick={() => setOpen((x) => !x)} title={title}>
        {label} <Icon name="caret" />
      </button>
      {keep ? (
        // stays mounted (a track keeps playing); only shown while open
        // opens downward, over the monitor, so the slides stay clickable while it records
        <div className="livepop__box livepop__box--down" role="dialog" hidden={!open}>
          {open && <LivePopCloser onClose={() => setOpen(false)} />}
          {children}
        </div>
      ) : (
        open && (
          <LivePopBox onClose={() => setOpen(false)}>
            <strong className="livepop__title">{label}</strong>
            {children}
          </LivePopBox>
        )
      )}
    </span>
  );
}

/** Esc or a click outside the open box closes it (for a box that stays mounted). */
function LivePopCloser({ onClose }: { onClose: () => void }) {
  const ref = useDismiss<HTMLSpanElement>(onClose);
  useBesideLive(ref);
  // the box is this marker's parent: clicks inside it do not close it
  return <span ref={(el) => ((ref as React.MutableRefObject<HTMLSpanElement | null>).current = (el?.parentElement as HTMLSpanElement) ?? null)} hidden />;
}

function LivePopBox({ onClose, children }: { onClose: () => void; children: React.ReactNode }) {
  const ref = useDismiss<HTMLDivElement>(onClose);
  useBesideLive(ref);
  return (
    <div ref={ref} className="livepop__box" role="dialog">
      {children}
    </div>
  );
}

/** The Tools menu's box: Esc or a click outside closes it (Esc does not reach Blank), as
 *  does choosing a button in it. */
function ToolsPop({ onClose, children }: { onClose: () => void; children: React.ReactNode }) {
  const ref = useDismiss<HTMLDivElement>(onClose);
  return (
    <div ref={ref} className="tools-menu__pop" role="menu" onClick={(e) => (e.target as HTMLElement).closest("button") && onClose()}>
      {children}
    </div>
  );
}

/** A crash moments ago (the app was running in the last 10 minutes): put it back by itself. */
const recentCrash = (r: { age_secs?: number }) => (r.age_secs ?? Infinity) <= 600;

export function Control() {
  const { live, roles, view } = useLive();
  const [uiTheme, setUiTheme] = useUiTheme();
  const [prefs] = usePrefs();
  // Rehearsal: a simulator labelled Rehearsal; nothing reaches the screens (brief §6)
  const [rehearsal, setRehearsal] = useState(false);
  const [reh, setReh] = useState<{ item: ProgramItem; slides: Slide[]; caption: string | null; media?: MediaItem | null; slide_idx: number; mode: Mode } | null>(null);
  const [tabs, setTabs] = useState<Tab[]>([{ id: "service" }]);
  const [activeTab, setActiveTab] = useState<Tab["id"]>("service");
  const [schedule, setSchedule] = useState<ProgramItem[]>([]);
  const [selected, setSelected] = useState<number | null>(null);
  const [preview, setPreview] = useState<Loaded | null>(null);
  const [previewIdx, setPreviewIdx] = useState(0);
  const [libTab, setLibTab] = useState<LibTab>("songs");
  const [, setSourceTab] = useState<"schedule" | "library">("schedule");
  const [, setCompactTask] = useState<"schedule" | "library" | "preview">("preview");
  // one short line; anything longer (an import's list of songs) under Details
  const [notice, setNotice] = useState<{ text: string; bad?: boolean; action?: { label: string; run: () => void }; details?: string[] } | null>(null);
  const [noticeOpen, setNoticeOpen] = useState(false);
  useEffect(() => setNoticeOpen(false), [notice]);
  // a plain message goes by itself after a while; a problem, or one with a choice, stays
  useEffect(() => {
    if (!notice || notice.bad || notice.action || noticeOpen) return;
    const t = window.setTimeout(() => setNotice(null), 9000);
    return () => window.clearTimeout(t);
  }, [notice, noticeOpen]);
  // Esc puts it away (before anything else Esc does)
  useEffect(() => {
    if (!notice) return;
    const k = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || document.querySelector("[role=dialog]")) return;
      e.preventDefault();
      e.stopPropagation();
      setNotice(null);
    };
    window.addEventListener("keydown", k, true);
    return () => window.removeEventListener("keydown", k, true);
  }, [notice]);
  const [layer, setLayer] = useState<null | "palette" | "outputs" | "import" | "backups" | "profiles" | "service" | "timer" | "alert" | "music" | "sound" | "camera" | "preservice" | "offering" | "outline" | "record" | "lyrics" | "replace" | "outputs" | "dashboard" | "props" | "squeeze" | "macros" | "package-export" | "package-import" | "lectionary" | "pco" | "shortcuts">(null);
  const music = useMusic();
  const [profile, setProfile] = useState({ slug: "default", name: "" });
  const [libraryVersion, setLibraryVersion] = useState(0);
  // several changes in a row (an import, a batch) are one
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined;
    const soon = () => (clearTimeout(t), (t = setTimeout(() => setLibraryVersion((v) => v + 1), 200)));
    window.addEventListener("wp-library-changed", soon);
    return () => (clearTimeout(t), window.removeEventListener("wp-library-changed", soon));
  }, []);
  const [themeRows, setThemeRows] = useState<ThemeRow[]>([]);
  const [stageNote, setStageNote] = useState("");
  const [advanceAfterLive, setAdvanceAfterLive] = useState(false);
  // ---------- scripture recognition (experimental; never goes live on its own) ----------
  const [speech, setSpeech] = useState<SpeechStatus | null>(null);
  const [speechCfg, setSpeechCfg] = useState({ engine: "vosk", mic: "", refsOnly: true });
  const [transcriptOpen, setTranscriptOpen] = useState(false);
  // short messages from other parts (Settings switching the speech engine)
  useEffect(() => {
    const f = (e: Event) => say(String((e as CustomEvent).detail));
    window.addEventListener("wp-toast", f);
    return () => window.removeEventListener("wp-toast", f);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // go live once the item is in Preview: from slide idx, or from the slide labelled start
  // (a verse "3:16" in a whole chapter)
  const pendingLive = useRef<{ item: ProgramItem; idx: number; start?: string } | null>(null);
  const [notes, setNotes] = useState<PulpitNote[]>([]);
  useEffect(() => {
    const load = () =>
      api
        .getSettings()
        .then((x) => setSpeechCfg({ engine: x.speech_engine || "whisper", mic: x.speech_mic || "", refsOnly: x.speech_refs_only !== "false" }))
        .catch(() => {});
    load();
    let stop = () => {};
    let stopGone = false;
    onSettingsChanged(load).then((u) => (stopGone ? u() : (stop = u)));
    return () => ((stopGone = true), stop());
  }, []);
  useEffect(() => {
    let alive = true;
    // only store what changed: a fresh object every 0.7 s redrew the whole window
    let lastSpeech = "";
    let lastNotes = "";
    const tick = () => {
      api
        .speechStatus()
        .then((s) => {
          const k = JSON.stringify(s);
          if (alive && k !== lastSpeech) (lastSpeech = k), setSpeech(s);
        })
        .catch(() => {});
      api
        .pulpitNotes()
        .then((n) => {
          const k = JSON.stringify(n);
          if (alive && k !== lastNotes) (lastNotes = k), setNotes(n);
        })
        .catch(() => {});
    };
    tick();
    const t = setInterval(tick, 700);
    return () => ((alive = false), clearInterval(t));
  }, []);
  useEffect(() => {
    const load = () => api.getSettings().then((x) => setAdvanceAfterLive(x.advance_after_go_live === "true")).catch(() => {});
    load();
    let stop = () => {};
    let stopGone = false;
    onSettingsChanged(load).then((u) => (stopGone ? u() : (stop = u)));
    return () => ((stopGone = true), stop());
  }, []);
  const [service, setService] = useState<Omit<Schedule, "items"> | null>(null);
  const [saved, setSaved] = useState<"saved" | "saving" | "failed" | null>(null);
  const [lastBackup, setLastBackup] = useState<string | null>(null);
  const [quick, setQuick] = useState("");
  // the pre-service check runs as soon as its panel opens from "Check before the service"
  const [checkNow, setCheckNow] = useState(false);
  // what the check found, kept with the item itself: it moves with it, and a changed item is
  // a new one that has not been checked
  const [wrong, setWrong] = useState<Map<ProgramItem, string>>(new Map());
  const squeezes = useSqueezes();
  const camSetup = useCameraSetup();
  const [camBar, setCamBarNow] = useState(() => localStorage.getItem("wp-cameras-row") === "open");
  const setCamBar = (on: boolean) => (setCamBarNow(on), localStorage.setItem("wp-cameras-row", on ? "open" : "closed"));
  const [canvasCameras, setCanvasCameras] = useState<{ label: string; device_id: string }[]>([]);
  useEffect(() => {
    if (layer !== "dashboard") return;
    api
      .outputConfigs()
      .then((cs) => setCanvasCameras([...cs.filter((c) => c.look === "canvas").flatMap((c) => c.canvas?.views ?? []), ...squeezes.flatMap((q) => q.canvas.views)].flatMap((v) => (v.content.kind === "camera" && v.content.device_id ? [{ label: v.content.label, device_id: v.content.device_id }] : []))))
      .catch(() => setCanvasCameras([]));
  }, [layer]);
  const loadedItems = useRef<string>("[]");
  const songSearch = useRef<HTMLInputElement>(null);
  const refInput = useRef<HTMLInputElement>(null);
  const quickInput = useRef<HTMLInputElement>(null);
  const liveSurface = useRef<HTMLDivElement>(null);
  const shell = useRef<HTMLDivElement>(null);
  const width = useWidth(shell);
  // the layout: service order width, preview/live split and top height, per profile
  const wide = width >= 1100;
  const ewRef = useRef<HTMLDivElement>(null);
  const ewKey = `wp-ew:${profile.slug}`;
  const [ew, setEw] = useState<Sizes>(() => readSizes(ewKey));
  // each profile keeps its own sizes
  useEffect(() => setEw(readSizes(ewKey)), [ewKey]);
  // a small laptop keeps the room for the songs until the operator opens it
  const titlesOpen = ew.titlesOpen ?? width >= 1440;
  const saveEw = (p: Partial<Sizes>) => {
    const v = { ...ew, ...p };
    // backgrounds as wide as the service order: they stay together from then on
    if (v.backgrounds != null && Math.abs(v.backgrounds - v.schedule) < 2) v.backgrounds = null;
    setEw(v);
    localStorage.setItem(ewKey, JSON.stringify(v));
  };
  const sizeVars = (v: Sizes) => ({ "--ew-s": `${v.schedule}px`, "--ew-p": `${v.split}`, "--ew-q": `${1 - v.split}`, "--ew-t": `${v.top}%`, "--ew-b": `${v.backgrounds ?? v.schedule}px`, "--ew-tt": `${v.titles}px`, "--ew-pic": `${v.previewPic ?? 0}px`, "--ew-scr": `${v.livePics ?? 0}px` });
  /** While a gap is held only the drawing follows it; it is kept on letting go. */
  const showEw = (p: object | null) => {
    const v = { ...ew, ...p };
    const el = ewRef.current;
    if (!el) return;
    Object.entries(sizeVars(v)).forEach(([k, x]) => el.style.setProperty(k, x));
    // the pictures' own usual size until somebody chose one
    el.toggleAttribute("data-pic", !!v.previewPic);
    el.toggleAttribute("data-scr", !!v.livePics);
  };
  /** The strip at the foot of Preview or Live, pulled up for bigger pictures. */
  const stripGap = (side: "preview" | "live") => {
    const [key, pane, pic] = side === "preview" ? (["previewPic", "Preview", ".ew-out__mon"] as const) : (["livePics", "Live", ".scr :is(.ew-out__mon, .scr__pick)"] as const);
    return (
      <Gap
        axis="y"
        label={side === "preview" ? "Resize the preview picture" : "Resize the screens under Live"}
        {...gap}
        back={() => saveEw({ [key]: null })}
        begin={() => {
          const box = ewRef.current?.querySelector<HTMLElement>(`.ew-pane[aria-label="${pane}"]`);
          const from = box?.querySelector(pic)?.getBoundingClientRect().height ?? 80;
          // the slides above keep half the card
          const most = (box?.clientHeight ?? 500) * 0.5;
          return (d) => ({ [key]: Math.round(within(from - d, 48, most)) });
        }}
      />
    );
  };
  const ewWidth = (what: string) => ewRef.current?.querySelector(what)?.getBoundingClientRect().width ?? 0;
  const within = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(Math.max(lo, hi), n));
  const gap = { show: showEw, keep: (v: object) => saveEw(v) };
  const panes = { reset: () => (localStorage.removeItem(ewKey), setEw(SIZES)) };
  // Preview and Live each keep their own list/pictures choice
  const [previewView, setPreviewViewRaw] = useState<SlideShow>(() => (localStorage.getItem("wp-preview-view") as SlideShow) || (localStorage.getItem("wp-slide-view") as SlideShow) || "list");
  const [liveView, setLiveViewRaw] = useState<SlideShow>(() => (localStorage.getItem("wp-live-view") as SlideShow) || (localStorage.getItem("wp-slide-view") as SlideShow) || "list");
  const setPreviewView = (v: SlideShow) => (setPreviewViewRaw(v), localStorage.setItem("wp-preview-view", v));
  const setLiveView = (v: SlideShow) => (setLiveViewRaw(v), localStorage.setItem("wp-live-view", v));

  const state = live?.state;
  const soundInputs = useSoundInputs(state, camSetup);
  useReplayKeeper(camSetup);
  const replayRef = useRef(() => {});
  replayRef.current = () => {
    if (rehearsal) return say("Rehearsal is on: the cameras stay as they are.", true);
    const on = state?.camera?.clip;
    void (on ? api.cameraTake(on.back ?? null) : replayNow(camSetup, state ?? null)).catch((e) => say(String(e instanceof Error ? e.message : e), true));
  };
  const liveSlides = live?.slides ?? [];

  // ---------- macros (as ProPresenter): several actions in order ----------
  const stateRef = useRef(state);
  stateRef.current = state;
  const runMacro = useCallback(async (m: Macro) => {
    let props = [...(stateRef.current?.props ?? [])];
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
    try {
      for (const a of m.actions) {
        const v = a.value;
        switch (a.kind) {
          case "blank":
          case "logo":
          case "clear":
            await api.setMode(a.kind);
            break;
          case "resume":
            await api.setMode("live");
            break;
          case "media_off":
          case "media_on":
            await api.setMediaOff(a.kind === "media_off");
            break;
          case "prop_on":
            props = [...props.filter((x) => x !== Number(v)), Number(v)];
            await api.setProps(props);
            break;
          case "prop_off":
            props = props.filter((x) => x !== Number(v));
            await api.setProps(props);
            break;
          case "title_on": {
            const { id, line } = (v as { id?: number; line?: string } | null) ?? {};
            const t = (await api.titlesList()).find((x) => x.id === id);
            const row = t?.fields.length ? t.rows.find((r) => lineName(t, r) === line) : [];
            if (!t || !row) throw new Error(`“${line || "The title"}” is no longer in the titles. Edit this macro.`);
            await api.setTitle(t.id, row);
            break;
          }
          case "title_off":
            await api.setTitle(null);
            break;
          case "camera_on": {
            const c = (v as { source?: string; how?: CameraHow } | null) ?? {};
            if (c.source) await api.cameraTake(c.source, c.how);
            break;
          }
          case "camera_off":
            await api.cameraTake(null);
            break;
          case "sweep":
            // comes back when it covers the screens: the next steps change behind it
            await api.sweepPlay();
            break;
          case "squeeze_on":
            if (Number(v)) await api.setSqueeze(Number(v));
            break;
          case "squeeze_off":
            await api.setSqueeze(null);
            break;
          case "props_clear":
            props = [];
            await api.setProps([]);
            break;
          case "next_item":
          case "previous_item":
            menuRef.current(a.kind === "next_item" ? "live.nextitem" : "live.previousitem");
            await sleep(400);
            break;
          case "countdown":
            await api.timerStart("Starting in", "countdown", `${Number(v) || 5}:00`, "corner", true);
            break;
          case "timer_stop":
            await api.timerControl("stop");
            break;
          case "music_play":
            await api.musicPlay(null);
            break;
          case "music_stop":
            await api.musicStop();
            break;
          case "look": {
            const t = v as { role?: string; look?: string };
            if (t?.role) {
              const c = await api.outputConfig(t.role);
              await api.saveOutputConfig({ ...c, look: t.look ?? "full" });
            }
            break;
          }
          case "clear_group":
            if (typeof v === "string" && v) await runClearGroup(v);
            break;
          case "look_preset":
            if (typeof v === "string" && v) await applyLook(v);
            break;
          case "clear_all":
            props = [];
            await api.clearAll();
            break;
          case "wait":
            await sleep(Math.min(60, Number(v) || 2) * 1000);
            break;
        }
      }
      say(`Ran “${m.name}”.`);
    } catch (e) {
      say(`“${m.name}” stopped: ${String(e instanceof Error ? e.message : e)}`, true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const runMacroRef = useRef<(id: number) => Promise<void>>(async () => {});
  const runMacroId = useCallback(async (id: number) => {
    const m = (await api.macrosList()).find((x) => x.id === id);
    if (m) await runMacro(m);
    else say(`There is no macro number ${id}.`, true);
  }, [runMacro]);
  runMacroRef.current = runMacroId;

  // ---------- slide actions: a macro when a slide goes live ----------
  const slideKey = (it: ProgramItem | null | undefined, slides: Slide[], i: number): [string, number, string] | null => {
    // a song kept in the service only has no number of its own to hang actions on
    if (it?.kind === "song" && it.song_id !== 0) return ["song", it.song_id, slides[i]?.label ?? ""];
    if (it?.kind === "announcement") return ["announcement", it.presentation_id, String(i + 1)];
    return null;
  };
  const [liveActions, setLiveActions] = useState<Map<string, number>>(new Map());
  const [previewActions, setPreviewActions] = useState<Map<string, number>>(new Map());
  const liveItemKey = live?.item ? JSON.stringify(slideKey(live.item, [], 0)?.slice(0, 2) ?? null) : "";
  useEffect(() => {
    const k = slideKey(live?.item, [], 0);
    if (!k) return void setLiveActions(new Map());
    api.slideActions(k[0], k[1]).then((l) => setLiveActions(new Map(l))).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveItemKey]);
  const fired = useRef("");
  useEffect(() => {
    if (!state || state.mode !== "live" || rehearsal) return;
    const k = slideKey(live?.item, liveSlides, state.slide_idx);
    const id = k && liveActions.get(k[2]);
    const mark = `${liveItemKey}:${state.slide_idx}`;
    if (id && fired.current !== mark) {
      fired.current = mark;
      void runMacroId(id);
    } else if (!id) fired.current = mark;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state?.slide_idx, state?.mode, liveItemKey, liveActions]);
  const [slideMenu, setSlideMenu] = useState<{ x: number; y: number; i: number } | null>(null);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [exportIds, setExportIds] = useState<number[] | null>(null);
  // after a power cut: what was on the screens, to pick up again
  const [recovery, setRecovery] = useState<Recovered | null>(null);
  useEffect(() => {
    api.recoveryInfo().then(setRecovery).catch(() => {});
    // where everything is, when that changed since last time
    api
      .dataFolder()
      .then((d) => {
        if (d.news?.[0] === "moved") setNotice({ text: `Your songs, themes, media and backups are now in a folder you can find: ${d.news[1]}`, action: { label: "Open the folder", run: () => void api.dataFolderOpen() } });
        if (d.news?.[0] === "missing") void tell(`Your library is in ${d.news[1]}, and that folder is not there now.\n\nConnect the drive and start the app again. What is open now is not your library.`);
      })
      .catch(() => {});
  }, []);
  // the live song's languages, for the language switch
  const [liveLangs, setLiveLangs] = useState<string[]>([]);
  const liveSongId = live?.item?.kind === "song" ? live.item.song_id || null : null;
  useEffect(() => {
    if (liveSongId == null) return void setLiveLangs([]);
    api.getSong(liveSongId).then((d) => setLiveLangs(d.lyrics.map((l) => l.lang))).catch(() => setLiveLangs([]));
  }, [liveSongId]);
  // where the Preview media controls go (under the monitor)
  const [previewBar, setPreviewBar] = useState<HTMLDivElement | null>(null);
  // the languages chosen last for a song in three or more (they carry on to the next such songs)
  const [langPick, setLangPick] = useState<string[] | null>(null);
  useEffect(() => {
    api
      .getSettings()
      .then((x) => {
        try {
          const v: unknown = x.song_lang_pick ? JSON.parse(x.song_lang_pick) : null;
          setLangPick(Array.isArray(v) ? v.filter((l): l is string => typeof l === "string") : null);
        } catch {
          setLangPick(null);
        }
      })
      .catch(() => {});
  }, []);
  // the previewed song's languages, for the Preview chooser
  const [previewHave, setPreviewHave] = useState<string[]>([]);
  const previewSongId = preview?.item?.kind === "song" ? preview.item.song_id || null : null;
  useEffect(() => {
    if (previewSongId == null) return void setPreviewHave([]);
    api.getSong(previewSongId).then((d) => setPreviewHave(d.lyrics.map((l) => l.lang))).catch(() => setPreviewHave([]));
  }, [previewSongId]);
  const previewItemKey = preview?.item ? JSON.stringify(slideKey(preview.item, [], 0)?.slice(0, 2) ?? null) : "";
  useEffect(() => {
    const k = slideKey(preview?.item, [], 0);
    if (!k) return void setPreviewActions(new Map());
    api.slideActions(k[0], k[1]).then((l) => setPreviewActions(new Map(l))).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [previewItemKey]);
  const [macroList, setMacroList] = useState<Macro[]>([]);
  const main = view("main");
  const [screensOn, screensPower] = useScreensOn();
  // an output set to "NDI Stream" has no window: say so instead of "No main display"
  const [mainNdi, setMainNdi] = useState(false);
  useEffect(() => {
    const load = () => api.outputConfig("main").then((c) => setMainNdi(!!c.ndi)).catch(() => {});
    load();
    let stop = () => {};
    let stopGone = false;
    onOutputConfigChanged(() => load()).then((u) => (stopGone ? u() : (stop = u)));
    return () => ((stopGone = true), stop());
  }, []);
  const mainLabel = mainNdi ? `Main: NDI stream${state?.mode && state.mode !== "live" ? ` (${state.mode})` : ""}` : outputLabel(main, state?.mode);
  const coreLatched = !!live?.item && !!state && state.mode !== "live";
  const latched = rehearsal ? !!reh && reh.mode !== "live" : coreLatched;
  const held = live?.held ?? [];
  // like EasyWorship, Go live works with no projector too (it shows in Live)
  // Go live always works: from Blank, Logo, Clear or a restart it brings the screens back
  // with the new item (as EasyWorship and FreeShow do); Resume returns without changing it.
  const canGoLive = !!preview;

  const say = (text: string, bad = false) => setNotice({ text, bad });
  // a button whose request was refused and that has no words of its own for it: say why here,
  // rather than do nothing (the same words at most once in ten seconds)
  useEffect(() => {
    const told = new Map<string, number>();
    const f = (e: PromiseRejectionEvent) => {
      if (!wasRefused(e.reason)) return;
      const text = String(e.reason instanceof Error ? e.reason.message : e.reason);
      if (Date.now() - (told.get(text) ?? -1e9) < 10_000) return;
      told.set(text, Date.now());
      setNotice({ text, bad: true });
    };
    window.addEventListener("unhandledrejection", f);
    return () => window.removeEventListener("unhandledrejection", f);
  }, []);
  // the service bar is one row. When its buttons do not fit, first the plain ones keep only
  // their icon, then the layers too; only a very small window gets a second row (measured, so
  // it keeps working as buttons are added)
  const barRef = useRef<HTMLElement | null>(null);
  const needs = useRef<number[]>([]);
  const [tight, setTight] = useState(0);
  useLayoutEffect(() => {
    const bar = barRef.current;
    if (!bar) return;
    if (tight < 3 && bar.scrollWidth > bar.clientWidth + 1) {
      needs.current[tight] = bar.scrollWidth;
      setTight(tight + 1);
    } else if (tight > 0 && needs.current[tight - 1] && bar.clientWidth >= needs.current[tight - 1] + 12) {
      setTight(tight - 1);
    }
    // the panels that hang below the bar start under it, over Preview: never over Go live
    const top = shell.current?.querySelector(".wp-work")?.getBoundingClientRect().top;
    if (top) shell.current!.style.setProperty("--wp-under-bar", `${Math.round(top) + 4}px`);
    const live = shell.current?.querySelector('.ew-pane[aria-label="Live"]')?.parentElement?.getBoundingClientRect().width;
    shell.current?.style.setProperty("--wp-live-w", `${Math.round(live ?? 0)}px`);
  });
  // the service being saved (kept apart from the screen state, which arrives later)
  const serviceIdRef = useRef<number | null>(null);
  const noticeRef = useRef(notice);
  noticeRef.current = notice;
  const run = useCallback(async <T,>(p: Promise<T>) => {
    // what was said before it is put away; what was said meanwhile stays (an item clicked and
    // deleted at once lost its Undo when the click's own work ended)
    const before = noticeRef.current;
    try {
      // anything still going after a moment shows on the bar
      const r = await busy(p);
      setNotice((n) => (n === before ? null : n));
      return r;
    } catch (e) {
      setNotice({ text: String(e instanceof Error ? e.message : e), bad: true });
      return undefined;
    }
  }, []);

  // ---------- service order, recovery, profiles ----------

  // A crash in the middle of the service (the app was running moments ago): what was on
  // the screens goes straight back, the same slide, Logo or Clear as it was. Hours later
  // (the next morning) the operator is asked instead.
  useEffect(() => {
    if (!recovery || !recentCrash(recovery) || rehearsal) return;
    const it = recoveredItem(recovery, schedule, service?.id ?? null);
    // the service order may still be opening: wait for it unless the item came saved
    if (!it) return;
    const r = recovery;
    setRecovery(null);
    void api.recoveryDismiss();
    void (async () => {
      await run(api.goLive(it, r.slide_idx));
      if (r.mode === "logo" || r.mode === "clear") await run(api.setMode(r.mode));
      const at = schedule.findIndex((x) => sameItem(x, it));
      if (at >= 0) setSelected(at);
      say(`Worship Presenter closed unexpectedly and started again: “${itemTitle(it)}”, slide ${r.slide_idx + 1}, is back on the screens.`);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recovery, service, schedule]);

  // an EasyWorship 7 schedule (.ewsx) becomes a new service here
  const openEws = async () => {
    const path = await pickEwsOpen();
    if (!path) return;
    const r = await run(api.importEws(path));
    if (!r) return;
    const today = isoDay();
    const created = await run(api.newSchedule(r.title, today, false, null));
    if (!created) return;
    await run(api.saveSchedule(created.id, r.items));
    openService({ ...created, items: r.items });
    setLibraryVersion((v) => v + 1);
    // opening a schedule does not add to the library: its new songs stay in this service,
    // with the schedule's words, until the operator chooses to add them
    const fresh = r.not_in_library.length;
    const details = [...r.not_in_library.map((t) => `“${t}”: not in your library (kept in this service with the schedule's words)`), ...r.notes];
    setNotice({
      text: `Opened “${r.title}” from EasyWorship: ${r.items.length} ${r.items.length === 1 ? "item" : "items"}.${fresh ? ` ${fresh === 1 ? "1 song is" : `${fresh} songs are`} not in your library.` : ""}`,
      details: details.length ? details : undefined,
      action: fresh ? { label: fresh === 1 ? "Add it to the library" : `Add the ${fresh} to the library`, run: () => void addServiceSongs() } : undefined,
    });
  };
  // songs kept in this service only (from an EasyWorship schedule) into the library
  const addServiceSongs = async (only?: number | number[]) => {
    const want = only == null ? null : new Set(Array.isArray(only) ? only : [only]);
    const items = await run(api.songsToLibrary(want == null ? scheduleRef.current : scheduleRef.current.map((it, i) => (want.has(i) ? it : ({ kind: "header", title: "" } as ProgramItem)))));
    if (!items) return;
    const merged = want == null ? items : scheduleRef.current.map((it, i) => (want.has(i) ? items[i] : it));
    const n = scheduleRef.current.filter((it, i) => it.kind === "song" && it.song_id === 0 && merged[i]?.kind === "song" && (merged[i] as { song_id: number }).song_id !== 0).length;
    // the songs' new numbers go into the steps kept for undo too
    const now = new Map(scheduleRef.current.map((it, i) => [it, merged[i]] as const));
    steps.follow((sc) => sc.map((it) => now.get(it) ?? it));
    setLibraryVersion((v) => v + 1);
    say(n === 1 ? "Added to your library." : `${n} songs added to your library.`);
  };
  // each save belongs to the service it was made in (`of` counts the services opened), so an
  // edit still waiting when another service opens is written to its own, never to the new one
  const waitingSave = useRef<{ json: string; items: ProgramItem[]; of: number; id: number | null } | null>(null);
  const madeFor = useRef<{ of: number; id: number } | null>(null);
  const retrySave = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const opened = useRef(0);
  const flushRef = useRef<() => Promise<void>>(async () => {});
  const openService = useCallback((sc: Schedule) => {
    // the last edit of the service that is open is written first
    void flushRef.current();
    opened.current++;
    serviceIdRef.current = sc.id;
    const { items: raw, plan, autos, ...meta } = sc;
    // each item's planned length rides on the item, so it moves with it
    const items = raw.map((it, i) => ({ ...it, ...(plan?.[i] ? { planned: plan[i] } : {}), ...(autos?.[i] ? { auto: autos[i] } : {}) }));
    loadedItems.current = JSON.stringify(items);
    setService(meta);
    setSchedule(items);
    setSelected(null);
    setSaved(null);
  }, []);

  const afterRestore = useCallback(() => {
    loadedItems.current = "[]";
    opened.current++;
    waitingSave.current = null; // it belongs to the library that was replaced
    serviceIdRef.current = null; // a new service: never save into the previous one
    setService(null);
    setSchedule([]);
    setPreview(null);
    setSaved(null);
    setLibraryVersion((v) => v + 1);
  }, []);

  const reopenLast = useCallback(() => {
    api.currentProfile().then(setProfile).catch(() => {});
    api.listBackups().then((b) => setLastBackup(b[0]?.taken ?? null)).catch(() => {});
    api
      .lastSchedule()
      .then((id) => (id != null ? api.openSchedule(id).then(openService) : undefined))
      .catch(() => {});
  }, [openService]);
  useEffect(() => reopenLast(), [reopenLast]);
  useEffect(() => {
    let a = () => {},
      b = () => {},
      gone = false;
    onLibraryRestored(afterRestore).then((u) => (gone ? u() : (a = u)));
    onProfileChanged(() => (afterRestore(), reopenLast())).then((u) => (gone ? u() : (b = u)));
    return () => ((gone = true), a(), b());
  }, [afterRestore, reopenLast]);

  // Autosave, one save at a time: edits made while a save is running wait for it, and only
  // the newest waiting change is written (an older save can never land after a newer one;
  // a new service is created once, however fast the edits come)
  const saveChain = useRef<Promise<void>>(Promise.resolve());
  const serviceId = serviceIdRef;
  if (service?.id != null) serviceId.current = service.id;
  const flushSave = useCallback(() => {
    clearTimeout(retrySave.current);
    saveChain.current = saveChain.current.then(async () => {
      const job = waitingSave.current;
      if (!job) return;
      waitingSave.current = null;
      const here = () => job.of === opened.current;
      try {
        if (here()) setSaved("saving");
        let id = job.id ?? (madeFor.current?.of === job.of ? madeFor.current.id : null);
        if (id == null) {
          const created = await api.newSchedule("Untitled service", isoDay(), false, null);
          const { items: _ignored, ...meta } = created;
          id = created.id;
          madeFor.current = { of: job.of, id };
          if (here()) (serviceId.current = id), setService(meta);
        }
        await api.saveSchedule(id, job.items);
        if (!here()) return;
        loadedItems.current = job.json;
        setSaved(waitingSave.current ? "saving" : "saved");
      } catch {
        if (!here()) return;
        // tried again by itself (the disk was busy, a drive slept): nothing typed is lost
        waitingSave.current ??= job;
        setSaved("failed");
        retrySave.current = setTimeout(() => void flushSave(), 4000);
      }
    });
    return saveChain.current;
  }, []);
  useEffect(() => {
    const json = JSON.stringify(schedule);
    if (json === loadedItems.current) return;
    if (service == null && schedule.length === 0) return;
    waitingSave.current = { json, items: schedule, of: opened.current, id: serviceId.current };
    const t = setTimeout(() => void flushSave(), 400);
    return () => clearTimeout(t);
  }, [schedule, service, flushSave]);
  flushRef.current = flushSave;
  useEffect(() => setInService(schedule), [schedule]);
  // closing the window right after an edit: write it now rather than lose it
  useEffect(() => {
    const now = () => void flushSave();
    window.addEventListener("beforeunload", now);
    return () => window.removeEventListener("beforeunload", now);
  }, [flushSave]);

  useEffect(() => {
    api.listThemes().then(setThemeRows).catch(() => {});
  }, [live?.theme_rev, activeTab]);

  // ---------- staging (never public) ----------

  // Two items clicked one after the other: whichever answers last, the one clicked last is
  // in Preview. And a Go live that waits for its item never outlives it: when the item
  // cannot be opened, or another one is chosen, it is forgotten (it must not go live later,
  // when somebody only looks at it).
  const loadNo = useRef(0);
  const load = useCallback(
    async (item: ProgramItem, start?: string) => {
      const mine = ++loadNo.current;
      const waits = pendingLive.current;
      if (waits && !sameItem(waits.item, item)) pendingLive.current = null;
      const ask = async <T,>(p: Promise<T>): Promise<T | undefined> => {
        const r = await run(p);
        if (mine !== loadNo.current) return undefined;
        if (r === undefined) pendingLive.current = null;
        return r;
      };
      // a heading in the service order has nothing to show
      if (item.kind === "header") return void (pendingLive.current = null);
      if (item.kind === "song" && item.langs?.length) {
        // languages chosen for this item: slides as Go live will make them
        const slides = await ask(api.previewItem(item));
        if (slides) setPreview({ item, slides, caption: item.title });
      } else if (item.kind === "song" && item.lyrics?.length) {
        // this service's own words
        const slides = await ask(api.previewSongDoc({ id: item.song_id, title: item.title, author: null, copyright: null, ccli: null, numbers: [], lyrics: item.lyrics, sequence: "", lines_per_slide: null }));
        if (slides) setPreview({ item, slides, caption: item.title });
      } else if (item.kind === "song") {
        const slides = await ask(api.previewSong(item.song_id, item.title));
        if (slides) setPreview({ item, slides, caption: item.title });
      } else if (item.kind === "announcement") {
        const slides = await ask(api.previewAnnouncement(item.presentation_id));
        if (slides) setPreview({ item, slides, caption: item.title });
      } else if (item.kind === "media") {
        const all = await ask(api.listMedia(null, ""));
        if (!all) return;
        const media = all.find((m) => m.id === item.media_id) ?? null;
        if (!media) pendingLive.current = null;
        if (!media) return void setNotice({ text: "That picture or video is no longer in the library.", bad: true });
        setPreview({ item, slides: [MEDIA_SLIDE], caption: item.title, media });
      } else if (item.kind === "web") {
        // a web page: shown in its own window over the main screen when live
        setPreview({ item, slides: [{ label: "Web page", occurrence: 0, first_key: 0, last_key: 0, primary: [item.title], second: [item.url] }], caption: item.title });
      } else {
        const r = await ask(api.previewScripture(item.reference, item.versions));
        if (r) {
          setPreview({ item, slides: r[0], caption: r[1] });
          // a whole chapter, positioned on the verse chosen
          const at = start ? slideForVerse(r[0], start) : 0;
          setPreviewIdx(Math.max(0, at));
          setCompactTask("preview");
          return;
        }
      }
      if (mine !== loadNo.current) return;
      setPreviewIdx(0);
      setCompactTask("preview");
    },
    [run],
  );

  // Recovery: after a restart the last live cue comes back into Preview, not onto the screens.
  const recovered = useRef(false);
  useEffect(() => {
    if (recovered.current || !live) return;
    recovered.current = true;
    if (live.item && live.state.mode !== "live") {
      const item = live.item;
      void load(item).then(() => say(`Recovered “${itemTitle(item)}” into Preview at ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}. The screens stay as they are until you choose Resume output or Go live.`));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live]);

  const setLook = (themeId: number | null) => {
    if (!preview || (preview.item.kind !== "song" && preview.item.kind !== "scripture")) return;
    const item = { ...preview.item, theme_id: themeId } as ProgramItem;
    setPreview({ ...preview, item });
    if (selected != null) setSchedule((sc) => sc.map((it, i) => (i === selected && sameItem(it, item) ? item : it)));
  };

  // the languages this song goes live in, chosen before it goes
  const setPreviewLangs = async (langs: string[]) => {
    if (!preview || preview.item.kind !== "song") return;
    const item = { ...preview.item, langs } as ProgramItem;
    setLangPick(langs);
    if (preview.item.song_id) void api.rememberSongLangs(preview.item.song_id, langs).catch(() => {});
    const slides = await run(api.previewItem(item));
    if (!slides) return;
    setPreview({ ...preview, item, slides });
    setPreviewIdx((i) => Math.min(i, Math.max(0, slides.length - 1)));
    if (selected != null) setSchedule((sc) => sc.map((it, i) => (i === selected && sameItem(it, item) ? item : it)));
  };

  // Preview's ‹ ›: past a chapter's last verse the next chapter follows (and back), as EasyWorship
  const previewStep = async (d: number) => {
    if (!preview) return;
    const n = preview.slides.length;
    const it = preview.item;
    if (it.kind === "scripture" && ((d > 0 && previewIdx >= n - 1) || (d < 0 && previewIdx <= 0))) {
      const near = await api.scriptureNeighbour(it.reference, it.versions[0] ?? "", d).catch(() => null);
      if (near) {
        // going back lands on the chapter's last verse
        const m = /(\d+):\d+-(\d+)$/.exec(near);
        await load({ ...it, reference: near }, d < 0 && m ? `${m[1]}:${m[2]}` : undefined);
        return;
      }
    }
    setPreviewIdx((i) => Math.max(0, Math.min(n - 1, i + d)));
  };

  // the selected row is its item: it stays the same one when others are added, moved or taken
  // out above it (Page Down would otherwise step over an item)
  const chosenItem = useRef<ProgramItem | null>(null);
  const chosenAt = useRef<number | null>(null);
  useEffect(() => {
    if (selected === chosenAt.current && selected != null && chosenItem.current && schedule[selected] !== chosenItem.current) {
      const at = schedule.indexOf(chosenItem.current);
      if (at >= 0) return void ((chosenAt.current = at), setSelected(at));
      if (selected >= schedule.length) return void ((chosenAt.current = null), (chosenItem.current = null), setSelected(null));
    }
    chosenAt.current = selected;
    chosenItem.current = selected != null ? schedule[selected] ?? null : null;
  }, [schedule, selected]);

  // Ctrl+Z in the service order
  const steps = useScheduleUndo(schedule, setSchedule, opened);
  const stepOrder = (back: boolean) => {
    const what = back ? steps.undo() : steps.redo();
    if (what) say(back ? `Undone: ${what}.` : `Done again: ${what}.`);
    return !!what;
  };
  const stepOrderRef = useRef(stepOrder);
  stepOrderRef.current = stepOrder;

  /** Taken out of the service order: one click brings it back. */
  const takeOut = (next: ProgramItem[]) => {
    const before = schedule;
    const gone = before.filter((x) => !next.includes(x));
    setSchedule(next);
    if (!gone.length || next.length >= before.length) return;
    const of = opened.current;
    setNotice({ text: gone.length === 1 ? `“${itemTitle(gone[0])}” was taken out of the service order.` : `${gone.length} items were taken out of the service order.`, action: { label: "Undo", run: () => void (of !== opened.current || (steps.justMade(next) ? steps.undo() : setSchedule((sc) => putBack(before, sc)))) } });
  };

  // ---------- transmission (explicit only) ----------

  // which row Go live was pressed for: a song may stand in the service twice
  const [sentRow, setSentRow] = useState<{ item: ProgramItem; at: number } | null>(null);
  const shownItem = rehearsal ? reh?.item : live?.item;
  const liveAt = liveRow(schedule, shownItem, sentRow);

  // items that go on by themselves
  const [autoFor, setAutoFor] = useState<number | null>(null);
  const goOn = useAdvance({
    items: schedule,
    at: rehearsal ? null : liveAt,
    sent: sentRow,
    live: rehearsal ? null : live ?? null,
    state: rehearsal ? null : state ?? null,
    onNext: async (next) => {
      // an item that cannot be opened (its picture is gone) does not stop the rest
      for (let n: number | null = next; n != null; n = nextItem(schedule, n)) {
        const item: ProgramItem = schedule[n];
        if (await run(api.goLive(item, 0))) {
          const at = n;
          setSentRow({ item, at });
          setSelected((s) => (s === liveAt ? at : s));
          if (n !== next) say(`“${itemTitle(schedule[next])}” could not be opened: “${itemTitle(item)}” went on instead.`, true);
          return;
        }
      }
    },
  });

  const goLive = useCallback(async (at?: number) => {
    if (!preview) return say("Nothing is in Preview. Click a song, a reading or a picture first, then send it.", true);
    const slideAt = at ?? previewIdx;
    const row = selected != null && sameItem(schedule[selected], preview.item) ? { item: schedule[selected], at: selected } : null;
    if (rehearsal) {
      setSentRow(row);
      setReh({ item: preview.item, slides: preview.slides, caption: preview.caption, media: preview.media, slide_idx: slideAt, mode: "live" });
      setTimeout(() => liveSurface.current?.focus(), 0);
      return;
    }
    const r = await run(api.goLive(preview.item, slideAt));
    if (r) setSentRow(row);
    // after Go live the keyboard drives Live (brief §6)
    if (r) setTimeout(() => liveSurface.current?.focus(), 0);
    // EasyWorship's "Advance schedule after Go Live": the next item comes into Preview
    if (r && advanceAfterLive && selected != null && sameItem(schedule[selected], preview.item) && selected + 1 < schedule.length) {
      const next = selected + 1;
      setSelected(next);
      void load(schedule[next]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preview, previewIdx, main.condition, latched, run, rehearsal, advanceAfterLive, selected, schedule]);

  /** The church's colours cross the screens, and the item changes behind them. */
  const goLiveSweep = async () => {
    if (preview && !rehearsal && !prefs.lowSpecUi) await api.sweepPlay().catch(() => {});
    await goLive();
  };

  // Blank, Logo and Clear are switches: pressed again, the words come back
  const toggleMode = (m: Mode) => setMode((rehearsal ? reh?.mode : state?.mode) === m ? "live" : m);
  const setMode = (m: Mode) => (rehearsal ? (setReh((r) => (r ? { ...r, mode: m } : r)), Promise.resolve(undefined)) : run(api.setMode(m)));
  const step = (d: number) => {
    if (!rehearsal) return void run(api.step(d));
    setReh((r) => (r && r.mode === "live" ? { ...r, slide_idx: Math.max(0, Math.min(r.slides.length - 1, r.slide_idx + d)) } : r));
  };
  const show = (i: number) => {
    if (!rehearsal) return void run(api.show(i));
    setReh((r) => (r && r.mode === "live" ? { ...r, slide_idx: i } : r));
  };

  const stepSchedule = useCallback(
    async (d: number) => {
      if (!schedule.length) return;
      // headings are stepped over
      let next = (selected ?? -1) + d;
      while (next >= 0 && next < schedule.length && schedule[next].kind === "header") next += d;
      if (next < 0 || next >= schedule.length) return;
      setSelected(next);
      await load(schedule[next]);
    },
    [schedule, selected, load],
  );

  // ---------- keyboard scopes (brief §6) ----------

  // (with the drawing itself, not a moment after: F5 at the instant a song came into Preview
  // still said that nothing was in it)
  useLayoutEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Ctrl+P prints the service order (the browser's own print is switched off)
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "p" && !e.shiftKey && !e.altKey) {
        e.preventDefault();
        return menuRef.current("file.print-order");
      }
      if (e.isComposing) return;
      const k = e.key;
      const typing = isTyping(e.target);
      // only what really covers the desk stops the keys: with Sound, Timer or Squeeze open
      // beside it, the arrows still turn the slides and F5 still goes live
      const overlay = layer === "palette" || layer === "shortcuts" || [...document.querySelectorAll("[aria-modal=true], .wp-scrim, .scrim")].some((x) => x.getClientRects().length > 0);
      if (e.ctrlKey && k.toLowerCase() === "k") {
        if (!overlay) e.preventDefault(), setLayer("palette");
        return;
      }
      if (k === "F5") {
        e.preventDefault(); // never reload the operator window
        // from a search box too: F5 types nothing
        if (e.repeat || overlay || activeTab !== "service") return;
        return void (e.shiftKey ? goLiveSweep() : goLive());
      }
      if (activeTab !== "service" || overlay) return;
      if (e.ctrlKey && k.toLowerCase() === "f") return e.preventDefault(), setLibTab("songs"), setSourceTab("library"), setCompactTask("library"), setTimeout(() => songSearch.current?.focus());
      if (e.ctrlKey && k.toLowerCase() === "g") return e.preventDefault(), setTimeout(() => quickInput.current?.focus());
      if (k === "F6") {
        e.preventDefault();
        const regions = [...document.querySelectorAll<HTMLElement>("[data-region]")];
        const i = regions.findIndex((r) => r.contains(document.activeElement));
        const next = regions[(i + (e.shiftKey ? -1 : 1) + regions.length) % regions.length];
        (next?.querySelector<HTMLElement>(".wp-live-surface, [tabindex='0'], input, button") ?? next)?.focus();
        return;
      }
      // ? : every shortcut on one page
      if (!typing && k === "?" && !e.ctrlKey && !e.altKey && !e.metaKey) return e.preventDefault(), setLayer("shortcuts");
      // a hymn number typed from anywhere goes into the quick box (not on the Live monitor,
      // where 1–9 jump to a verse); letters too when nothing has the focus ("MHB 12")
      const onLive = !!liveSurface.current && document.activeElement === liveSurface.current;
      const idle = !document.activeElement || document.activeElement === document.body;
      if (!typing && !onLive && !e.ctrlKey && !e.altKey && !e.metaKey && k.length === 1 && (/^[0-9]$/.test(k) || (idle && /^[a-z]$/i.test(k)))) {
        e.preventDefault();
        setQuickHits([]);
        setQuick(k);
        quickInput.current?.focus();
        return;
      }
      // Esc leaves the field and does nothing else (one key, one effect)
      if (typing) {
        if (k === "Escape") e.preventDefault(), (e.target as HTMLElement).blur();
        return;
      }
      // Ctrl+Z: the service order's last change. On the Live monitor it is the last Go live
      if (!onLive && (e.ctrlKey || e.metaKey) && !e.altKey && (k.toLowerCase() === "z" || k.toLowerCase() === "y")) {
        e.preventDefault();
        return void stepOrderRef.current(k.toLowerCase() === "z" && !e.shiftKey);
      }
      // Arrow and page keys drive Live from anywhere you are not typing (as in
      // EasyWorship); a held key still does not race through a hymn.
      const nav = ["ArrowRight", "ArrowLeft", "ArrowDown", "ArrowUp", "PageDown", "PageUp"].includes(k);
      const target = e.target as HTMLElement | null;
      // a list keeps the keys it uses itself: up and down in the service order; the rest go on
      // (after a click on an item, Page Down and the right arrow did nothing)
      const page = k === "PageDown" || k === "PageUp";
      const ownsArrows =
        !!target?.closest?.("input[type=radio], [role=slider], input[type=range]") ||
        (!page && !!target?.closest?.("[role=grid]")) ||
        ((k === "ArrowDown" || k === "ArrowUp") && !!target?.closest?.("[role=listbox]"));
      if (nav && !ownsArrows && !e.ctrlKey && !e.altKey && !e.metaKey) {
        if (e.repeat) return e.preventDefault();
        const map: Record<string, "next" | "previous" | "nextItem" | "previousItem"> = { ArrowRight: "next", ArrowDown: "next", ArrowLeft: "previous", ArrowUp: "previous", PageDown: "nextItem", PageUp: "previousItem" };
        const a = actionFor(prefs, k) ?? map[k];
        e.preventDefault();
        if (a === "next") return step(1);
        if (a === "previous") return step(-1);
        if (a === "nextItem") return void stepSchedule(1);
        if (a === "previousItem") return void stepSchedule(-1);
      }
      // Blank, Logo, Clear and the number keys only on the Live monitor itself, so a
      // stray letter elsewhere never changes the screens.
      if (!liveSurface.current || document.activeElement !== liveSurface.current) return;
      if (e.repeat) return e.preventDefault(); // a held key must not step through a hymn
      if (e.ctrlKey && k.toLowerCase() === "z") return e.preventDefault(), rehearsal ? undefined : void run(api.undoGoLive());
      if (e.ctrlKey || e.altKey || e.metaKey) return;
      const act = actionFor(prefs, k);
      if (act) {
        e.preventDefault();
        if (act === "next") return step(1);
        if (act === "previous") return step(-1);
        if (act === "nextItem") return void stepSchedule(1);
        if (act === "previousItem") return void stepSchedule(-1);
        return void toggleMode(act === "blank" ? "blank" : act === "logo" ? "logo" : "clear");
      }
      const slides = rehearsal ? reh?.slides ?? [] : liveSlides;
      if (/^[1-9]$/.test(k) && slides.length) {
        const idx = slides.findIndex((s) => s.occurrence === Number(k) - 1);
        if (idx >= 0) return e.preventDefault(), show(idx);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [goLive, liveSlides, layer, activeTab, run, stepSchedule, prefs, rehearsal, reh]);

  useEffect(() => {
    // the window appears once, complete: when the lists it starts with are filled, and drawn
    const drawn = performance.now();
    let filled = 0;
    void api
      .prepareMainWindow()
      .catch(() => {})
      .then(() => answered(1500))
      .then(() => {
        filled = performance.now();
        // a window nobody sees may get no animation frames: then it is shown without them
        if (document.hidden) return;
        return new Promise<void>((r) => (requestAnimationFrame(() => requestAnimationFrame(() => r())), setTimeout(r, 200)));
      })
      .then(() => {
        document.documentElement.dataset.boot = "done";
        document.querySelector(".boot")?.remove();
        return api.showMainWindow(`page: drawn ${Math.round(drawn)} ms, filled ${Math.round(filled)} ms, shown ${Math.round(performance.now())} ms`);
      })
      .catch(() => {});
    let stop = () => {},
      gone = false;
    void onLibraryDamaged(() => void tell("Your library file is damaged. It still opens, but songs or Bibles may be missing or stop working.\n\nGo to Settings, Import, backups and sync, and bring back the newest backup from before this. Until then, do not delete older backups.")).then((u) => (gone ? u() : (stop = u)));
    return () => ((gone = true), stop());
  }, []);

  // The menu under the app's icon: each choice runs the same action as the palette or a key.
  const [settingsPage, setSettingsPage] = useState<string | undefined>(undefined);
  useEffect(() => {
    const open = () => setLayer("offering");
    const outline = () => setLayer("outline");
    const lyrics = () => setLayer("lyrics");
    window.addEventListener("wp-lyrics", lyrics);
    const replace = () => setLayer("replace");
    window.addEventListener("wp-replace", replace);
    // the output dots open the dashboard (the output settings dialog is "outputs")
    const outputs = () => setLayer("dashboard");
    window.addEventListener("wp-outputs", outputs);
    const props = () => setLayer("props");
    window.addEventListener("wp-props", props);
    const squeeze = () => setLayer((l) => (l === "squeeze" ? null : "squeeze"));
    window.addEventListener("wp-squeeze", squeeze);
    const macros = () => setLayer("macros");
    window.addEventListener("wp-macros", macros);
    const songExport = (e: Event) => setExportIds((e as CustomEvent<number[]>).detail);
    window.addEventListener("wp-song-export", songExport);
    window.addEventListener("wp-offering", open);
    window.addEventListener("wp-outline", outline);
    return () => (window.removeEventListener("wp-squeeze", squeeze), window.removeEventListener("wp-offering", open), window.removeEventListener("wp-outline", outline), window.removeEventListener("wp-lyrics", lyrics));
  }, []);
  // a newer version: looked for at every start and every four hours while the app is open;
  // a look that failed (no internet yet) is tried again after ten minutes. Installed only
  // when the operator says, and never offered while something is live.
  const [update, setUpdate] = useState<{ version: string; notes: string | null } | null>(null);
  const updateLater = useRef<string | null>(null);
  useEffect(() => {
    let t: ReturnType<typeof setTimeout>;
    const look = async () => {
      let next = 4 * 3600_000;
      try {
        if (!(await api.updatesOn())) return; // this build cannot update itself
        const u = await api.updateCheck();
        setUpdate(u && u.version !== updateLater.current ? u : null);
      } catch {
        next = 10 * 60_000; // the reason is in the app's log
      }
      t = setTimeout(() => void look(), next);
    };
    t = setTimeout(() => void look(), 8000);
    return () => clearTimeout(t);
  }, []);
  // once: themes made before each had a scripture layout of its own design
  const [oldThemes, setOldThemes] = useState<OldScripture[]>([]);
  useEffect(() => void api.oldScriptureLayouts().then(setOldThemes).catch(() => {}), []);
  // recording / streaming status (a red timer in the service bar while running)
  const [rec, setRec] = useState<RecStatus | null>(null);
  // what NDI and the stream are sending; kept open, it comes back with the app
  const [monitor, setMonitor] = useState(() => localStorage.getItem("wp-stream-monitor") === "1" && localStorage.getItem("wp-stream-monitor-keep") === "1");
  useEffect(() => localStorage.setItem("wp-stream-monitor", monitor ? "1" : "0"), [monitor]);
  useEffect(() => {
    let last = "";
    const tick = () =>
      api
        .streamStatus()
        .then((s) => {
          const k = JSON.stringify(s);
          if (k !== last) (last = k), setRec(s);
        })
        .catch(() => {});
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, []);
  // the pre-service loop: on time, the first item goes live (or the logo shows)
  const [preService, setPreService] = useState<PreServicePlan | null>(null);
  const scheduleRef = useRef(schedule);
  scheduleRef.current = schedule;
  useEffect(() => {
    if (!preService) return;
    const t = setInterval(() => {
      if (msUntil(preService.startsAt) > 0) return;
      clearInterval(t);
      setPreService(null);
      void api.timerControl("stop").catch(() => {});
      // the first thing to show: a heading is not one
      const at = scheduleRef.current.findIndex((x) => x.kind !== "header");
      if (preService.onTime === "first" && at >= 0) {
        setSelected(at);
        pendingLive.current = { item: scheduleRef.current[at], idx: 0 };
        void load(scheduleRef.current[at]);
      } else if (preService.onTime === "logo") void setMode("logo");
      say("It is time: the pre-service loop has finished.");
    }, 1000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preService]);
  // the theme the theme rules choose for the item in Preview
  const [previewRule, setPreviewRule] = useState<number | null>(null);
  const [rulesRev, setRulesRev] = useState(0);
  useEffect(() => {
    let stop = () => {};
    let stopGone = false;
    onSettingsChanged(() => setRulesRev((n) => n + 1)).then((u) => (stopGone ? u() : (stop = u)));
    return () => ((stopGone = true), stop());
  }, []);
  useEffect(() => {
    const it = preview?.item;
    if (!it || (it.kind !== "song" && it.kind !== "scripture")) return setPreviewRule(null);
    let alive = true;
    api.resolveTheme(it).then((id) => alive && setPreviewRule(id ?? null)).catch(() => alive && setPreviewRule(null));
    return () => {
      alive = false;
    };
  }, [preview?.item, rulesRev]);
  const [themeRequest, setThemeRequest] = useState<{ id?: number; newKind?: import("./theme/types").ThemeKind; n: number } | undefined>(undefined);
  const menuRef = useRef<(id: string) => void>(() => {});
  menuRef.current = (id: string) => {
    const palette = (pid: string) => commands.find((c) => c.id === pid)?.run();
    const toService = () => setActiveTab("service");
    switch (id) {
      case "file.service": return palette("service");
      case "file.import": return palette("import");
      case "file.ews": return void openEws();
      case "file.package-export": return setLayer("package-export");
      case "file.package-import": return setLayer("package-import");
      case "file.backups": return palette("backups");
      case "file.print-order": return palette("print-order");
      case "file.outputs": return palette("outputs");
      case "file.settings": return palette("settings");
      case "file.exit": return void import("@tauri-apps/api/window").then(({ getCurrentWindow }) => getCurrentWindow().close());
      case "edit.newsong": return palette("new-song");
      case "edit.find": return palette("song-search");
      case "edit.quick": return palette("quick");
      case "edit.palette": return setLayer("palette");
      case "live.sweep":
        return void goLiveSweep();
      case "live.go": return toService(), void goLive();
      case "live.next": return toService(), step(1);
      case "live.previous": return toService(), step(-1);
      case "live.nextitem": return toService(), void stepSchedule(1);
      case "live.previousitem": return toService(), void stepSchedule(-1);
      case "live.blank": return void toggleMode("blank");
      case "live.logo": return void toggleMode("logo");
      case "live.clear": return void toggleMode("clear");
      case "live.resume": return void setMode("live");
      case "live.timer": return palette("timer");
      case "live.alert": return palette("alert");
      case "live.music": return palette("music");
      case "live.rehearsal": return palette("rehearsal");
      case "file.data-folder": return palette("data-folder");
      case "profiles.manage": return palette("profiles");
      case "view.dark": return setUiTheme("dark");
      case "view.light": return setUiTheme("light");
      case "view.system": return setUiTheme("system");
      case "view.preview-list": return setPreviewView("list");
      case "view.preview-pictures": return setPreviewView("thumbs");
      case "view.live-list": return setLiveView("list");
      case "view.live-pictures": return setLiveView("thumbs");
      case "view.themes": return palette("themes");
      case "view.media": return palette("media");
      case "view.reset": return palette("reset-panes");
      case "help.shortcuts": return setLayer("shortcuts");
      case "help.about": return setSettingsPage("about"), openTab({ id: "settings" });
    }
  };
  useEffect(() => onMenu((id) => menuRef.current(id)), []);
  // a sync update replaced the library: start fresh with it
  useEffect(() => {
    if (!isDesktop) return;
    let stop = () => {};
    let stopGone = false;
    import("@tauri-apps/api/event").then(({ listen }) => listen("library-updated", () => location.reload()).then((u) => (stopGone ? u() : (stop = u))));
    return () => ((stopGone = true), stop());
  }, []);
  // Stream Deck / Companion / MIDI pads: actions that need what this window holds
  const loadRef = useRef(load);
  loadRef.current = load;
  useEffect(() => {
    let stop = () => {};
    let stopGone = false;
    onControlAction((a) => {
      const [kind, ...rest] = a.split(":");
      const v = rest.join(":");
      // ProPresenter's clear buttons, clear groups and looks, from button boxes
      if (kind === "clear") return void clearLayers([v as ClearLayer]).catch(() => {});
      if (kind === "cleargroup") return void runClearGroup(v).catch((e) => say(String(e instanceof Error ? e.message : e), true));
      if (kind === "look") return void applyLook(v).catch((e) => say(String(e instanceof Error ? e.message : e), true));
      if (kind === "replay") return replayRef.current();
      if (kind === "macro") return void runMacroRef.current(Number(v));
      // a song chosen on a phone: into Preview, or onto the end of the service order
      if (kind === "preview-song" || kind === "add-song") {
        const [id, ...t] = v.split(":");
        const song: ProgramItem = { kind: "song", song_id: Number(id), title: t.join(":") };
        if (kind === "add-song") {
          setSchedule((sc) => [...sc, song]);
          return say(`“${song.title}” added to the service order from a phone.`);
        }
        return void loadRef.current(song).then(() => say(`“${song.title}” in Preview, sent from a phone.`));
      }
      menuRef.current(a === "go-live" ? "live.go" : a === "next-item" ? "live.nextitem" : "live.previousitem");
    }).then((u) => (stopGone ? u() : (stop = u)));
    return () => ((stopGone = true), stop());
  }, []);

  // Closing the window during a service asks first; cancelling leaves output unchanged.
  // Registered once (a fresh handler per state change leaked duplicates); reads the
  // latest state through a ref. The app then closes every window and exits.
  const closeInfo = useRef({ onAir: false });
  closeInfo.current.onAir = !!live?.item && state?.mode === "live";
  useEffect(() => {
    if (!isDesktop) return;
    let un = () => {};
    let gone = false;
    import("@tauri-apps/api/window").then(({ getCurrentWindow }) =>
      getCurrentWindow()
        .onCloseRequested(async (ev) => {
          if (closeInfo.current.onAir && !await askYes("Something is on the screens. Close Worship Presenter and end output?")) return ev.preventDefault();
          const left = tabsNow.current.filter((t) => unsavedNow.current.has(t.id)).map(tabName);
          if (left.length && !(await askYes(`Close Worship Presenter without saving what is open in ${left.join(", ")}?`))) return ev.preventDefault();
          // the last edit of the service order is on the disk before the window goes (2 s at most)
          await Promise.race([flushRef.current(), new Promise((r) => setTimeout(r, 2000))]);
        })
        .then((u) => (gone ? u() : (un = u))),
    );
    return () => ((gone = true), un());
  }, []);

  // ---------- tabs ----------

  // editors with work that is not saved: they stay open behind the service
  const [unsaved, setUnsaved] = useState<ReadonlySet<string>>(new Set());
  const unsavedNow = useRef<ReadonlySet<string>>(unsaved);
  const reports = useRef<Record<string, (on: boolean) => void>>({});
  const reportFor = (id: string) =>
    (reports.current[id] ??= (on) => {
      if (unsavedNow.current.has(id) === on) return;
      const next = new Set(unsavedNow.current);
      if (on) next.add(id);
      else next.delete(id);
      setUnsaved((unsavedNow.current = next));
    });
  const askCloseTab = async (t: Tab) => {
    if (unsavedNow.current.has(t.id) && !(await askYes(`Close “${tabName(t)}” without saving?`))) return;
    closeTab(t.id);
  };
  /** Outputs in its box: Done with changes not saved asks first. */
  const closeOutputs = async () => {
    if (unsavedNow.current.has("outputs-box") && !(await askYes("Close without saving these changes?"))) return;
    setLayer(null);
  };
  const tabsNow = useRef(tabs);
  tabsNow.current = tabs;

  /** `other` opens something else inside the same tab. False: the person kept what is open there. */
  const openTab = async (t: Tab, other?: () => void): Promise<boolean> => {
    const there = tabsNow.current.find((x) => x.id === t.id);
    if (there && unsavedNow.current.has(t.id)) {
      // back to the one being worked on; another one in its place only after asking
      if (tabKey(there) === tabKey(t) && !other) return setActiveTab(t.id), true;
      setActiveTab(t.id);
      if (!(await askYes(`Leave what is open in “${tabName(there)}” without saving?`))) return false;
      reportFor(t.id)(false);
    }
    other?.();
    setTabs((ts) => (ts.some((x) => x.id === t.id) ? ts.map((x) => (x.id === t.id ? t : x)) : [...ts, t]));
    setActiveTab(t.id);
    return true;
  };
  const closeTab = (id: Tab["id"]) => {
    setTabs((ts) => ts.filter((x) => x.id !== id));
    setActiveTab("service");
  };

  // ---------- commands (safe actions only) ----------

  const commands: PaletteCommand[] = useMemo(
    () => [
      { id: "song-search", group: "Library", label: "Search songs", hint: "Ctrl+F", run: () => (setActiveTab("service"), setLibTab("songs"), setSourceTab("library"), setTimeout(() => songSearch.current?.focus())) },
      { id: "quick", group: "Library", label: "Quick scripture", hint: "Ctrl+G", run: () => (setActiveTab("service"), setTimeout(() => quickInput.current?.focus())) },
      { id: "new-song", group: "Library", label: "New song", run: () => openTab({ id: "song", songId: null }) },
      { id: "lyrics", group: "Library", label: "Find lyrics online…", run: () => setLayer("lyrics") },
      { id: "replace", group: "Library", label: "Find and replace in songs…", run: () => setLayer("replace") },
      { id: "web", group: "Service", label: "Add a web page to the service…", run: () => document.querySelector<HTMLButtonElement>("button[aria-label='Add a web page']")?.click() },
      { id: "macros", group: "Live", label: "Macros…", run: () => setLayer("macros") },
      { id: "props", group: "Live", label: "Props (logo, LIVE badge, sermon title, clock)…", run: () => setLayer("props") },
      { id: "squeeze", group: "Live", label: "Squeeze back: shrink the screen and bring in the offering or a notice…", keywords: "squeezeback l-shape l bar tv advert momo giving picture box", run: () => setLayer("squeeze") },
      { id: "clear-all", group: "Live", label: "Clear all (words, media, props, alert, music)", run: () => void api.clearAll() },
      {
        id: "plan-typical",
        group: "Service",
        label: "Plan the service: fill in typical lengths",
        run: () => {
          let n = 0;
          setSchedule((sc) => sc.map((it) => (it.kind === "header" || it.planned ? it : (n++, { ...it, planned: typicalLength(it) }))));
          setTimeout(() => say(n ? `Planned lengths given to ${n} items. Right-click an item to change its length.` : "Every item already has a planned length."));
        },
      },
      { id: "check", group: "Service", label: "Check before the service (screens, NDI, every item, cameras, backup…)", run: () => (setCheckNow(true), setLayer("dashboard")) },
      { id: "stream-monitor", group: "Service", label: "Stream monitor (what NDI and the stream are sending) and Test NDI", run: () => setMonitor(true) },
      { id: "outputs-panel", group: "Service", label: "Outputs dashboard", run: () => setLayer("dashboard") },
      { id: "cameras", group: "Live", label: "Cameras: choose one, then cut or fade to it", keywords: "camera switcher vmix switch cut fade ndi usb capture layout", run: () => (setActiveTab("service"), setCamBar(true)) },
      { id: "replay", group: "Live", label: "Replay the last seconds of the camera", keywords: "instant replay slow motion again", run: () => replayRef.current() },
      { id: "cameras-setup", group: "Live", label: "Set up the cameras and their layouts", keywords: "camera switcher layout", run: () => setLayer("camera") },
      { id: "sweep", group: "Live", label: "Send to Live behind the logo sweep", keywords: "stinger wipe transition", hint: "Shift+F5", run: () => menuRef.current("live.sweep") },
      { id: "titles", group: "Live", label: "Titles: names, verses and notices over the picture", keywords: "lower third name speaker title gt caption strap", run: () => (setActiveTab("service"), saveEw({ titlesOpen: true })) },
      { id: "canvas", group: "Screens", label: "Screen canvas: split a screen into views", keywords: "settings screens outputs layout led wall", run: () => openTab({ id: "canvas" }) },
      { id: "liturgy", group: "Library", label: "Add creeds and prayers to the library (Apostles' Creed, Lord's Prayer…)", run: () => void api.liturgyAdd().then(([a, t]) => say(a ? `${a} creeds and prayers added to “Creeds and prayers”.` : `All ${t} are already in the library.`)) },
      { id: "lectionary", group: "Service", label: "Lectionary readings for this service…", run: () => setLayer("lectionary") },
      { id: "pco", group: "Service", label: "Planning Center: bring in a service plan…", keywords: "pco plan import services", run: () => setLayer("pco") },
      { id: "pkg-export", group: "Library", label: "Export a Worship Presenter package (songs in every language, themes, Bibles)…", run: () => setLayer("package-export") },
      { id: "pkg-import", group: "Library", label: "Import a Worship Presenter package…", run: () => setLayer("package-import") },
      { id: "ews", group: "Service", label: "Open an EasyWorship schedule (.ewsx)…", run: () => void openEws() },
      { id: "ann", group: "Library", label: "Announcements (offering, birthdays, welcome loop)", keywords: "notices slides momo tithe", run: () => (setActiveTab("service"), setLibTab("presentations"), setSourceTab("library")) },
      { id: "media", group: "Library", label: "Media library", run: () => (setActiveTab("service"), setLibTab("media"), setSourceTab("library")) },
      { id: "import", group: "Settings", label: "Import songs, Bibles and presentations", run: () => (setSettingsPage("import"), openTab({ id: "settings" })) },
      { id: "backups", group: "Settings", label: "Backups", run: () => (setSettingsPage("backups"), openTab({ id: "settings" })) },
      { id: "data-folder", group: "Settings", label: "Open the data folder (songs, themes, media, backups)", keywords: "where files database library copy send easyworship explorer", run: () => void api.dataFolderOpen() },
      { id: "profiles", group: "Settings", label: "Profiles", run: () => (setSettingsPage("profiles"), openTab({ id: "settings" })) },
      { id: "service", group: "Service", label: "Open or start a service order…", run: () => setLayer("service") },
      { id: "offering", group: "Service", label: "Offering slide (MoMo, QR)…", run: () => setLayer("offering") },
      { id: "outline", group: "Service", label: "Sermon outline to slides…", run: () => setLayer("outline") },
      { id: "print-order", group: "Service", label: "Print the service order…", run: () => printServiceOrder(service?.name ?? "Service order", service?.service_date ?? null, schedule.map((i) => ({ title: itemTitle(i), kind: i.kind }))) },
      { id: "preservice", group: "Service", label: "Pre-service loop (countdown, announcements, music)…", run: () => setLayer("preservice") },
      { id: "timer", group: "Service", label: "Timer…", run: () => setLayer("timer") },
      { id: "alert", group: "Service", label: "Alert…", run: () => setLayer("alert") },
      { id: "sound", group: "Service", label: "Sound: volume of the video, music, microphones and capture cards", keywords: "mixer volume mute audio mic microphone", run: () => setLayer("sound") },
      { id: "music", group: "Service", label: "Background music…", keywords: "audio playlist songs instrumental", run: () => setLayer("music") },
      { id: "live", group: "Service", label: "Focus Live (keyboard drives the screens)", run: () => (setActiveTab("service"), setTimeout(() => liveSurface.current?.focus())) },
      { id: "vcam", group: "Settings", label: "Virtual camera (a screen as a webcam for Zoom, Teams, Meet)", keywords: "webcam zoom teams meet skype", run: () => (sessionStorage.setItem("wp-show-camera", "1"), setSettingsPage("outputs"), openTab({ id: "settings" })) },
      { id: "sweep-set", group: "Settings", label: "Logo sweep (stinger): colours, logo and time", keywords: "stinger wipe transition", run: () => (setSettingsPage("sweep"), openTab({ id: "settings" })) },
      { id: "outputs", group: "Settings", label: "Outputs and NDI", run: () => (setSettingsPage("outputs"), openTab({ id: "settings" })) },
      // themes are chosen in the library; the editor opens on one theme only
      { id: "themes", group: "Design", label: "Themes", run: () => (setActiveTab("service"), setLibTab("themes"), setSourceTab("library")) },
      { id: "shortcuts", group: "Help", label: "Keyboard shortcuts (?)", keywords: "keys hotkeys help", run: () => setLayer("shortcuts") },
      { id: "settings", group: "Appearance", label: "Settings", keywords: "preferences keyboard shortcuts low spec", run: () => openTab({ id: "settings" }) },
      { id: "rehearsal", group: "Service", label: "Rehearsal mode on or off", keywords: "practice simulate", run: () => setRehearsal((r) => (setReh(null), !r)) },
      { id: "ui-dark", group: "Appearance", label: "Appearance: Dark", keywords: "theme colour", run: () => setUiTheme("dark") },
      { id: "ui-light", group: "Appearance", label: "Appearance: Light", keywords: "theme colour", run: () => setUiTheme("light") },
      { id: "ui-system", group: "Appearance", label: "Appearance: Follow Windows", keywords: "theme colour system", run: () => setUiTheme("system") },
      { id: "reset-panes", group: "Settings", label: "Reset pane sizes", run: () => panes.reset() },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [panes.reset],
  );

  const heardItem = async (ref: string): Promise<ProgramItem | null> => {
    // the versions of the reading in Preview, else the first Bible
    const v = preview?.item.kind === "scripture" ? preview.item.versions : [(await run(api.versions()))?.[0]?.code].filter(Boolean) as string[];
    if (!v.length) return say("No Bibles yet. Import one with Ctrl+K, Import.", true), null;
    return { kind: "scripture", reference: ref, versions: v };
  };
  const heardPreview = async (ref: string) => {
    const it = await heardItem(ref);
    if (it) await load(it);
  };
  const heardLive = async (ref: string) => {
    const it = await heardItem(ref);
    if (!it) return;
    pendingLive.current = { item: it, idx: 0 };
    await load(it);
  };
  // "Go live" on a suggestion: once it is in Preview, the usual Go live (and its checks) runs
  useEffect(() => {
    const p = pendingLive.current;
    if (p && preview && sameItem(preview.item, p.item)) {
      pendingLive.current = null;
      const idx = p.start ? slideForVerse(preview.slides, p.start) : p.idx;
      setPreviewIdx(idx);
      void goLive(idx);
    }
  }, [preview, goLive]);
  // ---------- notes from the pulpit phone ----------
  const noteItem = (n: PulpitNote): ProgramItem => ({ kind: "announcement", presentation_id: n.deck_id, title: n.deck_title });
  const notePreview = async (n: PulpitNote) => {
    await load(noteItem(n));
    setPreviewIdx(n.slide_idx);
  };
  const noteLive = async (n: PulpitNote) => {
    pendingLive.current = { item: noteItem(n), idx: n.slide_idx };
    await load(noteItem(n));
  };
  const latestNote = notes[0];
  const noteChip = latestNote && (
    <div className="heard heard--note" role="status" aria-live="polite" onKeyDown={(e) => e.key === "Escape" && (e.preventDefault(), void api.pulpitDismiss(latestNote.id))}>
      <Icon name="note" />
      <span className="heard__ref">
        Note from {latestNote.device}
        <strong className="heard__note">{latestNote.text}</strong>
      </span>
      <button className="wp-btn wp-btn--quiet" onClick={() => notePreview(latestNote)}>
        Preview
      </button>
      <button className="wp-btn wp-btn--primary" onClick={() => noteLive(latestNote)}>
        Go live
      </button>
      {notes.length > 1 && <span className="heard__more">+{notes.length - 1} more</span>}
      <button className="wp-icon-btn" aria-label="Dismiss this note" onClick={() => api.pulpitDismiss(latestNote.id)}>
        <Icon name="close" />
      </button>
    </div>
  );

  const heardDismiss = (ref: string) => {
    void api.speechDismiss(ref);
  };
  const toggleListening = async () => {
    if (speech?.listening) return void api.speechStop();
    try {
      // the choices as they are now (Settings may have changed them)
      const x = await api.getSettings().catch(() => ({}) as Record<string, string>);
      const cfg = { engine: x.speech_engine || speechCfg.engine, mic: x.speech_mic ?? speechCfg.mic, refsOnly: x.speech_refs_only !== "false" };
      setSpeechCfg(cfg);
      await api.speechStart(cfg.engine, cfg.mic || null, cfg.refsOnly);
      const names: Record<string, string> = { whisper: "Whisper", deepgram: "Deepgram", vosk: "Vosk", windows: "Windows Speech" };
      say(`Listening for Bible references (${names[cfg.engine] ?? cfg.engine}). Suggestions appear above Live; nothing goes live by itself.`);
    } catch (e) {
      say(String(e instanceof Error ? e.message : e), true);
    }
  };

  // ---------- quick scripture (stages only) ----------

  // what the typed number matches, shown under the box while typing
  const [quickHits, setQuickHitsRaw] = useState<SongHit[]>([]);
  // letters: the books of the Bible they may begin, above the songs
  const books = useBooks(libraryVersion);
  const [hymnbooks, setHymnbooks] = useState<string[]>([]);
  useEffect(() => {
    api.songTree().then((t) => setHymnbooks(t.collections.map((c) => c.key.replace(/^hymnal:/, "")))).catch(() => {});
  }, [libraryVersion]);
  const quickBooks = useMemo(() => (hymnbooks.some((c) => c.toLowerCase() === quick.trim().toLowerCase()) ? [] : booksFor(quick, books).slice(0, 3)), [quick, books, hymnbooks]);
  // what those matches are for: Enter can come before the last letters were looked up
  const quickFor = useRef("");
  const setQuickHits = (hits: SongHit[], of = "") => ((quickFor.current = of), setQuickHitsRaw(hits));
  const [quickPick, setQuickPick] = useState(0);
  const [quickIn, setQuickIn] = useState(false);
  const quickRows = quickIn && quick.trim() ? quickBooks.length + quickHits.length : 0;
  /** A hymn number first ("555", "MHB 555"); else words, those a song begins with first. A
   *  reference, or a number no hymn has, is never answered with some other song. */
  const songsFor = async (t: string): Promise<SongHit[]> => {
    const numbered = await api.quickSong(t).catch(() => []);
    if (numbered.length || t.length < 2 || isReference(t, books) || /^\p{L}*\s*\d+\p{L}?$/u.test(t)) return numbered.slice(0, 6);
    const found = await api.searchSongs(t).catch(() => []);
    const first = songFor(t, found)?.song;
    return [...(first ? [first] : []), ...found.filter((h) => h !== first)].slice(0, 6);
  };
  useEffect(() => {
    const t = quick.trim();
    if (!t) return setQuickHits([]);
    let gone = false;
    const h = setTimeout(() => void songsFor(t).then((hits) => gone || setQuickHits(hits, t)), 120);
    return () => ((gone = true), clearTimeout(h));
  }, [quick, books]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Enter: into Preview. Shift+Enter: straight onto the screens. The box empties for the
   *  next number, and the arrow keys drive Live again. */
  const quickStage = async (live = false, pick = quickPick) => {
    const typed = quick.trim();
    if (!typed) return;
    // a hymn number first ("555", "MHB 555"), else scripture
    const known = quickHits.length > 0 && quickFor.current === typed;
    if (!known) pick = Math.min(pick, quickBooks.length);
    // a book still being typed is filled in, ready for its chapter
    const book = quickBooks[pick];
    if (book && plain(typed) !== plain(book.name)) return setQuick(`${book.name} `), setQuickPick(0);
    const songs = book ? [] : known ? quickHits : await songsFor(typed);
    let item: ProgramItem | null = null;
    if (songs.length) {
      const s = songs[Math.min(Math.max(0, pick - quickBooks.length), songs.length - 1)];
      item = { kind: "song", song_id: s.id, title: s.title };
    } else {
      const v = await run(api.versions());
      const code = v?.[0]?.code;
      if (!code) return say("No Bibles yet. Import one with Ctrl+K, Import.", true);
      item = { kind: "scripture", reference: book ? `${book.name} 1` : typed, versions: [code] };
    }
    setQuick("");
    setQuickHits([]);
    quickInput.current?.blur();
    if (live) pendingLive.current = { item, idx: 0 };
    await load(item);
    if (!live) say(`${itemTitle(item)} in Preview. Shift+Enter in the box sends a number straight to the screens.`);
  };

  // ---------- panes ----------


  const schedulePane = (
    <SchedulePane
      items={schedule}
      selected={selected}
      liveAt={liveAt}
      dateLabel={service ? `${service.template ? "Template" : service.service_date ? niceDate(service.service_date) : ""}` : ""}
      onSelect={(i) => (setSelected(i), void load(schedule[i]))}
      onThemeDrop={(i, themeId) => {
        const it = schedule[i];
        if (!it || (it.kind !== "song" && it.kind !== "scripture")) return say("Themes apply to songs and readings.", true);
        const item = { ...it, theme_id: themeId } as ProgramItem;
        setSchedule((sc) => sc.map((x, k) => (k === i ? item : x)));
        if (preview && sameItem(preview.item, it)) setPreview({ ...preview, item });
        // on the screens now: the new look at once, on the same slide
        if (live?.item && sameItem(live.item, it) && state?.mode === "live") void run(api.goLive(item, state.slide_idx));
        say(`“${itemTitle(it)}” now uses that theme.`);
      }}
      onWebPage={async (i) => {
        const typed = (await askText("Web page address (e.g. youtube.com or https://…)", ""))?.trim();
        if (!typed) return;
        // "youtube.com" is fine: https:// is added
        const url = /^https?:\/\//i.test(typed) ? typed : `https://${typed}`;
        if (!/^https?:\/\/[^\s/]+\.[^\s]+/.test(url)) return say("That is not a web address (like youtube.com).", true);
        const title = (await askText("A name for it in the service order", new URL(url).hostname)) || url;
        const w: ProgramItem = { kind: "web", url, title };
        setSchedule((sc) => (i == null ? [...sc, w] : [...sc.slice(0, i + 1), w, ...sc.slice(i + 1)]));
      }}
      onHeading={async (i, rename) => {
        const old = rename && i != null && schedule[i]?.kind === "header" ? (schedule[i] as Extract<ProgramItem, { kind: "header" }>).title : "";
        const title = await askText(rename ? "Rename the heading" : "Heading (e.g. Praise & Worship, Sermon, Offertory)", old);
        if (!title?.trim()) return;
        const h: ProgramItem = { kind: "header", title: title.trim() };
        setSchedule((sc) => (rename && i != null ? sc.map((x, k) => (k === i ? h : x)) : i == null ? [...sc, h] : [...sc.slice(0, i + 1), h, ...sc.slice(i + 1)]));
      }}
      onActivate={(i) => {
        setSelected(i);
        pendingLive.current = { item: schedule[i], idx: 0 };
        void load(schedule[i]);
      }}
      onRemove={(i) => takeOut(schedule.filter((_, j) => j !== i))}
      onMove={(from, to) =>
        setSchedule((s) => {
          const n = [...s];
          const [x] = n.splice(from, 1);
          n.splice(to, 0, x);
          return n;
        })
      }
      onAddFromLibrary={() => (setLibTab("songs"), setSourceTab("library"), setCompactTask("library"), setTimeout(() => songSearch.current?.focus()))}
      onMenu={() => setLayer("service")}
      onDropItem={(item, at) => setSchedule((sc) => (at == null ? [...sc, item] : [...sc.slice(0, at), item, ...sc.slice(at)]))}
      onEditSong={(i) => {
        const it = schedule[i];
        if (it?.kind === "song") (setSelected(i), openTab({ id: "song", songId: it.song_id, own: it.song_id === 0 ? it.title : undefined }));
      }}
      onAddToLibrary={(i) => void addServiceSongs(i)}
      onSetItems={takeOut}
      onPlan={async (ix) => {
        const now = ix.length === 1 ? schedule[ix[0]]?.planned : null;
        const typed = await askText(ix.length === 1 ? `Planned length of “${itemTitle(schedule[ix[0]])}” (minutes: 5, or 4:30; empty: none)` : `Planned length of each of the ${ix.length} items (minutes: 5, or 4:30; empty: none)`, now ? `${Math.floor(now / 60)}${now % 60 ? `:${String(now % 60).padStart(2, "0")}` : ""}` : "");
        if (typed == null) return;
        const secs = parseLength(typed);
        if (typed.trim() && secs == null) return say("Type minutes, like 5 or 4:30.", true);
        setSchedule((sc) => sc.map((it, k) => (ix.includes(k) && it.kind !== "header" ? { ...it, planned: secs } : it)));
      }}
      onAuto={setAutoFor}
      onCheck={() => (setCheckNow(true), setLayer("dashboard"))}
      wrong={(it) => wrong.get(it)}
      steps={{ undo: steps.canUndo ? () => void stepOrder(true) : null, redo: steps.canRedo ? () => void stepOrder(false) : null }}
      banner={<RunOfShow items={schedule} serviceId={service?.id ?? null} liveIdx={rehearsal ? null : liveAt} />}
    />
  );

  const libraryDock = (
    <GoLiveContext.Provider value={(item, start) => {
      pendingLive.current = { item, idx: 0, start };
      void load(item, start);
    }}>
    <LibraryDock
      onAir={{ item: rehearsal ? null : live?.item, label: liveSlides[state?.slide_idx ?? -1]?.label }}
      inPreview={{ item: preview?.item, label: preview?.slides[previewIdx]?.label }}
      tab={libTab}
      setTab={setLibTab}
      version={libraryVersion}
      songSearch={songSearch}
      refInput={refInput}
      previewKind={preview?.item.kind ?? null}
      onPreview={(item, start) => void load(item, start)}
      onAdd={(item) => setSchedule((sc) => [...sc, item])}
      onEditSong={(id) => openTab({ id: "song", songId: id })}
      onNewSong={() => openTab({ id: "song", songId: null })}
      onMediaPreview={(m) => (loadNo.current++, setPreview({ item: { kind: "media", media_id: m.id, title: m.title }, slides: [MEDIA_SLIDE], caption: m.title, media: m }), setPreviewIdx(0))}
      onEditDeck={(id) => openTab({ id: "ann", deckId: id, template: null })}
      onDeckDeleted={(id) => preview?.item.kind === "announcement" && preview.item.presentation_id === id && setPreview(null)}
      onNewDeck={(template) => openTab({ id: "ann", deckId: null, template })}
      onUseTheme={(id) => setLook(id)}
      onEditThemes={(req) =>
        // the theme tab with work in it opens as it is, unless another theme was asked for
        void openTab({ id: "themes" }, req ? () => setThemeRequest({ ...req, n: Date.now() }) : unsavedNow.current.has("themes") ? undefined : () => setThemeRequest(undefined))
      }
      extraTab={wide ? undefined : { label: "Service order", node: schedulePane }}
    />
    </GoLiveContext.Provider>
  );

  const previewSlide = preview?.slides[previewIdx];
  const openSweep = () => (setSettingsPage("sweep"), openTab({ id: "settings" }));
  /** Preview to Live. Whether anybody sees it is Go live's business. */
  const sendLive = (small: boolean) => (
    <span className={`send ${small ? "send--small" : ""}`}>
      {/* the right click also works while there is nothing to send: a disabled button would swallow it */}
      <button
        className="wp-btn take-sweep"
        onClick={() => canGoLive && void goLiveSweep()}
        onContextMenu={(e) => (e.preventDefault(), e.stopPropagation(), openSweep())}
        aria-disabled={!canGoLive}
        aria-label="Send to Live behind the logo sweep"
        title="Send to Live behind the logo sweep: your colours cross the screens and the item changes behind them (Shift+F5). Right-click for its settings."
      >
        <Icon name="sweep" />
      </button>
      <button className="wp-btn send-live" onClick={() => void goLive()} disabled={!canGoLive} aria-label="Send to Live" title={`Send what is in Preview to Live (F5, or double-click it)${latched ? ", ending Blank, Logo or Clear" : ""}`}>
        <span className="send-live__label">Send</span>
        <Icon name="take" />
      </button>
    </span>
  );
  const previewPane = (
    <section className="wp-pane wp-pane--work ew-pane" aria-label="Preview" data-region="preview">
      <header className="wp-pane__head">
        <h2>Preview</h2>
        <span className="wp-pane__sub" title={preview ? itemTitle(preview.item) : undefined}>
          {preview ? itemTitle(preview.item) : ""}
        </span>
        {/* the song's languages, as in Live: for this song only, the screens untouched */}
        {preview?.item.kind === "song" && (
          <>
            <LangChooser have={previewHave} chosen={preview.item.langs} mode={state?.lang_mode} last={langPick} label="Languages this song goes live in" onChange={(l) => void setPreviewLangs(l)} />
            <LangModeSwitch have={previewHave} mode={itemMode(previewHave, preview.item.langs, state?.lang_mode)} label="Languages this song goes live in" onMode={(m) => void setPreviewLangs(modeLangs(previewHave, m))} />
          </>
        )}
        {preview && (preview.item.kind === "song" || preview.item.kind === "scripture") && (
          <label className="wp-inline-select">
            <span>Theme</span>
            {/* themes are listed once; a reading takes the chosen theme's scripture layout */}
            <select
              title="This item's own theme, on the main screen only (other screens keep their own theme)"
              value={(() => {
                const own = themeIdOf(preview.item);
                if (own == null || preview.item.kind !== "scripture") return own ?? "";
                return themeRows.find((t) => t.kind === "song" && (t.theme as { scripture_theme_id?: number | null }).scripture_theme_id === own)?.id ?? "";
              })()}
              onChange={async (e) => {
                if (!e.target.value) return setLook(null);
                const id = Number(e.target.value);
                setLook(preview.item.kind === "scripture" ? ((await run(api.themeScripture(id))) ?? null) : id);
              }}
            >
              <option value="">The screen's theme</option>
              {themeRows
                .filter((t) => t.kind === "song")
                .map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                    {t.is_default ? " (in use)" : ""}
                  </option>
                ))}
            </select>
          </label>
        )}
        <ViewToggle value={previewView} onChange={setPreviewView} whole={wide || width >= 900} />
      </header>
      {noteChip}
      <div className="ew-list">
        {previewView === "whole" ? (
          <WholeService
            items={schedule}
            staged={preview}
            stagedIdx={previewIdx}
            stagedAt={selected}
            live={{ item: shownItem, at: liveAt, idx: rehearsal ? reh?.slide_idx ?? -1 : state?.slide_idx ?? -1, on: (rehearsal ? reh?.mode : state?.mode) === "live" }}
            themeOf={(it) => themeIdOf(it) ?? (preview && sameItem(it, preview.item) ? previewRule : null)}
            title={itemTitle}
            same={(a, b) => !!a && !!b && sameItem(a, b)}
            version={`${libraryVersion}.${live?.theme_rev ?? 0}`}
            onPick={(at, i) => {
              const it = at == null ? preview?.item : schedule[at];
              if (!it) return;
              const staged = preview && sameItem(preview.item, it) && (at == null || at === selected || selected == null);
              if (at != null) setSelected(at);
              if (staged) return setPreviewIdx(i);
              void load(it).then(() => setPreviewIdx(i));
            }}
            onActivate={(at, i) => {
              const it = at == null ? preview?.item : schedule[at];
              if (!it) return;
              if (preview && sameItem(preview.item, it) && (at == null || at === selected)) return setPreviewIdx(i), void goLive(i);
              if (at != null) setSelected(at);
              pendingLive.current = { item: it, idx: i };
              void load(it);
            }}
          />
        ) : !preview ? (
          <div className="wp-empty">
            <p>Select an item to preview.</p>
          </div>
        ) : preview.media ? (
          <MediaTile item={preview.media} current onPick={() => setPreviewIdx(0)} onActivate={() => void goLive(0)} />
        ) : previewView === "list" ? (
          <SlideList
            slides={preview.slides}
            current={previewIdx}
            onPick={setPreviewIdx}
            onActivate={(i) => (setPreviewIdx(i), void goLive(i))}
            empty="This item has no slides."
            marked={(i) => {
              const k = slideKey(preview.item, preview.slides, i);
              return !!k && previewActions.has(k[2]);
            }}
            onMenu={(i, x, y) => {
              if (!slideKey(preview.item, preview.slides, i)) return say("Slide actions are for songs and announcements.", true);
              api.macrosList().then(setMacroList).catch(() => {});
              setSlideMenu({ x, y, i });
            }}
          />
        ) : (
          <SlideGrid
            slides={preview.slides}
            kind={preview.item.kind}
            media={preview.media}
            themeId={themeIdOf(preview.item) ?? previewRule}
            current={previewIdx}
            onPick={setPreviewIdx}
            onActivate={(i) => (setPreviewIdx(i), void goLive(i))}
            empty="This item has no slides."
          />
        )}
      </div>
      {!(previewView === "whole" && preview?.item.kind !== "media" && preview?.item.kind !== "web") && stripGap("preview")}
      {/* (the strip at the foot, where Send is, is put away while the whole service shows) */}
      {previewView === "whole" && preview && preview.item.kind !== "media" && preview.item.kind !== "web" && sendLive(true)}
      <div className={`ew-out ${previewView === "whole" && preview?.item.kind !== "media" && preview?.item.kind !== "web" ? "ew-out--off" : ""}`}>
        <div className="ew-out__mon" onDoubleClick={() => void goLive()} title="Double-click to go live">
          {preview?.media && preview.media.kind !== "image" ? (
            <PreviewMedia item={preview.media} barIn={previewBar} />
          ) : (
            <SlideView slide={previewSlide} allSlides={preview?.slides} position={{ first: previewIdx === 0, last: previewIdx >= (preview?.slides.length ?? 1) - 1 }} kind={preview?.item.kind} caption={preview?.caption} media={preview?.media} themeId={themeIdOf(preview?.item) ?? previewRule} webUrl={preview?.item.kind === "web" ? preview.item.url : undefined} still />
          )}
        </div>
        <div className="ew-out__info">
          <span className="ew-out__label">Preview</span>
          <strong className="ew-out__title">{preview ? itemTitle(preview.item) : "Nothing staged"}</strong>
          {preview?.media && preview.media.kind !== "image" ? (
            <div className="ew-out__media" ref={setPreviewBar} title="Plays muted here unless you unmute it; the screens are not affected" />
          ) : (
            <>
          {preview && (
            <span className="wp-num">
              Slide {previewIdx + 1} of {preview.slides.length}
            </span>
          )}
          <div className="ew-out__nav">
            <button className="wp-icon-btn" aria-label="Previous preview slide" disabled={!preview || (previewIdx === 0 && preview.item.kind !== "scripture")} onClick={() => void previewStep(-1)}>
              <Icon name="prev" />
            </button>
            <button className="wp-icon-btn" aria-label="Next preview slide" disabled={!preview || (previewIdx >= preview.slides.length - 1 && preview.item.kind !== "scripture")} onClick={() => void previewStep(1)}>
              <Icon name="next" />
            </button>
          </div>
            </>
          )}
        </div>
        {sendLive(false)}
      </div>
    </section>
  );

  // The Live monitor shows what Main last confirmed, never just what was requested.
  // which output the Live picture shows (EasyWorship's Live Output / Alternate Output)
  const [monitorChoice, setMonitorRoleRaw] = useState<string>(() => localStorage.getItem("wp-live-monitor") || "main");
  const setMonitorRole = (r: string) => (setMonitorRoleRaw(r), localStorage.setItem("wp-live-monitor", r));
  // every screen can be watched here; it is drawn as its look (full, lower third, stage…)
  const [screens, setScreens] = useState<(Pick<OutputConfig, "role" | "name"> & Partial<OutputConfig>)[]>([]);
  useEffect(() => {
    const load = () => api.outputConfigs().then(setScreens).catch(() => {});
    load();
    let off = () => {};
    let offGone = false;
    onOutputConfigChanged(() => load()).then((u) => (offGone ? u() : (off = u)));
    return () => ((offGone = true), off());
  }, []);
  // each screen's own shape (and Main's for Preview and the editors)
  const shapeFor = useShapes(screens);
  const watched = screens.find((x) => x.role === monitorChoice);
  const conf = rehearsal
    ? reh
      ? ({ item: reh.item, slides: reh.slides, caption: reh.caption, media: reh.media ?? null, state: { ...(state ?? ({} as LiveState)), slide_idx: reh.slide_idx, mode: reh.mode } } as unknown as typeof live)
      : null
    : main.condition === "none" || main.condition === "sending"
      ? live
      : main.confirmed ?? null;
  const confSlides = conf?.slides ?? [];
  const confState = conf?.state;
  const confSlide = confSlides[confState?.slide_idx ?? 0];
  const liveTitle = conf?.item ? `${itemTitle(conf.item)}${confSlide && conf.item.kind !== "media" ? " · " + confSlide.label : ""}` : "Nothing on the screens";
  // a slide on its way counts as there (the dot does not blink on every slide)
  const settled = main.condition === "confirmed" || main.condition === "sending";
  const stateClass = rehearsal ? "rehearsal" : settled && confState?.mode === "live" && conf?.item ? "on" : settled ? "idle" : main.condition;
  const liveLabel = rehearsal ? `Rehearsal${reh && reh.mode !== "live" ? ` · ${reh.mode === "clear" ? "text cleared" : reh.mode}` : ""} · not on the screens` : mainLabel;
  const gridSlides = rehearsal ? reh?.slides ?? [] : liveSlides;
  const gridItem = rehearsal ? reh?.item : live?.item;
  const latestHeard = speech?.recent[0];
  const heardChip = latestHeard && (
    <div
      className="heard"
      role="status"
      aria-live="polite"
      tabIndex={-1}
      onKeyDown={(e) => {
        if (e.key === "Escape") e.preventDefault(), heardDismiss(latestHeard.reference);
      }}
    >
      <Icon name="mic" />
      <span className="heard__ref">
        Heard <strong>{latestHeard.reference}</strong>
        <small>“{latestHeard.heard}”</small>
      </span>
      <button className="wp-btn wp-btn--quiet" onClick={() => heardPreview(latestHeard.reference)}>
        Preview
      </button>
      <button className="wp-btn wp-btn--primary" onClick={() => heardLive(latestHeard.reference)} title="Enter on this button sends it live; Esc dismisses">
        Go live
      </button>
      {speech!.recent.length > 1 && (
        <select className="heard__recent" value="" onChange={(e) => e.target.value && heardPreview(e.target.value)} aria-label="Earlier suggestions">
          <option value="">Earlier ({speech!.recent.length - 1})</option>
          {speech!.recent.slice(1).map((r) => (
            <option key={r.reference + r.at} value={r.reference}>
              {r.reference}
            </option>
          ))}
        </select>
      )}
      <button className="wp-icon-btn" aria-label={`Dismiss ${latestHeard.reference}`} onClick={() => heardDismiss(latestHeard.reference)}>
        <Icon name="close" />
      </button>
    </div>
  );

  const allScreens: typeof screens = screens.length ? screens : [{ role: "main", name: "Main" }];
  const watchedRole = watched?.role ?? "main";
  // up to three side by side (four on a wide window); more than that (or a slow computer) and one is chosen from a list
  const oneScreen = !!prefs.lowSpecUi;
  const most = width >= 1400 ? 4 : 3;
  const moreScreens = allScreens.length > 1 && (oneScreen || allScreens.length > most);
  const shownScreens = (() => {
    const w = allScreens.find((x) => x.role === watchedRole) ?? allScreens[0];
    if (oneScreen) return [w];
    const first = allScreens.slice(0, most);
    return first.includes(w) ? first : [...first.slice(0, most - 1), w];
  })();
  const mediaOnAir = !rehearsal && !!live?.media && live.item?.kind === "media" && live.media.kind !== "image";
  const logoMedia = useLogoMedia();
  // what lies over the slides now (a rehearsal shows only its own slides)
  const over = rehearsal ? null : state ?? null;
  const onScreens = !!conf?.item && (confState?.mode === "live" || confState?.mode === "clear");
  /** What a screen draws, all of it: slides, camera, props, squeeze back, logo, timer, alerts
   *  and subtitles, with the same code as the screens. The watched one plays video and camera. */
  const screenPicture = (x: (typeof screens)[number], playing: boolean) => {
    const look = x.look ?? defaultLook(x.role);
    if (look === "stage") return <StageView b={conf as Broadcast | null} lost={false} page="monitor" />;
    if (look === "board") return <div className="mon-board"><HymnBoard revision={confState?.revision ?? 0} itemKey={JSON.stringify(conf?.item ?? null)} /></div>;
    const mode = confState?.mode ?? "blank";
    const held = !!conf?.item && ((mode === "blank" && x.on_blank !== "ignore") || (mode === "logo" && x.on_logo !== "ignore"));
    const layers = x.layers ?? lookLayers(look);
    const { cam, warm, offMs, covers, over: camOver } = screenCamera(camSetup, over, x.role, look);
    const cuts = !playing || !!prefs.lowSpecUi;
    const nameCamera = !playing || !!prefs.lowSpecUi;
    // a projector wall: this screen's part of the whole picture, as it projects it
    const part = x.region && (x.region.w < 100 || x.region.h < 100) ? x.region : null;
    const [sw, sh] = shapeFor(x.role);
    const partStyle = part
      ? ({ position: "absolute", left: `${(-part.x / part.w) * 100}%`, top: `${(-part.y / part.h) * 100}%`, width: `${(100 / part.w) * 100}%`, height: `${(100 / part.h) * 100}%`, "--wp-aspect": `${sw / part.w} / ${sh / part.h}` } as React.CSSProperties)
      : ({ position: "absolute", inset: 0 } as React.CSSProperties);
    return (
      <TimeLeftContext.Provider value={{ timer: over?.timer ?? null, back: over?.squeeze?.until_ms ?? null }}>
        <div className="mon-all" data-aside={stepsAside(over, x.role, look)} aria-hidden={playing ? undefined : true}>
          <div className="mon-part" style={partStyle}>
          <SqueezeFrame on={held ? null : squeezeFor(squeezes, over, x.role, look)} logo={logoMedia} clear={look === "lower" || !!x.alpha} still>
            <CameraStage
              cam={cam && cam.mode !== "corner" ? cam : null}
              warm={nameCamera ? [] : warm}
              ms={cuts || (cam && !camOver && look !== "lower" && !state?.camera_next) ? 0 : cam?.ms ?? 0}
              offMs={cuts || !!x.alpha ? 0 : offMs}
              covers={covers}
              name={nameCamera}
              logo={logoMedia}
              words={(_, part) => onePicture(x, false, part === "lower" ? { lowerThird: true, wordsOnly: false, mediaOnLower: false } : part === "words" ? { lowerThird: false, wordsOnly: true, mediaOnLower: false } : { ...slideLook(look, x, over), lowerThird: false, mediaOnLower: false }, null, part)}
            />
            {look === "canvas" ? canvasPicture(x, playing) : onePicture(x, playing, slideLook(look, x, over), camOver ? null : cam)}
            {!part && !!over?.props?.length && layers.props && <PropsLayer showing={over.props} stream={look === "lower"} still={!playing} />}
          </SqueezeFrame>
          </div>
          {part && !!over?.props?.length && layers.props && <PropsLayer showing={over.props} stream={look === "lower"} still={!playing} />}
          {!rehearsal && mode === "logo" && !onScreens && (x.on_logo ?? (look === "lower" ? "transparent" : "logo")) === "logo" && <LogoLayer logo={logoMedia} still />}
          <Overlays role={x.role} look={look} layers={layers} state={over} cam={cam} nameCamera={nameCamera} lowSpec={!!prefs.lowSpecUi} />
        </div>
      </TimeLeftContext.Provider>
    );
  };
  /** A screen split into views, each filled as on the screen. */
  const canvasPicture = (x: (typeof screens)[number], playing: boolean) => (
    <div className="cvm" style={{ position: "absolute", inset: 0, background: x.canvas ? gradient(x.canvas.background, x.canvas.background2, x.canvas.angle) : "#000" }}>
      {x.canvas?.views?.length ? (
        <CanvasViews
          views={x.canvas.views}
          piecesOn={confState?.mode !== "blank" || x.on_blank === "ignore"}
          logo={logoMedia}
          still
          words={(_, part) => onePicture(x, playing && part === "full", part === "lower" ? { lowerThird: true, wordsOnly: false, mediaOnLower: false } : part === "words" ? { lowerThird: false, wordsOnly: true, mediaOnLower: false } : slideLook("canvas", x, over), null, part)}
        />
      ) : (
        onePicture(x, playing, slideLook("canvas", x, over), null)
      )}
    </div>
  );
  /** One picture of the live slide, as `look` draws it. */
  const onePicture = (x: (typeof screens)[number], playing: boolean, look: ReturnType<typeof slideLook>, cam: CameraLive | null, part = "full") => {
    const layers = x.layers ?? lookLayers(x.look ?? defaultLook(x.role));
    const kind = x.look ?? defaultLook(x.role);
    return (
      <SlideView
        slide={confSlide}
        allSlides={confSlides}
        position={{ first: (confState?.slide_idx ?? 0) === 0, last: (confState?.slide_idx ?? 0) >= confSlides.length - 1 }}
        adjust={{ scale: (confState?.text_scale ?? 1) * (x.large_print ? 1.35 : 1), shift: confState?.text_shift ?? 0 }}
        kind={conf?.item?.kind}
        caption={conf?.caption}
        media={conf?.media}
        webUrl={conf?.item?.kind === "web" && confState?.mode !== "clear" && takesPage(look) ? conf.item.url : undefined}
        webRole={rehearsal ? undefined : "monitor"}
        themeId={x.role === "main" ? ((conf?.item && themeIdOf(conf.item)) ?? conf?.rule_theme_id ?? null) : null}
        screenThemeId={part === "lower" ? null : x.theme_id ?? null}
        background={part === "full" && (x.takes_backgrounds ?? (kind === "full" || kind === "canvas")) ? (state?.background ?? null) : null}
        playing={playing && confState?.media_playing}
        restart={confState?.media_restart}
        clock={mediaClock(confState ?? undefined)}
        look={look}
        alpha={!!x.alpha || part !== "full" || (!!cam && cam.mode !== "corner")}
        blank={!conf?.item || (confState?.mode === "blank" && x.on_blank !== "ignore") || (confState?.mode === "logo" && x.on_logo !== "ignore")}
        hideText={!layers.words}
        cleared={confState?.mode === "clear"}
        still={!playing}
      />
    );
  };

  const livePane = (
    <section className="wp-pane wp-pane--work ew-pane" aria-label="Live" data-region="live">
      <LiveSwitches mode={rehearsal ? reh?.mode : state?.mode} onMode={setMode}>
        <GoLive rehearsal={rehearsal} />
      </LiveSwitches>
      <header className="wp-pane__head">
        <h2 className={`wp-live-state wp-live-state--${stateClass}`} title={liveLabel}>
          <span className="wp-dot" aria-hidden="true" />
          {/* on a narrow window only the dot shows (its words are in the tooltip), so the title has room */}
          <span className="wp-live-state__text">{liveLabel}</span>
        </h2>
        <span className="wp-pane__sub" title={liveTitle}>
          {liveTitle}
        </span>
        {/* the song's languages, always in sight (amber when not both) */}
        {live?.item?.kind === "song" && !rehearsal && (
          <>
            <LangChooser have={liveLangs} chosen={live.item.langs} mode={state?.lang_mode} last={langPick} label="Languages on the screens" onChange={(l) => (setLangPick(l), void run(api.setLiveLangs(l)))} />
            <LangModeSwitch
              have={liveLangs}
              mode={itemMode(liveLangs, live.item.langs, state?.lang_mode)}
              onMode={async (m) => {
                // a choice made in Preview for this song gives way to the Live switch
                if (live?.item?.kind === "song" && live.item.langs?.length) await run(api.setLiveLangs(null));
                await run(api.setLayout(undefined, m));
              }}
            />
          </>
        )}
        <ViewToggle value={liveView} onChange={setLiveView} />
        <span className="live-nav">
          {!mediaOnAir && conf?.item && confSlides.length > 0 && (
            <span className="wp-num" title={`Slide ${(confState?.slide_idx ?? 0) + 1} of ${confSlides.length}`}>
              {(confState?.slide_idx ?? 0) + 1}/{confSlides.length}
            </span>
          )}
          <button className="wp-icon-btn" aria-label="Previous slide" onClick={() => step(-1)} disabled={!gridSlides.length}>
            <Icon name="prev" />
          </button>
          <button className="wp-icon-btn" aria-label="Next slide" onClick={() => step(1)} disabled={!gridSlides.length}>
            <Icon name="next" />
          </button>
        </span>
      </header>
      {/* ProPresenter's group buttons: straight to the chorus, the bridge… Pinned under the
          header, outside the scrolling list, so they are always one click away during a service */}
      {!rehearsal && live?.item?.kind === "song" && <GroupButtons slides={gridSlides} current={state?.slide_idx ?? -1} onGo={(i) => show(i)} />}
      <div className="ew-scroll">
      {heardChip}
      {speech?.listening && <div className="heard__caption" title="What the speech engine is hearing">{speech.caption ? `Hearing: ${speech.caption}` : `Listening (${speech.listening})…`}</div>}
      {!screensOn && !rehearsal && (
        <div className="live-notice" role="status">
          <span>You are not live: the slides show here only.</span>
          <button className="wp-btn wp-btn--quiet" onClick={() => void screensPower(true)}>
            Go live
          </button>
        </div>
      )}
      {screensOn && main.condition === "none" && !mainNdi && !rehearsal && (
        // a slim amber notice, not a block pushing the slides down
        <div className="live-notice" role="status">
          <span>No screen is connected: the slides show here only.</span>
          <button className="wp-btn wp-btn--quiet" onClick={() => setLayer("outputs")}>
            Set up a screen
          </button>
        </div>
      )}
      {/* timelines: a song in time with a backing track */}
      <div className="ew-list">
        {(rehearsal ? reh?.media : live?.media) && gridItem?.kind === "media" ? (
          <MediaTile item={(rehearsal ? reh?.media : live?.media)!} current={(rehearsal ? reh?.mode : state?.mode) === "live"} onPick={() => show(0)} live />
        ) : liveView === "list" ? (
          <SlideList
            slides={gridSlides}
            current={rehearsal ? reh?.slide_idx ?? -1 : state?.slide_idx ?? -1}
            onPick={(i) => show(i)}
            live
            confirmed={rehearsal ? reh?.mode === "live" : main.condition === "confirmed" && state?.mode === "live"}
            empty={rehearsal ? "Rehearsal: double-click an item to run it here. Nothing reaches the screens." : "Nothing live yet. Double-click an item in the service order or a slide in Preview (F5 sends what is in Preview)."}
          />
        ) : (
          <SlideGrid
        slides={gridSlides}
        kind={gridItem?.kind}
        media={rehearsal ? reh?.media : live?.media}
        themeId={themeIdOf(gridItem) ?? (rehearsal ? previewRule : live?.rule_theme_id ?? null)}
        current={rehearsal ? reh?.slide_idx ?? -1 : state?.slide_idx ?? -1}
        onPick={(i) => show(i)}
        empty={rehearsal ? "Rehearsal: double-click an item to run it here. Nothing reaches the screens." : "Nothing live yet. Double-click an item in the service order or a slide in Preview."}
        live
        confirmed={rehearsal ? reh?.mode === "live" : main.condition === "confirmed" && state?.mode === "live"}
      />
        )}
      </div>
      </div>
      {/* the Live tools above the monitor, so Preview and Live line up at the bottom and nothing is cut off */}
      <div className="wp-live-tools ew-tools">
        {!rehearsal && live?.item && (
          <button className="wp-btn wp-btn--quiet" onClick={() => void run(api.undoGoLive())} title="Go back to the item that was live before (Ctrl+Z on the Live pane)">
            <Icon name="back" /> Back
          </button>
        )}
        {!rehearsal && live?.item?.kind === "song" && (
          <button className="wp-btn wp-btn--quiet" onClick={() => { const it = live.item as Extract<ProgramItem, { kind: "song" }>; openTab({ id: "song", songId: it.song_id, own: it.song_id === 0 ? it.title : undefined }); }} title="Open this song in the song editor">
            <Icon name="edit" /> Edit
          </button>
        )}
        <span className="wp-spacer" />
        {!rehearsal && <TransitionPicker state={state ?? undefined} run={(p) => void run(p)} />}
        {!rehearsal && (!live?.item || live.item.kind !== "media") && <AutoPicker state={state ?? undefined} run={(p) => void run(p)} hasSlides={!!liveSlides.length} />}
        {!rehearsal && (live?.item?.kind === "song" || live?.item?.kind === "scripture") && (
          <LivePop
            label="Words"
            on={(state?.text_scale ?? 1) !== 1 || (state?.text_shift ?? 0) !== 0 || !!state?.lining_out || !!state?.transpose}
            title="For this item: the words larger, smaller, higher or lower; chords; lining out; lines per slide"
          >
        {!rehearsal && (live?.item?.kind === "song" || live?.item?.kind === "scripture") && (
              <span className="wp-transpose" title="For this item only: the words larger or smaller, higher or lower on every screen. Resets on the next item.">
                Words
                <button className="wp-icon-btn" aria-label="Words smaller" onClick={() => run(api.setTextAdjust((state?.text_scale ?? 1) - 0.1, state?.text_shift ?? 0))}>
                  A−
                </button>
                <button className="wp-icon-btn" aria-label="Words larger" onClick={() => run(api.setTextAdjust((state?.text_scale ?? 1) + 0.1, state?.text_shift ?? 0))}>
                  A+
                </button>
                <button className="wp-icon-btn" aria-label="Words up" onClick={() => run(api.setTextAdjust(state?.text_scale ?? 1, (state?.text_shift ?? 0) - 2))}>
                  <Icon name="up" />
                </button>
                <button className="wp-icon-btn" aria-label="Words down" onClick={() => run(api.setTextAdjust(state?.text_scale ?? 1, (state?.text_shift ?? 0) + 2))}>
                  <Icon name="down" />
                </button>
                {((state?.text_scale ?? 1) !== 1 || (state?.text_shift ?? 0) !== 0) && (
                  <button className="wp-icon-btn" aria-label="Words as the theme has them" title={`${Math.round((state?.text_scale ?? 1) * 100)}%, ${(state?.text_shift ?? 0) > 0 ? "+" : ""}${state?.text_shift ?? 0}`} onClick={() => run(api.setTextAdjust(1, 0))}>
                    <Icon name="reset" />
                  </button>
                )}
              </span>
            )}
            {!rehearsal && live?.item?.kind === "song" && liveSlides.some((x) => x.chords?.length) && (
              <span className="wp-transpose" title="Moves the chords on the stage display for the musicians; the congregation sees no change">
                Chords
                <button className="wp-icon-btn" aria-label="Chords down a semitone" onClick={() => run(api.setTranspose((state?.transpose ?? 0) - 1))}>
                  <Icon name="minus" />
                </button>
                <span className="wp-num">{state?.transpose ? (state.transpose > 0 ? `+${state.transpose}` : state.transpose) : "0"}</span>
                <button className="wp-icon-btn" aria-label="Chords up a semitone" onClick={() => run(api.setTranspose((state?.transpose ?? 0) + 1))}>
                  <Icon name="plus" />
                </button>
              </span>
            )}
            {!rehearsal && live?.item?.kind === "song" && (
              <label className="wp-check wp-check--inline" title="One line at a time for call-and-response singing; the stage display shows the next line large">
                <input type="checkbox" checked={!!state?.lining_out} onChange={(e) => void run(api.setLiningOut(e.target.checked))} /> Lining out
              </label>
            )}
            {live?.item?.kind === "song" && !state?.lining_out && (
              <label className="wp-inline-select">
                <span>Lines</span>
                <select value={state?.lines_per_slide ?? 2} onChange={(e) => void run(api.setLayout(Number(e.target.value)))}>
                  {[1, 2, 3, 4].map((n) => (
                    <option key={n}>{n}</option>
                  ))}
                </select>
              </label>
            )}

          </LivePop>
        )}
        {/* a backing track's timeline and a hymn's tune: kept running while the box is shut */}
        {!rehearsal && (live?.item?.kind === "song" || live?.item?.kind === "announcement") && (
          <LivePop label="Tune" keep title="Play a hymn's tune verse by verse, or a backing track with the slides in step (record the timing once)">
            <TimelineBar item={live?.item} slideIdx={state?.slide_idx ?? 0} slides={liveSlides} onShow={show} />
            {live?.item?.kind === "song" && live.item.song_id !== 0 && <TuneBar songId={live.item.song_id} slides={liveSlides} slideIdx={state?.slide_idx ?? 0} onShow={show} />}
          </LivePop>
        )}
        <LivePop label="Stage" on={!!state?.stage_message} title="A message to the stage display only (the congregation does not see it)">
          <form
            className="wp-stage-note"
            onSubmit={(e) => {
              e.preventDefault();
              void run(api.setStageMessage(stageNote));
            }}
          >
            <input value={stageNote} onChange={(e) => setStageNote(e.target.value)} placeholder="Message to the stage display only" aria-label="Message to the stage display" />
            <button className="wp-btn wp-btn--quiet" type="submit" disabled={!stageNote.trim()}>
              Send
            </button>
            {state?.stage_message && (
              <button className="wp-btn wp-btn--quiet" type="button" onClick={() => (setStageNote(""), void run(api.setStageMessage(null)))}>
                Clear note
              </button>
            )}
          </form>
        </LivePop>
      </div>
      {!rehearsal && goOn && <AdvanceBar on={goOn} title={itemTitle(schedule[goOn.next])} />}
      {!rehearsal && !goOn && state?.auto && <AutoBar state={state} onPause={(p) => void run(api.setAutoPaused(p))} />}
      {!rehearsal && <TitleLine state={state} />}
      {/* every screen as it is now, side by side; the one with the red edge takes the arrow keys */}
      {stripGap("live")}
      <div className={`ew-out ew-out--screens ${mediaOnAir ? "has-media" : ""}`} style={{ "--n": shownScreens.length } as React.CSSProperties}>
        {mediaOnAir && live?.media && (
          <div className="ew-out__info">
            <LiveMediaBar state={state ?? undefined} item={live.media} />
          </div>
        )}
        {shownScreens.map((x) =>
          x.role === watchedRole ? (
            <figure key={x.role} className="scr is-watched" style={shapeStyle(shapeFor(x.role))}>
              <div ref={liveSurface} className="wp-live-surface ew-out__mon" tabIndex={0} aria-label="Live. Space or right arrow: next slide. Left arrow: previous. Escape: blank. L: logo. C: clear.">
                <div className="wp-monitor wp-monitor--flush">
                  {screenPicture(x, true)}
                  {/* only a real problem shows here; a slide on its way does not */}
                  {!rehearsal && (main.condition === "unconfirmed" || main.condition === "disconnected") && (
                    <div
                      className="wp-monitor__flag is-warn"
                      title={`${main.condition === "disconnected" ? "The main screen is disconnected" : "The main screen has not confirmed this slide"}. This shows the last picture it confirmed${main.confirmedAt ? ", at " + new Date(main.confirmedAt).toLocaleTimeString() : ""}.`}
                    >
                      {/* short, one line: the monitor is small */}
                      {main.condition === "disconnected" ? "Disconnected" : "Not confirmed"}
                    </div>
                  )}
                </div>
              </div>
              <figcaption>
                {moreScreens ? (
                  <select value={watchedRole} onChange={(e) => setMonitorRole(e.target.value)} aria-label="Live picture shows" title="Which screen this monitor shows">
                    {allScreens.map((y) => (
                      <option key={y.role} value={y.role}>
                        {y.name}
                      </option>
                    ))}
                  </select>
                ) : (
                  x.name
                )}
              </figcaption>
            </figure>
          ) : (
            <figure key={x.role} className="scr" style={shapeStyle(shapeFor(x.role))}>
              <button className="scr__pick" onClick={() => setMonitorRole(x.role)} title={`Watch ${x.name}`} aria-label={`Watch ${x.name}`}>
                <span className="wp-monitor wp-monitor--flush">{screenPicture(x, false)}</span>
              </button>
              <figcaption>{x.name}</figcaption>
            </figure>
          ),
        )}
      </div>
    </section>
  );

  const songTab = tabs.find((t): t is Extract<Tab, { id: "song" }> => t.id === "song");
  // the song being edited, if it is in the open service (prefer the selected row)
  const editingSongId = songTab ? songTab.songId : null;
  const editingOwn = songTab?.own ?? "";
  // songs kept in the service only share the number 0: the title says which one is open
  const isEdited = (it: ProgramItem | null | undefined): it is Extract<ProgramItem, { kind: "song" }> => it?.kind === "song" && it.song_id === editingSongId && (it.song_id !== 0 || it.title === editingOwn);
  const songInService = (() => {
    if (editingSongId == null) return null;
    const sel = selected != null ? schedule[selected] : null;
    if (isEdited(sel)) return { index: selected!, item: sel };
    const index = schedule.findIndex(isEdited);
    return index >= 0 ? { index, item: schedule[index] as Extract<ProgramItem, { kind: "song" }> } : null;
  })();
  const appButtons = (
    <>
        <button
          className="wp-theme-toggle"
          onClick={() => setUiTheme(document.documentElement.dataset.theme === "light" ? "dark" : "light")}
          title={document.documentElement.dataset.theme === "light" ? "Switch to the dark theme" : "Switch to the light theme"}
          aria-label={document.documentElement.dataset.theme === "light" ? "Switch to dark appearance" : "Switch to light appearance"}
          aria-pressed={document.documentElement.dataset.theme === "dark"}
        >
          <Icon name={uiTheme === "light" || (uiTheme === "system" && document.documentElement.dataset.theme === "light") ? "moon" : "sun"} />
        </button>
        <button className="wp-btn wp-btn--quiet" onClick={() => (setSettingsPage(undefined), openTab({ id: "settings" }))} title="Settings: appearance, brand, outputs, NDI, import, backups, profiles… (Ctrl+K searches everything)">
          <Icon name="settings" /> <span className="lbl1">Settings</span>
        </button>
    </>
  );
  return (
    <div className={`wp-control ${prefs.lowSpecUi ? "is-lowspec" : ""}`} ref={shell}>
      <DialogHost />
      {/* one calm row while only the service is open; the tabs come with a second page */}
      {tabs.length > 1 && <nav className="wp-wstabs" aria-label="Workspace">
        <AppMenu onPick={(id) => menuRef.current(id)} />
        {tabs.map((t) => (
          <div key={t.id} className={`wp-wstab ${activeTab === t.id ? "is-active" : ""}`}>
            <button onClick={() => setActiveTab(t.id)} aria-current={activeTab === t.id}>
              {tabName(t)}
              {unsaved.has(t.id) && <span className="wp-wstab__dot" role="img" aria-label="Not saved yet" title="Not saved yet" />}
            </button>
            {t.id !== "service" && (
              <button className="wp-wstab__x" aria-label="Close tab" onClick={() => void askCloseTab(t)}>
                <Icon name="close" />
              </button>
            )}
          </div>
        ))}
        <span className="wp-spacer" />
        {activeTab !== "service" && (
        <div className="wp-bar--strip" role="status" aria-label="On the screens">
          <span className={`wp-live-state wp-live-state--${stateClass}`}>
            <span className="wp-dot" aria-hidden="true" />
            {mainLabel}
          </span>
          <span className="wp-pane__sub">{conf?.item ? itemTitle(conf.item) : ""}</span>
          <button className={`wp-btn wp-mode ${state?.mode === "blank" ? "is-on is-on--blank" : ""}`} aria-pressed={state?.mode === "blank"} onClick={() => toggleMode("blank")} title={state?.mode === "blank" ? "Blank is on: press again to bring the words back" : "Black screens"}>
            {state?.mode === "blank" && <span className="wp-mode__dot" aria-hidden="true" />}
            <Icon name="blank" /> Blank{state?.mode === "blank" && <span className="wp-mode__on">ON</span>}
          </button>
          <button className="wp-btn" onClick={() => setActiveTab("service")}>
            Return to service
          </button>
        </div>
        )}
        <span className="wp-spacer" />
        {appButtons}
      </nav>}

      {activeTab === "service" ? (
        <header ref={barRef} className={`wp-bar ${tight ? `is-tight${tight >= 2 ? " is-tighter" : ""}` : ""} ${tight >= 3 ? "wp-bar--two" : ""}`}>
          <div className="wp-bar__where">
            {tabs.length <= 1 && <AppMenu onPick={(id) => menuRef.current(id)} />}
            <button className="wp-crumb" onClick={() => setLayer("profiles")} title="Profiles">
              {profile.name || "Profile"}
            </button>
            <span className="wp-crumb__sep" aria-hidden="true">
              /
            </span>
            <button data-opens-popover className="wp-crumb wp-crumb--strong" onClick={() => setLayer("service")} title="Open or start a service order">
              {service?.name ?? "Unsaved service"}
            </button>
          </div>
          <div className="quick">
            <label className="wp-search wp-search--quick">
              <Icon name="book" />
              <CompleteInput
                ref={quickInput}
                value={quick}
                fill={quickPick < quickBooks.length ? `${quickBooks[quickPick].name} ` : quickPick === quickBooks.length ? songFor(quick, quickHits.slice(0, 1))?.full : null}
                placeholder="555, a song, John 3:16"
                aria-label="Hymn number, song or scripture. Enter puts it in Preview, Shift+Enter on the screens."
                aria-expanded={quickRows > 0}
                aria-controls="quick-hits"
                onValue={(now, was) => (setQuickPick(0), setQuickIn(true), setQuick((now.length > was.length && toChapter(now, books, hymnbooks)) || now))}
                onFocus={() => setQuickIn(true)}
                onBlur={() => setTimeout(() => (setQuickHits([]), setQuickIn(document.activeElement === quickInput.current)), 150)}
                onKey={(e) => {
                  if (e.key === "Enter" && quick.trim()) e.preventDefault(), void quickStage(e.shiftKey);
                  else if (e.key === "ArrowDown" && quickRows) e.preventDefault(), setQuickPick((i) => (i + 1) % quickRows);
                  else if (e.key === "ArrowUp" && quickRows) e.preventDefault(), setQuickPick((i) => (i - 1 + quickRows) % quickRows);
                  else if (e.key === "Escape") e.preventDefault(), setQuick(""), (e.target as HTMLInputElement).blur();
                }}
              />
            </label>
            {quickRows > 0 && (
              <ul className="quick__hits" id="quick-hits" role="listbox" aria-label="What this may be">
                {quickBooks.map(({ book, name }, i) => (
                  <li key={`b${book.no}`} role="option" aria-selected={i === quickPick} className={i === quickPick ? "is-on" : ""} onMouseDown={(e) => (e.preventDefault(), void quickStage(false, i))}>
                    <Icon name="book" />
                    <span className="quick__title">{name}</span>
                    {book.chapters && <span className="quick__line">{book.chapters === 1 ? "1 chapter" : `${book.chapters} chapters`}</span>}
                  </li>
                ))}
                {quickHits.map((h, n) => [h, n + quickBooks.length] as const).map(([h, i]) => (
                  <li
                    key={h.id}
                    role="option"
                    aria-selected={i === quickPick}
                    className={i === quickPick ? "is-on" : ""}
                    onMouseDown={(e) => (e.preventDefault(), void quickStage(e.shiftKey, i))}
                  >
                    <span className="quick__num">{h.numbers.join(" · ")}</span>
                    <span className="quick__title">{h.title}</span>
                    {h.first_line && <span className="quick__line">{h.first_line}</span>}
                  </li>
                ))}
                <li className="quick__keys" aria-hidden="true">
                  <kbd>Enter</kbd> Preview · <kbd>Shift</kbd>+<kbd>Enter</kbd> on the screens · <kbd>↑</kbd><kbd>↓</kbd> choose
                </li>
              </ul>
            )}
          </div>
          <ServiceActions state={state} looks={!rehearsal && <LooksMenu say={say} />} />
          <span className="wp-spacer" />
          <button className={`wp-btn wp-btn--quiet wp-listen ${speech?.listening ? "is-on" : ""}`} onClick={toggleListening} title={speech?.listening ? "Stop listening for Bible references" : "Listen to the preacher's microphone for Bible references (experimental)"} aria-pressed={!!speech?.listening}>
            <Icon name="mic" /> <span className={speech?.starting || speech?.listening ? undefined : "lbl1"}>{speech?.starting ? "Starting…" : speech?.listening ? "Listening" : "Listen"}</span>
          </button>
          <button className={`wp-btn wp-btn--quiet ${rec?.running ? "rec-on" : ""}`} onClick={() => setLayer(layer === "record" ? null : "record")} title="Record the service, or go live on YouTube, Facebook or StreamRelay">
            {rec?.running ? <span className="rec__dot" aria-hidden="true" /> : <Icon name="video" />} {rec?.running ? `${Math.floor(rec.seconds / 60)}:${String(rec.seconds % 60).padStart(2, "0")}` : <span className="lbl1">Record</span>}
          </button>
          {/* the tools used less often, in one menu; any that is on shows as a chip */}
          {rehearsal && <span className="tool-chip is-on">Rehearsal</span>}
          {state?.camera && (
            <button className="tool-chip is-on" onClick={() => setCamBar(!camBar)} title={camBar ? "Hide the cameras" : "Show the cameras"}>
              <Icon name="video" /> {state.camera.name || state.camera.label || "Camera"}
            </button>
          )}
          {state?.subtitles && <span className="tool-chip is-on">Subtitles</span>}
          {music?.status.playing && (
            <button data-opens-popover className="tool-chip is-on" onClick={() => setLayer("music")}>
              <Icon name="music" /> {music.status.paused ? "Paused" : music.status.title ?? "Music"}
            </button>
          )}
          {soundInputs.some((i) => !i.muted) && (
            <button data-opens-popover className="tool-chip is-on mic-chip" onClick={() => setLayer("sound")} aria-label="Sound: an input is open" title={`Open: ${soundInputs.filter((i) => !i.muted).map((i) => i.name).join(", ")}`}>
              <Icon name="mic" /> <span>{soundInputs.filter((i) => !i.muted).length === 1 ? soundInputs.find((i) => !i.muted)!.name : `${soundInputs.filter((i) => !i.muted).length} inputs open`}</span>
            </button>
          )}
          {preService && <span className="tool-chip is-on">Pre-service · {preService.startsAt}</span>}
          <div className="tools-menu">
            <button data-opens-popover className={`wp-btn wp-btn--quiet ${toolsOpen ? "is-on" : ""}`} aria-expanded={toolsOpen} aria-haspopup="true" onClick={() => setToolsOpen((x) => !x)} title="Rehearsal, transcript, camera, subtitles, music, pre-service">
              Tools <Icon name="caret" />
            </button>
            {toolsOpen && (
              <>
                <ToolsPop onClose={() => setToolsOpen(false)}>
              <label className={`wp-switch ${rehearsal ? "is-on" : ""}`} title="Practise the service without sending anything to the screens">
                <input type="checkbox" checked={rehearsal} onChange={(e) => (setRehearsal(e.target.checked), setReh(null))} /> Rehearsal
              </label>

              <button className={`wp-btn wp-btn--quiet ${transcriptOpen ? "is-on" : ""} ${speech?.warning ? "is-warn" : ""}`} onClick={() => setTranscriptOpen((x) => !x)} title="The live transcript, the microphone level and the scriptures detected">
                Transcript{speech?.warning ? <Icon name="alert" /> : null}
              </button>
              <button className="wp-btn wp-btn--quiet" onClick={() => (setCheckNow(true), setLayer("dashboard"))} title="Before the service: every screen and NDI stream, each item of the service order, cameras, pictures, backup">
                <Icon name="check" /> Check before the service
              </button>
              <button data-opens-popover className={`wp-btn wp-btn--quiet ${monitor ? "is-on" : ""}`} onClick={() => setMonitor((x) => !x)} title="The pictures NDI and the stream are sending, whether OBS or vMix is receiving them, and a test for NDI">
                <Icon name="monitor" /> Stream monitor
              </button>
              <button className={`wp-btn wp-btn--quiet wp-cam ${camBar || state?.camera ? "is-on" : ""}`} aria-pressed={camBar} onClick={() => (setCamBar(!camBar), setToolsOpen(false))} title="All your cameras in a row above the library: choose one, then cut or fade to it">
                <Icon name="video" /> {camBar ? "Hide the cameras" : "Cameras"}
              </button>
              <select
                className={`wp-subs ${state?.subtitles ? "is-on" : ""}`}
                value={state?.subtitles ?? ""}
                title="Live sermon subtitles (experimental): what the preacher says, as captions"
                aria-label="Subtitles"
                onChange={async (e) => {
                  const t = (e.target.value || null) as "stream" | "screens" | "both" | null;
                  await run(api.setSubtitles(t));
                  // captions need the whole sermon, not only Bible references
                  if (t && (!speech?.listening || speechCfg.refsOnly)) {
                    try {
                      await api.speechStart(speechCfg.engine, speechCfg.mic || null, false);
                      say("Subtitles on. Listening to everything the preacher says.");
                    } catch (err) {
                      say(String(err instanceof Error ? err.message : err), true);
                    }
                  }
                }}
              >
                <option value="">Subtitles off</option>
                <option value="stream">Subtitles: stream</option>
                <option value="screens">Subtitles: screens</option>
                <option value="both">Subtitles: both</option>
              </select>
              <button data-opens-popover className={`wp-btn wp-btn--quiet wp-music-chip ${music?.status.playing ? "is-on" : ""}`} onClick={() => setLayer(layer === "music" ? null : "music")} title={music?.status.title ?? "Background music"}>
                <Icon name="music" /> {music?.status.playing ? (music.status.paused ? "Paused" : music.status.ducked ? "Music (quiet)" : music.status.title ?? "Music") : "Music"}
              </button>

              <button data-opens-popover className="wp-btn wp-btn--quiet" onClick={() => setLayer(layer === "sound" ? null : "sound")} title="The volume of the video, the music, microphones and capture cards">
                <Icon name="speaker" /> Sound
              </button>

              <button className={`wp-btn wp-btn--quiet ${preService ? "is-on" : ""}`} onClick={() => setLayer(layer === "preservice" ? null : "preservice")} title="Countdown, announcements and music before the service; the first item goes live on time">
                <Icon name="timer" /> {preService ? `Pre-service · ${preService.startsAt}` : "Pre-service"}
              </button>
                </ToolsPop>
              </>
            )}
          </div>
          <TimerChip timer={state?.timer ?? null} onClick={() => setLayer(layer === "timer" ? null : "timer")} />
          <button data-opens-popover className={`wp-btn wp-btn--quiet ${state?.alert ? "is-on" : ""}`} onClick={() => setLayer(layer === "alert" ? null : "alert")} title="A line over the slides: a car number, a child wanted at the door">
            <Icon name="alert" /> <span className={state?.alert ? undefined : "lbl1"}>{state?.alert ? "Alert on" : "Alert"}</span>
          </button>
          {tabs.length <= 1 && appButtons}
          
        </header>
      ) : null}

      {oldThemes.length > 0 && !(state?.mode === "live" && live?.item) && <OldThemes themes={oldThemes} onDone={(text) => (setOldThemes([]), text && say(text))} />}
      {update && !(state?.mode === "live" && live?.item) && (
        <div className="wp-banner" role="status">
          <span>Worship Presenter {update.version} is available.{update.notes ? ` ${update.notes}` : ""}</span>
          <button className="wp-btn wp-btn--primary" onClick={() => void api.updateInstall().catch((e) => say(String(e instanceof Error ? e.message : e), true))}>
            Install and restart
          </button>
          <button className="wp-btn wp-btn--quiet" onClick={() => ((updateLater.current = update.version), setUpdate(null))}>
            Later
          </button>
        </div>
      )}
      {rehearsal && (
        <div className="wp-banner wp-banner--warn" role="status">
          <span>Rehearsal mode. Sending to Live, Blank and the Live pane drive a simulator; nothing reaches the screens.</span>
          <button className="wp-btn" onClick={() => (setRehearsal(false), setReh(null))}>
            End rehearsal
          </button>
        </div>
      )}
      {held.length > 0 && (
        <div className="wp-banner wp-banner--warn" role="alert">
          <span>{held.map((r) => ROLE_NAMES[r] ?? r).join(" and ")} came back after being lost and is showing black.</span>
          {held.map((r) => (
            <button key={r} className="wp-btn" onClick={() => void run(api.releaseOutput(r))}>
              Resume {ROLE_NAMES[r] ?? r}
            </button>
          ))}
        </div>
      )}
      <ProgressHost />
      {notice && (
        <div className={`wp-banner wp-banner--notice ${notice.bad ? "wp-banner--bad" : ""}`} role={notice.bad ? "alert" : "status"}>
          <div className="wp-banner__body">
            <span className="wp-banner__text">{notice.text}</span>
            {noticeOpen && notice.details && (
              <ul className="wp-banner__details" aria-label="Details">
                {notice.details.map((d, i) => (
                  <li key={i}>{d}</li>
                ))}
              </ul>
            )}
          </div>
          {!!notice.details?.length && (
            <button className="wp-btn wp-btn--quiet" aria-expanded={noticeOpen} onClick={() => setNoticeOpen((o) => !o)}>
              {noticeOpen ? "Hide details" : `Details (${notice.details.length})`}
            </button>
          )}
          {notice.action && (
            <button className="wp-btn" onClick={() => (notice.action!.run(), setNotice(null))}>
              {notice.action.label}
            </button>
          )}
          <button className="wp-icon-btn" aria-label="Dismiss" title="Dismiss (Esc)" onClick={() => setNotice(null)}>
            <Icon name="close" />
          </button>
        </div>
      )}

      <div className="wp-work">
        {activeTab === "service" ? (
          <div className="ew" ref={ewRef} data-pic={ew.previewPic ? "" : undefined} data-scr={ew.livePics ? "" : undefined} style={sizeVars(ew) as React.CSSProperties}>
            <div className="ew-top">
              {wide && (
                <>
                  <div className="wp-cell ew-cell ew-cell--order">{schedulePane}</div>
                  <Gap
                    axis="x"
                    label="Resize the service order"
                    {...gap}
                    back={() => saveEw({ schedule: SIZES.schedule })}
                    begin={() => {
                      const from = ewWidth(".ew-cell--order");
                      const most = Math.min(520, ewWidth(".ew-top") * 0.4);
                      return (d) => ({ schedule: Math.round(within(from + d, 210, most)) });
                    }}
                  />
                </>
              )}
              <div className="wp-cell ew-cell ew-cell--preview">{previewPane}</div>
              <Gap
                axis="x"
                label="Resize Preview and Live"
                {...gap}
                back={() => saveEw({ split: SIZES.split })}
                begin={() => {
                  const from = ewWidth(".ew-cell--preview");
                  const both = from + ewWidth(".ew-cell--live");
                  const least = Math.min(380, both * 0.4);
                  // it catches in the middle: the two the same size
                  return (d) => ({ split: Math.abs(from + d - both / 2) < 7 ? 0.5 : within(from + d, least, both - least) / Math.max(1, both) });
                }}
              />
              <div className="wp-cell ew-cell ew-cell--live">
                {livePane}
              </div>
            </div>
            {camBar && (
              <CameraBar
                setup={camSetup}
                state={state ?? null}
                rehearsal={!!rehearsal}
                named={!!prefs.lowSpecUi}
                say={say}
                onSetup={() => setLayer("camera")}
                onLayout={(id) => openTab({ id: "camlayout", layoutId: id })}
                onClose={() => setCamBar(false)}
              />
            )}
            <Gap
              axis="y"
              label="Resize the upper and lower rows"
              {...gap}
              back={() => saveEw({ top: SIZES.top })}
              begin={() => {
                const box = ewRef.current;
                const css = box ? getComputedStyle(box) : null;
                // the room inside its edges: what the % is of
                const h = Math.max(1, (box?.clientHeight ?? 800) - (css ? parseFloat(css.paddingTop) + parseFloat(css.paddingBottom) : 0));
                const from = ((ewRef.current?.querySelector(".ew-top")?.getBoundingClientRect().height ?? 0) / h) * 100;
                return (d) => ({ top: within(from + (d / h) * 100, 30, 80) });
              }}
            />
            <div className="ew-bottom">
              {/* backgrounds stay at the bottom left, under the service order */}
              <BackgroundsDock
                current={state?.background?.media_id ?? null}
                version={libraryVersion}
                onPick={(id) => void run(api.setBackground(id))}
                onError={() => {}}
                onAdd={() => setLibTab("media")}
                note={(() => {
                  // when the main screen is not showing the picked background, say why (and fix it where one click can)
                  if (!state?.background) return null;
                  if (state.media_off)
                    return (
                      <>
                        Hidden: <b>Media</b> is off on the toolbar.{" "}
                        <button className="btn-quiet" onClick={() => void run(api.setMediaOff(false))}>
                          Turn media on
                        </button>
                      </>
                    );
                  const main = screens.find((x) => x.role === "main");
                  const look = main?.look ?? defaultLook("main");
                  if (look === "words") return <>Hidden: the main screen shows words only (Settings → Screens and outputs).</>;
                  if (main && !(main.takes_backgrounds ?? look === "full")) return <>Hidden: the main screen is set not to take backgrounds (Settings → Screens and outputs).</>;
                  const k = live?.item?.kind;
                  if (state.mode !== "blank" && state.mode !== "logo" && (k === "announcement" || k === "media" || k === "web"))
                    return <>Not shown behind {k === "media" ? "a picture or video" : k === "web" ? "a web page" : "a presentation"}: it comes back with the next song or reading.</>;
                  return null;
                })()}
              />
              <Gap
                axis="x"
                label="Resize Backgrounds and the library"
                {...gap}
                back={() => saveEw({ backgrounds: null })}
                begin={() => {
                  const from = ewWidth(".bg-dock");
                  const most = ewWidth(".ew-bottom") * 0.5;
                  // it catches in line with the service order above
                  return (d) => ({ backgrounds: wide && Math.abs(from + d - ew.schedule) < 7 ? null : Math.round(within(from + d, 210, most)) });
                }}
              />
              <div className="ew-bottom__lib">{libraryDock}</div>
              {titlesOpen ? (
                <>
                  <Gap
                    axis="x"
                    label="Resize the library and Titles"
                    {...gap}
                    back={() => saveEw({ titles: SIZES.titles })}
                    begin={() => {
                      const from = ewWidth(".tcard");
                      const most = ewWidth(".ew-bottom") * 0.4;
                      return (d) => ({ titles: Math.round(within(from - d, 210, most)) });
                    }}
                  />
                  <TitlesCard state={state ?? null} rehearsal={!!rehearsal} onEdit={(request) => openTab({ id: "titles", request, n: Date.now() })} onHide={() => saveEw({ titlesOpen: false })} />
                </>
              ) : (
                <TitlesStrip on={!rehearsal && !!state?.title} onShow={() => saveEw({ titlesOpen: true })} />
              )}
            </div>
          </div>
        ) : null}
        {/* the tab in view, and behind the service any other with work that is not saved */}
        {tabs
          .filter((t) => t.id !== "service" && (t.id === activeTab || unsaved.has(t.id)))
          .map((editorTab) => (
            <div key={editorTab.id} className="wp-tabpage" hidden={editorTab.id !== activeTab}>
              <UnsavedHere.Provider value={reportFor(editorTab.id)}>
                {editorTab.id === "canvas" ? (
          <CanvasEditor key={editorTab.role ?? "main"} role={editorTab.role} onClose={() => closeTab("canvas")} />
        ) : editorTab.id === "squeeze" ? (
          <CanvasEditor key={`sq${editorTab.squeezeId}`} squeeze={editorTab.squeezeId} onClose={() => closeTab("squeeze")} />
        ) : editorTab.id === "camlayout" ? (
          <CanvasEditor key={`cl${editorTab.layoutId}`} layout={editorTab.layoutId} onClose={() => closeTab("camlayout")} />
        ) : editorTab.id === "titles" ? (
          <TitlesEditor key={editorTab.n} request={editorTab.request} onClose={() => closeTab("titles")} />
        ) : editorTab.id === "themes" ? (
          <ThemeEditor request={themeRequest} onClose={() => closeTab("themes")} />
        ) : editorTab.id === "ann" ? (
          <AnnouncementEditor
            key={`${editorTab.deckId}-${editorTab.template?.title ?? ""}`}
            deckId={editorTab.deckId}
            template={editorTab.template}
            onClose={() => closeTab("ann")}
            onSaved={(id, title) => {
              setLibraryVersion((v) => v + 1);
              if (id < 0) return;
              steps.follow((sc) => sc.map((it) => (it.kind === "announcement" && it.presentation_id === id ? { ...it, title } : it)));
              if (preview?.item.kind === "announcement" && preview.item.presentation_id === id) void load({ ...preview.item, title });
              if (live?.item?.kind === "announcement" && live.item.presentation_id === id) say("Saved. The announcements on the screens keep their old slides until you send them live again.");
            }}
          />
        ) : editorTab.id === "settings" ? (
          <Settings
            initial={settingsPage}
            uiTheme={uiTheme}
            setUiTheme={setUiTheme}
            views={view}
            mainLive={!!live?.item && state?.mode === "live"}
            onOpenOutputs={() => setLayer("outputs")}
            onEditCanvas={(role) => openTab({ id: "canvas", role })}
            onOpen={(what) => setLayer(what)}
            onResetPanes={() => panes.reset()}
          />
        ) : editorTab.id === "song" ? (
          <SongEditor
            key={`${editorTab.songId}:${editorTab.own ?? ""}`}
            songId={editorTab.songId}
            onClose={() => closeTab("song")}
            serviceItem={songInService ? (songInService.item as { title?: string; lyrics?: { lang: string; body: string }[] | null }) : null}
            onApply={
              editorTab.songId != null
                ? (lyrics) => {
                    const id = editorTab.songId!;
                    const title = songInService?.item.title ?? (editorTab.own || preview?.caption || "");
                    if (songInService) setSchedule((sc) => sc.map((it, i) => (i === songInService.index && it.kind === "song" ? { ...it, lyrics } : it)));
                    else setSchedule((sc) => [...sc, { kind: "song", song_id: id, title, lyrics }]);
                    if (isEdited(preview?.item)) void load({ ...preview!.item, lyrics } as ProgramItem);
                    say(lyrics ? "These words are used in this service only. The library is unchanged." : "This service uses the library words again.");
                  }
                : undefined
            }
            onSaved={(id, title, isLive) => {
              setLibraryVersion((v) => v + 1);
              // a song that was in this service only is now the library's
              if (editorTab.songId === 0 && songInService) steps.follow((sc) => sc.map((it) => (it === songInService.item && it.kind === "song" ? { ...it, song_id: id, title, lyrics: null } : it)));
              // saved for every service: this service takes the saved words too (words kept for
              // this service only were what the editor opened with, and are now the library's)
              steps.follow((sc) => sc.map((it) => (it.kind === "song" && it.song_id === id ? { ...it, title, lyrics: null } : it)));
              if (preview?.item.kind === "song" && preview.item.song_id === id) void load({ ...preview.item, title, lyrics: null });
              if (isLive && !rehearsal)
                setNotice({ text: "Saved to the library. This song is on the screens and still shows the old words.", action: { label: "Update the screens", run: () => void run(api.refreshLiveItem(title)) } });
            }}
            onDeleted={(id) => {
              setLibraryVersion((v) => v + 1);
              steps.follow((sc) => sc.filter((it) => !(it.kind === "song" && it.song_id === id)));
              if (preview?.item.kind === "song" && preview.item.song_id === id) setPreview(null);
            }}
          />
        ) : null}
              </UnsavedHere.Provider>
            </div>
          ))}
      </div>

      <footer className="wp-status">
        <NdiStatusItems onOpen={() => setLayer("outputs")} say={say} />
        {[...(mainNdi ? [] : ["main"]), ...roles.filter((r) => r !== "main")].map((r) => {
          const v: OutputView = view(r);
          return (
            <button key={r} className={`wp-status__out wp-status__out--${v.condition}`} onClick={() => setLayer("outputs")} title="Output details">
              {outputLabel(v, state?.mode)}
            </button>
          );
        })}
        {conf?.item && confSlides.length > 0 && (
          <span className="wp-num">
            Slide {(confState?.slide_idx ?? 0) + 1} of {confSlides.length}
          </span>
        )}
        <span className="wp-spacer" />
        {saved && <span className={saved === "failed" ? "wp-status__bad" : ""}>{saved === "saving" ? "Saving…" : saved === "saved" ? "Service saved" : "Service not saved"}</span>}
        <button className="wp-status__out" onClick={() => setLayer("backups")}>
          Backup: {lastBackup ?? "none yet"}
        </button>
        {!isDesktop && <span>Browser preview</span>}
        <Clock />
      </footer>

      {layer === "palette" && <Palette commands={commands} onClose={() => setLayer(null)} />}
      {layer === "shortcuts" && <ShortcutSheet onClose={() => setLayer(null)} />}
      {activeTab === "service" && (
        <GettingStarted
          wentLive={!!live?.item && state?.mode === "live"}
          onDo={(step) => {
            if (step === "screen") return setLayer("outputs");
            if (step === "songs" || step === "bible") return setSettingsPage("import"), openTab({ id: "settings" });
            setLibTab("songs");
            setSourceTab("library");
            say("Double-click a song to put it in Preview, then double-click it there (or press F5) to send it to Live.");
          }}
        />
      )}
      {recovery && !recentCrash(recovery) && recoveredItem(recovery, schedule, service?.id ?? null) && (
        <div className="recovery" role="alert">
          <strong>Worship Presenter closed unexpectedly</strong>
          <span>
            Pick up where you were: {itemTitle(recoveredItem(recovery, schedule, service?.id ?? null)!)}, slide {recovery.slide_idx + 1}.
          </span>
          <button
            className="wp-btn wp-btn--primary"
            onClick={() => {
              const it = recoveredItem(recovery, schedule, service?.id ?? null)!;
              void run(api.goLive(it, recovery.slide_idx)).then(() => say(`Back on the screens: ${itemTitle(it)}.`));
              setRecovery(null);
              void api.recoveryDismiss();
            }}
          >
            Resume
          </button>
          <button className="wp-btn wp-btn--quiet" onClick={() => (setRecovery(null), void api.recoveryDismiss())}>
            Dismiss
          </button>
        </div>
      )}
      {layer === "pco" && <PcoPanel onAdd={(items, replace) => setSchedule((sc) => (replace ? items : [...sc, ...items]))} onClose={() => setLayer(null)} />}
      {layer === "lectionary" && <LectionaryPanel serviceDate={service?.service_date ?? null} onAdd={(items) => setSchedule((sc) => [...sc, ...items])} onClose={() => setLayer(null)} />}
      {exportIds && <SongExportDialog ids={exportIds} onClose={() => setExportIds(null)} />}
      {(layer === "package-export" || layer === "package-import") && <PackageDialog mode={layer === "package-export" ? "export" : "import"} onClose={() => setLayer(null)} />}
      {layer === "props" && <PropsPanel showing={state?.props ?? []} onClose={() => setLayer(null)} />}
      {layer === "squeeze" && <SqueezePanel state={state ?? null} onClose={() => setLayer(null)} onEdit={(id) => (setLayer(null), openTab({ id: "squeeze", squeezeId: id }))} />}
      {layer === "macros" && <MacrosPanel onRun={(m) => void runMacro(m)} onClose={() => setLayer(null)} />}
      {slideMenu && preview && (
        <ContextMenu x={slideMenu.x} y={slideMenu.y} onClose={() => setSlideMenu(null)}>
          <div className="wp-note" style={{ padding: "4px 10px" }}>
            When this slide goes live, run:
          </div>
          {[{ id: null, name: "Nothing" } as { id: number | null; name: string }, ...macroList].map((m) => {
            const k = slideKey(preview.item, preview.slides, slideMenu.i);
            const on = k && (previewActions.get(k[2]) ?? null) === m.id;
            return (
              <button
                key={m.id ?? "none"}
                role="menuitem"
                onClick={() => {
                  setSlideMenu(null);
                  if (!k) return;
                  void api.slideActionSet(k[0], k[1], k[2], m.id).then(() =>
                    api.slideActions(k[0], k[1]).then((l) => {
                      setPreviewActions(new Map(l));
                      if (liveItemKey === JSON.stringify(k.slice(0, 2))) setLiveActions(new Map(l));
                    }),
                  );
                }}
              >
                {on ? <Icon name="check" /> : null}
                {m.name}
              </button>
            );
          })}
        </ContextMenu>
      )}
      {layer === "outputs" && (
        <div className="wp-scrim" onMouseDown={(e) => e.target === e.currentTarget && void closeOutputs()}>
          <div className="wp-dialog wp-dialog--wide" role="dialog" aria-modal="true" aria-label="Options: outputs">
            <header className="wp-dialog__head">
              <h2>Options: outputs</h2>
              <button className="wp-btn wp-btn--quiet" onClick={() => void closeOutputs()} autoFocus>
                Done
              </button>
            </header>
            <UnsavedHere.Provider value={reportFor("outputs-box")}>
              <OutputOptions views={view} mainLive={!!live?.item && state?.mode === "live"} onEditCanvas={(role) => (setLayer(null), void openTab({ id: "canvas", role }))} />
            </UnsavedHere.Provider>
          </div>
        </div>
      )}
      {layer === "import" && <ImportDialog onClose={() => (setLayer(null), setLibraryVersion((v) => v + 1))} />}
      {layer === "backups" && <BackupsDialog onClose={() => (setLayer(null), reopenLast())} onRestored={afterRestore} />}
      {layer === "profiles" && <ProfilesDialog somethingLive={state?.mode === "live" && !!live?.item} onClose={() => (setLayer(null), api.currentProfile().then(setProfile).catch(() => {}))} />}
      {autoFor != null && schedule[autoFor] && (
        <AdvanceDialog
          item={schedule[autoFor]}
          title={itemTitle(schedule[autoFor])}
          onClose={() => setAutoFor(null)}
          onSave={(auto) => {
            const was = schedule[autoFor];
            setSchedule((sc) => sc.map((x, k) => (k === autoFor ? { ...x, auto } : x)));
            if (preview && selected === autoFor && sameItem(preview.item, was)) setPreview({ ...preview, item: { ...preview.item, auto } });
            setAutoFor(null);
          }}
        />
      )}
      {layer === "service" && <ServiceMenu current={service?.id ?? null} onOpen={openService} onGone={afterRestore} onClose={() => setLayer(null)} />}
      {layer === "timer" && <TimerPanel state={state} onClose={() => setLayer(null)} />}
      {transcriptOpen && (
        <TranscriptPanel
          speech={speech}
          onStart={() => void (speech?.listening ? undefined : toggleListening())}
          onStop={() => void api.speechStop()}
          onPreview={(r) => heardPreview(r)}
          onLive={(r) => heardLive(r)}
          onClose={() => setTranscriptOpen(false)}
        />
      )}
      {monitor && <StreamMonitor rec={rec} onClose={() => setMonitor(false)} />}
      {layer === "dashboard" && (
        <OutputsPanel
          items={schedule}
          autoRun={checkNow}
          onChecked={(w) => setWrong(new Map([...w].flatMap(([i, why]) => (schedule[i] ? [[schedule[i], why] as const] : []))))}
          extra={rehearsal ? [{ id: "rehearsal", label: "Rehearsal", status: "bad", detail: "Rehearsal is on: nothing goes to the screens. Switch it off in Tools.", fix: "rehearsal" }] : []}
          cameras={[...(camSetup?.cameras ?? []), ...canvasCameras].filter((c, i, all) => all.findIndex((x) => x.device_id === c.device_id) === i)}
          onClose={() => (setLayer(null), setCheckNow(false))}
          onFix={(where) => {
            setLayer(null);
            setCheckNow(false);
            if (where === "screens") void api.screensPower(true);
            else if (where === "rehearsal") setRehearsal(false);
            else if (where === "service") setLayer("service");
            else if (where === "camera") setLayer("camera");
            else if (where === "outputs") setLayer("outputs");
            else if (where === "themes") openTab({ id: "themes" });
            else if (where === "logo") (setActiveTab("service"), setLibTab("media"), setSourceTab("library"), say("Right-click a picture in Media and choose “Use As Logo Background”."));
            else if (where.startsWith("squeeze:")) openTab({ id: "squeeze", squeezeId: Number(where.slice(8)) || null });
            else if (where.startsWith("canvas:")) openTab({ id: "canvas", role: where.slice(7) });
            else if (where.startsWith("item:")) {
              const i = Number(where.slice(5));
              if (schedule[i]) (setActiveTab("service"), setSelected(i), void load(schedule[i]));
            } else (setSettingsPage(where as Parameters<typeof setSettingsPage>[0]), openTab({ id: "settings" }));
          }}
        />
      )}
      {layer === "replace" && <FindReplace onClose={() => setLayer(null)} onDone={(n) => (setLayer(null), setLibraryVersion((v) => v + 1), say(`Changed ${n} song${n === 1 ? "" : "s"}. A backup was made first (Settings → Backups).`))} />}
      {layer === "lyrics" && (
        <LyricsFinder
          onClose={() => setLayer(null)}
          onAdded={(id, t) => (setLayer(null), setLibraryVersion((v) => v + 1), openTab({ id: "song", songId: id }), say(`“${t}” is in your songs: check the verses and chorus, then save.`))}
        />
      )}
      {layer === "record" && <RecordPanel status={rec} onClose={() => setLayer(null)} refresh={() => void api.streamStatus().then(setRec).catch(() => {})} />}
      {layer === "outline" && <OutlineDialog onClose={() => setLayer(null)} onMade={(t) => (setLayer(null), setLibraryVersion((v) => v + 1), say(`“${t}” is in Presentations.`))} />}
      {layer === "offering" && (
        <OfferingSlide onClose={() => setLayer(null)} onMade={(t) => (setLayer(null), setLibraryVersion((v) => v + 1), say(`“${t}” is in Presentations.`))} />
      )}
      {layer === "preservice" && (
        <PreServicePanel
          firstItem={schedule.find((x) => x.kind !== "header") ?? null}
          running={preService}
          onClose={() => setLayer(null)}
          onStop={() => (setPreService(null), void api.timerControl("stop").catch(() => {}), setLayer(null), say("Pre-service loop stopped."))}
          onStart={async (plan) => {
            try {
              if (plan.deckId) {
                // the announcements turn by themselves, round and round
                const deck = await api.getAnnouncement(plan.deckId);
                if (deck.seconds !== plan.seconds || !deck.looping) await api.saveAnnouncement({ ...deck, seconds: plan.seconds, looping: true });
                await api.goLive({ kind: "announcement", presentation_id: plan.deckId, title: deck.title }, 0);
              }
              await api.timerStart("Service starts in", "to_time", plan.startsAt, plan.countdown, true);
              if (plan.music) await api.musicPlay(null).catch(() => {});
              setPreService(plan);
              setLayer(null);
              say(`Pre-service loop running until ${plan.startsAt}.`);
            } catch (e) {
              say(String(e instanceof Error ? e.message : e), true);
            }
          }}
        />
      )}
      {layer === "camera" && camSetup && (
        <CameraSetupDialog
          setup={camSetup}
          onClose={() => setLayer(null)}
          onLayout={(id) => (setLayer(null), openTab({ id: "camlayout", layoutId: id }))}
        />
      )}
      {layer === "sound" && <SoundMixer state={state ?? null} isWeb={live?.item?.kind === "web"} music={music} inputs={soundInputs} cams={camSetup} onClose={() => setLayer(null)} />}
      {layer === "music" && <MusicPanel m={music} onClose={() => setLayer(null)} />}
      {layer === "alert" && <AlertPanel alert={state?.alert} onClose={() => setLayer(null)} />}
    </div>
  );
}

// Resume is the lit switch pressed again (and in the menu under the app's icon)
