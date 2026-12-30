import { ACTION_NAMES, type Action, usePrefs } from "./ui/prefs";
import { useDismiss } from "./useDismiss";

// Every keyboard shortcut on one page (press ? in the service window). The Live keys are
// read from Settings → Keyboard, so the sheet shows what this computer is set to.

const keyName = (k: string) => (k === " " ? "Space" : k === "ArrowRight" ? "→" : k === "ArrowLeft" ? "←" : k === "ArrowUp" ? "↑" : k === "ArrowDown" ? "↓" : k === "Escape" ? "Esc" : k.length === 1 ? k.toUpperCase() : k);

function Keys({ k }: { k: string }) {
  return (
    <span className="ks__keys">
      {k.split(" / ").map((alt, i) => (
        <span key={i}>
          {i > 0 && <span className="ks__or">or</span>}
          {alt.split("+").map((p, j) => (
            <span key={j}>
              {j > 0 && "+"}
              <kbd>{p}</kbd>
            </span>
          ))}
        </span>
      ))}
    </span>
  );
}

export function ShortcutSheet({ onClose }: { onClose: () => void }) {
  const [prefs] = usePrefs();
  const dismiss = useDismiss<HTMLDivElement>(onClose);
  const live = (Object.keys(ACTION_NAMES) as Action[]).map((a) => [prefs.keys[a].filter((k) => prefs.singleLetter || !(k.length === 1 && /\p{L}/u.test(k))).map(keyName).join(" / "), ACTION_NAMES[a]] as [string, string]).filter(([k]) => k);
  const groups: [string, [string, string][]][] = [
    [
      "Going live",
      [
        ["F5", "Send what is in Preview to Live"],
        ["Shift+F5", "The same, behind the logo sweep"],
        ["→ / ↓ / PageDown", "Next slide, next item (from anywhere you are not typing)"],
        ["← / ↑ / PageUp", "Previous slide, previous item"],
        ["Ctrl+Z", "Undo the last change to the service order"],
        ["Ctrl+Y", "Do that change again"],
        ["Ctrl+Z", "On the Live monitor: undo the last item sent"],
        ["1 … 9", "Verse 1 … 9 of the live song (on the Live monitor)"],
      ],
    ],
    ["On the Live monitor (Settings → Keyboard)", live],
    [
      "Hymn numbers and scripture",
      [
        ["555 / MHB 12", "Typed anywhere: into the quick box"],
        ["Enter", "Into Preview"],
        ["Shift+Enter", "Straight onto the screens"],
        ["↑ / ↓", "Choose between songs with the same number"],
        ["Ctrl+G", "Go to the quick box"],
      ],
    ],
    [
      "Finding and moving around",
      [
        ["Ctrl+K", "Every command, by name"],
        ["Ctrl+F", "Search the songs"],
        ["F6", "The next pane (Shift+F6: the one before)"],
        ["Esc", "Leave a box, close a popup"],
        ["Ctrl+P", "Print the service order"],
        ["?", "This page"],
      ],
    ],
    [
      "The service order",
      [
        ["Double-click", "Send an item to Live"],
        ["Ctrl+click / Shift+click / Ctrl+A", "Choose several items"],
        ["Alt+↑ / Alt+↓", "Move the item up or down"],
        ["Delete", "Take it out of the service"],
      ],
    ],
    [
      "Ghanaian letters (any text box)",
      [
        ["Ctrl+Alt+E", "ɛ (with Shift: Ɛ)"],
        ["Ctrl+Alt+O", "ɔ (with Shift: Ɔ)"],
        ["Ctrl+Alt+N", "ŋ (with Shift: Ŋ)"],
        ["Ctrl+Alt+G / Ctrl+Alt+Z", "ɣ, ʒ"],
        ["Ctrl+Alt+'", "High tone é (after the letter)"],
        ["Ctrl+Alt+`", "Low tone è"],
        ["Ctrl+Alt+Shift+`", "Nasal ẽ"],
      ],
    ],
  ];
  return (
    <div className="wp-scrim">
      <div ref={dismiss} className="wp-dialog ks" role="dialog" aria-modal="true" aria-label="Keyboard shortcuts">
        <header className="wp-dialog__head">
          <h2>Keyboard shortcuts</h2>
          <button className="wp-btn wp-btn--quiet" onClick={onClose}>
            Close
          </button>
        </header>
        <div className="ks__grid">
          {groups.map(([title, rows]) => (
            <section key={title}>
              <h3>{title}</h3>
              <dl>
                {rows.map(([k, what]) => (
                  <div key={k + what} className="ks__row">
                    <dt>
                      <Keys k={k} />
                    </dt>
                    <dd>{what}</dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
        <p className="ks__foot">Change the Live keys in Settings → Keyboard. AltGr works as Ctrl+Alt.</p>
      </div>
    </div>
  );
}
