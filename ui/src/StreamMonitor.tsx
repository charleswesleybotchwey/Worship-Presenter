import { useEffect, useRef, useState } from "react";
import { api, sentFrameUrl, type NdiStatus, type SelfTestLine } from "./api";
import { Icon } from "./Icon";
import type { RecStatus } from "./RecordPanel";
import { useDismiss } from "./useDismiss";

// The stream monitor: the very pictures NDI and the recording or live stream are sending,
// and whether anything is receiving them. It closes like every popover (Esc, a click
// outside) unless it is kept open to watch during the service.

const KEEP = "wp-stream-monitor-keep";
type Source = NdiStatus["sources"][number];

/** One line on how an NDI output is doing: who receives it and how smoothly. */
export function sourceState(s: Source, fps: number | null): { tone: "ok" | "warn" | "bad"; text: string } {
  if (!s.width) return { tone: "warn", text: "No picture yet" };
  if (!s.connections) return { tone: "warn", text: "Nothing is receiving it" };
  // a rate is only known after a moment; slow means well under what was asked for
  if (fps !== null && fps < s.fps * 0.7) return { tone: "bad", text: `Slow: ${Math.round(fps)} of ${s.fps} pictures a second` };
  return { tone: "ok", text: `Received by ${s.connections} program${s.connections === 1 ? "" : "s"}` };
}

/** The live stream's speed out of FFmpeg's progress line ("bitrate=4421.6kbits/s"). */
export function bitrate(report: string): string | null {
  const m = report.match(/bitrate=\s*([\d.]+)kbits/);
  return m ? `${(Number(m[1]) / 1000).toFixed(1)} Mbit/s` : null;
}

/** The newest picture being sent, about four a second; the last one stays while it loads. */
function SentPicture({ kind, source, label }: { kind: "ndi" | "recording"; source?: string; label: string }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let on = true;
    let n = 0;
    let t: ReturnType<typeof setTimeout>;
    void sentFrameUrl(kind, source).then((base) => {
      const next = () => {
        const img = new Image();
        img.onload = () => {
          if (!on) return;
          setSrc(img.src);
          t = setTimeout(next, 250);
        };
        img.onerror = () => {
          if (!on) return;
          setSrc(null); // nothing is sent: an old picture would mislead
          t = setTimeout(next, 1000);
        };
        img.src = `${base}?n=${n++}`;
      };
      if (on) next();
    });
    return () => ((on = false), clearTimeout(t));
  }, [kind, source]);
  return <div className="smon__pic">{src ? <img src={src} alt={`What ${label} is sending`} draggable={false} /> : <span>No picture</span>}</div>;
}

const clock = (s: number) => `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;

export function StreamMonitor({ rec, onClose }: { rec: RecStatus | null; onClose: () => void }) {
  const [keep, setKeep] = useState(() => localStorage.getItem(KEEP) === "1");
  const toggle = () => {
    localStorage.setItem(KEEP, keep ? "0" : "1");
    setKeep(!keep);
  };
  // kept open, it stays beside the library: never over Live's slides or its next and
  // previous buttons, however the panes are sized
  const [room, setRoom] = useState<number | null>(null);
  useEffect(() => {
    if (!keep) return setRoom(null);
    const fit = () => {
      const lib = document.querySelector(".ew-bottom")?.getBoundingClientRect();
      setRoom(lib?.height ? Math.max(170, Math.round(lib.bottom - lib.top)) : null);
    };
    fit();
    const t = setInterval(fit, 500);
    return () => clearInterval(t);
  }, [keep]);
  return (
    <aside className="smon" role="dialog" aria-label="Stream monitor" style={room ? { maxHeight: room } : undefined}>
      {/* the marker's parent is this panel: a click inside it does not close it */}
      {!keep && <Dismiss onClose={onClose} />}
      <header className="smon__head">
        <h2>Stream monitor</h2>
        <button className={`wp-btn wp-btn--quiet ${keep ? "is-on" : ""}`} aria-pressed={keep} onClick={toggle} title={keep ? "Stays open until you close it" : "Keep it open while you work"}>
          <Icon name={keep ? "lock" : "unlock"} /> Keep open
        </button>
        <button className="wp-icon-btn" aria-label="Close the stream monitor" onClick={onClose}>
          <Icon name="close" />
        </button>
      </header>
      <Sent rec={rec} />
      <NdiTest />
    </aside>
  );
}

function Dismiss({ onClose }: { onClose: () => void }) {
  const ref = useDismiss<HTMLElement>(onClose);
  return <span hidden ref={(el) => ((ref as React.MutableRefObject<HTMLElement | null>).current = el?.parentElement ?? null)} />;
}

function Sent({ rec }: { rec: RecStatus | null }) {
  const [ndi, setNdi] = useState<NdiStatus | null>(null);
  const [fps, setFps] = useState<Record<string, number>>({});
  const before = useRef<Record<string, { at: number; sent: number }>>({});
  useEffect(() => {
    const load = () =>
      api
        .ndiStatus()
        .then((s) => {
          setNdi(s);
          // the rate now (since two seconds ago), not the average since it started
          const at = performance.now();
          const now: Record<string, number> = {};
          for (const x of s.sources) {
            const b = before.current[x.source];
            if (b && x.sent >= b.sent) now[x.source] = ((x.sent - b.sent) * 1000) / (at - b.at);
            before.current[x.source] = { at, sent: x.sent };
          }
          setFps(now);
        })
        .catch(() => {});
    load();
    const t = setInterval(load, 2000);
    return () => clearInterval(t);
  }, []);
  const sources = (ndi?.sources ?? []).filter((s) => s.source !== "test");
  const online = !!rec?.destinations.length;
  const speed = rec?.running ? bitrate(rec.report) : null;
  return (
    <div className="smon__list">
      {rec?.running && (
        <section className="smon__one">
          <SentPicture kind="recording" label="the recording" />
          <strong>{online ? "Live online" : "Recording"}</strong>
          <span className="smon__state smon__state--ok">
            <Icon name="dot" /> {[clock(rec.seconds), speed].filter(Boolean).join(" · ")}
          </span>
        </section>
      )}
      {sources.map((s) => {
        const st = sourceState(s, fps[s.source] ?? null);
        return (
          <section key={s.source} className="smon__one">
            <SentPicture kind="ndi" source={s.source} label={s.name} />
            <strong title={s.name}>{s.name}</strong>
            <span className={`smon__state smon__state--${st.tone}`} title={st.tone === "warn" && s.width ? "In OBS or vMix, add an NDI source and choose this name" : undefined}>
              <Icon name="dot" /> {st.text}
            </span>
            <span className="smon__more">
              {s.width ? `${s.width}×${s.height}` : ""}
              {s.audio ? " · with sound" : " · no sound"}
            </span>
          </section>
        );
      })}
      {ndi && !sources.length && !rec?.running && (
        <p className="wp-note">Nothing is being sent now. Set a screen's monitor to NDI Stream in Settings → Screens and outputs, or press Record.</p>
      )}
    </div>
  );
}

/** One press: is NDI working, and if not, what to do about it. */
export function NdiTest() {
  const [busy, setBusy] = useState(false);
  const [lines, setLines] = useState<SelfTestLine[] | null>(null);
  const run = async () => {
    setBusy(true);
    setLines(null);
    try {
      setLines(await api.ndiSelfTest());
    } catch (e) {
      setLines([{ id: "error", label: "Test NDI", status: "bad", detail: String(e instanceof Error ? e.message : e), fix: null }]);
    }
    setBusy(false);
  };
  const bad = lines?.some((l) => l.status === "bad");
  return (
    <div className="smon__test">
      <button className="wp-btn" disabled={busy} onClick={() => void run()} title="Sends a test picture, finds it on the network and receives it back. Your own outputs are not touched.">
        {busy ? "Testing NDI…" : lines ? "Test NDI again" : "Test NDI"}
      </button>
      {busy && <span className="wp-note wp-note--inline">About ten seconds</span>}
      {lines && (
        <div role="status">
          <p className={`opn__sum opn__sum--${bad ? "bad" : "ok"}`}>{bad ? "NDI is not working yet." : "NDI works on this computer."}</p>
          <ul className="opn__list">
            {lines.map((c) => (
              <li key={c.id} className={`opn__item opn__item--${c.status}`}>
                <span className="opn__mark" aria-label={c.status}>
                  <Icon name={c.status === "ok" ? "check" : c.status === "warn" ? "alert" : "close"} />
                </span>
                <div>
                  <strong>{c.label}</strong>
                  <div className="wp-note">{c.detail}</div>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
