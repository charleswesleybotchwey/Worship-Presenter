import { useEffect, useState } from "react";

// Every camera is opened once in a window and shared by all that show it: the switcher's
// row, the monitors, a layout. It stays open for a moment after the last one lets go, so
// that changing between cameras never waits for one to start again.

export type CamRef = { device_id: string; label: string };
type Open = { users: number; stream: Promise<MediaStream>; closing?: number };

const KEEP_MS = 4000;
const open = new Map<string, Open>();
export const isNdi = (c: CamRef) => c.device_id.startsWith("ndi:");
export const isOpen = (c: CamRef) => open.has(c.device_id || c.label);

async function start(cam: CamRef): Promise<MediaStream> {
  const get = (id?: string) => navigator.mediaDevices.getUserMedia({ video: { deviceId: id ? { exact: id } : undefined, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
  try {
    return await get(cam.device_id || undefined);
  } catch (e) {
    // plugged into another port, a camera gets another id: it is found by its name. Never
    // some other camera in its place.
    if (!cam.label) throw e;
    const same = (await navigator.mediaDevices.enumerateDevices()).find((d) => d.kind === "videoinput" && d.label === cam.label && d.deviceId !== cam.device_id);
    if (!same) throw e;
    return get(same.deviceId);
  }
}

function take(cam: CamRef): Promise<MediaStream> {
  const key = cam.device_id || cam.label;
  const had = open.get(key);
  if (had) {
    had.users++;
    window.clearTimeout(had.closing);
    return had.stream;
  }
  const o: Open = { users: 1, stream: start(cam) };
  open.set(key, o);
  const gone = () => open.get(key) === o && open.delete(key);
  o.stream.then((s) => s.getVideoTracks().forEach((t) => t.addEventListener("ended", gone)), gone);
  return o.stream;
}

function leave(cam: CamRef, stream: Promise<MediaStream>) {
  const key = cam.device_id || cam.label;
  const stop = () => void stream.then((s) => s.getTracks().forEach((t) => t.stop())).catch(() => {});
  const o = open.get(key);
  // unplugged meanwhile, and perhaps opened again by another
  if (!o || o.stream !== stream) return;
  if (--o.users > 0) return;
  o.closing = window.setTimeout(() => {
    if (open.get(key) === o && o.users <= 0) open.delete(key), stop();
  }, KEEP_MS);
}

/** A camera's stream until `stop`. */
export function hold(cam: CamRef): { stream: Promise<MediaStream>; stop: () => void } {
  const stream = take(cam);
  return { stream, stop: () => leave(cam, stream) };
}

/** A camera's stream while this is shown. Unplugged or busy, it is tried again until it comes. */
export function useCamera(cam: CamRef, wait = 0): { stream: MediaStream | null; problem: boolean } {
  const [s, setS] = useState<{ stream: MediaStream | null; problem: boolean }>({ stream: null, problem: false });
  useEffect(() => {
    let gone = false;
    let mine: Promise<MediaStream> | null = null;
    let timer = 0;
    const go = () => {
      const p = (mine = take(cam));
      p.then(
        (stream) => {
          if (gone) return;
          setS({ stream, problem: false });
          stream.getVideoTracks()[0]?.addEventListener("ended", () => !gone && (setS({ stream: null, problem: true }), (timer = window.setTimeout(go, 2000))));
        },
        () => {
          if (gone) return;
          setS({ stream: null, problem: true });
          timer = window.setTimeout(go, 3000);
        },
      );
    };
    if (wait && !isOpen(cam)) timer = window.setTimeout(go, wait);
    else go();
    return () => {
      gone = true;
      window.clearTimeout(timer);
      if (mine) leave(cam, mine);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cam.device_id, cam.label]);
  return s;
}

/** Keeps cameras open without showing them, so that the next change is at once. */
export function useKeepOpen(cams: CamRef[]) {
  const list = cams.filter((c) => c.device_id && !isNdi(c));
  const key = JSON.stringify(list.map((c) => [c.device_id, c.label]));
  useEffect(() => {
    const mine = list.map((c) => [c, take(c)] as const);
    mine.forEach(([, p]) => p.catch(() => {}));
    return () => mine.forEach(([c, p]) => leave(c, p));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
}
