import { useEffect } from "react";
import { api, ndiFrameUrl, type CameraSetup, type LiveState } from "../api";
import { hold, isNdi, type CamRef } from "./pool";

// Instant replay: the last seconds of the chosen cameras are always being kept, in memory
// only. Each camera has recordings that begin KEEP seconds apart and last twice as long, so
// one of them always holds at least the last KEEP seconds; nothing is written to the disk
// until a replay is asked for.

const KEEP = 20_000;
/** Lengths offered, in seconds: never more than is kept. */
export const LENGTHS = [5, 8, 12, 20];
export const MOST = 3;

interface Tape {
  rec: MediaRecorder;
  parts: Blob[];
  since: number;
}
interface Keeper {
  tapes: Tape[];
  stop: () => void;
  problem: string | null;
  fresh: () => void;
}
const keepers = new Map<number, Keeper>();

/** Encoded by the graphics card where it can be. */
const type = () => ["video/webm;codecs=h264", "video/webm;codecs=vp8", "video/webm"].find((t) => MediaRecorder.isTypeSupported(t)) ?? "";

/** A camera's stream; an NDI one is drawn on a canvas first. */
function streamOf(cam: CamRef): { stream: Promise<MediaStream>; stop: () => void } {
  if (!isNdi(cam)) return hold(cam);
  const c = document.createElement("canvas");
  [c.width, c.height] = [1280, 720];
  const g = c.getContext("2d")!;
  g.fillRect(0, 0, c.width, c.height);
  let on = true;
  let n = 0;
  const [name, url] = cam.device_id.slice(4).split("\u0001");
  void ndiFrameUrl(name, url ?? "").then((base) => {
    const next = () => {
      if (!on) return;
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => (g.drawImage(img, 0, 0, c.width, c.height), setTimeout(next, 25));
      img.onerror = () => setTimeout(next, 500);
      img.src = `${base}${base.includes("?") ? "&" : "?"}r=${n++}`;
    };
    next();
  });
  const s = c.captureStream(25);
  return { stream: Promise.resolve(s), stop: () => ((on = false), s.getTracks().forEach((t) => t.stop())) };
}

function keep(cam: CamRef): Keeper {
  let gone = false;
  let timer = 0;
  let again = 0;
  let src: ReturnType<typeof streamOf> | null = null;
  const k: Keeper = { tapes: [], problem: null, stop: () => {}, fresh: () => {} };
  const drop = (t: Tape) => {
    t.rec.ondataavailable = null;
    if (t.rec.state !== "inactive") t.rec.stop();
    t.parts.length = 0;
  };
  const begin = async () => {
    src = streamOf(cam);
    try {
      const stream = await src.stream;
      if (gone) return;
      const tape = () => {
        const rec = new MediaRecorder(stream, { mimeType: type(), videoBitsPerSecond: 7_000_000 });
        const t: Tape = { rec, parts: [], since: performance.now() };
        rec.ondataavailable = (e) => e.data.size && t.parts.push(e.data);
        rec.start();
        k.tapes.push(t);
      };
      k.fresh = tape;
      const turn = () => {
        if (gone) return;
        tape();
        while (k.tapes.length > 2) drop(k.tapes.shift()!);
        timer = window.setTimeout(turn, KEEP);
      };
      k.problem = null;
      turn();
      // unplugged: kept again when it comes back
      stream.getVideoTracks()[0]?.addEventListener("ended", () => !gone && (reset(), (k.problem = "The camera was unplugged."), (again = window.setTimeout(begin, 3000))));
    } catch {
      if (gone) return;
      k.problem = "The camera is not available.";
      src?.stop();
      again = window.setTimeout(begin, 4000);
    }
  };
  const reset = () => {
    window.clearTimeout(timer);
    k.tapes.splice(0).forEach(drop);
    src?.stop();
    src = null;
  };
  k.stop = () => ((gone = true), window.clearTimeout(again), reset());
  void begin();
  return k;
}

/** Keeps the last seconds of the cameras chosen for it, for as long as the desk is open. */
export function useReplayKeeper(setup: CameraSetup | null) {
  const want = (setup?.cameras ?? []).filter((c) => setup!.replay?.includes(c.id)).slice(0, MOST);
  const key = JSON.stringify(want.map((c) => [c.id, c.device_id]));
  useEffect(() => {
    const mine = want.map((c) => [c.id, keep({ device_id: c.device_id, label: c.label })] as const);
    mine.forEach(([id, k]) => keepers.set(id, k));
    return () => mine.forEach(([id, k]) => (k.stop(), keepers.get(id) === k && keepers.delete(id)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
}

/** The last `seconds` of a camera as a file; where in it they begin. */
export async function grab(id: number, seconds: number): Promise<{ src: string; from_ms: number; len_ms: number }> {
  const k = keepers.get(id);
  if (!k) throw new Error("That camera is not being kept for replays.");
  if (k.problem) throw new Error(k.problem);
  const now = performance.now();
  const want = seconds * 1000;
  // the newest recording that is long enough, else the longest
  const t = [...k.tapes].reverse().find((x) => now - x.since >= want + 300) ?? k.tapes[0];
  if (!t || now - t.since < 1500) throw new Error("Only just started: wait a few seconds, then press Replay.");
  k.tapes.splice(k.tapes.indexOf(t), 1);
  const len = now - t.since;
  const done = new Promise<void>((r) => (t.rec.onstop = () => r()));
  t.rec.stop();
  k.fresh();
  await done;
  const blob = new Blob(t.parts, { type: "video/webm" });
  const src = await api.replaySave(new Uint8Array(await blob.arrayBuffer()));
  const take = Math.min(want, len);
  return { src, from_ms: Math.round(Math.max(0, len - take)), len_ms: Math.round(take) };
}

/** The last replay, to show it again or keep it. */
export interface Taken {
  src: string;
  from_ms: number;
  len_ms: number;
  name: string;
}
let last: Taken | null = null;
export const lastReplay = () => last;

export const keptCameras = (setup: CameraSetup | null) => setup?.cameras.filter((c) => setup.replay?.includes(c.id)) ?? [];
/** The kept camera a plain "Replay" means: the one on the screens, else the first. */
export function replayOf(setup: CameraSetup | null, state: LiveState | null) {
  const kept = keptCameras(setup);
  const on = state?.camera?.clip ? state.camera.clip.back : state?.camera?.source;
  return kept.find((c) => `camera:${c.id}` === on) ?? kept[0];
}
export const showReplay = (setup: CameraSetup, x: Taken) => api.replayShow({ src: x.src, from_ms: x.from_ms, len_ms: x.len_ms, rate: setup.replay_rate || 0.5, name: `${x.name}, replay` });

/** Records and shows it (`id`: another camera than the one on the screens). */
export async function replayNow(setup: CameraSetup | null, state: LiveState | null, id?: number) {
  const cam = id != null ? setup?.cameras.find((c) => c.id === id) : replayOf(setup, state);
  if (!setup || !cam) throw new Error("No camera is kept for replays: choose one beside Replay, in Cameras.");
  last = { ...(await grab(cam.id, setup.replay_secs || 8)), name: cam.name };
  await showReplay(setup, last);
}
