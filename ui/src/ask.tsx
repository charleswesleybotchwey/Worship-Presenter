import { useEffect, useRef, useState } from "react";

// The app's own question boxes, in place of Windows' plain ones ("localhost says…"): the
// same look as the rest of the app, Enter to answer, Esc to cancel.

type Req =
  | { kind: "yes"; message: string; yes: string; no: string; danger: boolean; done: (v: boolean) => void }
  | { kind: "text"; message: string; value: string; ok: string; done: (v: string | null) => void }
  | { kind: "tell"; message: string; done: () => void };

let push: ((r: Req) => void) | null = null;
const waiting: Req[] = [];

function open(r: Req) {
  if (push) push(r);
  else waiting.push(r);
}

/** A yes/no question. Words such as "Delete" or "Remove" make the yes button red. */
export function askYes(message: string, opts: { yes?: string; no?: string; danger?: boolean } = {}): Promise<boolean> {
  const yes = opts.yes ?? guessYes(message);
  return new Promise((done) => open({ kind: "yes", message, yes, no: opts.no ?? "Cancel", danger: opts.danger ?? /^(delete|remove|reset|switch|close|leave|discard)/i.test(yes), done }));
}

/** A question answered with a few words (null: cancelled). */
export function askText(message: string, value = "", opts: { ok?: string } = {}): Promise<string | null> {
  return new Promise((done) => open({ kind: "text", message, value, ok: opts.ok ?? "OK", done }));
}

/** A message with an OK button. */
export function tell(message: string): Promise<void> {
  return new Promise((done) => open({ kind: "tell", message, done }));
}

/** The yes button says what will happen: "Delete", "Remove", "Close"… taken from the question. */
function guessYes(message: string): string {
  const m = message.match(/^(Delete|Remove|Reset|Switch|Close|Leave|Install|Use|Re-colour|Continue|Replace)\b/i) ?? message.match(/\b(Delete|Remove|Switch|Install|Restore|Close|Leave)\b[^.?]*\?\s*$/i);
  if (!m) return "OK";
  const w = m[1];
  return w[0].toUpperCase() + w.slice(1).toLowerCase();
}

/** Put once in each window that asks questions. */
export function DialogHost() {
  const [queue, setQueue] = useState<Req[]>([]);
  useEffect(() => {
    push = (r) => setQueue((q) => [...q, r]);
    if (waiting.length) setQueue((q) => [...q, ...waiting.splice(0)]);
    return () => {
      push = null;
    };
  }, []);
  const cur = queue[0];
  if (!cur) return null;
  const finish = (fn: () => void) => (setQueue((q) => q.slice(1)), fn());
  return <AskBox key={queue.length + cur.message} req={cur} finish={finish} />;
}

function AskBox({ req, finish }: { req: Req; finish: (fn: () => void) => void }) {
  const [text, setText] = useState(req.kind === "text" ? req.value : "");
  const input = useRef<HTMLInputElement>(null);
  const yesBtn = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (req.kind === "text") (input.current?.focus(), input.current?.select());
    else yesBtn.current?.focus();
  }, [req]);
  const cancel = () => finish(() => (req.kind === "yes" ? req.done(false) : req.kind === "text" ? req.done(null) : req.done()));
  const accept = () => finish(() => (req.kind === "yes" ? req.done(true) : req.kind === "text" ? req.done(text) : req.done()));
  const lines = req.message.split(/\n+/);
  return (
    <div
      className="wp-scrim ask-scrim"
      onMouseDown={(e) => e.target === e.currentTarget && cancel()}
      onKeyDown={(e) => {
        if (e.key === "Escape") (e.preventDefault(), e.stopPropagation(), cancel());
        if (e.key === "Enter" && !(e.target instanceof HTMLButtonElement)) (e.preventDefault(), e.stopPropagation(), accept());
      }}
    >
      <div className="wp-dialog ask" role="dialog" aria-modal="true" aria-label={lines[0]}>
        <div className="ask__body">
          {lines.map((l, i) => (
            <p key={i} className={i === 0 ? "ask__lead" : "ask__more"}>
              {l}
            </p>
          ))}
          {req.kind === "text" && <input ref={input} className="ask__input" value={text} onChange={(e) => setText(e.target.value)} aria-label={lines[0]} />}
        </div>
        <footer className="ask__foot">
          {req.kind !== "tell" && (
            <button className="wp-btn" onClick={cancel}>
              {req.kind === "yes" ? req.no : "Cancel"}
            </button>
          )}
          <button ref={yesBtn} className={`wp-btn ${req.kind === "yes" && req.danger ? "wp-btn--danger" : "wp-btn--primary"}`} onClick={accept}>
            {req.kind === "yes" ? req.yes : req.kind === "text" ? req.ok : "OK"}
          </button>
        </footer>
      </div>
    </div>
  );
}
