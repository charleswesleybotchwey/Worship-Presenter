import { useEffect, useState } from "react";
import { inTauri } from "./api";

// One bar for the app's long jobs: what is happening, and how far along when that is known
// (imports, downloads, backups, packages, the update, and anything the app is still busy
// with after a moment).

export interface Job {
  id: string;
  label: string;
  done: number;
  /** 0: how far is not known (the bar moves to show it is working). */
  total: number;
}

const jobs = new Map<string, Job>();
const subs = new Set<() => void>();
const changed = () => subs.forEach((f) => f());
let seq = 0;

/** The jobs now (for tests). */
export const jobsNow = () => [...jobs.values()];

/** A job started here in the interface. */
export function startJob(label: string) {
  const id = `ui-${++seq}`;
  jobs.set(id, { id, label, done: 0, total: 0 });
  changed();
  return {
    says: (l: string) => (jobs.has(id) && jobs.set(id, { ...jobs.get(id)!, label: l, done: 0, total: 0 }), changed()),
    at: (done: number, total: number) => (jobs.has(id) && jobs.set(id, { ...jobs.get(id)!, done, total }), changed()),
    end: () => (jobs.delete(id), changed()),
  };
}

/** Shows "Working…" when `p` takes longer than a moment. */
export async function busy<T>(p: Promise<T>, label = "Working…"): Promise<T> {
  let job: ReturnType<typeof startJob> | null = null;
  const t = setTimeout(() => (job = startJob(label)), 1500);
  try {
    return await p;
  } finally {
    clearTimeout(t);
    (job as ReturnType<typeof startJob> | null)?.end();
  }
}

// the app's own jobs (Rust), as they report
if (inTauri) {
  void import("@tauri-apps/api/event").then(({ listen }) =>
    listen<{ id: number; label: string; done: number; total: number; end: boolean }>("progress", (e) => {
      const id = `app-${e.payload.id}`;
      if (e.payload.end) jobs.delete(id);
      else jobs.set(id, { id, label: e.payload.label, done: e.payload.done, total: e.payload.total });
      changed();
    }),
  );
}

function fmt(j: Job) {
  if (!j.total) return "";
  // bytes: in MB; items: "12 of 500"
  if (j.total > 100_000) return `${(j.done / 1_048_576).toFixed(0)} of ${(j.total / 1_048_576).toFixed(0)} MB`;
  return `${j.done} of ${j.total}`;
}

export function ProgressHost() {
  const [, tick] = useState(0);
  useEffect(() => {
    const f = () => tick((n) => n + 1);
    subs.add(f);
    return () => void subs.delete(f);
  }, []);
  // the app's jobs before "Working…", newest first
  const all = [...jobs.values()].sort((a, b) => Number(b.id.startsWith("app-")) - Number(a.id.startsWith("app-")));
  const j = all[0];
  if (!j) return null;
  const pct = j.total ? Math.min(100, Math.round((j.done / j.total) * 100)) : null;
  return (
    <div className="wp-progress" role="progressbar" aria-label={j.label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct ?? undefined}>
      <div className="wp-progress__text">
        <span className="wp-progress__label">{j.label}</span>
        {pct != null && (
          <span className="wp-progress__num">
            {fmt(j)} · {pct}%
          </span>
        )}
        {all.length > 1 && <span className="wp-progress__more">and {all.length - 1} more</span>}
      </div>
      <div className={`wp-progress__track ${pct == null ? "is-unknown" : ""}`}>
        <div className="wp-progress__fill" style={pct == null ? undefined : { width: `${pct}%` }} />
      </div>
    </div>
  );
}
