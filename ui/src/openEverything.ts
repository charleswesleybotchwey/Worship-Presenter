import { api, mediaUrlResolver, type ProgramItem } from "./api";
import type { Check } from "./OutputsPanel";

// The check before the service opens things for real: this window draws with the same engine
// as the screens, so a video that plays here plays there, and one that does not is found on
// time. Nothing is shown and nothing is heard.

export type ToOpen = { id: string; label: string; kind: "image" | "video" | "audio" | "web"; path: string; fix: string | null };

/** How long one file may take: a big video on a slow drive is not a fault. */
const LONG = 20_000;

const openPicture = (src: string) =>
  new Promise<string | null>((done) => {
    const img = new Image();
    img.onload = () => done(img.naturalWidth ? null : "This picture is empty.");
    img.onerror = () => done("This picture will not open. Save it again as JPG or PNG and import it again.");
    img.src = src;
  });

function openFilm(src: string, sound: boolean) {
  const v = document.createElement(sound ? "audio" : "video") as HTMLVideoElement;
  v.muted = true;
  v.preload = "auto";
  const what = sound ? "sound" : "video";
  const again = sound ? "MP3" : "MP4 (H.264)";
  return new Promise<string | null>((done) => {
    // its first picture is there, so it can be played
    v.onloadeddata = () => done(!sound && !v.videoWidth ? `Only the sound of this video plays, there is no picture. Convert it to ${again} and import it again.` : null);
    v.onerror = () => done(v.error?.code === MediaError.MEDIA_ERR_NETWORK ? `This ${what} could not be read from the disk.` : `This ${what} will not play on this computer. Convert it to ${again} and import it again.`);
    v.src = src;
  }).finally(() => {
    // let go of the file and the decoder
    v.onloadeddata = v.onerror = null;
    v.removeAttribute("src");
    v.load();
  });
}

const late = (ms: number) => new Promise<string>((r) => setTimeout(() => r("This did not open within 20 seconds. The file may be damaged, or the disk is very slow."), ms));

/** Opens every picture, video, sound and web page, two at a time (a service may be on). */
export async function openEverything(items: ProgramItem[], onStep: (done: number, all: number) => void, stopped: () => boolean): Promise<Check[]> {
  const [list, url] = await Promise.all([api.thingsToOpen(items), mediaUrlResolver()]);
  const found = new Map<string, Check & { n: number; first: string }>();
  let next = 0;
  let done = 0;
  onStep(0, list.length);
  // the same file in several items is opened once
  const opened = new Map<string, Promise<string | null>>();
  const open = (t: ToOpen) => {
    const key = `${t.kind} ${t.path}`;
    const p = opened.get(key) ?? (t.kind === "web" ? api.webAnswers(t.path) : Promise.race([t.kind === "image" ? openPicture(url(t.path)) : openFilm(url(t.path), t.kind === "audio"), late(LONG)]));
    opened.set(key, p);
    return p.catch((e) => String((e as Error)?.message ?? e));
  };
  const worker = async () => {
    while (next < list.length && !stopped()) {
      const t = list[next++];
      const wrong = await open(t);
      if (wrong) {
        const was = found.get(t.id);
        // a presentation with several bad pictures is one line
        if (was) (was.n++, (was.detail = `${was.n} of its files will not open. ${was.first}`));
        else found.set(t.id, { id: `open-${t.id}`, label: t.label, status: t.id.startsWith("item-") ? "bad" : "warn", detail: wrong, fix: t.fix, n: 1, first: wrong });
      }
      onStep(++done, list.length);
    }
  };
  await Promise.all([worker(), worker()]);
  const bad = [...found.values()].map(({ id, label, status, detail, fix }) => ({ id, label, status, detail, fix }));
  if (bad.length || !list.length) return bad;
  return [{ id: "opened", label: "Pictures, videos and web pages", status: "ok", detail: list.length === 1 ? "Opened the 1 this service uses." : `Opened all ${list.length} this service uses.`, fix: null }];
}
