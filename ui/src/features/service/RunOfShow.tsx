import { Icon } from "../../Icon";
import { useEffect, useMemo, useState } from "react";
import type { ProgramItem } from "../../api";
import { itemTitle, lengthText } from "./panes";

// The run of show: each item's planned length against when it really went live. Shows
// whether the service is on time, how far over or ahead, and when it will end. The clock
// starts at the first item put on the screens; each item's start is kept (per service, on
// this computer) so a restart does not lose it.

type Log = { start: number | null; at: Record<number, number> };

const key = (id: number | null) => `wp-run-of-show-${id ?? "new"}`;
const read = (id: number | null): Log => {
  try {
    const v = JSON.parse(localStorage.getItem(key(id)) ?? "null");
    if (v && typeof v === "object" && v.at) return v as Log;
  } catch {
    /* none kept */
  }
  return { start: null, at: {} };
};
const write = (id: number | null, l: Log) => {
  try {
    localStorage.setItem(key(id), JSON.stringify(l));
  } catch {
    /* storage unavailable: the clock still runs */
  }
};

const clock = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

/** Where the service stands against the plan, at `now`. Positive `drift`: behind (over). */
export function standing(items: ProgramItem[], log: Log, current: number | null, now: number) {
  const planned = (i: number) => (items[i] && items[i].kind !== "header" ? items[i].planned ?? 0 : 0);
  const total = items.reduce((t, _, i) => t + planned(i), 0);
  if (log.start == null || current == null || log.at[current] == null) return { total, started: false as const };
  const before = items.slice(0, current).reduce((t, _, i) => t + planned(i), 0);
  const into = (now - log.at[current]) / 1000;
  const late = (log.at[current] - log.start) / 1000 - before;
  // running past the current item's own length makes it later still
  const drift = late + Math.max(0, into - planned(current));
  const remaining = Math.max(0, planned(current) - into) + items.slice(current + 1).reduce((t, _, k) => t + planned(current + 1 + k), 0);
  return { total, started: true as const, drift, ends: now + remaining * 1000, into, item: current };
}

export function RunOfShow({ items, serviceId, liveIdx }: { items: ProgramItem[]; serviceId: number | null; liveIdx: number | null }) {
  const [log, setLog] = useState<Log>(() => read(serviceId));
  const [now, setNow] = useState(() => Date.now());
  // another service: its own clock. A new service just saved for the first time keeps the
  // clock it already started.
  const [shownFor, setShownFor] = useState(serviceId);
  if (shownFor !== serviceId) {
    setShownFor(serviceId);
    if (shownFor == null && log.start != null) write(serviceId, log);
    else setLog(read(serviceId));
  }
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 5000);
    return () => clearInterval(t);
  }, []);
  // an item going on the screens for the first time: its start is noted
  useEffect(() => {
    if (liveIdx == null || log.at[liveIdx] != null) return;
    const t = Date.now();
    const next = { start: log.start ?? t, at: { ...log.at, [liveIdx]: t } };
    setLog(next);
    write(serviceId, next);
    setNow(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveIdx]);
  const current = liveIdx ?? (Object.keys(log.at).length ? Math.max(...Object.keys(log.at).map(Number)) : null);
  const s = useMemo(() => standing(items, log, current, now), [items, log, current, now]);
  if (!s.total) return null;
  const restart = () => {
    const blank = { start: null, at: {} };
    setLog(blank);
    write(serviceId, blank);
  };
  if (!s.started) {
    return (
      <div className="ros ros--idle" role="status" aria-label="Run of show">
        <span>Planned {lengthText(s.total)}: the clock starts with the first item sent to Live.</span>
      </div>
    );
  }
  const mins = Math.round(s.drift / 60);
  const state = mins >= 5 ? "bad" : mins >= 2 ? "warn" : mins <= -2 ? "ahead" : "ok";
  const words = mins >= 1 ? `${lengthText(Math.round(s.drift / 60) * 60)} over` : mins <= -1 ? `${lengthText(-Math.round(s.drift / 60) * 60)} ahead` : "On time";
  const detail = items
    .map((it, i) => (it.kind === "header" || !it.planned ? null : `${String(i + 1).padStart(2, "0")} ${itemTitle(it)}: ${lengthText(it.planned)} planned${log.at[i] != null ? `, started ${clock(log.at[i])}` : ""}`))
    .filter(Boolean)
    .join("\n");
  return (
    <div className={`ros ros--${state}`} role="status" aria-label="Run of show" title={detail}>
      <strong>{words}</strong>
      <span>· ends ≈ {clock(s.ends)}</span>
      <button className="ros__reset" onClick={restart} title="Start the service clock again (from the next item sent to Live)" aria-label="Start the service clock again">
        <Icon name="reset" />
      </button>
    </div>
  );
}
