import { useEffect, useState } from "react";
import { api } from "./api";
import { Icon } from "./Icon";

// First run: the few things a new church does before its first service, each ticked off by
// itself as it gets done. Gone for good once closed or once everything is done (a library
// that is already set up never sees it).

const KEY = "wp-getting-started";
const closedBefore = () => {
  try {
    return localStorage.getItem(KEY) === "closed";
  } catch {
    return false;
  }
};
const close = () => {
  try {
    localStorage.setItem(KEY, "closed");
  } catch {
    /* storage unavailable: it closes for now */
  }
};

export type Step = "screen" | "songs" | "bible" | "live";

export function GettingStarted({ wentLive, onDo }: { wentLive: boolean; onDo: (step: Step) => void }) {
  const [shut, setShut] = useState(closedBefore);
  const [done, setDone] = useState<Record<Step, boolean> | null>(null);
  const [firstLook, setFirstLook] = useState<boolean | null>(null);
  useEffect(() => {
    if (shut) return;
    let on = true;
    const look = () =>
      Promise.all([api.outputConfigs().catch(() => []), api.songTree().catch(() => ({ all: 0 })), api.versions().catch(() => [])]).then(([outs, tree, bibles]) => {
        if (!on) return;
        const d = {
          screen: outs.some((o) => o.display_index != null || !!o.display_name || !!o.ndi),
          songs: tree.all > 0,
          bible: bibles.length > 0,
          live: false,
        };
        setDone((x) => ({ ...d, live: x?.live ?? false }));
        // a library set up before this panel existed: never shown
        setFirstLook((f) => (f == null ? !(d.screen && d.songs && d.bible) : f));
      });
    void look();
    const t = setInterval(look, 3000);
    return () => ((on = false), clearInterval(t));
  }, [shut]);
  useEffect(() => {
    if (wentLive) setDone((d) => (d ? { ...d, live: true } : d));
  }, [wentLive]);
  if (shut || !done || !firstLook) return null;
  const steps: [Step, string, string, string][] = [
    ["screen", "Choose the projector or TV", "Which monitor the congregation sees (or an NDI stream).", "Set up a screen"],
    ["songs", "Bring in your songs", "From EasyWorship, ProPresenter, OpenLyrics, Word or text files.", "Import songs"],
    ["bible", "Add a Bible", "Download one, or import the Bibles you already have.", "Add a Bible"],
    ["live", "Put a song on the screen", "Press Go live to switch the screens on, then double-click a song and press F5. Arrows move through the verses.", "Show me"],
  ];
  const left = steps.filter(([k]) => !done[k]).length;
  const finish = () => (close(), setShut(true));
  return (
    <aside className="gs" aria-label="Getting started">
      <header className="gs__head">
        <strong>{left ? "Getting ready for your first service" : "Ready for Sunday"}</strong>
        <span className="gs__count">{steps.length - left} of {steps.length}</span>
        <button className="wp-icon-btn" aria-label="Close getting started" title={left ? "I'll do this later (it will not come back)" : "Close"} onClick={finish}>
          <Icon name="close" />
        </button>
      </header>
      <ol className="gs__steps">
        {steps.map(([k, title, about, action]) => (
          <li key={k} className={done[k] ? "is-done" : ""}>
            <span className="gs__tick" aria-label={done[k] ? "done" : "to do"}>
              {done[k] ? <Icon name="check" /> : ""}
            </span>
            <div>
              <strong>{title}</strong>
              {!done[k] && <p>{about}</p>}
            </div>
            {!done[k] && (
              <button className="wp-btn" onClick={() => onDo(k)}>
                {action}
              </button>
            )}
          </li>
        ))}
      </ol>
      {!left && (
        <div className="gs__foot">
          <span>Press ? any time for the keyboard shortcuts, and run Tools → Check before the service on Sunday morning.</span>
          <button className="wp-btn wp-btn--primary" onClick={finish}>
            Done
          </button>
        </div>
      )}
    </aside>
  );
}
