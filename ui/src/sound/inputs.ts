import { useEffect, useState } from "react";
import { api, onSettingsChanged, type CameraSetup, type LiveState } from "../api";

// Sound that comes into this computer (a microphone, a capture card's sound, a laptop on a
// cable), passed on to its speakers, and so to the hall, the recording, the stream and NDI,
// which all take what the computer plays. The desk's window does the mixing.

export interface SoundInput {
  id: number;
  name: string;
  device_id: string;
  label: string;
  /** 0 to 1.5 (1: as it comes) */
  gain: number;
  muted: boolean;
  /** heard only while this camera is on the screens ("camera:3"); null: always */
  follow: string | null;
}
interface Line {
  gain: GainNode;
  meter: AnalyserNode;
  stream: MediaStream;
  stop: () => void;
}

let ctx: AudioContext | null = null;
const lines = new Map<number, Line>();
const problems = new Map<number, string>();
const context = () => (ctx ??= new AudioContext({ latencyHint: "interactive" }));

export const parseInputs = (s: string | undefined): SoundInput[] => {
  try {
    const v: unknown = JSON.parse(s ?? "[]");
    return Array.isArray(v) ? (v as SoundInput[]).filter((x) => x && typeof x.id === "number" && typeof x.device_id === "string").map((x) => ({ ...x, gain: Math.min(1.5, Math.max(0, Number(x.gain) || 0)), muted: !!x.muted, follow: x.follow ?? null })) : [];
  } catch {
    return [];
  }
};
export const saveInputs = (all: SoundInput[]) => api.setSetting("sound_inputs", JSON.stringify(all));

/** Whether a camera is on the screens, alone or in a layout. */
export function cameraOn(source: string, state: Pick<LiveState, "camera"> | null | undefined, setup: CameraSetup | null): boolean {
  const c = state?.camera;
  if (!c || c.clip) return false;
  if (c.source === source) return true;
  const cam = setup?.cameras.find((x) => `camera:${x.id}` === source);
  return !!cam && !!c.canvas?.views.some((v) => v.content.kind === "camera" && v.content.device_id === cam.device_id);
}
export const loudness = (i: SoundInput, state: Pick<LiveState, "camera"> | null | undefined, setup: CameraSetup | null) => (i.muted || (i.follow && !cameraOn(i.follow, state, setup)) ? 0 : i.gain);

/** How loud an input is now, 0 to 1, before its own volume. */
export function level(id: number): number {
  const m = lines.get(id)?.meter;
  if (!m) return 0;
  const d = new Float32Array(m.fftSize);
  m.getFloatTimeDomainData(d);
  let top = 0;
  for (const x of d) top = Math.max(top, Math.abs(x));
  // as a mixer shows it: -50 dB to 0
  return top < 0.003 ? 0 : Math.min(1, Math.max(0, (20 * Math.log10(top) + 50) / 50));
}
export const problemOf = (id: number) => problems.get(id) ?? null;

async function connect(i: SoundInput, still: () => boolean) {
  const get = (id: string) => navigator.mediaDevices.getUserMedia({ audio: { deviceId: { exact: id }, echoCancellation: false, noiseSuppression: false, autoGainControl: false }, video: false });
  let stream: MediaStream;
  try {
    stream = await get(i.device_id);
  } catch (e) {
    // in another socket it has another id: found by its name
    const same = (await navigator.mediaDevices.enumerateDevices()).find((d) => d.kind === "audioinput" && !!i.label && d.label === i.label && d.deviceId !== i.device_id);
    if (!same) throw e;
    stream = await get(same.deviceId);
  }
  if (!still()) return stream.getTracks().forEach((t) => t.stop());
  const c = context();
  void c.resume();
  const from = c.createMediaStreamSource(stream);
  const gain = c.createGain();
  gain.gain.value = 0;
  const meter = c.createAnalyser();
  meter.fftSize = 1024;
  from.connect(meter);
  from.connect(gain).connect(c.destination);
  lines.set(i.id, { gain, meter, stream, stop: () => (from.disconnect(), gain.disconnect(), stream.getTracks().forEach((t) => t.stop())) });
  problems.delete(i.id);
}

/** Runs the inputs for as long as the desk is open; returns them. */
export function useSoundInputs(state: LiveState | null | undefined, setup: CameraSetup | null): SoundInput[] {
  const [all, setAll] = useState<SoundInput[]>([]);
  const [opened, setOpened] = useState(0);
  useEffect(() => {
    let gone = false;
    let off = () => {};
    const load = () => api.getSettings().then((x) => !gone && setAll(parseInputs(x.sound_inputs))).catch(() => {});
    void load();
    onSettingsChanged(load).then((u) => (gone ? u() : (off = u)));
    return () => ((gone = true), off());
  }, []);
  const key = JSON.stringify(all.map((i) => [i.id, i.device_id]));
  useEffect(() => {
    let gone = false;
    const timers: number[] = [];
    const open = (i: SoundInput) =>
      void connect(i, () => !gone).then(
        () => {
          if (gone) return;
          setOpened((n) => n + 1);
          lines.get(i.id)?.stream.getAudioTracks()[0]?.addEventListener("ended", () => {
            if (gone) return;
            lines.get(i.id)?.stop();
            lines.delete(i.id);
            problems.set(i.id, "Unplugged");
            timers.push(window.setTimeout(() => open(i), 3000));
          });
        },
        () => {
          if (gone) return;
          problems.set(i.id, "Not plugged in");
          timers.push(window.setTimeout(() => open(i), 5000));
        },
      );
    all.forEach(open);
    return () => {
      gone = true;
      timers.forEach((t) => window.clearTimeout(t));
      all.forEach((i) => (lines.get(i.id)?.stop(), lines.delete(i.id), problems.delete(i.id)));
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const loud = JSON.stringify(all.map((i) => [i.id, loudness(i, state, setup)]));
  useEffect(() => {
    // a short slope: no click when it is opened or closed
    for (const [id, v] of JSON.parse(loud) as [number, number][]) lines.get(id)?.gain.gain.setTargetAtTime(v, context().currentTime, 0.04);
  }, [loud, opened]);
  return all;
}
