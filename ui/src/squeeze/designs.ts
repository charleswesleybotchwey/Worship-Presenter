import type { Canvas, CanvasContent, CanvasView, ViewStyle } from "../api";
import { contrast, type Colours } from "../titles/look";

// Ready squeeze backs to start from: our own designs, each drawn from the same six colours,
// so any colour set fits any design, and can be changed later.

/** The gallery's groups. */
export const GROUPS: [string, string][] = [
  ["giving", "Giving"],
  ["news", "Notices"],
  ["event", "Events"],
  ["sermon", "Sermon"],
  ["people", "Cameras"],
  ["count", "Countdowns"],
  ["plain", "Plain layouts"],
];

type Rect = [number, number, number, number];
/** m: main, d: dark, a: accent, and the letters on each of them. */
export interface Paint {
  m: string;
  d: string;
  a: string;
  onM: string;
  onD: string;
  onA: string;
}

/** The six colours of a set. Each is unlike the others (by a hair where it must be), so that a
 *  part keeps its role when another set takes over. */
export function paintOf(c: Pick<Colours, "main" | "accent" | "light" | "dark">): Paint {
  const on = (bg: string) => (contrast(c.light, bg) >= contrast(c.dark, bg) ? c.light : c.dark);
  const used = new Set<string>();
  const own = (x: string) => {
    let [r, g, b] = [1, 3, 5].map((i) => parseInt(x.slice(i, i + 2), 16));
    const hex = () => `#${[r, g, b].map((n) => n.toString(16).padStart(2, "0")).join("")}`;
    while (used.has(hex())) b = b > 128 ? b - 1 : b + 1;
    used.add(hex());
    return hex();
  };
  // the dark one is a deeper shade of the main colour; beside a white one, the set's own dark
  const pale = contrast(c.main, "#000000") > 9;
  const deep = pale ? c.dark : `#${[1, 3, 5].map((i) => Math.round(parseInt(c.main.slice(i, i + 2), 16) * 0.5).toString(16).padStart(2, "0")).join("")}`;
  return { m: own(c.main), d: own(deep), a: own(c.accent), onM: own(on(c.main)), onD: own(on(deep)), onA: own(on(c.accent)) };
}
export const paletteOf = (p: Paint): string[] => [p.m, p.d, p.a, p.onM, p.onD, p.onA];

/** The same canvas in other colours: what was coloured by hand stays. */
export function recolour(cv: Canvas, to: Paint): Canvas {
  const next = paletteOf(to);
  const was = cv.palette ?? [];
  const f = <T extends string | null | undefined>(c: T): T => ((i) => (i >= 0 ? (next[i] as T) : c))(c ? was.indexOf(c.toLowerCase()) : -1);
  return {
    ...cv,
    palette: next,
    background: f(cv.background),
    ...(cv.background2 ? { background2: f(cv.background2) } : {}),
    views: cv.views.map((v) => ({
      ...v,
      background: f(v.background),
      border: v.border && { ...v.border, color: f(v.border.color) },
      content: "color" in v.content ? { ...v.content, color: f(v.content.color) } : v.content,
      ...(v.style ? { style: { ...v.style, ...(v.style.fill2 ? { fill2: f(v.style.fill2) } : {}), ...(v.style.outline ? { outline: { ...v.style.outline, color: f(v.style.outline.color) } } : {}) } } : {}),
    })),
  };
}

/** For a small picture: a place still to be filled says what goes there. */
export const labelled = (cv: Canvas, p: Paint): Canvas => ({
  ...cv,
  views: cv.views.map((v) =>
    (v.content.kind === "media" && !v.content.media_id) || (v.content.kind === "camera" && !v.content.device_id)
      ? { ...v, content: { kind: "text", text: v.name, color: v.background === p.a ? p.onA : p.onM, size: 14, align: "center", bold: true }, style: { ...v.style, text_shadow: 0 } }
      : v,
  ),
});

export interface Design {
  key: string;
  group: string;
  name: string;
  about: string;
  /** `ex`: with example words, for its small picture; else with words that say what to type */
  make: (p: Paint, ex: boolean) => Canvas;
}

const view = (id: string, name: string, [x, y, w, h]: Rect, content: CanvasContent, o: Partial<CanvasView> = {}): CanvasView => ({ id, name, x, y, w, h, content, background: null, opacity: 1, border: null, radius: 0, ...o });
const box = (id: string, name: string, r: Rect, color: string, style?: ViewStyle, radius = 0): CanvasView => view(id, name, r, { kind: "empty" }, { background: color, radius, ...(style ? { style } : {}) });
const screen = (x: number, y: number, s: number, o: Partial<CanvasView> = {}) => view("screen", "The screen", [x, y, s, s], { kind: "program" }, o);
type Words = { align?: "left" | "center" | "right"; bold?: boolean } & ViewStyle;
const words = (id: string, name: string, r: Rect, text: string, color: string, size: number, { align = "left", bold = true, ...style }: Words = {}): CanvasView =>
  view(id, name, r, { kind: "text", text, color, size, align, bold }, Object.keys(style).length ? { style } : {});
const canvas = (p: Paint, views: CanvasView[], o: Partial<Canvas> = {}): Canvas => ({ views, background: p.d, palette: paletteOf(p), ...o });
const MOMO = (ex: boolean) => (ex ? "MTN MoMo: 024 555 0100" : "Mobile Money: type the number here");
const NAME = (ex: boolean) => (ex ? "Grace Chapel, Building Fund" : "Name on the account");
const QR = (ex: boolean): CanvasContent => ({ kind: "qr", text: ex ? "https://pay.example.org/give" : "" });
const HEAD: ViewStyle = { font: "Fira Sans Condensed", upper: true, spacing: 3 };

export const DESIGNS: Design[] = [
  // ---- giving
  {
    key: "give-l", group: "giving", name: "Offering, L-shape", about: "A shaded side panel and bar, with the code to scan",
    make: (p, ex) =>
      canvas(p, [
        box("side", "Side panel", [0, 0, 26, 100], p.m, { fill2: p.d, angle: 180 }),
        box("bar", "Lower bar", [26, 74, 74, 26], p.d, { fill2: p.m, angle: 90 }),
        screen(26, 0, 74),
        box("line", "Accent line", [26, 74, 74, 2], p.a, { delay: 350 }),
        words("title", "Title", [2, 7, 22, 12], "Offering", p.a, 78, { align: "center", ...HEAD }),
        view("qr", "QR code", [4, 23, 18, 32], QR(ex), { radius: 4, style: { enter: "grow", delay: 500, shadow: 40 } }),
        words("scan", "Under the code", [2, 58, 22, 8], "Scan to give", p.onM, 56, { align: "center" }),
        words("verse", "Verse", [2.5, 70, 21, 24], "God loves a cheerful giver.\n2 Corinthians 9:7", p.onD, 17, { align: "center", bold: false, italic: true }),
        words("line-1", "First line", [29, 78, 68, 11], MOMO(ex), p.onD, 66),
        words("line-2", "Second line", [29, 88.5, 68, 8], NAME(ex), p.onD, 58, { bold: false }),
      ]),
  },
  {
    key: "give-card", group: "giving", name: "Floating cards", about: "Rounded cards with shadows on a soft background",
    make: (p, ex) =>
      canvas(
        p,
        [
          screen(3, 5, 64, { radius: 3, style: { shadow: 60 } }),
          box("card", "Card", [70, 5, 27, 64], p.m, { shadow: 60, enter: "right", delay: 120 }, 4),
          words("title", "Title", [71.5, 8, 24, 9], "Scan to give", p.onM, 66, { align: "center" }),
          view("qr", "QR code", [74.5, 20, 18, 32], QR(ex), { radius: 4 }),
          words("under", "Under the code", [71.5, 55, 24, 10], "Any bank or MoMo app", p.onM, 40, { align: "center", bold: false }),
          box("pill", "Lower card", [3, 74, 94, 20], p.a, { shadow: 60, enter: "bottom", delay: 260 }, 20),
          words("line-1", "First line", [7, 75.5, 86, 10.5], MOMO(ex), p.onA, 72, { align: "center" }),
          words("line-2", "Second line", [7, 85, 86, 7], NAME(ex), p.onA, 62, { align: "center", bold: false }),
        ],
        { background: p.d, background2: p.m, angle: 135 },
      ),
  },
  {
    key: "give-slant", group: "giving", name: "Slanted bar", about: "The picture stays large, two slanted pieces come in below",
    make: (p, ex) =>
      canvas(p, [
        screen(10, 0, 80),
        box("bar", "Bar", [14, 82, 86, 14], p.m, { fill2: p.d, angle: 90, shape: "slant-back", enter: "right" }),
        box("tag", "Tag", [0, 82, 24, 14], p.a, { shape: "slant", enter: "left", delay: 200 }),
        words("title", "Title", [2, 83, 18, 12], "Offering", p.onA, 60, { align: "center", ...HEAD }),
        words("line-1", "First line", [28, 82.5, 68, 7.5], MOMO(ex), p.onM, 76),
        words("line-2", "Second line", [28, 89.5, 68, 5.5], NAME(ex), p.onM, 74, { bold: false }),
      ]),
  },
  {
    key: "give-three", group: "giving", name: "Three ways to give", about: "Mobile money, the bank and cash, one card after another",
    make: (p, ex) => {
      const card = (n: number, head: string, line: string) => {
        const x = 3 + n * 32;
        return [
          box(`card-${n + 1}`, `Card ${n + 1}`, [x, 68, 30, 28], n === 1 ? p.a : p.m, { enter: "bottom", delay: 200 + n * 220, shadow: 40 }, 6),
          words(`head-${n + 1}`, `Heading ${n + 1}`, [x + 1, 70, 28, 8], head, n === 1 ? p.onA : p.a, 72, { align: "center", ...HEAD }),
          words(`text-${n + 1}`, `Details ${n + 1}`, [x + 1, 78, 28, 16], line, n === 1 ? p.onA : p.onM, 30, { align: "center" }),
        ];
      };
      return canvas(p, [
        screen(19, 2, 62, { radius: 2, style: { shadow: 40 } }),
        ...card(0, "Mobile money", ex ? "024 555 0100\nGrace Chapel" : "Type the number here\nName on the account"),
        ...card(1, "Bank", ex ? "1234 5678 90\nGCB, Winneba" : "Type the account here\nand the bank's name"),
        ...card(2, "In church", "At the front, or in\nthe boxes at the doors"),
      ]);
    },
  },
  {
    key: "give-run", group: "giving", name: "Running line", about: "A thin bar whose words run along, as on the news",
    make: (p, ex) =>
      canvas(p, [
        screen(5, 0, 90),
        box("bar", "Bar", [0, 90, 100, 10], p.m),
        words("line-1", "Running words", [15, 90, 85, 10], `${MOMO(ex)}\n${NAME(ex)}\nThank you for giving`, p.onM, 52, { scroll: 45 }),
        box("tag", "Tag", [0, 90, 16, 10], p.a, { shape: "slant", enter: "left", delay: 250 }),
        words("title", "Title", [0.5, 90, 13, 10], "Give", p.onA, 62, { align: "center", ...HEAD }),
      ]),
  },
  // ---- notices
  {
    key: "news-channel", group: "news", name: "News channel", about: "A headline, a running line and the time",
    make: (p, ex) =>
      canvas(p, [
        screen(9.5, 0, 81),
        box("head-bar", "Headline bar", [0, 81, 100, 11], p.m, { fill2: p.d, angle: 90 }),
        box("tag", "Tag", [0, 81, 20, 11], p.a, { shape: "slant", enter: "left", delay: 150 }),
        words("title", "Tag words", [1, 81, 16, 11], "Notice", p.onA, 58, { align: "center", ...HEAD }),
        words("line-1", "Headline", [22, 81, 76, 11], ex ? "Midweek service moves to 6 pm this Wednesday" : "Type the headline here", p.onM, 56),
        box("run-bar", "Running bar", [0, 92, 100, 8], p.d, { delay: 200 }),
        words("run", "Running words", [0, 92, 88, 8], ex ? "Choir practice, Saturday 4 pm\nYouth fellowship, Friday 6 pm\nPrayer week begins on Monday" : "Type the notices here, one on each line", p.onD, 56, { scroll: 45, bold: false }),
        box("time", "Time box", [88, 92, 12, 8], p.a, { enter: "right", delay: 350 }),
        view("clock", "Clock", [88, 92, 12, 8], { kind: "clock", seconds: false, color: p.onA }),
      ]),
  },
  {
    key: "news-cards", group: "news", name: "Three notices", about: "Three cards come in one after another beside the picture",
    make: (p, ex) => {
      const say = ex ? [["Tuesday, 5:30 am", "Dawn prayers"], ["Friday, 6 pm", "Youth fellowship"], ["Saturday, 4 pm", "Choir practice"]] : [["Type the day here", "What is on"], ["Type the day here", "What is on"], ["Type the day here", "What is on"]];
      return canvas(
        p,
        [
          screen(2.5, 17, 64, { radius: 2, style: { shadow: 50 } }),
          words("title", "Title", [2.5, 5, 64, 10], "This week", p.onD, 84, { ...HEAD, enter: "top" }),
          ...say.flatMap(([when, what], n) => {
            const y = 17 + n * 22;
            return [
              box(`card-${n + 1}`, `Card ${n + 1}`, [69, y, 28.5, 20], p.m, { enter: "right", delay: 250 + n * 260, shadow: 40 }, 6),
              box(`edge-${n + 1}`, `Edge ${n + 1}`, [69, y, 2, 20], p.a, { enter: "right", delay: 250 + n * 260 }),
              words(`when-${n + 1}`, `When ${n + 1}`, [72, y + 2, 25, 7], when, p.a, 66, { enter: "right", delay: 250 + n * 260 }),
              words(`what-${n + 1}`, `What ${n + 1}`, [72, y + 9, 25, 9], what, p.onM, 62, { enter: "right", delay: 250 + n * 260 }),
            ];
          }),
        ],
        { background2: p.m, angle: 160 },
      );
    },
  },
  {
    key: "news-band", group: "news", name: "Band above", about: "The picture moves down, a headline comes in over it",
    make: (p, ex) =>
      canvas(p, [
        box("band", "Band", [0, 0, 100, 18], p.m, { fill2: p.d, angle: 90 }),
        box("line", "Accent line", [0, 17, 100, 2], p.a, { enter: "wipe", delay: 450 }),
        words("line-1", "Headline", [4, 1, 92, 10], ex ? "Church cleaning, Saturday at 7 am" : "Type the headline here", p.onM, 80, { align: "center" }),
        words("line-2", "Details", [4, 10.5, 92, 6], ex ? "Bring a broom and a bucket. Breakfast is served." : "Type the details here", p.onM, 70, { align: "center", bold: false }),
        screen(10, 19.5, 80),
      ]),
  },
  // ---- events
  {
    key: "event-poster", group: "event", name: "Beside your flyer", about: "Your flyer on the left, the picture and the details on the right",
    make: (p, ex) =>
      canvas(p, [
        box("frame", "Behind the flyer", [0, 0, 39, 100], p.m, { fill2: p.d, angle: 180 }),
        view("flyer", "Your flyer", [2.5, 4, 34, 92], { kind: "media", media_id: 0, fit: "contain" }, { background: p.a, radius: 3, style: { shadow: 60, delay: 150 } }),
        screen(41.5, 4, 56, { radius: 2, style: { shadow: 40 } }),
        words("title", "Title", [41.5, 64, 56, 14], ex ? "Harvest Thanksgiving" : "Type the name of the event", p.onD, 74, { ...HEAD, enter: "bottom", delay: 250 }),
        words("when", "When", [41.5, 78, 56, 8], ex ? "Sunday 22 November, 9 am" : "Type the day and time here", p.a, 66, { enter: "bottom", delay: 380 }),
        words("where", "Where", [41.5, 86, 56, 7], ex ? "At the church grounds. Come with a friend." : "Type the place here", p.onD, 60, { bold: false, enter: "bottom", delay: 500 }),
      ]),
  },
  {
    key: "event-date", group: "event", name: "Save the date", about: "A large date that nobody misses",
    make: (p, ex) =>
      canvas(p, [
        screen(28, 0, 72),
        box("date", "Date panel", [0, 0, 28, 72], p.a, { enter: "left" }),
        words("month", "Month", [1, 10, 26, 12], ex ? "Nov" : "Month", p.onA, 84, { align: "center", ...HEAD }),
        words("day", "Day", [1, 20, 26, 36], ex ? "22" : "00", p.onA, 92, { align: "center", font: "Fira Sans Condensed", line: 1 }),
        words("hour", "Time", [1, 56, 26, 9], ex ? "9:00 am" : "Time", p.onA, 72, { align: "center" }),
        box("bar", "Lower bar", [0, 72, 100, 28], p.m, { fill2: p.d, angle: 90, delay: 150 }),
        words("title", "Title", [4, 75, 92, 13], ex ? "Family Fun Day" : "Type the name of the event", p.onM, 84, HEAD),
        words("where", "Details", [4, 88, 92, 8], ex ? "Games, food and music at the school park. All are welcome." : "Type the details here", p.onM, 62, { bold: false }),
      ]),
  },
  {
    key: "event-guest", group: "event", name: "Guest speaker", about: "A round photo and the name beside the picture",
    make: (p, ex) =>
      canvas(
        p,
        [
          screen(34, 5, 63, { radius: 2, style: { shadow: 50 } }),
          view("photo", "Photo", [5, 10, 24, 42.67], { kind: "media", media_id: 0, fit: "cover" }, { background: p.a, style: { shape: "circle", enter: "grow", delay: 250 } }),
          words("tag", "Small line", [2, 56, 30, 7], "Guest speaker", p.a, 66, { align: "center", ...HEAD }),
          box("bar", "Lower bar", [0, 74, 100, 26], p.m, { delay: 100 }),
          words("title", "Name", [4, 76, 92, 12], ex ? "Rev. Dr. Grace Owusu" : "Type the name here", p.onM, 84),
          words("line-2", "Details", [4, 88, 92, 8], ex ? "Tonight at 6 pm: Walking in faith" : "Type the topic and time here", p.onM, 64, { bold: false }),
        ],
        { background2: p.m, angle: 200 },
      ),
  },
  // ---- sermon
  {
    key: "sermon-points", group: "sermon", name: "Sermon points", about: "Up to four points come in one after another",
    make: (p, ex) =>
      canvas(p, [
        box("side", "Panel", [0, 0, 40, 100], p.m, { fill2: p.d, angle: 160 }),
        screen(42, 21, 56, { radius: 2, style: { shadow: 50 } }),
        words("title", "Title", [3, 8, 34, 12], ex ? "Faith that works" : "Type the title here", p.a, 66, HEAD),
        ...[0, 1, 2, 3].flatMap((n) => {
          const y = 25 + n * 17;
          const go = { enter: "wipe" as const, delay: 500 + n * 450 };
          return [
            box(`dot-${n + 1}`, `Number box ${n + 1}`, [3, y + 2, 5, 8.89], p.a, { shape: "circle", enter: "grow", delay: go.delay }),
            words(`n-${n + 1}`, `Number ${n + 1}`, [3, y + 2, 5, 8.89], String(n + 1), p.onA, 60, { align: "center", enter: "grow", delay: go.delay, text_shadow: 0 }),
            words(`point-${n + 1}`, `Point ${n + 1}`, [9, y, 29, 13], ex ? ["It listens", "It obeys", "It shares", "It endures"][n] : `Type the point ${n + 1} here`, p.onM, 42, go),
          ];
        }),
      ]),
  },
  {
    key: "sermon-verse", group: "sermon", name: "Verse beside", about: "A long verse in large letters, the preacher in the corner",
    make: (p, ex) =>
      canvas(p, [
        box("side", "Panel", [0, 0, 56, 100], p.m),
        box("edge", "Edge", [56, 0, 2, 100], p.a, { enter: "top", delay: 300 }),
        screen(60, 8, 38, { radius: 2, style: { shadow: 40 } }),
        words("verse", "Verse", [4, 8, 49, 70], ex ? "Trust in the LORD with all your heart, and don't lean on your own understanding." : "Type the verse here", p.onM, 12, { line: 1.35 }),
        words("ref", "Reference", [4, 80, 49, 10], ex ? "Proverbs 3:5" : "Type the reference here", p.a, 60),
        words("theme", "Theme", [60, 52, 38, 30], ex ? "Trusting God\nin hard times" : "Type the theme here", p.onD, 30, { align: "center", ...HEAD, line: 1.1 }),
      ]),
  },
  {
    key: "sermon-key", group: "sermon", name: "Key thought", about: "One sentence worth writing down, under the picture",
    make: (p, ex) =>
      canvas(p, [
        screen(14, 0, 72),
        box("bar", "Bar", [6, 76, 88, 20], p.a, { shape: "both", enter: "grow", delay: 250 }),
        words("line-1", "Sentence", [12, 77, 76, 18], ex ? "Grace is not a reward. It is a gift." : "Type the sentence here", p.onA, 40, { align: "center", text_shadow: 0 }),
      ]),
  },
  // ---- people
  {
    key: "two-people", group: "people", name: "Interview", about: "The picture and a camera in two frames, a name under each",
    make: (p, ex) =>
      canvas(
        p,
        [
          screen(2.5, 18, 46, { radius: 2, border: { color: p.a, width: 4 }, style: { shadow: 50 } }),
          view("other", "Camera", [51.5, 18, 46, 46], { kind: "camera", device_id: "", label: "" }, { background: p.m, radius: 2, border: { color: p.a, width: 4 }, style: { shadow: 50, enter: "right" } }),
          box("bar-1", "Name bar 1", [6, 68, 39, 10], p.m, { enter: "bottom", delay: 300 }, 10),
          words("name-1", "Name 1", [7, 68, 37, 10], ex ? "Pastor Mensah" : "Type the name here", p.onM, 56, { align: "center" }),
          box("bar-2", "Name bar 2", [55, 68, 39, 10], p.m, { enter: "bottom", delay: 420 }, 10),
          words("name-2", "Name 2", [56, 68, 37, 10], ex ? "Ama Boateng" : "Type the name here", p.onM, 56, { align: "center" }),
          words("title", "Title", [2.5, 5, 95, 10], ex ? "Testimony" : "Type the title here", p.a, 84, { align: "center", ...HEAD }),
        ],
        { background2: p.m, angle: 180 },
      ),
  },
  {
    key: "signer", group: "people", name: "Sign language", about: "The picture almost full, the signer in a round camera beside it",
    make: (p) =>
      canvas(p, [
        screen(0, 11, 78),
        view("signer", "Signer's camera", [75, 47, 24, 42.67], { kind: "camera", device_id: "", label: "" }, { background: p.a, style: { shape: "circle", enter: "grow", delay: 250 } }),
        words("title", "Title", [79, 14, 20, 20], "Sign\nlanguage", p.onD, 34, { align: "center", ...HEAD, line: 1.1 }),
      ]),
  },
  {
    key: "inset", group: "people", name: "Small in the corner", about: "A camera or video fills the screen, what is live becomes a small framed picture",
    make: (p) =>
      canvas(p, [view("back", "Behind", [0, 0, 100, 100], { kind: "camera", device_id: "", label: "" }, { background: p.m, style: { fill2: p.d, angle: 135 } }), screen(66, 62, 32, { radius: 4, border: { color: p.a, width: 4 }, style: { shadow: 80 } })]),
  },
  // ---- countdowns
  {
    key: "count-start", group: "count", name: "Starting soon", about: "The service timer in large figures beside the picture",
    make: (p, ex) =>
      canvas(
        p,
        [
          screen(38, 14, 60, { radius: 2, style: { shadow: 50 } }),
          words("title", "Title", [2, 26, 34, 10], "We start in", p.onD, 72, { align: "center", enter: "left" }),
          view("count", "Countdown", [2, 36, 34, 26], { kind: "countdown", of: "timer", color: p.a }, { style: { enter: "left", delay: 120, font: "Fira Sans Condensed" } }),
          words("line-1", "Under it", [2, 63, 34, 12], "Please find a seat", p.onD, 44, { align: "center", bold: false, enter: "left", delay: 240 }),
          words("church", "Church", [38, 78, 60, 12], ex ? "Grace Chapel" : "Type the church's name here", p.onD, 60, { align: "center", ...HEAD }),
        ],
        { background2: p.m, angle: 120 },
      ),
  },
  {
    key: "count-back", group: "count", name: "We will be back", about: "Counts down to when it goes back by itself",
    make: (p) =>
      canvas(p, [
        screen(15, 2, 70),
        box("bar", "Bar", [0, 75, 100, 25], p.m, { fill2: p.d, angle: 90 }),
        words("title", "Words", [5, 77, 60, 21], "We continue in", p.onM, 46, { align: "right" }),
        view("count", "Countdown", [67, 77, 26, 21], { kind: "countdown", of: "back", color: p.a }, { style: { font: "Fira Sans Condensed" } }),
      ]),
  },
];
