import { inTauri, type Macro, type Mode, type Prop, type ProgramItem, type Slide, type MediaItem, type Deck, type SongDoc, type SongHit, type LiveState, type Alert, type TimerShow, type TimerPreset, type ThemeRule, type ServiceInterval, type Schedule, type CanvasTemplate, type Squeeze, type Title, type OutputConfig, type MusicRules, type LangMode, type ForeignDesign, type AlertPreset, type Timer, type SongScope, type PulpitNote, type Profile, type ImportKind, type HeardRef, type DeckSlide, type CameraLive, type CameraSetup, type Broadcast, type BackupInfo } from "./api";
import { DESIGNS, titleFrom } from "./titles/designs";
import { BUILTIN, type Theme, type ThemeKind, type ThemeRow } from "./theme/types";
// The browser preview's stand-in for the app (npm run preview, the tests): sample songs,
// Bibles and state. The real app never loads this file.

// ---------------------------------------------------------------------------
// Browser stand-in. Real lyrics and verses taken from the Phase 0 import.

const SONGS: { hit: SongHit; sections: { label: string; en: string[]; fat?: string[]; tw?: string[] }[] }[] = [
  {
    hit: { id: 1, title: "MHB 1, ENG&FANTE", author: "Charles Wesley, 1707-88.", numbers: ["MHB 1"], first_line: "O For a thousand tongues to sing" },
    sections: [
      { label: "V1", en: ["O For a thousand tongues to sing", "My great Redeemer’s praise,", "The glories of my God and King,", "The triumphs of His grace!"], fat: ["Meenya ngyiramá apem matow ndwom", "Meyi mo Pomfò ayɛw,", "Makamfo me Hen N’enyimnyam,", "N’adom no konyimdzi."] , tw: ["Me tɛkrɛma apem nnwom", "Mɛyi me Gyefo ayɛ"] },
      { label: "V2", en: ["Jesus! the name that charms our fears,", "That bids our sorrows cease;", "’Tis music in the sinner’s ears,", "’Tis life, and health, and peace."], fat: ["Jesus! dzin a ɔma suro yi,", "Ɔma awerɛhow gyae;", "Ɔyɛ ndwom wɔ ɔbɔnefo aso,", "Ɔyɛ nkwa, ahoɔden, asomdwee."] },
    ],
  },
  {
    hit: { id: 2, title: "MHB 50", author: "Isaac Watts", numbers: ["MHB 50"], first_line: "Come, let us join our cheerful songs" },
    sections: [{ label: "V1", en: ["[G]Come, let us [C]join our [D]cheerful [G]songs", "With [Em]angels [A]round the [D]throne;", "[G]Ten thousand [C]thousand [G]are their [D]tongues,", "But [C]all their [D]joys are [G]one."] }],
  },
  {
    // a hymn with a refrain (public domain, 1873): for slide groups and arrangements
    hit: { id: 3, title: "Blessed Assurance", author: "Fanny J. Crosby, 1820-1915.", numbers: ["MHB 422"], first_line: "Blessed assurance, Jesus is mine!" },
    sections: [
      { label: "V1", en: ["Blessed assurance, Jesus is mine!", "O what a foretaste of glory divine!"] },
      { label: "C", en: ["This is my story, this is my song,", "Praising my Saviour all the day long."] },
      { label: "V2", en: ["Perfect submission, perfect delight,", "Visions of rapture now burst on my sight;"] },
      { label: "B", en: ["Perfect submission, all is at rest,", "I in my Saviour am happy and blest;"] },
    ],
  },
  {
    // a song in two languages (lines written for the preview)
    hit: { id: 4, title: "Morning Light", author: null, numbers: [], first_line: "Morning light is breaking" },
    sections: [{ label: "V1", en: ["Morning light is breaking", "Lift your voice and sing"], tw: ["Anɔpa hann rebɔ", "Ma wo nne so na to"] }],
  },
];

const VERSES: Record<string, { display: string; v: Record<string, string[]> }> = {
  "jn 3:16": {
    display: "Yohane 3:16",
    v: {
      TK: ["Na sɛdeɛ Onyankopɔn dɔɔ wiase nie, sɛ ɔde ne Ba a ɔwoo no korɔ no maeɛ, na obiara a ɔgye no die no anyera, na wanya daa nkwa."],
      NKJV: ["For God so loved the world that He gave His only begotten Son, that whoever believes in Him should not perish but have everlasting life."],
      GA: ["“Ejaakɛ nɛkɛ Nyɔŋmɔ sumɔ je lɛ, akɛ eŋɔ eBi koome lɛ ehã, koni mɔ fɛɛ mɔ ni heɔ enɔ yeɔ lɛ hiɛ akakpãtã, shi moŋ ena naanɔ wala."],
    },
  },
};

const MOCK_KEYS: Record<number, string> = { 2: "G" };
let mState: LiveState = { revision: 0, item_idx: null, slide_idx: 0, mode: "blank", lang_mode: "both", lines_per_slide: 2, media_playing: true, media_restart: 0, stage_message: null, timer: null, alert: null, auto: null, slide_since_ms: 0, repeat: null, lining_out: false };
const TEMPLATES: Deck[] = [
  { id: null, title: "Offering and tithes", looping: false, seconds: 0, slides: [
    { kind: "text", title: "Offering", body: "“God loves a cheerful giver.” 2 Corinthians 9:7", image: null, seconds: null },
    { kind: "text", title: "Give by Mobile Money", body: "MTN MoMo: 024 000 0000\nName: Your Church Name\nReference: Offering", image: null, seconds: null },
    { kind: "text", title: "Tithes", body: "Bring the whole tithe into the storehouse. Malachi 3:10\nMoMo reference: Tithe and your name", image: null, seconds: null },
    { kind: "text", title: "Bank transfer", body: "Bank: Your Bank, Branch\nAccount name: Your Church Name\nAccount number: 0000000000", image: null, seconds: null } ] },
  { id: null, title: "Birthdays this week", looping: false, seconds: 0, slides: [
    { kind: "text", title: "Happy birthday", body: "Name One\nName Two\nName Three", image: null, seconds: null },
    { kind: "text", title: "Ayɛkoo!", body: "We celebrate you. May God bless your new year.", image: null, seconds: null } ] },
  { id: null, title: "Welcome before service", looping: true, seconds: 12, slides: [
    { kind: "text", title: "Akwaaba! Welcome", body: "We are glad you are here.\nThe service begins shortly.", image: null, seconds: null },
    { kind: "text", title: "Please silence your phone", body: "Thank you.", image: null, seconds: null },
    { kind: "text", title: "This week", body: "Bible study: Wednesday 6:30 pm\nPrayer meeting: Friday 6:30 pm", image: null, seconds: null },
    { kind: "text", title: "Visiting today?", body: "Please stay after the service so we can welcome you.", image: null, seconds: null } ] },
];
let mDecks: Deck[] = [{ ...structuredClone(TEMPLATES[2]), id: 1, seconds: 3 }];
const deckSlides = (d: Deck): Slide[] =>
  d.slides.map((x, i) => ({ label: x.title.trim() || `Slide ${i + 1}`, occurrence: i, first_key: i, last_key: i, primary: x.kind === "text" ? x.body.split("\n").filter((l) => l.trim()) : [], second: [], image: x.kind === "picture" ? x.image : null, ...(x.kind === "design" ? { canvas: x.objects } : {}) }));
const deckDurations = (d: Deck) => (d.seconds === 0 && d.slides.every((x) => x.seconds == null) ? [] : d.slides.map((x) => Math.max(2, x.seconds ?? d.seconds) * 1000));
let mBeforeLining = 2;
let mTimerPresets: TimerPreset[] = [
  { id: 1, name: "5-minute countdown", mode: "countdown", value: "5:00" },
  { id: 2, name: "Sermon, 30 minutes", mode: "countdown", value: "30:00" },
  { id: 3, name: "Service starts", mode: "to_time", value: "09:00" },
];
let mAlertPresets: AlertPreset[] = [
  { id: 1, text: "Parent of child number {number}, please come to the children's room.", position: "bottom", style: "band", seconds: 45 },
  { id: 2, text: "The owner of car {registration} is asked to see an usher, please.", position: "bottom", style: "band", seconds: 45 },
  { id: 3, text: "Welcome to our service. Please switch your phone to silent.", position: "bottom", style: "ticker", seconds: 60 },
];
function mParseLength(v: string): number | null {
  const p = v.trim().split(":").map(Number);
  if (p.some(isNaN)) return null;
  const secs = p.length === 1 ? p[0] * 60 : p.length === 2 ? p[0] * 60 + p[1] : p[0] * 3600 + p[1] * 60 + p[2];
  return secs > 0 ? secs * 1000 : null;
}
function mParseClock(v: string): number | null {
  const m = v.trim().toLowerCase().match(/^(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)?$/);
  if (!m) return null;
  let h = Number(m[1]);
  if (m[3] === "pm" && h < 12) h += 12;
  if (m[3] === "am" && h === 12) h = 0;
  const d = new Date();
  d.setHours(h, Number(m[2] ?? 0), 0, 0);
  return d.getTime();
}
let mMedia: MediaItem[] = [
  { id: 1, kind: "video", path: "/samples/motion-loop.webm", title: "Motion loop blue", duration_ms: null, width: null, height: null, thumb: null, tags: null, bytes: 97_956, missing: false },
  { id: 2, kind: "image", path: "/samples/sunrise.jpg", title: "Sunrise", duration_ms: null, width: null, height: null, thumb: null, tags: null, bytes: 18_510, missing: false },
  { id: 4, kind: "audio", path: "/samples/none.mp3", title: "Instrumental worship 1", duration_ms: 214_000, width: null, height: null, thumb: null, tags: null, bytes: 4_100_000, missing: false },
  { id: 5, kind: "audio", path: "/samples/none2.mp3", title: "Highlife hymn medley", duration_ms: 305_000, width: null, height: null, thumb: null, tags: null, bytes: 6_900_000, missing: false },
  { id: 3, kind: "video", path: "/samples/old-countdown.mp4", title: "Old countdown", duration_ms: 60_000, width: 1920, height: 1080, thumb: null, tags: null, bytes: 0, missing: true },
];
let mItem: ProgramItem | null = null;
let mSlides: Slide[] = [];
let mCaption: string | null = null;
let mPrev: { item: ProgramItem | null; slides: Slide[]; idx: number } | null = null;
let chan: BroadcastChannel | null = null;
const mSchedules: Schedule[] = [
  { id: 1, name: "Sunday first service", service_date: null, template: true, items: [{ kind: "song", song_id: 1, title: "MHB 1, ENG&FANTE" }, { kind: "scripture", reference: "Jn 3:16", versions: ["NKJV", "TK"] }] },
];
let mNextId = 2;
const mAcks = new Map<string, { rev: number; at: number }>();
let mMine: { id: number; name: string; songs: number[] }[] = [];
const mPages = new Map<string, string[]>();
let mPulpit: PulpitNote[] = [];
let mForeign: ForeignDesign[] = [];
let mMidi: { port: string | null; learning: string | null; map: Record<string, string> } = { port: null, learning: null, map: {} };
let mSync: { folder: string | null; role: "share" | "follow" | null; shared_ms: number | null; taken_ms: number | null; waiting: [string, number] | null } = { folder: null, role: null, shared_ms: null, taken_ms: null, waiting: ["MAIN-PC", Date.now() - 600000] };
let mRec: number | null = null;
let mGain = 50;
let mRemoteOff = false;
let mUpdateTried = 0;
let mOldThemesDone = false;
let mScreensOn = true;
/** In a pretend new install, a screen once it is set up. */
let mFreshScreen = false;
const mSmart: Record<number, { all: boolean; rules: { field: string; op: string; value: string }[] }> = {};
const mKeys: Record<string, boolean> = {};
let mColls: { id: number; kind: "scripture" | "media"; name: string; items: ProgramItem[] }[] = [];
// browser preview: theme rules matched on the sample songs' titles ("MHB 1" is in MHB)
let mRules: ThemeRule[] = [];
const mResolve = (item: ProgramItem | null | undefined): number | null => {
  if (!item) return null;
  for (const r of mRules) {
    if (r.kind === "song" && item.kind === "song" && r.match === "hymnal" && item.title.toUpperCase().startsWith(r.value.toUpperCase() + " ")) return r.theme_id;
    if (r.kind === "scripture" && item.kind === "scripture" && r.match === "version" && item.versions[0] === r.value) return r.theme_id;
  }
  return null;
};
/** Browser preview only: pretend the pastor's phone sent a note. */
(globalThis as unknown as { __wpNote: (t: string) => void }).__wpNote = (text: string) => {
  const title = "Sermon notes (preview)";
  let d = mDecks.find((x) => x.title === title);
  if (!d) mDecks.push((d = { id: Math.max(0, ...mDecks.map((x) => x.id!)) + 1, title, looping: false, seconds: 0, slides: [] }));
  d.slides.push({ kind: "text", title: "", body: text, image: null, seconds: null });
  mPulpit.unshift({ id: Date.now(), device: "Pastor's phone", text, deck_id: d.id!, deck_title: title, slide_idx: d.slides.length - 1 });
};
const mSpeech = { on: null as string | null, caption: "", recent: [] as HeardRef[], ready: false };
export function mockPage(token: string, index: number, bytes: Uint8Array, ext: string) {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  const list = mPages.get(token) ?? [];
  list[index - 1] = `data:image/${ext === "png" ? "png" : "jpeg"};base64,${btoa(bin)}`;
  mPages.set(token, list);
}
const OUT_DEFAULT = { display_index: null, display_name: null, custom: null, margins: { left: 0, right: 0, top: 0, bottom: 0 }, alpha: false, song_theme_id: null, scripture_theme_id: null, show_on_startup: false };
// sample macros (as ProPresenter's): the walk-in and the end of the service
const mMacros: Macro[] = [
  { id: 1, name: "Walk-in", color: "#22c55e", actions: [{ kind: "logo" }, { kind: "prop_on", value: 3 }, { kind: "countdown", value: 5 }] },
  { id: 2, name: "Sermon", color: "#3b82f6", actions: [{ kind: "props_clear" }, { kind: "prop_on", value: 1 }, { kind: "resume" }] },
];
const mSlideActions: Record<string, Record<string, number>> = {};
const mTunes: Record<number, { media_id: number; gap_ms: number }> = {};
const mTimelines: Record<string, { item_kind: string; item_id: number; media_id: number; cues: [number, number][] }> = {};

// the ready layouts for a squeeze back (as wp-core/src/squeeze.rs)
const SQUEEZE_LAYOUTS = [{"name": "L-shape", "about": "A side panel and a bar below, as on TV", "canvas": {"views": [{"id": "side", "name": "Side panel", "x": 0.0, "y": 0.0, "w": 25.0, "h": 100.0, "content": {"kind": "empty"}, "background": "#12274a", "opacity": 1.0, "border": null, "radius": 0.0}, {"id": "bar", "name": "Lower bar", "x": 25.0, "y": 75.0, "w": 75.0, "h": 25.0, "content": {"kind": "empty"}, "background": "#0b1a33", "opacity": 1.0, "border": null, "radius": 0.0}, {"id": "screen", "name": "The screen", "x": 25.0, "y": 0.0, "w": 75.0, "h": 75.0, "content": {"kind": "program"}, "background": null, "opacity": 1.0, "border": null, "radius": 0.0}, {"id": "title", "name": "Title", "x": 1.5, "y": 30.0, "w": 22.0, "h": 18.0, "content": {"kind": "text", "text": "Offering", "color": "#f2c14e", "size": 52.0, "align": "center", "bold": true}, "background": null, "opacity": 1.0, "border": null, "radius": 0.0}, {"id": "side-text", "name": "Side text", "x": 1.5, "y": 48.0, "w": 22.0, "h": 22.0, "content": {"kind": "text", "text": "Give with a cheerful heart", "color": "#ffffff", "size": 24.0, "align": "center", "bold": false}, "background": null, "opacity": 1.0, "border": null, "radius": 0.0}, {"id": "line-1", "name": "First line", "x": 27.0, "y": 77.0, "w": 71.0, "h": 11.0, "content": {"kind": "text", "text": "Mobile Money: type the number here", "color": "#ffffff", "size": 62.0, "align": "left", "bold": true}, "background": null, "opacity": 1.0, "border": null, "radius": 0.0}, {"id": "line-2", "name": "Second line", "x": 27.0, "y": 88.0, "w": 71.0, "h": 9.0, "content": {"kind": "text", "text": "Name on the account", "color": "#c9d5ea", "size": 56.0, "align": "left", "bold": false}, "background": null, "opacity": 1.0, "border": null, "radius": 0.0}], "background": "#0b1a33"}}, {"name": "Offering with QR code", "about": "Scan to give: the code in the side panel, the number below", "canvas": {"views": [{"id": "side", "name": "Side panel", "x": 0.0, "y": 0.0, "w": 25.0, "h": 100.0, "content": {"kind": "empty"}, "background": "#12274a", "opacity": 1.0, "border": null, "radius": 0.0}, {"id": "bar", "name": "Lower bar", "x": 25.0, "y": 75.0, "w": 75.0, "h": 25.0, "content": {"kind": "empty"}, "background": "#0b1a33", "opacity": 1.0, "border": null, "radius": 0.0}, {"id": "screen", "name": "The screen", "x": 25.0, "y": 0.0, "w": 75.0, "h": 75.0, "content": {"kind": "program"}, "background": null, "opacity": 1.0, "border": null, "radius": 0.0}, {"id": "title", "name": "Title", "x": 1.5, "y": 10.0, "w": 22.0, "h": 14.0, "content": {"kind": "text", "text": "Offering", "color": "#f2c14e", "size": 62.0, "align": "center", "bold": true}, "background": null, "opacity": 1.0, "border": null, "radius": 0.0}, {"id": "qr", "name": "QR code", "x": 3.0, "y": 28.0, "w": 19.0, "h": 34.0, "content": {"kind": "qr", "text": ""}, "background": null, "opacity": 1.0, "border": null, "radius": 0.0}, {"id": "scan", "name": "Under the code", "x": 1.5, "y": 64.0, "w": 22.0, "h": 9.0, "content": {"kind": "text", "text": "Scan to give", "color": "#ffffff", "size": 56.0, "align": "center", "bold": true}, "background": null, "opacity": 1.0, "border": null, "radius": 0.0}, {"id": "line-1", "name": "First line", "x": 27.0, "y": 77.0, "w": 71.0, "h": 11.0, "content": {"kind": "text", "text": "Mobile Money: type the number here", "color": "#ffffff", "size": 62.0, "align": "left", "bold": true}, "background": null, "opacity": 1.0, "border": null, "radius": 0.0}, {"id": "line-2", "name": "Second line", "x": 27.0, "y": 88.0, "w": 71.0, "h": 9.0, "content": {"kind": "text", "text": "Name on the account", "color": "#c9d5ea", "size": 56.0, "align": "left", "bold": false}, "background": null, "opacity": 1.0, "border": null, "radius": 0.0}], "background": "#0b1a33"}}, {"name": "Bar below", "about": "The picture moves up, one bar comes in underneath", "canvas": {"views": [{"id": "bar", "name": "Lower bar", "x": 0.0, "y": 80.0, "w": 100.0, "h": 20.0, "content": {"kind": "empty"}, "background": "#12274a", "opacity": 1.0, "border": null, "radius": 0.0}, {"id": "screen", "name": "The screen", "x": 11.0, "y": 1.0, "w": 78.0, "h": 78.0, "content": {"kind": "program"}, "background": null, "opacity": 1.0, "border": null, "radius": 0.0}, {"id": "title", "name": "Title", "x": 3.0, "y": 82.0, "w": 25.0, "h": 16.0, "content": {"kind": "text", "text": "Offering", "color": "#f2c14e", "size": 62.0, "align": "left", "bold": true}, "background": null, "opacity": 1.0, "border": null, "radius": 0.0}, {"id": "line-1", "name": "Details", "x": 30.0, "y": 82.0, "w": 67.0, "h": 16.0, "content": {"kind": "text", "text": "Mobile Money: type the number here", "color": "#ffffff", "size": 42.0, "align": "right", "bold": true}, "background": null, "opacity": 1.0, "border": null, "radius": 0.0}], "background": "#0b1a33"}}, {"name": "Side panel", "about": "The picture to the right, a wide panel on the left", "canvas": {"views": [{"id": "side", "name": "Side panel", "x": 0.0, "y": 0.0, "w": 36.0, "h": 100.0, "content": {"kind": "empty"}, "background": "#12274a", "opacity": 1.0, "border": null, "radius": 0.0}, {"id": "screen", "name": "The screen", "x": 37.5, "y": 19.5, "w": 61.0, "h": 61.0, "content": {"kind": "program"}, "background": null, "opacity": 1.0, "border": null, "radius": 0.0}, {"id": "title", "name": "Title", "x": 2.0, "y": 20.0, "w": 32.0, "h": 16.0, "content": {"kind": "text", "text": "Offering", "color": "#f2c14e", "size": 62.0, "align": "left", "bold": true}, "background": null, "opacity": 1.0, "border": null, "radius": 0.0}, {"id": "details", "name": "Details", "x": 2.0, "y": 40.0, "w": 32.0, "h": 38.0, "content": {"kind": "text", "text": "Mobile Money: type the number here", "color": "#ffffff", "size": 20.0, "align": "left", "bold": true}, "background": null, "opacity": 1.0, "border": null, "radius": 0.0}], "background": "#0b1a33"}}, {"name": "Over your own design", "about": "Your picture or video fills the screen, the service plays in a box on it", "canvas": {"views": [{"id": "design", "name": "Your design", "x": 0.0, "y": 0.0, "w": 100.0, "h": 100.0, "content": {"kind": "media", "media_id": 0, "fit": "cover"}, "background": null, "opacity": 1.0, "border": null, "radius": 0.0}, {"id": "screen", "name": "The screen", "x": 33.0, "y": 5.0, "w": 64.0, "h": 64.0, "content": {"kind": "program"}, "background": null, "opacity": 1.0, "border": null, "radius": 0.0}], "background": "#0b1a33"}}, {"name": "Two boxes", "about": "The service beside a camera, a picture or a video", "canvas": {"views": [{"id": "screen", "name": "The screen", "x": 2.0, "y": 20.0, "w": 47.0, "h": 47.0, "content": {"kind": "program"}, "background": null, "opacity": 1.0, "border": null, "radius": 0.0}, {"id": "other", "name": "The other box", "x": 51.0, "y": 20.0, "w": 47.0, "h": 47.0, "content": {"kind": "empty"}, "background": "#12274a", "opacity": 1.0, "border": null, "radius": 0.0}, {"id": "title", "name": "Title", "x": 2.0, "y": 74.0, "w": 96.0, "h": 14.0, "content": {"kind": "text", "text": "Offering", "color": "#f2c14e", "size": 62.0, "align": "center", "bold": true}, "background": null, "opacity": 1.0, "border": null, "radius": 0.0}], "background": "#0b1a33"}}] as unknown as CanvasTemplate[];
let mTitles: Title[] = JSON.parse(localStorage.getItem("wp-mock-titles") || "[]");
let mTitleBye = 0;
const titlesSaved = () => (localStorage.setItem("wp-mock-titles", JSON.stringify(mTitles)), new BroadcastChannel("wp-live").postMessage({ type: "titles" }));
let mSqueezes: Squeeze[] = JSON.parse(localStorage.getItem("wp-mock-squeezes") || "[]");
const CAMERAS_NONE: CameraSetup = { cameras: [], layouts: [], screens: ["main"], mode: "full", how: "fade", ms: 500, sweep: { color1: "brand:1", color2: "brand:2", ms: 1300, logo: true, media_id: null } };
const mCameras = (): CameraSetup => ({ ...structuredClone(CAMERAS_NONE), ...JSON.parse(localStorage.getItem("wp-mock-cameras") || "{}") });
/** As wp-core/src/cameras.rs `scene`. */
const mScene = (source: string, how: string): CameraLive => {
  const s = mCameras();
  const id = Number(source.split(":")[1]);
  const base = { source, ms: how === "fade" ? s.ms : 0, screens: s.screens };
  if (source.startsWith("layout:")) {
    const l = s.layouts.find((x) => x.id === id);
    if (!l) throw new Error("That layout was deleted.");
    return { ...base, device_id: "", label: l.name, name: l.name, mode: "full", canvas: l.canvas };
  }
  const c = s.cameras.find((x) => x.id === id);
  if (!c) throw new Error("That camera is no longer in the list.");
  return { ...base, device_id: c.device_id, label: c.label || c.name, name: c.name, mode: s.mode, canvas: null };
};
const mSweep = (screens: string[]) => {
  const w = mCameras().sweep;
  bump({ sweep: { ...w, at_ms: Date.now(), screens } });
  return new Promise<void>((r) => setTimeout(r, w.ms / 2));
};
const mPutCamera = (c: CameraLive | null, ms: number) => {
  if (!c) return bump({ camera: null, camera_off_ms: ms });
  const was = mState.camera?.source;
  return bump({ camera: c, camera_next: was && was !== c.source ? was : null, ...(!mItem && mState.mode === "blank" ? { mode: "live" as const } : {}) });
};
const squeezesSaved = () => (localStorage.setItem("wp-mock-squeezes", JSON.stringify(mSqueezes)), new BroadcastChannel("wp-live").postMessage({ type: "squeezes" }));

// sample props (as ProPresenter's): a LIVE badge, a sermon title band and a clock
const mProps: Prop[] = [
  { id: 1, name: "Sermon title", kind: "text", text: "Grace upon grace — John 1:16", media_id: null, position: "bottom", size: 4, opacity: 1, color: "#ffffff", background: "#000000bb", on: "all" },
  { id: 2, name: "LIVE badge", kind: "text", text: "● LIVE", media_id: null, position: "top-right", size: 3, opacity: 1, color: "#ffffff", background: "#d62828", on: "stream" },
  { id: 3, name: "Clock", kind: "clock", text: "", media_id: null, position: "top-left", size: 3, opacity: 0.9, color: "#ffffff", background: "", on: "all" },
];

const SAMPLE_WALL = {
  role: "screen-wall", name: "Wall left", look: "full", display_index: null, display_name: null, custom: null, margins: { top: 0, right: 0, bottom: 0, left: 0 }, alpha: false,
  song_theme_id: null, scripture_theme_id: null, on_logo: "logo", on_blank: "blank", show_on_startup: false, ndi: null,
  pin: [3, 2, 0, 0, 0, 0, 2, 0], region: { x: 0, y: 0, w: 55, h: 100 }, blend: { left: 0, right: 18.2, top: 0, bottom: 0, gamma: 2.2 }, grid: true,
};
let mCamera: import("./api").CameraStatus = { included: true, installed: false, on: null, role: null, watched: false, problem: null };
let mOutputs: OutputConfig[] = [
  { ...OUT_DEFAULT, role: "main", name: "Main", on_logo: "logo", on_blank: "blank" },
  { ...OUT_DEFAULT, role: "alternate", name: "Lower third", on_logo: "transparent", on_blank: "transparent" },
  { ...OUT_DEFAULT, role: "foldback", name: "Stage", on_logo: "blank", on_blank: "blank" },
  // a sample projector wall screen (the left of two), for the corner and edge tests
  { ...SAMPLE_WALL } as OutputConfig,
  // a sample large-print screen (older members' TV)
  { ...SAMPLE_WALL, role: "screen-large", name: "Large print TV", look: "full", pin: null, region: null, blend: null, grid: false, large_print: true } as OutputConfig,
  // a sample hymn board screen
  { ...SAMPLE_WALL, role: "screen-hymns", name: "Hymn board", look: "board", pin: null, region: null, blend: null, grid: false } as OutputConfig,
];
// the browser preview's screens are shared by its tabs (as the database is in the app)
let mOutputsAt = 0;
try {
  const kept = typeof localStorage !== "undefined" ? localStorage.getItem("wp-mock-outputs") : null;
  if (kept) (mOutputs = JSON.parse(kept)), (mOutputsAt = JSON.parse(localStorage.getItem("wp-mock-outputs-at") || "0"));
} catch {
  /* the samples */
}
let mPcoSecret = "";
// what the editor saved beyond the words (author, copyright, play order, key…)
const mSongExtras = new Map<number, SongDoc>();
let mIntervals: ServiceInterval[] = [];
const mMusic = { started: false, playing: false, paused: false, index: 0, pos: 0, at: Date.now(), volume: 0.8, ducked: false, ids: [] as number[], rules: { on_live: "fade_out", with_announcements: true, crossfade_ms: 4000, looping: true } as MusicRules };
const mHeld = new Set<string>();
const mSettings: Record<string, string> = { project_on_restart: "false", low_spec_mode: "false", lines_per_slide: "2" };
let mThemeRev = 1;
let mThemes: ThemeRow[] = (["song", "scripture", "lower_third"] as const).map((k, i) => ({ id: i + 1, name: BUILTIN[k].name, kind: k, is_default: true, theme: structuredClone(BUILTIN[k]) }));
// as the app: the songs theme's scripture layout is the scripture theme
(mThemes[0].theme as unknown as { scripture_theme_id: number }).scripture_theme_id = 2;
// and a second theme for screens, with its own scripture layout (a plain stream look)
mThemes.push(
  { id: 4, name: "Live stream", kind: "song", is_default: false, theme: { ...structuredClone(BUILTIN.song), name: "Live stream", background: { ...BUILTIN.song.background, kind: "color", color: "#0a5c36", image: null }, scripture_theme_id: 5 } as unknown as ThemeRow["theme"] },
  { id: 5, name: "Live stream", kind: "scripture", is_default: false, theme: { ...structuredClone(BUILTIN.scripture), name: "Live stream", background: { ...BUILTIN.scripture.background, kind: "color", color: "#5c0a36", image: null } } },
);
const mThemeFor = (k: ThemeKind) => (mThemes.find((t) => t.kind === k && t.is_default) ?? mThemes.find((t) => t.kind === k))!.theme;
function themesChanged() {
  mThemeRev++;
  chan ??= new BroadcastChannel("wp-live");
  chan.postMessage({ type: "themes", payload: { rev: mThemeRev, themes: mThemes } });
  emit();
}
let mProfiles: Profile[] = [
  { slug: "default", name: "Main", active: true, songs: 4531, bibles: 20 },
  { slug: "youth-service", name: "Youth Service", active: false, songs: 120, bibles: 2 },
];
const mBackups: BackupInfo[] = [
  { path: "C:\\…\\library-20261101-090000-weekly.db", file: "library-20261101-090000-weekly.db", taken: "2026-11-01 09:00", reason: "weekly", bytes: 40_900_000 },
];

function parseBody(body: string) {
  const out: { label: string; lines: string[] }[] = [];
  for (const raw of body.split("\n")) {
    const t = raw.trim();
    if (!t) continue;
    const m = t.match(/^\[(.+)\]$/);
    if (m) {
      const l = m[1].toLowerCase();
      const num = l.replace(/\D/g, "");
      out.push({ label: l.startsWith("verse") ? `V${num}` : l.startsWith("part") ? `P${num}` : l.startsWith("chorus") ? "C" : l.startsWith("bridge") ? "B" : m[1].toUpperCase(), lines: [] });
    } else {
      if (!out.length) out.push({ label: "P1", lines: [] });
      out[out.length - 1].lines.push(t);
    }
  }
  return out.filter((x) => x.lines.length);
}

function mockPreview(d: SongDoc, lines: number): Slide[] {
  const main = parseBody(d.lyrics[0]?.body ?? "");
  if (!main.length) throw new Error("A song needs at least one line of lyrics.");
  const second = d.lyrics[1] ? parseBody(d.lyrics[1].body) : [];
  const seq = d.sequence.split(/[\s,]+/).filter(Boolean);
  for (const l of seq) if (!main.some((m) => m.label === l)) throw new Error(`The play order uses ${l}, but there is no [${l}] section.`);
  const order = seq.length ? seq.map((l) => main.find((m) => m.label === l)!) : main;
  const lps = d.lines_per_slide ?? lines;
  const out: Slide[] = [];
  order.forEach((sec, occ) => {
    const sl = second.find((x) => x.label === sec.label)?.lines ?? [];
    for (let i = 0; i < sec.lines.length; i += lps)
      out.push({ label: sec.label, occurrence: occ, first_key: i, last_key: i + lps - 1, primary: sec.lines.slice(i, i + lps), second: sl.slice(Math.floor((i * sl.length) / sec.lines.length), Math.floor(((i + lps) * sl.length) / sec.lines.length)) });
  });
  return out;
}

function songLangs(id: number): ("en" | "fat" | "tw")[] {
  const s = SONGS.find((x) => x.hit.id === id);
  if (!s) return [];
  return (["en", "fat", "tw"] as const).filter((l) => s.sections.some((sec) => sec[l]));
}

/** As the app: the item's own languages (any number, in order), else the Live switch. */
function splitSong(id: number, lines: number, mode: LangMode, langs?: string[] | null): Slide[] {
  const s = SONGS.find((x) => x.hit.id === id);
  if (!s) return [];
  const have = songLangs(id);
  // as the app: a choice counts for songs in three or more languages; else the last one made,
  // when this song has all of those
  const own = have.length < 2 ? [] : ((langs ?? []).filter((l) => (have as string[]).includes(l)) as ("en" | "fat" | "tw")[]);
  if (have.length === 2 && own.length > 1) own.splice(0, own.length, ...(have as ("en" | "fat" | "tw")[]));
  let last: string[] = [];
  try {
    last = JSON.parse(mSettings.song_lang_pick || "[]");
  } catch {
    /* none */
  }
  const pick = own.length ? own : have.length >= 3 && last.length && last.every((l) => (have as string[]).includes(l)) ? (last as ("en" | "fat" | "tw")[]) : [];
  const shown: ("en" | "fat" | "tw")[] = pick.length ? pick : mode === "primary" ? [have[0]] : mode === "second" && have[1] ? [have[1]] : have.slice(0, 2);
  const out: Slide[] = [];
  s.sections.forEach((sec, occ) => {
    const len = Math.max(...shown.map((l) => sec[l]?.length ?? 0), 0);
    for (let i = 0; i < len; i += lines) {
      const main = sec[shown[0]] ?? [];
      out.push({
        label: sec.label,
        occurrence: occ,
        first_key: i,
        last_key: Math.min(i + lines, len) - 1,
        primary: main.slice(i, i + lines).map((l) => l.replace(/\[[A-G][^\]]*\]/g, "")),
        chords: sec.en.some((l) => l.includes("[")) ? sec.en.slice(i, i + lines) : undefined,
        second: shown.slice(1).flatMap((l) => sec[l]?.slice(i, i + lines) ?? []),
      });
    }
  });
  return out;
}

// the sample Bible's chapters of John (verse counts) for the flow from chapter to chapter
const JOHN: Record<number, number> = { 3: 21, 4: 5 };
function neighbour(ref: string, d: number): string | null {
  const m = /^(?:john|jn) (\d+):(\d+)-(\d+)$/i.exec(ref.trim());
  if (!m) return null;
  const [c, a, b] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (d > 0 ? b < (JOHN[c] ?? 0) : a > 1) return null;
  const n = c + (d > 0 ? 1 : -1);
  return JOHN[n] ? `John ${n}:1-${JOHN[n]}` : null;
}

function scripture(ref: string, versions: string[]): [Slide[], string | null] {
  const key = ref.toLowerCase().replace(/john|yohane|yɔhane/, "jn").replace(/\s+(\d)/, " $1").trim();
  const hit = VERSES[key];
  // a range of John 3 (a whole chapter): one slide per verse, labelled as the app does
  const range = !hit && /^jn ([34]):(\d+)-(\d+)$/.exec(key);
  if (range) {
    const [c, a, b] = [Number(range[1]), Number(range[2]), Number(range[3])];
    const slides: Slide[] = [];
    for (let v = a; v <= b; v++) {
      const text = c === 3 && v === 16 ? VERSES["jn 3:16"].v[versions[0] ?? "NKJV"]?.[0] ?? "For God so loved the world…" : `Verse ${v} of John chapter ${c} (sample text).`;
      slides.push({ label: `${c}:${v}`, occurrence: 0, first_key: v, last_key: v, primary: [text], second: [] });
    }
    return [slides, `John ${c}:${a}-${b}`];
  }
  if (!hit) throw new Error(`No verses found for "${ref}" in the sample data. Try Jn 3:16.`);
  const [first, ...rest] = versions.length ? versions : ["NKJV"];
  return [
    (hit.v[first] ?? []).map((t, i) => ({ label: "3:16", occurrence: 0, first_key: i, last_key: i, primary: [t], second: rest.flatMap((r) => hit.v[r] ?? []) })),
    hit.display,
  ];
}

/** The stand-in's smart collections: title / author rules over the sample songs. */
function smartMock(r: { all: boolean; rules: { field: string; op: string; value: string }[] }): SongHit[] {
  const test = (have: string, op: string, want: string) =>
    ({ contains: have.includes(want), not_contains: !have.includes(want), is: have === want, is_not: have !== want, starts: have.startsWith(want), ends: have.endsWith(want) })[op] ?? false;
  return SONGS.map((x) => x.hit).filter((h) => {
    const hit = (ru: { field: string; op: string; value: string }) => {
      const v = ru.value.toLowerCase().trim();
      const f = ru.field === "author" ? h.author ?? "" : ru.field === "title" ? h.title : `${h.title} ${h.author ?? ""} ${h.first_line ?? ""}`;
      return test(f.toLowerCase(), ru.op, v);
    };
    return r.all ? r.rules.every(hit) : r.rules.some(hit);
  });
}

function mediaOf(it: ProgramItem | null): MediaItem | null {
  if (it?.kind !== "media") return null;
  return mMedia.find((m) => m.id === it.media_id) ?? null;
}

function countRepeat(idx: number) {
  const r = mState.repeat;
  if (!r) return null;
  const nw = mSlides[idx], old = mSlides[mState.slide_idx], prev = mSlides[idx - 1];
  const entering = nw?.label === r.label && (!old || old.label !== r.label || old.occurrence !== nw.occurrence || idx < mState.slide_idx);
  const first = idx === 0 || !prev || prev.label !== nw?.label || prev.occurrence !== nw?.occurrence;
  return entering && first ? { ...r, done: r.done + 1 } : r;
}

function emit() {
  chan ??= new BroadcastChannel("wp-live");
  const payload: Broadcast = { state: mState, item: mItem, slides: mSlides, caption: mCaption, theme_rev: mThemeRev, media: mediaOf(mItem), held: [...mHeld], song_key: mItem?.kind === "song" ? MOCK_KEYS[mItem.song_id] ?? null : null, rule_theme_id: mResolve(mItem), song_copyright: mItem?.kind === "song" ? "Public Domain" : null };
  chan.postMessage({ type: "live", payload });
  window.dispatchEvent(new CustomEvent("wp-local-live", { detail: payload }));
}

if (!inTauri && typeof window !== "undefined") {
  chan = new BroadcastChannel("wp-live");
  // the tab that holds a live item answers resync requests from output tabs
  chan.addEventListener("message", (e) => e.data.type === "resync" && mItem && emit());
  chan.addEventListener("message", (e) => e.data.type === "settings" && e.data.payload && Object.assign(mSettings, e.data.payload));
  // keep every tab's sample themes in step, like the shared core does in the app
  chan.addEventListener("message", (e) => {
    if (e.data.type === "themes-request" && mThemeRev > 1) chan?.postMessage({ type: "themes", payload: { rev: mThemeRev, themes: mThemes } });
    if (e.data.type !== "themes" || e.data.payload.rev <= mThemeRev) return;
    mThemes = e.data.payload.themes;
    mThemeRev = e.data.payload.rev;
  });
  chan.addEventListener("message", (e) => {
    if (e.data.type === "output-config" && e.data.configs && (e.data.at ?? 0) >= mOutputsAt) (mOutputs = e.data.configs), (mOutputsAt = e.data.at ?? mOutputsAt);
  });
  chan.addEventListener("message", (e) => {
    if (e.data.type === "ack") mAcks.set(e.data.role, { rev: e.data.revision, at: Date.now() });
    if (e.data.type === "ack-close") mAcks.delete(e.data.role);
  });
  // a tab opened later asks the others for themes edited before it existed
  chan.postMessage({ type: "themes-request" });
  setInterval(() => {
    chan?.postMessage({ type: "heartbeat", payload: mState.revision });
    const au = mState.auto;
    if (!mItem || !au || au.paused || mState.mode !== "live") return;
    const d = au.durations_ms[mState.slide_idx];
    if (d == null || Date.now() - mState.slide_since_ms < d) return;
    const next = mState.slide_idx + 1 < mSlides.length ? mState.slide_idx + 1 : au.looping ? 0 : null;
    if (next != null) bump({ slide_idx: next, slide_since_ms: Date.now() });
  }, 500);
}

function bump(p: Partial<LiveState>) {
  mState = { ...mState, ...p, revision: mState.revision + 1 };
  emit();
  return mState;
}

const MOCK_BOOKS: [number, string, string[], string[], number][] = [
  [1, "Genesis", ["Gen"], ["Gyɛnɛsis"], 50],
  [6, "Joshua", ["Jos"], ["Yosua"], 24],
  [18, "Job", ["Jb"], ["Hiob"], 42],
  [19, "Psalms", ["Psalm", "Ps"], ["Nnwom", "Lalai"], 150],
  [29, "Joel", ["Jl"], [], 3],
  [43, "John", ["Jn"], ["Yohane"], 21],
  [46, "1 Corinthians", ["1 Cor"], ["1 Korintofoɔ"], 16],
  [47, "2 Corinthians", ["2 Cor"], ["2 Korintofoɔ"], 13],
  [50, "Philippians", ["Phil", "Php"], ["Filipifoɔ"], 4],
];

export async function mock(cmd: string, a: Record<string, unknown>): Promise<unknown> {
  // the tests can make an answer late, or make it fail
  const slow = (window as unknown as { __wpSlow?: (cmd: string, a: Record<string, unknown>) => number | string | undefined }).__wpSlow?.(cmd, a);
  if (typeof slow === "number") await new Promise((r) => setTimeout(r, slow));
  if (typeof slow === "string") throw new Error(slow);
  switch (cmd) {
    case "search_songs": {
      const q = String(a.query).toLowerCase().trim();
      return SONGS.map((s) => s.hit).filter((h) => !q || `${h.title} ${h.first_line} ${h.numbers.join(" ")}`.toLowerCase().includes(q));
    }
    case "preview_item": {
      const it = a.item as { kind: string; song_id?: number; langs?: string[] | null };
      return it.kind === "song" ? splitSong(it.song_id!, mState.lines_per_slide, mState.lang_mode, it.langs ?? null) : [];
    }
    case "preview_song":
      return splitSong(a.songId as number, mState.lines_per_slide, mState.lang_mode, a.langs as string[] | null);
    case "bible_versions":
      // a brand-new install (#/control?fresh): no Bible yet
      if (location.hash.includes("fresh")) return [];
      return [
        { id: 1, code: "NKJV", name: "New King James Version", lang: "en" },
        { id: 2, code: "TK", name: "Twerɛ Kronkron (2012)", lang: "tw" },
        { id: 3, code: "GA", name: "Ŋmalɛ Krɔŋkrɔŋ Lɛ (2020)", lang: "gaa" },
      ];
    case "preview_scripture":
      return scripture(String(a.reference), a.versions as string[]);
    case "remember_song_langs":
      if (songLangs(a.songId as number).length >= 3) mSettings.song_lang_pick = JSON.stringify(a.langs);
      return;
    case "set_live_langs": {
      if (mItem?.kind === "song") {
        const langs = (a.langs as string[] | null) ?? null;
        if (langs?.length && songLangs(mItem.song_id).length >= 3) mSettings.song_lang_pick = JSON.stringify(langs);
        mItem = { ...mItem, langs: langs?.length ? langs : null };
        mSlides = splitSong(mItem.song_id, mState.lines_per_slide, mState.lang_mode, mItem.langs);
      }
      return bump({});
    }
    case "go_live": {
      {
        const k = (a.item as ProgramItem).kind;
        if (k === "announcement" && mMusic.rules.with_announcements && mMusic.ids.length) Object.assign(mMusic, { started: true, playing: true, paused: false, ducked: false, at: Date.now() });
        else if (mMusic.playing && k !== "announcement") {
          if (mMusic.rules.on_live === "fade_out") mMusic.playing = false;
          if (mMusic.rules.on_live === "duck") mMusic.ducked = true;
        }
      }
      mPrev = { item: mItem, slides: mSlides, idx: mState.slide_idx };
      const item = a.item as ProgramItem;
      if (item.kind === "song" && item.lyrics?.length) {
        mSlides = mockPreview({ id: item.song_id, title: item.title, author: null, copyright: null, ccli: null, numbers: [], lyrics: item.lyrics, sequence: "", lines_per_slide: null }, mState.lines_per_slide);
        mCaption = item.title;
      } else if (item.kind === "song") {
        mSlides = splitSong(item.song_id, mState.lines_per_slide, mState.lang_mode, item.langs);
        mCaption = item.title;
      } else if (item.kind === "media") {
        mSlides = [{ label: "Media", occurrence: 0, first_key: 0, last_key: 0, primary: [], second: [] }];
        mCaption = item.title;
      } else if (item.kind === "announcement") {
        const d = mDecks.find((x) => x.id === item.presentation_id)!;
        mSlides = deckSlides(d);
        mCaption = item.title;
        const durations_ms = deckDurations(d);
        mItem = item;
        return bump({ item_idx: 0, slide_idx: Math.min(a.slideIdx as number, mSlides.length - 1), mode: "live", slide_since_ms: Date.now(), repeat: null, auto: durations_ms.length ? { durations_ms, looping: d.looping, paused: false } : null });
      } else if (item.kind === "web") {
        [mSlides, mCaption] = [[{ label: "Web page", occurrence: 0, first_key: 0, last_key: 0, primary: [item.title], second: [item.url] }], item.title];
      } else if (item.kind === "header") {
        throw new Error(`“${item.title}” is a heading in the service order; it has nothing to show.`);
      } else {
        [mSlides, mCaption] = scripture(item.reference, item.versions);
      }
      mItem = item;
      return bump({ item_idx: 0, slide_idx: Math.min(a.slideIdx as number, mSlides.length - 1), mode: "live", media_playing: true, media_restart: mState.media_restart + 1, media_at_ms: 0, media_since_ms: Date.now(), media_loop: null, slide_since_ms: Date.now(), auto: null, repeat: null });
    }
    case "scripture_neighbour":
      return neighbour(String(a.reference), a.delta as number);
    case "show_slide": {
      if (!mSlides.length) throw new Error("Nothing is live. Send an item to Live first.");
      {
        const d = (a.delta as number) ?? 0;
        const edge = a.slideIdx == null && ((d > 0 && mState.slide_idx >= mSlides.length - 1) || (d < 0 && mState.slide_idx === 0));
        const near = edge && mItem?.kind === "scripture" ? neighbour(mItem.reference, d) : null;
        if (near && mItem?.kind === "scripture") {
          mItem = { ...mItem, reference: near };
          const [sl, cap] = scripture(near, mItem.versions);
          mSlides = sl;
          mCaption = cap;
          return bump({ slide_idx: d > 0 ? 0 : sl.length - 1, slide_since_ms: Date.now() });
        }
      }
      const idx = Math.max(0, Math.min(mSlides.length - 1, a.slideIdx != null ? (a.slideIdx as number) : mState.slide_idx + ((a.delta as number) ?? 0)));
      return bump({ slide_idx: idx, slide_since_ms: Date.now(), repeat: countRepeat(idx) });
    }
    case "set_mode":
      // Blank, Logo and Clear latch; "live" is Resume output
      return bump({ mode: a.mode as Mode });
    case "set_layout": {
      const cur = mSlides[mState.slide_idx];
      const lines = (a.lines as number) ?? mState.lines_per_slide;
      const lang = (a.langMode as LangMode) ?? mState.lang_mode;
      let idx = mState.slide_idx;
      if (mItem?.kind === "song") {
        mSlides = splitSong(mItem.song_id, lines, lang, mItem.langs);
        if (cur) idx = Math.max(0, mSlides.findIndex((s) => s.occurrence === cur.occurrence && s.first_key <= cur.first_key && cur.first_key <= s.last_key));
      }
      return bump({ lines_per_slide: lines, lang_mode: lang, slide_idx: idx });
    }
    case "undo_go_live":
      if (mPrev) {
        mItem = mPrev.item;
        mSlides = mPrev.slides;
        const idx = mPrev.idx;
        mPrev = null;
        return bump({ slide_idx: idx });
      }
      return bump({});
    case "resync":
      chan?.postMessage({ type: "resync" });
      return;
    case "list_displays":
      return [
        { index: 0, name: "Built-in display", width: 1920, height: 1080, primary: true },
        { index: 1, name: "Projector (HDMI)", width: 1920, height: 1080, primary: false },
      ];
    case "open_output":
      window.open(`${location.pathname}#/output/${a.role}`, `wp-${a.role}`, "width=960,height=540");
      return;
    case "close_output":
      mAcks.delete(String(a.role));
      chan?.postMessage({ type: "ack-close", role: a.role });
      return;
    case "output_ack":
      chan ??= new BroadcastChannel("wp-live");
      chan.postMessage({ type: "ack", role: a.role, revision: a.revision });
      return;
    case "release_output":
      mHeld.delete(String(a.role));
      emit();
      return;
    case "output_status":
      return [...mAcks.entries()].map(([role, v]) => ({ role, display_index: null, revision: v.rev, silent_secs: (Date.now() - v.at) / 1000 }));
    case "list_schedules":
      return mSchedules.map((x) => ({ id: x.id, name: x.name, service_date: x.service_date, template: x.template, items: x.items.length }));
    case "open_schedule": {
      const x = mSchedules.find((y) => y.id === a.id);
      if (!x) throw new Error("That service order no longer exists.");
      return structuredClone(x);
    }
    case "new_schedule": {
      const t = mSchedules.find((y) => y.id === a.fromTemplate);
      const x: Schedule = { id: mNextId++, name: String(a.name), service_date: (a.serviceDate as string) ?? null, template: !!a.template, items: t ? structuredClone(t.items) : [] };
      mSchedules.push(x);
      return structuredClone(x);
    }
    case "save_schedule": {
      const x = mSchedules.find((y) => y.id === a.id);
      if (x) x.items = structuredClone(a.items as ProgramItem[]);
      return;
    }
    case "delete_schedule":
      mSchedules.splice(mSchedules.findIndex((y) => y.id === a.id), 1);
      return;
    case "last_schedule":
      // a pretend crash (#/control?crash) or power cut reopens the service it was in
      return location.hash.includes("crash") || location.hash.includes("powercut") ? 1 : null;
    case "get_song": {
      const x = SONGS.find((y) => y.hit.id === a.id);
      if (!x) throw new Error("That song is no longer in the library.");
      const body = (lang: "en" | "fat" | "tw") => x.sections.filter((sec) => sec[lang]).map((sec) => `[${sec.label}]\n${sec[lang]!.join("\n")}`).join("\n\n");
      const lyrics = songLangs(x.hit.id).map((lang) => ({ lang, body: body(lang) }));
      const kept = mSongExtras.get(x.hit.id);
      if (kept) return { ...structuredClone(kept), id: x.hit.id, title: x.hit.title, lyrics };
      return { id: x.hit.id, title: x.hit.title, author: x.hit.author, copyright: "Public Domain", ccli: null, numbers: x.hit.numbers.map((n) => ({ hymnal: n.split(" ")[0], number: n.split(" ")[1] })), lyrics, sequence: "", lines_per_slide: null } satisfies SongDoc;
    }
    case "preview_song_doc":
      return mockPreview(a.doc as SongDoc, mState.lines_per_slide);
    case "refresh_live_item": {
      if (mItem?.kind === "song") {
        mItem = { ...mItem, lyrics: null, ...(a.title ? { title: String(a.title) } : {}) };
        mSlides = splitSong(mItem.song_id, mState.lines_per_slide, mState.lang_mode, mItem.langs);
      }
      return bump({});
    }
    case "song_files_review":
      await new Promise((r) => setTimeout(r, 300));
      return { name: "Song files", read: 3, recognised: 2, ambiguous: [], rejected: [{ item: "notes.txt", reason: "the file is empty" }], duplicates: [], notes: ["Formats found: SongSelect, OpenLyrics."] };
    case "song_files_import":
      return { name: "Song files", read: 3, imported: 2, skipped: 1, fixed_chars: 0, notes: [] };
    case "import_review":
      await new Promise((r) => setTimeout(r, 400));
      return a.kind === "ew-songs"
        ? { name: "Songs", read: 4531, recognised: 4410, ambiguous: [{ item: "NCAN 12", reason: "3× U+03B5 → \"ɛ\" (Greek epsilon used for open e)" }, { item: "GMHB 40", reason: "2× U+1D10 → \"ɔ\" (small capital open o used for open o)" }], rejected: [], duplicates: ["MHB 1", "MHB 50"], notes: [] }
        : { name: "Twerɛ Kronkron (2012)", read: 35477, recognised: 35477, ambiguous: [], rejected: [{ item: "Ɛksodɔs 1:21", reason: "empty verse" }], duplicates: a.code ? [] : ["TK"], notes: ["11752 footnotes kept out (footnotes are not projected yet)"] };
    case "relink_media": {
      mMedia = mMedia.map((m) => (m.id === a.id ? { ...m, missing: false, thumb: null } : m));
      return mMedia.find((m) => m.id === a.id);
    }
    case "identify_monitors":
      return 1;
    case "identify_output":
      chan?.postMessage({ type: "identify", role: a.role });
      return;
    case "get_settings":
      return { ...mSettings };
    case "set_setting":
      mSettings[String(a.key)] = String(a.value);
      // other windows of the browser preview keep their own copy: send it along
      chan?.postMessage({ type: "settings", payload: { ...mSettings } });
      return;
    case "save_song": {
      const d = a.doc as SongDoc;
      if (!d.title.trim()) throw new Error("A song needs a title.");
      mockPreview(d, 2);
      // every language kept under its own code (the sample songs' en / fat / tw)
      const parsed = d.lyrics.map((l) => ({ lang: l.lang, secs: parseBody(l.body) }));
      const sections = parsed[0].secs.map((sec) => Object.fromEntries([["label", sec.label], ...parsed.map((p) => [p.lang, p.secs.find((f) => f.label === sec.label)?.lines])].filter(([, v]) => v !== undefined))) as unknown as (typeof SONGS)[number]["sections"];
      const firstLine = parsed[0].secs[0]?.lines[0] ?? null;
      const hit: SongHit = { id: d.id ?? 100 + SONGS.length, title: d.title.trim(), author: d.author, numbers: d.numbers.map((n) => `${n.hymnal.toUpperCase()} ${n.number}`), first_line: firstLine };
      const i = SONGS.findIndex((y) => y.hit.id === hit.id);
      if (i >= 0) SONGS[i] = { hit, sections };
      else SONGS.push({ hit, sections });
      mSongExtras.set(hit.id, structuredClone({ ...d, id: hit.id }));
      return { id: hit.id, live: mItem?.kind === "song" && mItem.song_id === hit.id };
    }
    case "delete_song":
      if (mItem?.kind === "song" && mItem.song_id === a.id) throw new Error("This song is on the screens. Send something else live first, then delete it.");
      SONGS.splice(SONGS.findIndex((y) => y.hit.id === a.id), 1);
      return;
    case "active_themes":
      return { rev: mThemeRev, song: mThemeFor("song"), scripture: mThemeFor("scripture"), lower_third: mThemeFor("lower_third"), lower_reading: mThemes.find((t) => t.id === (mThemeFor("lower_third") as unknown as { scripture_theme_id?: number }).scripture_theme_id)?.theme ?? null, announcement: mThemes.find((t) => t.kind === "announcement")?.theme ?? BUILTIN.announcement };
    case "list_themes":
      return structuredClone(mThemes);
    case "save_theme": {
      const t = a.theme as Theme;
      if (!t.name.trim()) throw new Error("A theme needs a name.");
      let id = a.id as number | null;
      if (id == null) {
        id = Math.max(0, ...mThemes.map((x) => x.id)) + 1;
        mThemes.push({ id, name: t.name, kind: t.kind, is_default: false, theme: structuredClone(t) });
      } else mThemes = mThemes.map((x) => (x.id === id ? { ...x, name: t.name, kind: t.kind, theme: { ...((x.theme as { scripture_theme_id?: number }).scripture_theme_id ? { scripture_theme_id: (x.theme as { scripture_theme_id?: number }).scripture_theme_id } : {}), ...structuredClone(t) } } : x));
      themesChanged();
      return id;
    }
    case "duplicate_theme": {
      const src = mThemes.find((x) => x.id === a.id)!;
      const id = Math.max(...mThemes.map((x) => x.id)) + 1;
      mThemes.push({ ...structuredClone(src), id, name: `${src.name} copy`, is_default: false, theme: { ...structuredClone(src.theme), name: `${src.name} copy` } });
      themesChanged();
      return id;
    }
    case "delete_theme": {
      const t = mThemes.find((x) => x.id === a.id)!;
      if (mThemes.filter((x) => x.kind === t.kind).length < 2) throw new Error("This is the only theme of its type. Make another one before deleting it.");
      mThemes = mThemes.filter((x) => x.id !== a.id);
      if (t.is_default) mThemes.find((x) => x.kind === t.kind)!.is_default = true;
      themesChanged();
      return;
    }
    case "set_default_theme":
      mThemes = mThemes.map((x) => (x.kind === a.kind ? { ...x, is_default: x.id === a.id } : x));
      themesChanged();
      return;
    case "list_profiles":
      return structuredClone(mProfiles);
    case "foreign_theme_review": {
      // the browser preview reads a review made from real theme files (test data)
      const r = await fetch("/samples/theme-review.json").catch(() => null);
      if (!r || !r.ok) throw new Error("No sample theme review in the browser preview.");
      mForeign = (await r.json()) as ForeignDesign[];
      return mForeign;
    }
    case "foreign_theme_import": {
      const out = (a.chosen as number[]).map((i) => {
        const d = mForeign[i];
        const id = Math.max(0, ...mThemes.map((t) => t.id)) + 1;
        mThemes.push({ id, name: d.name, kind: d.kind, is_default: false, theme: d.preview as never });
        return { id, name: d.name };
      });
      return out;
    }
    case "set_text_adjust":
      return bump({ text_scale: Math.max(0.6, Math.min(1.6, a.scale as number)), text_shift: Math.max(-30, Math.min(30, a.shift as number)) });
    case "set_transpose":
      return bump({ transpose: Math.max(-11, Math.min(11, a.semitones as number)) });
    case "cameras_get":
      return mCameras();
    case "cameras_save": {
      const s = a.setup as CameraSetup;
      const none = s.cameras.find((c) => !c.device_id);
      if (none) throw new Error(`Choose the camera for “${none.name}”.`);
      if (s.cameras.some((c) => !c.name.trim())) throw new Error("Give each camera a name.");
      if (s.layouts.some((l) => l.canvas.views.filter((v) => v.content.kind === "words").length > 1)) throw new Error("A camera layout shows the words once.");
      localStorage.setItem("wp-mock-cameras", JSON.stringify(s));
      new BroadcastChannel("wp-live").postMessage({ type: "cameras" });
      const on = mState.camera?.source;
      if (on) {
        try {
          const c = mScene(on, "cut");
          if (JSON.stringify(c) !== JSON.stringify({ ...mState.camera, ms: 0 })) bump({ camera: c });
        } catch {
          bump({ camera: null, camera_off_ms: 0 });
        }
      }
      return;
    }
    case "camera_next":
      return bump({ camera_next: (a.source as string) ?? null });
    case "replay_show": {
      const was = mState.camera;
      const back = was?.clip ? was.clip.back : was?.source ?? null;
      const s = mCameras();
      const mine = `replay:${Date.now()}`;
      setTimeout(() => mState.camera?.source === mine && void mock("camera_take", { source: back, how: "cut" }), Number(a.lenMs) / Number(a.rate) + 700);
      return mPutCamera({ source: mine, device_id: "", label: "Replay", name: String(a.name), mode: s.mode, screens: s.screens, canvas: null, ms: 0, clip: { src: String(a.src), from_ms: Number(a.fromMs), len_ms: Number(a.lenMs), rate: Number(a.rate), at_ms: Date.now(), back } }, 0);
    }
    case "replay_keep":
      return null;
    case "camera_take": {
      const how = (a.how as string) ?? mCameras().how;
      const src = (a.source as string) ?? null;
      const c = src ? mScene(src, how) : null;
      if (how !== "sweep") return mPutCamera(c, how === "fade" ? mCameras().ms : 0);
      bump({ camera_next: src });
      void mSweep(mCameras().screens).then(() => mPutCamera(c, 0));
      return structuredClone(mState);
    }
    case "sweep_play":
      return mSweep([]);
    case "set_subtitles":
      return bump({ subtitles: (a.target as LiveState["subtitles"]) ?? null });
    case "pulpit_notes":
      return structuredClone(mPulpit);
    case "pulpit_dismiss":
      mPulpit = a.id == null ? [] : mPulpit.filter((n) => n.id !== a.id);
      return;
    case "speech_status":
      return {
        listening: mSpeech.on,
        caption: mSpeech.caption,
        recent: mSpeech.recent,
        problem: null,
        vosk_ready: mSpeech.ready,
        installing: null,
        windows_speech: true,
        starting: false,
        level: mSpeech.on ? 0.35 + 0.3 * Math.abs(Math.sin(Date.now() / 300)) : 0,
        lines: mSpeech.on ? [["10:31:02", "please turn with me to the book of John", 0.93], ["10:31:06", "chapter three and verse sixteen", 0.71], ["10:31:11", "for God so loved the world", 0.52]] : [],
        warning: null,
        idle_paused: false,
        gain: mGain,
      };
    case "speech_set_gain":
      mGain = Number(a.percent);
      return;
    case "speech_history":
      return [{ name: "2026-11-15 1030", bytes: 4210 }];
    case "speech_history_read":
      return "Sermon transcript, 15 11 2026\n\nScriptures\n  10:31:06  John 3:16\n\nWhat was said\n[10:31:02] please turn with me to the book of John";
    case "speech_history_delete":
      return;
    case "speech_start": {
      if (a.engine === "vosk" && !mSpeech.ready) throw new Error("The Vosk engine is not downloaded yet. Settings → Scripture recognition → Download.");
      mSpeech.on = a.engine === "vosk" ? "Vosk" : "Windows Speech";
      // the browser preview pretends to hear a sermon
      const lines = ["so turn with me to John three sixteen", "and also first Corinthians thirteen verses four to seven", "Psalm twenty three"];
      const say = (text: string, final: boolean) => mState.subtitles && (chan ??= new BroadcastChannel("wp-live")).postMessage({ type: "caption", caption: { text, final } });
      lines.forEach((l, i) =>
        setTimeout(() => {
          if (!mSpeech.on) return;
          say(l.split(" ").slice(0, 4).join(" "), false);
          setTimeout(() => say(l, true), 400);
          mSpeech.caption = l;
          const ref = ["John 3:16", "1 Corinthians 13:4-7", "Psalms 23"][i];
          mSpeech.recent.unshift({ reference: ref, book_no: 0, chapter: 0, verse_from: null, verse_to: null, heard: l, at: Date.now() / 1000 });
        }, 1500 + i * 4000),
      );
      return;
    }
    case "speech_stop":
      mSpeech.on = null;
      mSpeech.caption = "";
      return;
    case "speech_dismiss":
      mSpeech.recent = a.reference ? mSpeech.recent.filter((r) => r.reference !== a.reference) : [];
      return;
    case "speech_mics":
      return ["Microphone (Realtek Audio)", "Line In (Behringer UMC202HD)"];
    case "speech_install_vosk":
      await new Promise((r) => setTimeout(r, 800));
      mSpeech.ready = true;
      return;
    case "list_fonts":
      return ["Arial", "Bahnschrift", "Calibri", "Cambria", "Georgia", "Inter", "Noto Sans", "Noto Serif", "Segoe UI", "Tahoma", "Times New Roman", "Trebuchet MS", "Verdana"].map((name) => ({ name, ghanaian: name.startsWith("Noto") || name === "Segoe UI", styles: 4 }));
    case "presentation_import":
      // the browser preview behaves like a PC with LibreOffice: the PDF is drawn here
      return { stage: "render_pdf", method: "libreoffice", title: String(a.path).replace(/\.\w+$/, ""), deck_id: null, pdf: "/samples/harvest.pdf", token: "abc123", warnings: [] };
    case "presentation_finish": {
      const pages = mPages.get(String(a.token)) ?? [];
      const id = Math.max(0, ...mDecks.map((x) => x.id!)) + 1;
      mDecks.push({ id, title: String(a.title), looping: false, seconds: 0, slides: pages.map((img, i) => ({ kind: "picture", title: `Slide ${i + 1}`, body: "", image: img, seconds: null })) });
      mPages.delete(String(a.token));
      return id;
    }
    case "canvas_templates": {
      const v = (id: string, name: string, x: number, y: number, w: number, h: number, content: Record<string, unknown> = { kind: "empty" }, extra: Record<string, unknown> = {}) => ({ id, name, x, y, w, h, content, background: null, opacity: 1, border: null, radius: 0, ...extra });
      const words = (part = "full") => ({ kind: "words", part });
      const t = (name: string, about: string, views: unknown[]) => ({ name, about, canvas: { views, background: "#000000" } });
      return [
        t("Single full screen", "One view: the live slide", [v("main", "Main", 0, 0, 100, 100, words())]),
        t("Side by side", "Two equal halves", [v("left", "Left", 0, 0, 50, 100, words()), v("right", "Right", 50, 0, 50, 100)]),
        t("Three columns", "A wall in three: words in the middle", [v("left", "Left column", 0, 0, 33.34, 100), v("centre", "Centre column", 33.33, 0, 33.34, 100, words()), v("right", "Right column", 66.66, 0, 33.34, 100)]),
        t("Picture in picture", "A full view with a small inset", [v("main", "Main", 0, 0, 100, 100, words()), v("inset", "Inset", 68, 6, 28, 28, { kind: "empty" }, { border: { color: "#ffffff", width: 3 }, radius: 4 })]),
        t("Camera with words", "A camera full screen, the words as a lower third", [v("camera", "Camera", 0, 0, 100, 100), v("words", "Words", 0, 0, 100, 100, words("lower"))]),
        t("Lower third with clock", "For the stream: the words below, the time in a corner", [v("words", "Words", 0, 0, 100, 100, words("lower")), v("clock", "Clock", 84, 4, 13, 8, { kind: "clock", seconds: false, color: "#ffffff" })]),
        t("Squeeze bar", "16:9 picture, an information panel and a lower bar", [
          v("bar", "Lower bar", 0, 82, 100, 18, { kind: "text", text: "Welcome", color: "#ffffff", size: 30, align: "center", bold: true }, { background: "#111827" }),
          v("side", "Information", 78, 0, 22, 82, { kind: "clock", seconds: false, color: "#ffffff" }, { background: "#111827" }),
          v("main", "Main", 0, 0, 78, 82, words()),
        ]),
      ];
    }
    case "output_configs":
      if (location.hash.includes("fresh") && !mFreshScreen) return structuredClone(mOutputs).map((o) => ({ ...o, display_index: null, display_name: null, ndi: null }));
      return structuredClone(mOutputs);
    case "output_config":
      // another tab may have saved a moment ago: the newer of this tab's copy (kept up by the
      // tabs' messages) and the shared one (which reaches other tabs a little late)
      try {
        const kept = JSON.parse(localStorage.getItem("wp-mock-outputs-at") || "0");
        if (kept > mOutputsAt) (mOutputs = JSON.parse(localStorage.getItem("wp-mock-outputs") || "null") ?? mOutputs), (mOutputsAt = kept);
      } catch {
        /* keep this tab's */
      }
      return structuredClone(mOutputs.find((o) => o.role === a.role) ?? mOutputs[0]);
    case "save_output_config":
      mFreshScreen = true; {
      const c = a.config as OutputConfig;
      if (c.custom && (c.custom.w < 64 || c.custom.h < 64)) throw new Error("The output must be at least 64 × 64 pixels.");
      mOutputs = mOutputs.map((o) => (o.role === c.role ? structuredClone(c) : o));
      // always later than the one before: a look saves every screen within the same millisecond
      mOutputsAt = Math.max(Date.now(), mOutputsAt + 0.01);
      try {
        localStorage.setItem("wp-mock-outputs", JSON.stringify(mOutputs));
        localStorage.setItem("wp-mock-outputs-at", JSON.stringify(mOutputsAt));
      } catch {
        /* private window */
      }
      (chan ??= new BroadcastChannel("wp-live")).postMessage({ type: "output-config", role: c.role, configs: mOutputs, at: mOutputsAt });
      return;
    }
    case "service_intervals":
      return structuredClone(mIntervals);
    case "save_service_interval": {
      const i = a.interval as ServiceInterval;
      if (!i.name.trim()) throw new Error("Give the service a name, e.g. First service.");
      if (!(i.start < i.end)) throw new Error("The service must end after it starts.");
      const id = i.id ?? Math.max(0, ...mIntervals.map((x) => x.id!)) + 1;
      mIntervals = [...mIntervals.filter((x) => x.id !== id), { ...i, id }];
      return id;
    }
    case "delete_service_interval":
      mIntervals = mIntervals.filter((x) => x.id !== a.id);
      return;
    case "current_service_interval":
      return null;
    case "usage_report":
      return [{ title: "MHB 1, ENG&FANTE", numbers: "MHB 1", author: "Charles Wesley", copyright: "Public Domain", ccli: "", interval: "First service", uses: 2, first: "2026-11-01", last: "2026-11-08" }];
    case "save_usage_report":
      return 1;
    case "song_tree":
      return {
        all: location.hash.includes("fresh") ? 0 : SONGS.length,
        collections: [{ key: "hymnal:MHB", name: "MHB (English)", count: SONGS.length }],
        mine: mMine.map((c) => (mSmart[c.id] ? { key: `mine:${c.id}:smart`, name: c.name, count: smartMock(mSmart[c.id]).length } : { key: `mine:${c.id}`, name: c.name, count: c.songs.length })),
      };
    case "browse_songs": {
      const sc = a.scope as SongScope;
      const q = String(a.query).toLowerCase().trim();
      let list = SONGS.map((x) => x.hit);
      if (sc.kind === "mine") list = mSmart[sc.id] ? smartMock(mSmart[sc.id]) : (mMine.find((c) => c.id === sc.id)?.songs ?? []).map((id) => SONGS.find((x) => x.hit.id === id)!.hit);
      if (q) list = list.filter((h) => `${h.title} ${h.numbers.join(" ")} ${h.first_line} ${h.author}`.toLowerCase().includes(q));
      return list.map((h) => ({ id: h.id, number: h.numbers[0] ?? null, title: h.title, first_line: h.first_line, author: h.author, copyright: "Public Domain", langs: h.title.includes("FANTE") ? ["en", "fat"] : ["en"], sort_key: (h.numbers[0] ?? "").replace(/\d+/g, (d) => d.padStart(8, "0")) }));
    }
    case "collection_create": {
      const name = String(a.name).trim();
      if (!name) throw new Error("A collection needs a name.");
      if (mMine.some((c) => c.name === name)) throw new Error(`There is already a collection called “${name}”.`);
      const id = Math.max(0, ...mMine.map((c) => c.id)) + 1;
      mMine.push({ id, name, songs: [] });
      return id;
    }
    case "collection_rename":
      mMine = mMine.map((c) => (c.id === a.id ? { ...c, name: String(a.name) } : c));
      return;
    case "collection_delete":
      mMine = mMine.filter((c) => c.id !== a.id);
      return;
    case "collection_add": {
      const c = mMine.find((x) => x.id === a.id)!;
      const add = (a.songIds as number[]).filter((x) => !c.songs.includes(x));
      c.songs.push(...add);
      return add.length;
    }
    case "collection_remove": {
      const c = mMine.find((x) => x.id === a.id)!;
      c.songs = c.songs.filter((x) => !(a.songIds as number[]).includes(x));
      return;
    }
    case "browse_chapter": {
      const typed = String(a.typed).trim();
      // like the app: words that are not a reference are not a chapter
      if (!/\d/.test(typed) && !/^(john|jn|yohane)$/i.test(typed)) throw new Error(`“${typed}” is not a Bible reference.`);
      const m = typed.match(/(\d+)(?::(\d+)(?:-(\d+))?)?\s*$/);
      const from = m?.[2] ? Number(m[2]) : 0, to = m?.[3] ? Number(m[3]) : from;
      const v16 = VERSES["jn 3:16"].v[String(a.version)]?.[0] ?? "For God so loved the world…";
      return {
        version: a.version, book: "John", book_no: 43, chapter: 3, chapters: 21,
        rows: Array.from({ length: 21 }, (_, i) => ({ verse: i + 1, reference: `John 3:${i + 1}`, text: i + 1 === 16 ? v16 : `(sample text for John 3:${i + 1} in the browser preview)`, heading: null, selected: from > 0 && i + 1 >= from && i + 1 <= to })),
      };
    }
    case "search_bible": {
      const q = String(a.query).toLowerCase();
      const all = [
        { version: "NKJV", reference: "John 3:16", book_no: 43, chapter: 3, verse: 16, text: "For God so loved the world that He gave His only begotten Son, that whoever believes in Him should not perish but have everlasting life." },
        { version: "NKJV", reference: "Psalm 23:1", book_no: 19, chapter: 23, verse: 1, text: "The LORD is my shepherd; I shall not want." },
        { version: "NKJV", reference: "John 4:10", book_no: 43, chapter: 4, verse: 10, text: "Jesus answered and said to her, “If you knew the gift of God, and who it is who says to you, ‘Give Me a drink,’ you would have asked Him, and He would have given you living water.”" },
      ];
      return all.filter((h) => q.replace(/"/g, "").split(/\s+/).every((w) => h.text.toLowerCase().includes(w)));
    }
    case "rebuild_search":
      return SONGS.length;
    case "reset_song_looks":
      return 0;
    case "music_status": {
      const now = Date.now();
      if (mMusic.playing && !mMusic.paused) mMusic.pos += now - mMusic.at;
      mMusic.at = now;
      const items = mMusic.ids.map((id) => mMedia.find((m) => m.id === id)).filter(Boolean) as MediaItem[];
      if (mMusic.pos > 180_000) (mMusic.index = (mMusic.index + 1) % Math.max(1, items.length)), (mMusic.pos = 0);
      return { started: mMusic.started, status: { playing: mMusic.playing, paused: mMusic.paused, title: mMusic.playing ? items[mMusic.index]?.title ?? null : null, index: mMusic.playing ? mMusic.index : null, position_ms: mMusic.pos, length_ms: 180_000, volume: mMusic.volume, ducked: mMusic.ducked, problem: null }, rules: mMusic.rules, playlist_ids: mMusic.ids };
    }
    case "music_set_playlist":
      mMusic.ids = a.mediaIds as number[];
      return;
    case "music_play":
      if (!mMusic.ids.length) throw new Error("Add some music to the playlist first.");
      Object.assign(mMusic, { started: true, playing: true, paused: false, at: Date.now() });
      if (a.index != null) (mMusic.index = a.index as number), (mMusic.pos = 0);
      return;
    case "music_pause":
      mMusic.paused = !!a.paused;
      return;
    case "music_next":
    case "music_previous":
      mMusic.index = Math.max(0, (mMusic.index + (cmd === "music_next" ? 1 : -1)) % Math.max(1, mMusic.ids.length));
      mMusic.pos = 0;
      return;
    case "music_stop":
      mMusic.playing = false;
      return;
    case "music_volume":
      mMusic.volume = a.volume as number;
      return;
    case "music_unduck":
      mMusic.ducked = false;
      return;
    case "music_set_rules":
      mMusic.rules = a.rules as MusicRules;
      return;
    case "remote_status":
      // #/control?remotewait: left on, but the Wi-Fi is not up yet
      if (location.hash.includes("remotewait") && !mRemoteOff) return { running: false, url: null, stage_url: null, pin: null, qr_svg: null, lan_ip: null, sessions: [], log: [], waiting: "This computer is not on a network. Connect to the church Wi-Fi first." };
      return { running: false, url: null, stage_url: null, pin: null, qr_svg: null, lan_ip: "192.168.1.10", sessions: [], log: [] };
    case "remote_start":
      throw new Error("The phone remote runs in the desktop app only. To try the pages: cargo run -p wp-remote --example demo");
    case "remote_stop":
      mRemoteOff = true;
      return;
    case "remote_revoke":
    case "remote_end_all":
      return;
    case "remote_new_pin":
      return "000000";
    case "ndi_self_test":
      await new Promise((r) => setTimeout(r, 300));
      if (!location.hash.includes("sending")) return [{ id: "runtime", label: "NDI on this computer", status: "bad", detail: "The NDI Runtime is not installed. Install it (free, from ndi.video), then restart Worship Presenter.", fix: null }];
      return [
        { id: "runtime", label: "NDI on this computer", status: "ok", detail: "Installed (NDI SDK 6.3).", fix: null },
        { id: "found", label: "Seen on the network", status: "ok", detail: "“Worship Presenter Test” shows up as an NDI source.", fix: null },
        { id: "picture", label: "Picture comes back", status: "ok", detail: "Moving smoothly, 30 pictures a second.", fix: null },
        { id: "other", label: "In OBS or vMix", status: "ok", detail: "Choose “Worship Presenter Test” there now: it stays on for 90 seconds. On another computer it must be on the same network.", fix: null },
        { id: "out-0", label: "Lower third", status: "warn", detail: "Being sent, but nothing is receiving it. In OBS or vMix, add an NDI source and choose this name.", fix: null },
      ];
    case "vcam_status":
      return { ...mCamera, watched: !!mCamera.on && location.hash.includes("sending") };
    case "vcam_set":
      mCamera = { ...mCamera, on: (a.role as string | null) ?? null, role: (a.role as string | null) ?? mCamera.role };
      return null;
    case "vcam_setup":
      mCamera = { ...mCamera, installed: !!a.putIn, on: null };
      return null;
    case "ndi_status":
      // #/control?sending: two NDI outputs, one received and one waiting
      if (location.hash.includes("sending")) {
        const s = Math.floor(performance.now() / 1000);
        const src = (source: string, name: string, connections: number, fps: number) => ({ source, name, seconds: s, fps: 30, captured: s, sent: Math.round((performance.now() / 1000) * fps), process_ms: 3.2, connections, width: 1920, height: 1080, audio: connections > 0 });
        return { runtime: "NDI SDK 6.3", problem: null, capture_supported: true, sources: [src("out-screen-4", "Livestream", 1, 30), src("out-alternate", "Lower third", 0, 1)] };
      }
      // a screen set to NDI Stream is sent under its own name
      if (mOutputs.some((o) => o.ndi)) {
        return { runtime: "NDI SDK 6.3", problem: null, capture_supported: true, sources: mOutputs.filter((o) => o.ndi).map((o) => ({ source: `out-${o.role}`, name: o.name, seconds: 5, fps: o.ndi!.fps, captured: 5, sent: 5, process_ms: 3, connections: 0, width: o.ndi!.width, height: o.ndi!.height, audio: !!o.ndi!.sound })) };
      }
      return { runtime: null, problem: "NDI works in the desktop app only. In this browser preview nothing is sent.", capture_supported: false, sources: [] };
    case "ndi_sources":
      return [{ name: "MEDIA-PC (OBS Program)", url: "192.168.1.20:5961" }, { name: "PTZ-CAM-1 (Stage)", url: "192.168.1.31:5961" }];
    case "theme_rules":
      return mRules;
    case "sync_status":
      return { ...mSync, computer: "MEDIA-LAPTOP" };
    case "sync_set":
      mSync.folder = (a.folder as string) ?? null;
      mSync.role = (a.role as "share" | "follow") ?? null;
      return;
    case "sync_share_now":
      mSync.shared_ms = Date.now();
      return 3;
    case "sync_take_now":
      mSync.taken_ms = Date.now();
      mSync.waiting = null;
      return "MAIN-PC";
    case "stream_status":
      return { ffmpeg: true, running: mRec !== null, seconds: mRec ? Math.floor((Date.now() - mRec) / 1000) : 0, file: null, destinations: [], report: mRec ? "frame=  930 fps= 30 bitrate=4421.6kbits/s" : "", installing: null };
    case "stream_install_ffmpeg":
      return;
    case "stream_start":
      mRec = Date.now();
      return "Recording to C:\\Users\\Media\\Videos\\Worship Presenter\\Service 2026-11-15 0930.mp4";
    case "online_key_set":
      mKeys["online:" + String(a.service)] = String(a.value).trim() !== "";
      return;
    case "online_keys_saved":
      return { pixabay: !!mKeys["online:pixabay"], unsplash: !!mKeys["online:unsplash"] };
    case "online_search":
      return [1, 2, 3].map((n) => ({ source: "pixabay", id: `px${n}`, kind: "image", title: `${a.query} ${n}`, thumb: "/samples/sunrise.jpg", file: "https://cdn.pixabay.com/x.jpg", width: 1280, height: 720, author: "Kwame", author_url: "https://pixabay.com/users/kwame-1/", page_url: "https://pixabay.com/", track: null }));
    case "online_download": {
      const f = a.item as { title: string; author: string };
      const m = { ...mMedia[0], id: 900 + mMedia.length, title: `${f.title} — by ${f.author} on Pixabay` };
      mMedia.push(m);
      return m;
    }
    case "online_open":
      return;
    case "stream_key_set":
      mKeys[String(a.kind)] = String(a.value).trim() !== "";
      return;
    case "stream_keys_saved":
      return { ...mKeys };
    case "stream_stop":
      mRec = null;
      return "C:\\Users\\Media\\Videos\\Worship Presenter\\Service 2026-11-15 0930.mp4";
    case "update_check":
      // #/control?noupdate: GitHub cannot be reached the first time (the app tries again)
      if (location.hash.includes("noupdate") && !mUpdateTried++) throw new Error("No answer from the internet. Check this computer's connection, then try again.");
      return { version: "0.2.0", notes: "Recording, going live online, crash log." };
    case "update_install":
      return;
    case "log_error":
    case "open_logs":
      return;
    case "diagnostic_report":
      return "Worship Presenter 0.1.0\nSystem: browser preview\n\nRecent log:\n(none)";
    case "lyrics_search":
      return [
        { source: "Hymnary", key: "amazing_grace_how_sweet_the_sound", title: "Amazing grace! (how sweet the sound)", author: "John Newton", words: null },
        { source: "LRCLIB", key: "123", title: "Way Maker", author: "Sinach", words: "You are here, moving in our midst\nI worship You\n\nWay maker, miracle worker\nPromise keeper\nLight in the darkness" },
      ];
    case "lyrics_words":
      return "Amazing grace! how sweet the sound\nthat saved a wretch like me!\n\n'Twas grace that taught my heart to fear,\nand grace my fears relieved;";
    case "lyrics_add":
      return 99;
    case "bible_catalogue":
      return [
        { id: "engwebp", language: "English", title: "World English Bible" },
        { id: "engkjv", language: "English", title: "King James Version" },
        { id: "eweXYZ", language: "Ewe", title: "Ewe Bible (sample)" },
      ];
    case "bible_download":
      await new Promise((ok) => setTimeout(ok, 300));
      return 31102;
    case "import_ews":
      return {
        title: "Sunday",
        items: [
          { kind: "song", song_id: SONGS[0].hit.id, title: SONGS[0].hit.title },
          { kind: "scripture", reference: "Genesis 1:1", versions: ["NKJV"] },
          { kind: "header", title: "Welcome slides (from EasyWorship)" },
          { kind: "song", song_id: 0, title: "Jesus Reigns (Live)", lyrics: [{ lang: "en", body: "[V1]\nJesus reigns forever\nKing of all the earth" }] },
          { kind: "song", song_id: 0, title: "Morning Joy", lyrics: [{ lang: "en", body: "[V1]\nMorning joy is here\nSing it loud" }] },
          { kind: "song", song_id: 0, title: "Evening Peace", lyrics: [{ lang: "en", body: "[V1]\nEvening peace has come\nRest in Him" }] },
        ],
        notes: ["Genesis 1:1: AMP is not installed here, so it uses NKJV."],
        not_in_library: ["Jesus Reigns (Live)", "Morning Joy", "Evening Peace"],
      };
    case "songs_to_library":
      return (a.items as ProgramItem[]).map((it) => {
        if (it.kind !== "song" || it.song_id !== 0 || !it.lyrics?.length) return it;
        const id = 100 + SONGS.length;
        const secs = it.lyrics[0].body.split(/\n(?=\[)/).map((b) => ({ label: /^\[([^\]]+)\]/.exec(b)?.[1] ?? "P1", en: b.split("\n").slice(1) }));
        SONGS.push({ hit: { id, title: it.title, author: null, numbers: [], first_line: secs[0]?.en[0] ?? null }, sections: secs as unknown as (typeof SONGS)[number]["sections"] });
        return { ...it, song_id: id, lyrics: null };
      });
    case "songs_replace_plan": {
      const f = String(a.find).toLowerCase();
      return SONGS.filter((x) => x.hit.title.toLowerCase().includes(f) || (x.hit.first_line ?? "").toLowerCase().includes(f)).map((x) => ({ song_id: x.hit.id, title: x.hit.title, count: 1, before: x.hit.first_line ?? x.hit.title, after: (x.hit.first_line ?? x.hit.title).replace(new RegExp(String(a.find), "i"), String(a.with)) }));
    }
    case "songs_replace_apply":
      return 1;
    case "smart_rules":
      return mSmart[Number(a.id)] ?? null;
    case "smart_rules_set":
      mSmart[Number(a.id)] = a.rules as { all: boolean; rules: { field: string; op: string; value: string }[] };
      return;
    case "item_collections":
      return mColls.filter((c) => c.kind === a.kind).map((c) => ({ id: c.id, kind: c.kind, name: c.name, count: c.items.length }));
    case "item_collection_create": {
      const id = mColls.length + 1;
      mColls.push({ id, kind: a.kind as "scripture" | "media", name: String(a.name), items: [] });
      return id;
    }
    case "item_collection_rename":
      mColls.forEach((c) => c.id === a.id && (c.name = String(a.name)));
      return;
    case "item_collection_delete":
      mColls = mColls.filter((c) => c.id !== a.id);
      return;
    case "item_collection_add": {
      const c = mColls.find((x) => x.id === a.id);
      if (c && !c.items.some((i) => JSON.stringify(i) === JSON.stringify(a.item))) c.items.push(a.item as ProgramItem);
      return;
    }
    case "item_collection_remove": {
      const c = mColls.find((x) => x.id === a.id);
      if (c) c.items = c.items.filter((i) => JSON.stringify(i) !== JSON.stringify(a.item));
      return;
    }
    case "item_collection_items":
      return mColls.find((c) => c.id === a.id)?.items ?? [];
    case "outline_deck": {
      const lines = String(a.text).split("\n").map((l) => l.replace(/^\s*([-•*]|\d+[.)])\s*/, "").trim()).filter(Boolean);
      const slides: DeckSlide[] = [{ kind: "text", title: lines[0] ?? "Sermon", body: "", image: null, seconds: null }];
      for (const l of lines.slice(1)) {
        slides.push({ kind: "text", title: "", body: l, image: null, seconds: null });
        if (/John 3:16/i.test(l)) slides.push({ kind: "text", title: "John 3:16", body: "16 For God so loved the world that He gave His only begotten Son…", image: null, seconds: null });
      }
      return { id: null, title: lines[0] ?? "Sermon", looping: false, seconds: 0, slides };
    }
    case "dashboard":
      return {
        screens_off: !mScreensOn,
        tiles: mScreensOn
          ? [
              { role: "main", look: "full", name: "Main", kind: "monitor", state: mState.item_idx == null ? "idle" : mState.mode === "live" ? "live" : mState.mode, detail: "On DELL P2419H" },
              { role: "foldback", look: "stage", name: "Stage", kind: "monitor", state: "silent", detail: "Has not answered for 12 s" },
              { role: "alternate", look: "lower", name: "Lower third", kind: "ndi", ...(location.hash.includes("ndifail") ? { state: "problem", detail: "Not being sent over NDI: The NDI Runtime is not installed. Install “NDI Tools” or the NDI Runtime from ndi.video, then restart Worship Presenter." } : { state: "live", detail: "Sending over NDI" }) },
            ]
          : [{ role: "main", name: "Main", kind: "monitor", state: "off", detail: "Screens are switched off" }],
      };
    case "things_to_open":
      return (a.items as ProgramItem[]).flatMap((it, i) => {
        const one = (kind: string, path: string) => [{ id: `item-${i}`, label: `${i + 1}. ${(it as { title: string }).title}`, kind, path, fix: `item:${i}` }];
        if (it.kind === "web") return one("web", it.url);
        const m = it.kind === "media" ? mMedia.find((x) => x.id === it.media_id) : null;
        return m && !m.missing ? one(m.kind, m.path) : [];
      });
    case "web_over":
      (window as unknown as { __wpOver?: boolean }).__wpOver = !!a.shows;
      return null;
    case "web_answers":
      return String(a.url).includes("nowhere") ? "The page did not answer. Check the internet connection and the address." : null;
    case "system_check":
      return [
        { id: "main", label: "Main screen", status: "ok", detail: "On DELL P2419H.", fix: null },
        { id: "out-foldback", label: "Stage", status: "warn", detail: "Has not answered for 12 s.", fix: "outputs" },
        { id: "library", label: "Songs and Bibles", status: "ok", detail: "2 songs, 2 Bibles.", fix: null },
        { id: "disk", label: "Disk space", status: "ok", detail: "120 GB free.", fix: null },
        { id: "backup", label: "Backup", status: "warn", detail: "Last backup 12 days ago: make one now.", fix: "backups" },
        { id: "speech", label: "Scripture recognition", status: "bad", detail: "Not ready: the Whisper small model is not downloaded.", fix: "speech" },
        // the service order, as the app checks it
        ...(() => {
          const items = (a.items as ProgramItem[] | null) ?? null;
          if (!items) return [];
          const shown = items.map((it, i) => [i, it] as const).filter(([, it]) => it.kind !== "header");
          if (!shown.length) return [{ id: "service", label: "Service order", status: "warn", detail: "The service order is empty.", fix: "service" }];
          const bad = shown.flatMap(([i, it]) =>
            it.kind === "song" && it.song_id !== 0 && !SONGS.some((s) => s.hit.id === it.song_id)
              ? [{ id: `item-${i}`, label: `${i + 1}. ${it.title}`, status: "bad", detail: "This song cannot be shown: it was deleted from the library.", fix: `item:${i}` }]
              : [],
          );
          return bad.length ? bad : [{ id: "service", label: "Service order", status: "ok", detail: `All ${shown.length} items can go live.`, fix: null }];
        })(),
      ];
    case "output_add": {
      const role = `screen-${mOutputs.length + 2}`;
      mOutputs.push({ ...mOutputs[0], role, name: String(a.name), look: String(a.look), display_index: null, display_name: null, ndi: null });
      // as the app does: windows are told a screen was added
      new BroadcastChannel("wp-live").postMessage({ type: "output-config", role });
      return role;
    }
    case "output_remove": {
      const i = mOutputs.findIndex((o) => o.role === a.role);
      if (i > 0) mOutputs.splice(i, 1);
      return;
    }
    case "liturgy_add":
      return [6, 0];
    case "recovery_info":
      // the browser preview can pretend a power cut: #/control?powercut
      // a crash moments ago (#/control?crash, on the Logo: ?crash-logo) or a power cut hours ago (?powercut)
      if (location.hash.includes("crash")) return { schedule_id: null, item_idx: 0, slide_idx: 1, mode: location.hash.includes("crash-logo") ? "logo" : "live", age_secs: 20 };
      return location.search.includes("powercut") || location.hash.includes("powercut") ? { schedule_id: null, item_idx: 0, slide_idx: 1, mode: "live", age_secs: 40000 } : null;
    case "recovery_dismiss":
      return;
    case "updates_on":
      return true;
    case "screens_power":
      mScreensOn = Boolean(a.on);
      return mScreensOn;
    case "screens_are_on":
      return mScreensOn;
    case "book_names":
      return MOCK_BOOKS.map(([no, name, short, also, chapters]) => ({ no, name, short, also, chapters }));
    case "quick_song": {
      const t = String(a.typed).trim().toUpperCase().replace(/\s+/g, " ");
      const want = /^\d+$/.test(t) ? `MHB ${t}` : t.replace(/^([A-Z]+)\s*(\d+)$/, "$1 $2");
      return SONGS.filter((s) => s.hit.numbers.includes(want)).map((s) => s.hit);
    }
    case "theme_gallery": {
      const r = await fetch("/samples/gallery.json");
      return (await r.json()) as Theme[];
    }
    case "save_theme_rules":
      mRules = a.rules as ThemeRule[];
      return;
    case "resolve_theme":
      return mResolve(a.item as ProgramItem);
    case "set_media_cue": {
      const m = mMedia.find((x) => x.id === a.id);
      if (m) m.cue = (a.cue as MediaItem["cue"]) ?? null;
      emit();
      return;
    }
    case "set_media_options": {
      const m = mMedia.find((x) => x.id === a.id);
      if (m) (m.repeat = a.repeat as MediaItem["repeat"]), (m.fit = a.fit as MediaItem["fit"]);
      return;
    }
    case "reveal_media":
      return;
    case "remote_control_key":
      return a.on ? "3f9a0c1d2e4b5a6978c0d1e2f3a4b5c6d7e8" : null;
    case "pco_secret_set":
      mPcoSecret = String(a.value ?? "").trim();
      return;
    case "pco_secret_saved":
      return !!mPcoSecret;
    case "pco_service_types":
      if (!mSettings.pco_app_id || !mPcoSecret) throw new Error("Add your Planning Center Personal Access Token first (Settings → Planning Center).");
      return [{ id: "11", name: "Sunday Service" }];
    case "pco_plans":
      return [{ id: "99", name: "Advent 2", when: "6 December 2026" }];
    case "pco_import": {
      const s1 = SONGS.find((x) => x.hit.title.startsWith("MHB 1"));
      return [
        [{ kind: "header", title: "Call to worship" }, ...(s1 ? [{ kind: "song", song_id: s1.hit.id, title: s1.hit.title }] : []), { kind: "header", title: "Goodness of God (not in the library yet)" }, { kind: "scripture", reference: "John 3:16-18", versions: ["NKJV"] }, { kind: "header", title: "Sermon" }],
        ["Goodness of God"],
      ];
    }
    case "remote_pp_api":
      mSettings.pp_api = a.on ? "1" : "0";
      return;
    case "remote_control_key_get":
      return null;
    case "midi_ports":
      return ["Akai LPD8", "Loopback MIDI"];
    case "midi_use":
      mMidi.port = (a.port as string) ?? null;
      return;
    case "midi_learn":
      mMidi.learning = String(a.action);
      setTimeout(() => ((mMidi.map[mMidi.learning!] = "note 36"), (mMidi.learning = null)), 600);
      return;
    case "midi_forget":
      delete mMidi.map[String(a.action)];
      return;
    case "midi_status":
      return { ...mMidi, map: { ...mMidi.map } };
    case "speech_save_notes":
      return 42;
    case "speech_test_recording":
      return { transcript: [[2, "please turn with me to the book of Romans"], [6, "chapter eight and verse one"], [14, "there is therefore now no condemnation to those who are in Christ Jesus"]], found: [[6, "Romans 8:1", "said: “chapter eight and verse one”"]], model: "small.en", seconds: 20, took_seconds: 9 };
    case "set_window_look":
    case "prepare_main_window":
    case "show_main_window":
      return;
    case "open_ndi_runtime_page":
      window.open("https://ndi.link/NDIRedistV6", "_blank");
      return;
      return;
    case "list_announcements":
      return mDecks.map((d) => ({ id: d.id!, title: d.title, slides: d.slides.length, looping: d.looping }));
    case "get_announcement":
      return structuredClone(mDecks.find((d) => d.id === a.id));
    case "announcement_templates":
      return structuredClone(TEMPLATES);
    case "save_announcement": {
      const d = a.deck as Deck;
      if (!d.title.trim()) throw new Error("Announcements need a name.");
      if (!d.slides.length) throw new Error("Add at least one slide.");
      d.slides.forEach((x, i) => {
        if (x.kind === "picture" && !x.image) throw new Error(`Slide ${i + 1} needs a picture.`);
        if (x.kind === "design" && !(Array.isArray(x.objects) && x.objects.length)) throw new Error(`Slide ${i + 1} has nothing on it yet.`);
      });
      const id = d.id ?? Math.max(0, ...mDecks.map((x) => x.id!)) + 1;
      mDecks = [...mDecks.filter((x) => x.id !== id), { ...structuredClone(d), id }];
      return id;
    }
    case "delete_announcement":
      if (mItem?.kind === "announcement" && mItem.presentation_id === a.id) throw new Error("These announcements are on the screens. Send something else live first.");
      mDecks = mDecks.filter((x) => x.id !== a.id);
      return;
    case "preview_announcement":
      return deckSlides(mDecks.find((d) => d.id === a.id)!);
    case "set_transition":
      return bump({ transition: (a.transition as LiveState["transition"]) ?? null });
    case "set_auto_every": {
      const ms = a.everyMs as number | null;
      if (ms != null && !mSlides.length) throw new Error("Nothing is live. Send an item to Live first.");
      return bump({ auto: ms == null ? null : { durations_ms: mSlides.map(() => Math.max(1000, ms)), looping: !!a.looping, paused: false }, slide_since_ms: Date.now() });
    }
    case "set_auto_loop":
      return bump(mState.auto ? { auto: { ...mState.auto, looping: !!a.looping } } : {});
    case "set_auto_paused":
      if (!mState.auto) throw new Error("Nothing is advancing by itself.");
      return bump({ auto: { ...mState.auto, paused: !!a.paused }, slide_since_ms: Date.now() });
    case "set_repeat": {
      const l = a.label as string | null;
      const on = mSlides[mState.slide_idx]?.label === l;
      return bump({ repeat: l ? { label: l, total: Math.max(1, a.total as number), done: (a.done as number | null) ?? (on ? 1 : 0) } : null });
    }
    case "set_media_off":
      return bump({ media_off: !!a.off });
    case "set_background": {
      const m = mMedia.find((x) => x.id === a.mediaId);
      return bump({ background: m && (m.kind === "image" || m.kind === "video") ? { media_id: m.id, kind: m.kind, src: `media:${m.path}`, poster: m.thumb ? (m.thumb.startsWith("data:") ? m.thumb : `media:${m.thumb}`) : null, title: m.title } : null });
    }
    case "old_scripture_layouts": {
      // #/control?oldthemes: a library from before 21 December
      if (!location.hash.includes("oldthemes") || mOldThemesDone) return [];
      const full = mThemes.find((x) => x.kind === "scripture")!.theme;
      return mThemes.filter((x) => x.kind === "song").slice(0, 3).map((x) => ({ id: x.id, name: x.name, now: { ...structuredClone(full), background: x.theme.background }, rebuilt: mockScriptureFrom(x.theme) }));
    }
    case "rebuild_scripture_layouts":
      mOldThemesDone = true;
      return (a.ids as number[]).length;
    case "theme_as_scripture": {
      const t = mThemes.find((x) => x.id === a.id)!;
      return t.kind === "scripture" ? structuredClone(t.theme) : mockScriptureFrom(t.theme);
    }
    case "theme_scripture": {
      // as the app: the theme's scripture layout, made from its own layout
      const t = mThemes.find((x) => x.id === a.id)!;
      const have = (t.theme as unknown as { scripture_theme_id?: number }).scripture_theme_id;
      if (have && mThemes.some((x) => x.id === have)) return have;
      const id = Math.max(...mThemes.map((x) => x.id)) + 1;
      mThemes.push({ id, name: t.name, kind: "scripture", is_default: false, theme: mockScriptureFrom(t.theme) });
      (t.theme as unknown as { scripture_theme_id?: number }).scripture_theme_id = id;
      themesChanged();
      return id;
    }
    case "set_props":
      return bump({ props: [...new Set(a.props as number[])] });
    case "clear_all":
      return bump({ mode: "blank", props: [], squeeze: null, title: null, alert: null });
    case "table_read":
      if (String(a.at).includes("private")) throw new Error("The sheet is not shared. In Google Sheets press Share, choose “Anyone with the link”, and copy the link again.");
      return [["Dept", "Full name", "Position"], ["Clergy", "Rev. Kofi Ofori", "Head Pastor"], ["Music", "Ama Boateng", "Worship leader"], ["Youth", localStorage.getItem("wp-mock-sheet") ?? "Yaw Darko", "Youth president"]];
    case "titles_list":
      return structuredClone((mTitles = JSON.parse(localStorage.getItem("wp-mock-titles") || "[]")));
    case "title_save": {
      const t = structuredClone(a.title) as Title;
      if (!t.name.trim()) throw new Error("Give the title a name.");
      t.rows = t.rows.map((r) => t.fields.map((_, i) => (r[i] ?? "").trim())).filter((r) => r.some(Boolean));
      if (t.id == null) t.id = Math.max(0, ...mTitles.map((x) => x.id ?? 0)) + 1;
      mTitles = [...mTitles.filter((x) => x.id !== t.id), t].sort((x, y) => x.name.localeCompare(y.name));
      titlesSaved();
      return t.id;
    }
    case "title_delete":
      mTitles = mTitles.filter((x) => x.id !== a.id);
      titlesSaved();
      return mState.title?.id === a.id ? void bump({ title: null }) : undefined;
    case "set_title": {
      clearTimeout(mTitleBye);
      const t = mTitles.find((x) => x.id === a.id);
      if (a.id == null || !t) return bump({ title: null });
      const own = t.layers.find((l) => l.live?.kind === "countdown" && l.live.to !== "timer")?.live;
      const was = mState.title?.id === t.id && t.swap ? mState.title.count_to_ms : null;
      const count = was ?? (own?.kind === "countdown" ? Date.now() + (own.to === "minutes" ? own.minutes : 60) * 60_000 : null);
      const wait = t.ends && count ? count - Date.now() + 1000 : t.stay ? t.stay * 1000 + Math.max(...t.layers.map((l) => l.in.start + l.in.len)) : 0;
      if (wait) mTitleBye = window.setTimeout(() => bump({ title: null }), wait);
      return bump({ title: { id: t.id!, row: (a.row as string[] | null) ?? [], until_ms: wait ? Date.now() + wait : null, screens: t.screens.length ? t.screens : ["main"], aside: t.aside, count_to_ms: count } });
    }
    case "title_score": {
      const t = mTitles.find((x) => x.id === a.id);
      const r = t?.rows[a.row as number];
      if (!t || !r) throw new Error("That line is no longer in the list.");
      const was = JSON.stringify(r);
      r[a.field as number] = String(Math.max(0, (a.to as number | null) ?? Number(r[a.field as number] || 0) + Number(a.by)));
      titlesSaved();
      if (mState.title?.id === t.id && JSON.stringify(mState.title.row) === was) bump({ title: { ...mState.title, row: r.slice() } });
      return;
    }
    case "title_export":
      return;
    case "title_import": {
      const t: Title = { ...titleFrom(DESIGNS.find((d) => d.key === "scoreboard")!, "Scoreboard"), id: Math.max(0, ...mTitles.map((x) => x.id ?? 0)) + 1 };
      mTitles.push(t);
      titlesSaved();
      return { id: t.id, name: t.name };
    }
    case "squeezes_list":
      return structuredClone((mSqueezes = JSON.parse(localStorage.getItem("wp-mock-squeezes") || "[]")));
    case "squeeze_templates":
      return structuredClone(SQUEEZE_LAYOUTS);
    case "squeeze_save": {
      const q = structuredClone(a.squeeze) as Squeeze;
      if (!q.name.trim()) throw new Error("Give the squeeze back a name.");
      if (q.id == null) q.id = Math.max(0, ...mSqueezes.map((x) => x.id ?? 0)) + 1;
      mSqueezes = [...mSqueezes.filter((x) => x.id !== q.id), q].sort((x, y) => x.name.localeCompare(y.name));
      squeezesSaved();
      return q.id;
    }
    case "squeeze_delete":
      mSqueezes = mSqueezes.filter((x) => x.id !== a.id);
      squeezesSaved();
      return mState.squeeze?.id === a.id ? void bump({ squeeze: null }) : undefined;
    case "set_squeeze": {
      const q = mSqueezes.find((x) => x.id === a.id);
      if (q?.seconds) setTimeout(() => mState.squeeze?.id === q.id && bump({ squeeze: null }), q.seconds * 1000 + q.ms);
      return bump({ squeeze: q ? { id: q.id!, until_ms: q.seconds ? Date.now() + q.seconds * 1000 + q.ms : null } : null });
    }
    case "timeline_get":
      return mTimelines[`${a.kind}:${a.id}`] ?? null;
    case "timeline_save": {
      const t = a.timeline as { item_kind: string; item_id: number; media_id: number; cues: [number, number][] };
      mTimelines[`${t.item_kind}:${t.item_id}`] = { ...t, cues: [...t.cues].sort((x, y) => x[0] - y[0]) };
      return;
    }
    case "timeline_delete":
      delete mTimelines[`${a.kind}:${a.id}`];
      return;
    case "songs_repair_bilingual":
      return { bilingual: 1, repaired: 0, not_found: 0 };
    case "spelling_check": {
      // the stand-in knows one: "Pomfo" where the songs say "Pomfò"… and "nyankopon"
      const out: { line: number; word: string; suggestion: string; count: number }[] = [];
      String(a.text).split("\n").forEach((l, n) => {
        if (/\bnyankopon\b/i.test(l)) out.push({ line: n, word: "nyankopon", suggestion: "nyankopɔn", count: 212 });
      });
      return out;
    }
    case "tune_get":
      return mTunes[Number(a.songId)] ?? null;
    case "tune_set":
      if (a.tune) mTunes[Number(a.songId)] = a.tune as { media_id: number; gap_ms: number };
      else delete mTunes[Number(a.songId)];
      return;
    case "lectionary_for":
      return { date: String(a.date), day: { name: "Advent 1", year: "B", season: "advent" }, occasion: "Advent Sunday", readings: ["Isaiah 64:1-64:9", "Psalm 80:1-80:7, 80:16-80:18", "1 Corinthians 1:3-1:9", "Mark 13:24-13:37"], entries: 52 };
    case "lectionary_import":
      return { by_date: 52, by_sunday: 0, skipped: 0 };
    case "hymn_board": {
      // the songs of the last service saved here, else the library's first three
      const items = (mSchedules[mSchedules.length - 1]?.items ?? []).filter((x) => x.kind === "song") as { kind: "song"; song_id: number }[];
      const ids = items.length ? items.map((x) => x.song_id) : SONGS.slice(0, 3).map((x) => x.hit.id);
      const liveId = mItem?.kind === "song" ? mItem.song_id : null;
      return ids.map((id) => {
        const h = SONGS.find((x) => x.hit.id === id)?.hit;
        return { number: h?.numbers[0] ?? "", title: h?.title ?? "", live: id === liveId };
      });
    }
    case "songs_export":
      if (a.format === "openlyrics" && !a.onePerSong && (a.ids as number[]).length > 1) throw new Error("OpenLyrics keeps one song a file: choose “One file per song”.");
      return (a.ids as number[]).length;
    case "package_export":
      return 48_213;
    case "package_contents": {
      const c = a.choice as { all_songs: boolean; themes: boolean; props_and_macros: boolean; bibles: string[] };
      return {
        songs: c.all_songs ? SONGS.length : 0,
        themes: c.themes ? mThemes.filter((t) => t.kind !== "scripture").map((t) => t.name) : [],
        props: c.props_and_macros ? ["Church logo", "Welcome banner", "Offering"] : [],
        macros: c.props_and_macros ? ["Start of service", "Sermon"] : [],
        bibles: c.bibles,
      };
    }
    case "package_review":
      return { manifest: { songs: 3, themes: 4, bibles: ["TK"], props: 3, macros: 2 }, new_songs: 1, duplicate_songs: 2, sample_titles: ["MHB 1, ENG&FANTE", "MHB 50", "Blessed Assurance"], multilingual_songs: 1, new_themes: 1, new_bibles: [], present_bibles: ["TK"] };
    case "package_import":
      return { songs_added: 1, songs_replaced: a.replace ? 2 : 0, songs_skipped: a.replace ? 0 : 2, themes_added: 1, bibles_added: [], props_added: 0, macros_added: 0 };
    case "macros_list":
      return mMacros.map((x) => structuredClone(x));
    case "macro_save": {
      const m = structuredClone(a.m as Macro);
      if (m.id == null) m.id = Math.max(0, ...mMacros.map((x) => x.id ?? 0)) + 1;
      const i = mMacros.findIndex((x) => x.id === m.id);
      if (i >= 0) mMacros[i] = m;
      else mMacros.push(m);
      new BroadcastChannel("wp-live").postMessage({ type: "macros" });
      return m.id;
    }
    case "macro_delete": {
      const i = mMacros.findIndex((x) => x.id === a.id);
      if (i >= 0) mMacros.splice(i, 1);
      new BroadcastChannel("wp-live").postMessage({ type: "macros" });
      return;
    }
    case "slide_actions":
      return Object.entries(mSlideActions[`${a.kind}:${a.id}`] ?? {});
    case "slide_action_set": {
      const k = `${a.kind}:${a.id}`;
      mSlideActions[k] = { ...(mSlideActions[k] ?? {}) };
      if (a.macroId == null) delete mSlideActions[k][String(a.key)];
      else mSlideActions[k][String(a.key)] = Number(a.macroId);
      return;
    }
    case "props_list":
      return mProps.map((x) => ({ ...x }));
    case "prop_save": {
      const pr = { ...(a.prop as Prop) };
      if (pr.id == null) pr.id = Math.max(0, ...mProps.map((x) => x.id ?? 0)) + 1;
      const i = mProps.findIndex((x) => x.id === pr.id);
      if (i >= 0) mProps[i] = pr;
      else mProps.push(pr);
      new BroadcastChannel("wp-live").postMessage({ type: "props" });
      return pr.id;
    }
    case "prop_delete": {
      const i = mProps.findIndex((x) => x.id === a.id);
      if (i >= 0) mProps.splice(i, 1);
      new BroadcastChannel("wp-live").postMessage({ type: "props" });
      return bump({ props: (mState.props ?? []).filter((x) => x !== a.id) });
    }
    case "set_lining_out": {
      const on = !!a.on;
      if (on && !mState.lining_out) mBeforeLining = mState.lines_per_slide;
      const lines = on ? 1 : mBeforeLining;
      const cur = mSlides[mState.slide_idx];
      if (mItem?.kind === "song") mSlides = splitSong(mItem.song_id, lines, mState.lang_mode, mItem.langs);
      const idx = cur ? Math.max(0, mSlides.findIndex((x) => x.occurrence === cur.occurrence && x.first_key <= cur.first_key && cur.first_key <= x.last_key)) : 0;
      return bump({ lines_per_slide: lines, lining_out: on, slide_idx: idx });
    }
    case "timer_start": {
      const now = Date.now();
      const ends = a.mode === "countdown" ? (mParseLength(String(a.value)) ?? NaN) + now : mParseClock(String(a.value));
      if (ends == null || isNaN(ends)) throw new Error("Use a length like 5:00, or a time like 09:00 or 9:30 am.");
      return bump({ timer: { label: String(a.label).trim(), ends_at_ms: ends, paused_left_ms: null, count_over: true, on_screens: a.onScreens as TimerShow, on_stage: !!a.onStage } });
    }
    case "timer_control": {
      const t = mState.timer;
      if (!t) throw new Error("No timer is running.");
      const now = Date.now();
      const left = t.paused_left_ms ?? t.ends_at_ms - now;
      const next: Timer | null =
        a.action === "pause" ? { ...t, paused_left_ms: left }
        : a.action === "resume" ? (t.paused_left_ms != null ? { ...t, ends_at_ms: now + t.paused_left_ms, paused_left_ms: null } : t)
        : a.action === "add" ? (t.paused_left_ms != null ? { ...t, paused_left_ms: t.paused_left_ms + ((a.ms as number) ?? 60000) } : { ...t, ends_at_ms: t.ends_at_ms + ((a.ms as number) ?? 60000) })
        : a.action === "show" ? { ...t, on_screens: (a.onScreens as TimerShow) ?? t.on_screens, on_stage: (a.onStage as boolean) ?? t.on_stage }
        : null;
      return bump({ timer: next });
    }
    case "alert_show": {
      let text = String(a.text);
      for (const name of [...text.matchAll(/\{([^}]+)\}/g)].map((m) => m[1].trim())) {
        const v = (a.values as [string, string][]).find(([k]) => k === name)?.[1]?.trim();
        if (!v) throw new Error(`Fill in “${name}” first.`);
        text = text.split(`{${name}}`).join(v);
      }
      if (!a.onScreens && !a.onStream && !a.onStage) throw new Error("Choose at least one place to show the alert.");
      const secs = a.seconds as number | null;
      const alert: Alert = { text, style: a.style as Alert["style"], position: a.position as Alert["position"], until_ms: secs ? Date.now() + secs * 1000 : null, on_screens: !!a.onScreens, on_stream: !!a.onStream, on_stage: !!a.onStage };
      if (secs) setTimeout(() => mState.alert === alert && bump({ alert: null }), secs * 1000);
      return bump({ alert });
    }
    case "alert_clear":
      return bump({ alert: null });
    case "cue_presets":
      return { timers: structuredClone(mTimerPresets), alerts: structuredClone(mAlertPresets) };
    case "save_timer_preset": {
      const p = a.preset as TimerPreset;
      const id = p.id ?? Math.max(0, ...mTimerPresets.map((x) => x.id!)) + 1;
      mTimerPresets = [...mTimerPresets.filter((x) => x.id !== id), { ...p, id }];
      return id;
    }
    case "save_alert_preset": {
      const p = a.preset as AlertPreset;
      const id = p.id ?? Math.max(0, ...mAlertPresets.map((x) => x.id!)) + 1;
      mAlertPresets = [...mAlertPresets.filter((x) => x.id !== id), { ...p, id }];
      return id;
    }
    case "delete_cue_preset":
      if (a.kind === "timer") mTimerPresets = mTimerPresets.filter((x) => x.id !== a.id);
      else mAlertPresets = mAlertPresets.filter((x) => x.id !== a.id);
      return;
    case "get_theme": {
      const t = mThemes.find((x) => x.id === a.id);
      if (!t) throw new Error("That theme no longer exists.");
      return structuredClone(t.theme);
    }
    case "export_theme":
      return 1234;
    case "import_theme": {
      const src = mThemes.find((x) => x.kind === "song")!;
      const name = `${src.name} (imported)`;
      const id = Math.max(...mThemes.map((x) => x.id)) + 1;
      mThemes.push({ id, name, kind: "song", is_default: false, theme: { ...structuredClone(src.theme), name } });
      themesChanged();
      return { id, name };
    }
    case "set_stage_message": {
      const m = (a.message as string | null)?.trim();
      return bump({ stage_message: m ? m : null });
    }
    case "list_media": {
      const q = String(a.query).toLowerCase();
      return mMedia.filter((m) => (!a.kind || m.kind === a.kind) && m.title.toLowerCase().includes(q));
    }
    case "import_media":
      return (a.paths as string[]).map((p) => {
        const existing = mMedia.find((m) => m.path === p);
        if (existing) return { file: p, item: existing, error: null };
        const item: MediaItem = { id: Math.max(0, ...mMedia.map((m) => m.id)) + 1, kind: p.endsWith(".webm") ? "video" : "image", path: p, title: p.split("/").pop()!.replace(/\.\w+$/, ""), duration_ms: null, width: null, height: null, thumb: null, tags: null, bytes: 1, missing: false };
        mMedia.unshift(item);
        return { file: p, item, error: null };
      });
    case "set_media_meta":
      mMedia = mMedia.map((m) => (m.id === a.id ? { ...m, duration_ms: a.durationMs as number, width: a.width as number, height: a.height as number } : m));
      return;
    case "save_media_thumb": {
      const bytes = new Uint8Array(a.jpeg as number[]);
      let bin = "";
      bytes.forEach((b) => (bin += String.fromCharCode(b)));
      const url = `data:image/jpeg;base64,${btoa(bin)}`;
      mMedia = mMedia.map((m) => (m.id === a.id ? { ...m, thumb: url } : m));
      return url;
    }
    case "rename_media":
      mMedia = mMedia.map((m) => (m.id === a.id ? { ...m, title: String(a.title) } : m));
      return;
    case "media_used_by":
      return mThemes.filter((t) => JSON.stringify(t.theme).includes(`media:${mMedia.find((m) => m.id === a.id)?.path}`)).map((t) => t.name);
    case "delete_media":
      mMedia = mMedia.filter((m) => m.id !== a.id);
      return;
    case "media_set": {
      const now = Date.now();
      const here = (mState.media_at_ms ?? 0) + (mState.media_playing && mState.media_since_ms ? now - mState.media_since_ms : 0);
      const n: Partial<LiveState> = { media_at_ms: here, media_since_ms: now };
      if (a.playing != null) n.media_playing = a.playing as boolean;
      if (a.seekMs != null) (n.media_at_ms = a.seekMs as number), (n.media_seek = (mState.media_seek ?? 0) + 1);
      if (a.volume != null) (n.media_volume = Math.min(1, Math.max(0, a.volume as number)));
      if (a.muted != null) n.media_muted = a.muted as boolean;
      if (a.looped != null) n.media_loop = a.looped as boolean;
      return bump(n);
    }
    case "media_control":
      return bump({ ...(a.playing != null ? { media_playing: a.playing as boolean } : {}), ...(a.restart ? { media_restart: mState.media_restart + 1, media_playing: true } : {}) });
    case "current_profile": {
      const p = mProfiles.find((x) => x.active)!;
      return { slug: p.slug, name: p.name };
    }
    case "data_folder":
      return { folder: "C:\\Users\\Public\\Documents\\Worship Presenter", profile: "C:\\Users\\Public\\Documents\\Worship Presenter\\Profiles\\default", bytes: 1_840_000_000, news: null };
    case "data_folder_open":
    case "data_folder_use":
      return null;
    case "data_folder_check":
      return { folder: `${a.path}\\Worship Presenter`, has_library: false, synced: false };
    case "profile_add_sent":
      mProfiles.push({ slug: "from-kofi", name: "Kofi's library", active: false, songs: 812, bibles: 3 });
      return ["Kofi's library"];
    case "create_profile": {
      const name = String(a.name).trim();
      if (!name) throw new Error("A profile needs a name.");
      if (mProfiles.some((x) => x.name.toLowerCase() === name.toLowerCase())) throw new Error(`There is already a profile called “${name}”.`);
      const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
      const cur = mProfiles.find((x) => x.active)!;
      mProfiles.push({ slug, name, active: false, songs: a.copyCurrent ? cur.songs : 0, bibles: a.copyCurrent ? cur.bibles : 0 });
      return slug;
    }
    case "rename_profile":
      mProfiles = mProfiles.map((x) => (x.slug === a.slug ? { ...x, name: String(a.name) } : x));
      return;
    case "delete_profile":
      if (mProfiles.find((x) => x.slug === a.slug)?.active) throw new Error("Switch to another profile before deleting this one.");
      mProfiles = mProfiles.filter((x) => x.slug !== a.slug);
      return "…/profiles/.deleted/";
    case "switch_profile":
      mProfiles = mProfiles.map((x) => ({ ...x, active: x.slug === a.slug }));
      mItem = null;
      mSlides = [];
      bump({ mode: "blank", item_idx: null });
      window.dispatchEvent(new Event("wp-profile-changed"));
      return;
    case "list_backups":
      return mBackups;
    case "backup_now": {
      const b = { path: "C:\\…\\backups\\library-manual.db", file: `library-2026110${mBackups.length}-manual.db`, taken: new Date().toISOString().slice(0, 16).replace("T", " "), reason: "manual", bytes: 41_200_000 };
      mBackups.unshift(b);
      return b;
    }
    case "inspect_backup":
      return { songs: 4531, bibles: 20, schedules: 6 };
    case "restore_backup":
      return { ...mBackups[0], reason: "before-restore" };
    case "backups_folder":
      return "C:\\Users\\you\\AppData\\Roaming\\app.worshippresenter.desktop\\profiles\\default\\backups";
    case "import_file": {
      await new Promise((r) => setTimeout(r, 600));
      const k = a.kind as ImportKind;
      return k === "ew-songs"
        ? { name: "Songs", read: 4531, imported: 4531, skipped: 0, fixed_chars: 529, notes: [] }
        : k === "ewb"
          ? { name: "New King James Version", read: 31102, imported: 31102, skipped: 0, fixed_chars: 0, notes: [] }
          : { name: "Twerɛ Kronkron (2012)", read: 35477, imported: 35477, skipped: 0, fixed_chars: 0, notes: ["11752 footnotes not imported (not projected in this version)"] };
    }
  }
  throw new Error(`Unknown command ${cmd}`);
}


/** The stand-in for wp_core::themes::scripture_from (the same rules, in short). */
function mockScriptureFrom(t: Theme): Theme {
  const sc = structuredClone(t) as Theme & { scripture_theme_id?: number };
  delete sc.scripture_theme_id;
  sc.kind = "scripture" as Theme["kind"];
  const words = sc.layers.find((l) => l.kind === "text" && (l as { field?: string }).field === "lyrics") as (Theme["layers"][number] & { style: { size: number } }) | undefined;
  if (words && !sc.layers.some((l) => (l as { field?: string }).field === "reference")) {
    const texts = sc.layers.filter((l) => l.kind === "text" && ["lyrics", "second"].includes((l as { field?: string }).field ?? "") && !l.hidden);
    const top = Math.min(...texts.map((l) => l.y));
    const bottom = Math.max(...texts.map((l) => l.y + l.h));
    const below = 98 - bottom - 0.5;
    const [y, h] = below >= 6.5 ? [bottom + 1, 6] : top >= 9 ? [top - 7, 6] : [bottom + 0.5, Math.max(4, below)];
    sc.layers.push({ ...structuredClone(words), id: "reference", name: "Reference", field: "reference", solo: null, y, h, style: { ...words.style, size: Math.min(6, Math.max(3, words.style.size * 0.55)) } } as Theme["layers"][number]);
  }
  return sc;
}
