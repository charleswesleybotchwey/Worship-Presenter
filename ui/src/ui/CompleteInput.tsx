import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from "react";
import { restOf } from "../complete";

/** A box that fills in the rest of what is being typed. The rest is selected, so typing on
 *  replaces it; Tab, End or the right arrow keeps it. Taking letters away never fills in. */
export const CompleteInput = forwardRef<
  HTMLInputElement,
  Omit<React.InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "onKeyDown"> & {
    value: string;
    /** the whole of what it may become */
    fill: string | null | undefined;
    onValue: (typed: string, was: string) => void;
    /** `full`: what is typed with the rest filled in */
    onKey?: (e: React.KeyboardEvent<HTMLInputElement>, full: string) => void;
    /** what the box says now, the rest with it */
    onFull?: (full: string) => void;
    /** leaving the box keeps what was filled in (otherwise it goes) */
    keeps?: boolean;
  }
>(function CompleteInput({ value, fill, onValue, onKey, onFull, keeps, onBlur, ...more }, out) {
  const me = useRef<HTMLInputElement>(null);
  useImperativeHandle(out, () => me.current!);
  const [adding, setAdding] = useState(false);
  const rest = adding ? restOf(value, fill) : "";
  const full = rest ? fill! : value;
  useLayoutEffect(() => {
    if (rest && document.activeElement === me.current) me.current!.setSelectionRange(value.length, value.length + rest.length);
  }, [value, rest]);
  useEffect(() => onFull?.(full), [full]); // eslint-disable-line react-hooks/exhaustive-deps
  const keep = () => (setAdding(false), onValue(full, value));
  return (
    <input
      {...more}
      ref={me}
      autoComplete="off"
      spellCheck={false}
      value={value + rest}
      onChange={(e) => {
        const how = e.nativeEvent as InputEvent;
        const t = e.target.value;
        setAdding(!!how.inputType?.startsWith("insert") && !how.isComposing && e.target.selectionStart === t.length);
        onValue(t, value);
      }}
      onKeyDown={(e) => {
        if (rest && !e.shiftKey && !e.ctrlKey && !e.altKey && ["Tab", "ArrowRight", "End"].includes(e.key)) {
          e.preventDefault();
          e.stopPropagation();
          return keep();
        }
        onKey?.(e, full);
      }}
      onBlur={(e) => {
        if (rest && keeps) keep();
        else setAdding(false);
        onBlur?.(e);
      }}
    />
  );
});
