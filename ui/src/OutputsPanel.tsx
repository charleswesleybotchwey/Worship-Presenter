import { Icon } from "./Icon";
import { useEffect, useRef, useState } from "react";
import { api, type ProgramItem } from "./api";
import { useDismiss } from "./useDismiss";
import { openEverything } from "./openEverything";

// The output dashboard: every screen, NDI stream and the recording at a glance, and
// "Check system" before the service (each problem with where to fix it).

export type Tile = { role: string; name: string; kind: string; state: string; detail: string };
export type Check = { id: string; label: string; status: "ok" | "warn" | "bad"; detail: string; fix: string | null };

export const STATE_NAMES: Record<string, string> = {
  live: "Live",
  idle: "Ready (nothing live)",
  blank: "Blank",
  logo: "Logo",
  clear: "Words hidden",
  held: "Held",
  silent: "Not answering",
  off: "Off",
  problem: "Not being sent, trying again",
  recording: "Recording",
  streaming: "Live online",
};

/** The dashboard, refreshed every 2 seconds while shown. */
export function useDashboard(): { tiles: Tile[]; screens_off: boolean } | null {
  const [d, setD] = useState<{ tiles: Tile[]; screens_off: boolean } | null>(null);
  useEffect(() => {
    let on = true;
    const load = () => api.dashboard().then((x) => on && setD(x)).catch(() => {});
    load();
    const t = setInterval(load, 2000);
    return () => ((on = false), clearInterval(t));
  }, []);
  return d;
}

/** The small dots in the service bar: one per output, coloured by its state. */
export function OutputDots({ onOpen }: { onOpen: () => void }) {
  const d = useDashboard();
  const tiles = d?.tiles ?? [];
  const worst = tiles.some((t) => t.state === "off" || t.state === "problem" || t.state === "silent") ? "bad" : tiles.some((t) => t.state === "held") ? "warn" : "ok";
  return (
    <button className={`odots odots--${worst}`} onClick={onOpen} title={tiles.length ? tiles.map((t) => `${t.name}: ${STATE_NAMES[t.state] ?? t.state}`).join("\n") : "No outputs set up"} aria-label="Outputs">
      {tiles.length ? (
        tiles.map((t) => (
          <span key={t.role} className="odots__one">
            <span className={`odot odot--${t.state}`} />
            {/* a short name, so the dots say which screen is which */}
            <span className="odots__name">{t.name.length > 10 ? t.name.split(/\s+/)[0] : t.name}</span>
          </span>
        ))
      ) : (
        <>
          <span className="odot odot--off" />
          <span className="odots__name">No screens</span>
        </>
      )}
    </button>
  );
}

/** The screens sent over NDI, in the bar at the bottom; one that cannot be sent is said
 *  once, when it happens (at the start of the app too). */
export function NdiStatusItems({ onOpen, say }: { onOpen: () => void; say: (text: string, bad?: boolean) => void }) {
  const d = useDashboard();
  const told = useRef(new Set<string>());
  const tiles = d && !d.screens_off ? d.tiles.filter((t) => t.kind === "ndi") : [];
  const bad = tiles.filter((t) => t.state === "problem");
  const key = bad.map((t) => t.role).join();
  useEffect(() => {
    if (!d) return;
    const now = new Set(key ? key.split(",") : []);
    const news = bad.filter((t) => !told.current.has(t.role));
    told.current = now;
    if (news.length) say(`${news.map((t) => `“${t.name}”`).join(" and ")}: ${news[0].detail}`, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, !d]);
  return (
    <>
      {tiles.map((t) => (
        <button key={t.role} className={`wp-status__out wp-status__out--${t.state === "problem" ? "disconnected" : t.state === "off" ? "none" : "confirmed"}`} onClick={onOpen} title={t.detail}>
          {t.name}: {t.state === "problem" ? "NDI not being sent" : t.state === "off" ? "NDI closed" : "NDI"}
        </button>
      ))}
    </>
  );
}

/** Checks only this window can make: the cameras the screens use are plugged in. */
async function cameraChecks(wanted: { label: string; device_id: string }[]): Promise<Check[]> {
  if (!wanted.length || !navigator.mediaDevices?.enumerateDevices) return [];
  const have = (await navigator.mediaDevices.enumerateDevices().catch(() => [])).filter((d) => d.kind === "videoinput");
  return wanted
    .filter((w) => !w.device_id.startsWith("ndi:"))
    .map((w, i) => {
      const found = have.some((d) => d.deviceId === w.device_id) || (!!w.label && have.some((d) => d.label === w.label));
      return found
        ? { id: `cam-${i}`, label: `Camera “${w.label || "chosen camera"}”`, status: "ok" as const, detail: "Plugged in.", fix: null }
        : { id: `cam-${i}`, label: `Camera “${w.label || "chosen camera"}”`, status: "bad" as const, detail: "Not found: plug it in (or choose another).", fix: "camera" };
    });
}

export function OutputsPanel({ onClose, onFix, items, extra, cameras, autoRun, onChecked }: { onClose: () => void; onFix: (where: string) => void; items?: ProgramItem[]; extra?: Check[]; cameras?: { label: string; device_id: string }[]; autoRun?: boolean; /** what each item of the service order has wrong, by its place */ onChecked?: (wrong: Map<number, string>) => void }) {
  const d = useDashboard();
  const [checks, setChecks] = useState<Check[] | null>(null);
  const [busy, setBusy] = useState(false);
  const dismiss = useDismiss<HTMLElement>(onClose);
  const [step, setStep] = useState<{ done: number; all: number } | null>(null);
  const gone = useRef(false);
  useEffect(() => ((gone.current = false), () => void (gone.current = true)), []);
  const runCheck = async () => {
    setBusy(true);
    // problems first, then the things to look at, then what is ready
    const rank = { bad: 0, warn: 1, ok: 2 };
    const show = (all: Check[]) => {
      setChecks([...all].sort((a, b) => rank[a.status] - rank[b.status]));
      const wrong = new Map<number, string>();
      for (const c of all) if (c.status === "bad" && c.fix?.startsWith("item:")) wrong.set(Number(c.fix.slice(5)), c.detail);
      onChecked?.(wrong);
    };
    try {
      const [sys, cams] = await Promise.all([api.systemCheck(items), cameraChecks(cameras ?? [])]);
      const quick = [...(extra ?? []), ...sys, ...cams];
      if (gone.current) return;
      show(quick);
      // then everything is really opened, as the screens will
      const opened = await openEverything(items ?? [], (done, all) => !gone.current && setStep({ done, all }), () => gone.current).catch((e): Check[] => [
        { id: "opened", label: "Pictures, videos and web pages", status: "warn", detail: `They could not be opened for the check: ${(e as Error)?.message ?? e}`, fix: null },
      ]);
      if (gone.current) return;
      // "all items can go live" is not true of one that does not open
      const bad = opened.filter((c) => c.status === "bad").length;
      show([...quick.filter((c) => !(bad && c.id === "service" && c.status === "ok")), ...opened]);
    } finally {
      setBusy(false);
      setStep(null);
    }
  };
  useEffect(() => {
    if (autoRun) void runCheck();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const bad = checks?.filter((c) => c.status === "bad").length ?? 0;
  const warn = checks?.filter((c) => c.status === "warn").length ?? 0;
  const tiles = (
    <div className="opn__tiles">
      {d?.tiles.length === 0 && <p className="wp-note">No outputs set up yet.</p>}
      {d?.tiles.map((t) => (
        <div key={t.role} className={`opn__tile opn__tile--${t.state}`}>
          <span className={`odot odot--${t.state}`} />
          <div>
            <strong>{t.name}</strong>
            <span className="opn__kind">{t.kind === "ndi" ? "NDI" : t.kind === "recording" ? "" : "Monitor"}</span>
            <div className="opn__state">{STATE_NAMES[t.state] ?? t.state}</div>
            <div className="wp-note">{t.detail}</div>
          </div>
        </div>
      ))}
    </div>
  );
  return (
    <aside ref={dismiss} className="opn" role="dialog" aria-label={autoRun ? "Check before the service" : "Outputs"}>
      <header className="opn__head">
        <h2>{autoRun ? "Check before the service" : "Outputs"}</h2>
        <button className="wp-btn wp-btn--quiet" onClick={onClose}>
          Close
        </button>
      </header>
      {/* asked to check: what is wrong comes first, the screens after it */}
      {!autoRun && tiles}
      <div className="opn__check">
        <button className="wp-btn wp-btn--primary" disabled={busy} onClick={() => void runCheck()}>
          {busy ? (step?.all ? `Opening ${Math.min(step.done + 1, step.all)} of ${step.all}…` : "Checking…") : checks || autoRun ? "Check again" : "Check before the service"}
        </button>
        {checks && (!busy || bad > 0) && (
          <p role="status" className={`opn__sum opn__sum--${bad ? "bad" : warn ? "warn" : "ok"}`}>
            {bad ? `${bad} problem${bad > 1 ? "s" : ""} to fix before the service` : warn ? `Ready, with ${warn} thing${warn > 1 ? "s" : ""} to look at` : "Everything is ready."}
          </p>
        )}
        <ul className="opn__list">
          {checks?.map((c) => (
            <li key={c.id} className={`opn__item opn__item--${c.status}`}>
              <span className="opn__mark" aria-label={c.status}>
                <Icon name={c.status === "ok" ? "check" : c.status === "warn" ? "alert" : "close"} />
              </span>
              <div>
                <strong>{c.label}</strong>
                <div className="wp-note">{c.detail}</div>
              </div>
              {c.fix && (
                <button className="wp-btn wp-btn--quiet" onClick={() => onFix(c.fix!)}>
                  Fix
                </button>
              )}
            </li>
          ))}
        </ul>
      </div>
      {autoRun && tiles}
    </aside>
  );
}
