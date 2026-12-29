import { useEffect, useRef, useState } from "react";
import { api, type CameraSetup, type LiveState, type MusicStatus } from "../api";
import { Icon } from "../Icon";
import { useDismiss } from "../useDismiss";
import { level, loudness, problemOf, saveInputs, type SoundInput } from "./inputs";

// Everything this computer plays, side by side: the video that is live, the background
// music, and the sound that comes in from microphones, capture cards and cables.

/** What was heard before "Mute everything", to bring it back as it was. */
let before: { video: boolean; music: number; inputs: number[] } | null = null;

function Meter({ of, on }: { of: () => number; on: boolean }) {
  const bar = useRef<HTMLSpanElement>(null);
  const get = useRef(of);
  get.current = of;
  useEffect(() => {
    let last = 0;
    const t = setInterval(() => {
      last = Math.max(get.current(), last - 0.06);
      if (bar.current) bar.current.style.transform = `scaleX(${last.toFixed(3)})`;
    }, 50);
    return () => clearInterval(t);
  }, []);
  return (
    <span className={`mix__meter ${on ? "" : "is-off"}`} aria-hidden="true">
      <span ref={bar} />
    </span>
  );
}

function Strip({ name, note, value, max = 1, muted, off, onValue, onMute, children }: { name: React.ReactNode; note?: string | null; value: number; max?: number; muted: boolean; off?: boolean; onValue: (v: number) => void; onMute: () => void; children?: React.ReactNode }) {
  const said = typeof name === "string" ? name : "this input";
  return (
    <div className={`mix__strip ${muted ? "is-muted" : ""} ${off ? "is-off" : ""}`} role="group" aria-label={said}>
      <div className="mix__name">
        {typeof name === "string" ? <strong>{name}</strong> : name}
        {note && <span>{note}</span>}
      </div>
      <button className="wp-icon-btn" aria-pressed={muted} aria-label={muted ? `Unmute ${said}` : `Mute ${said}`} title={muted ? "Muted: click to hear it" : "Mute"} onClick={onMute}>
        <Icon name={muted ? "mute" : "speaker"} />
      </button>
      <input type="range" min={0} max={max} step={0.01} value={value} aria-label={`Volume of ${said}`} onChange={(e) => onValue(Number(e.target.value))} onDoubleClick={() => onValue(max > 1 ? 1 : 0.8)} />
      <output className="wp-num">{Math.round(value * 100)}</output>
      {children}
    </div>
  );
}

export function SoundMixer({ state, isWeb, music, inputs, cams, onClose }: { state: LiveState | null; /** a web page is what is live */ isWeb: boolean; music: MusicStatus | null; inputs: SoundInput[]; cams: CameraSetup | null; onClose: () => void }) {
  const dismiss = useDismiss<HTMLDivElement>(onClose);
  const [devices, setDevices] = useState<{ device_id: string; label: string }[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  // the sliders move at once; what they set follows
  const [local, setLocal] = useState<SoundInput[] | null>(null);
  const [vol, setVol] = useState<{ video?: number; music?: number }>({});
  const all = local ?? inputs;
  useEffect(() => setLocal(null), [inputs]);
  const later = useRef(0);
  const keep = (next: SoundInput[]) => {
    setLocal(next);
    window.clearTimeout(later.current);
    later.current = window.setTimeout(() => void saveInputs(next).catch((e) => setProblem(String(e instanceof Error ? e.message : e))), 60);
  };
  const change = (id: number, p: Partial<SoundInput>) => keep(all.map((i) => (i.id === id ? { ...i, ...p } : i)));
  const run = (p: Promise<unknown>) => void p.then(() => setProblem(null)).catch((e) => setProblem(String(e instanceof Error ? e.message : e)));
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 2000);
    return () => clearInterval(t);
  }, []);
  const find = async () => {
    setAdding(true);
    setProblem(null);
    try {
      const md = navigator.mediaDevices;
      let list = (await md.enumerateDevices()).filter((d) => d.kind === "audioinput");
      if (list.some((d) => !d.label)) {
        await md.getUserMedia({ audio: true }).then((s) => s.getTracks().forEach((t) => t.stop())).catch(() => {});
        list = (await md.enumerateDevices()).filter((d) => d.kind === "audioinput");
      }
      // Windows lists its usual one twice more
      setDevices(list.filter((d) => d.deviceId && !["default", "communications"].includes(d.deviceId)).map((d, i) => ({ device_id: d.deviceId, label: d.label || `Input ${i + 1}` })));
    } catch {
      setDevices([]);
    }
  };
  const free = (devices ?? []).filter((d) => !all.some((i) => i.device_id === d.device_id));
  const video = vol.video ?? state?.media_volume ?? 1;
  const playing = state?.mode === "live" && !!state.media_playing;
  const web = state?.mode === "live" && isWeb;
  const mv = vol.music ?? music?.status.volume ?? 0.8;
  const silent = !!state?.media_muted && mv === 0 && all.every((i) => i.muted);
  const everything = () => {
    if (silent && before) {
      run(api.mediaSet({ muted: before.video }));
      run(api.musicVolume(before.music));
      setVol({ ...vol, music: before.music });
      const was = before.inputs;
      keep(all.map((i) => (was.includes(i.id) ? { ...i, muted: false } : i)));
      before = null;
      return;
    }
    before = { video: !!state?.media_muted, music: mv || 0.8, inputs: all.filter((i) => !i.muted).map((i) => i.id) };
    run(api.mediaSet({ muted: true }));
    run(api.musicVolume(0));
    setVol({ ...vol, music: 0 });
    keep(all.map((i) => ({ ...i, muted: true })));
  };
  return (
    <div ref={dismiss} className="popover popover--cue mix" role="dialog" aria-label="Sound">
      <header className="mix__head">
        <h2>Sound</h2>
        <button className={`wp-btn ${silent ? "is-on" : ""}`} aria-pressed={silent} onClick={everything}>
          {silent ? "Sound back on" : "Mute everything"}
        </button>
      </header>
      <Strip name="Video" note={playing ? "The video or slide that is live" : web ? "The web page that is live" : null} value={video} muted={!!state?.media_muted} onValue={(v) => (setVol({ ...vol, video: v }), run(api.mediaSet({ volume: v, ...(v > 0 && state?.media_muted ? { muted: false } : {}) })))} onMute={() => run(api.mediaSet({ muted: !state?.media_muted }))} />
      <Strip
        name="Music"
        note={music?.status.playing ? (music.status.paused ? "Paused" : music.status.ducked ? "Quiet under the words" : music.status.title) : "Not playing"}
        value={mv}
        muted={mv === 0}
        onValue={(v) => (setVol({ ...vol, music: v }), run(api.musicVolume(v)))}
        onMute={() => {
          const to = mv === 0 ? Number(sessionStorage.getItem("wp-music-was")) || 0.8 : 0;
          if (mv) sessionStorage.setItem("wp-music-was", String(mv));
          setVol({ ...vol, music: to });
          run(api.musicVolume(to));
        }}
      />
      {all.map((i) => {
        const heard = loudness(i, state, cams) > 0;
        return (
          <Strip
            key={i.id}
            name={i.name}
            note={problemOf(i.id) ?? (i.muted ? null : heard ? "On" : "Waits for its camera")}
            value={i.gain}
            max={1.5}
            muted={i.muted}
            off={!heard}
            onValue={(gain) => change(i.id, { gain })}
            onMute={() => change(i.id, { muted: !i.muted })}
          >
            <Meter of={() => level(i.id)} on={heard} />
            <div className="mix__more">
              <input className="wp-input" value={i.name} aria-label={`Name of ${i.label}`} title={i.label} onChange={(e) => change(i.id, { name: e.target.value })} />
              <select className="wp-input" aria-label={`When ${i.name} is heard`} value={i.follow ?? ""} onChange={(e) => change(i.id, { follow: e.target.value || null })}>
                <option value="">Always</option>
                {cams?.cameras.map((c) => (
                  <option key={c.id} value={`camera:${c.id}`}>
                    With camera {c.name}
                  </option>
                ))}
              </select>
              <button className="wp-icon-btn" aria-label={`Take out ${i.name}`} title="Take out" onClick={() => keep(all.filter((x) => x.id !== i.id))}>
                <Icon name="close" />
              </button>
            </div>
          </Strip>
        );
      })}
      {adding ? (
        <div className="mix__add">
          {devices == null ? (
            <p className="wp-note">Looking…</p>
          ) : free.length ? (
            free.map((d) => (
              <button key={d.device_id} className="wp-btn" onClick={() => (keep([...all, { id: Math.max(0, ...all.map((x) => x.id)) + 1, name: d.label.replace(/\s*\([0-9a-f]{4}:[0-9a-f]{4}\)$/i, "").slice(0, 40), ...d, gain: 1, muted: true, follow: null }]), setAdding(false))}>
                <Icon name="plus" /> {d.label}
              </button>
            ))
          ) : (
            <p className="wp-note">{devices.length ? "Every input of this computer is in the list." : "No microphone or sound input is plugged in."}</p>
          )}
          <button className="wp-btn wp-btn--quiet" onClick={() => setAdding(false)}>
            Cancel
          </button>
        </div>
      ) : (
        <button className="wp-btn wp-btn--quiet mix__plus" onClick={() => void find()}>
          <Icon name="plus" /> Add a microphone or capture card
        </button>
      )}
      {!!all.length && <p className="wp-note">An input starts muted. A microphone near this computer's own speakers can howl: raise it slowly.</p>}
      {problem && <p className="form-error">{problem}</p>}
    </div>
  );
}
