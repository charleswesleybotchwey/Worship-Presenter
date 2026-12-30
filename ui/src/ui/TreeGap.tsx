import { Gap } from "./Gap";

// The folders beside a library list (songs, Bibles, themes): one width for all three.

const KEY = "wp-folders";
const root = document.documentElement;
const set = (w: number | null) => (w ? root.style.setProperty("--lt-tree", `${w}px`) : root.style.removeProperty("--lt-tree"));
const kept = () => Number(localStorage.getItem(KEY)) || null;
set(kept());

export function TreeGap() {
  return (
    <Gap
      axis="x"
      label="Resize the folders"
      show={(v) => set(v ? (v as { w: number }).w : kept())}
      keep={(v) => {
        const { w } = v as { w: number };
        localStorage.setItem(KEY, String(w));
        set(w);
      }}
      back={() => (localStorage.removeItem(KEY), set(null))}
      begin={() => {
        const tree = document.querySelector<HTMLElement>(".lt-tree");
        const from = tree?.getBoundingClientRect().width ?? 240;
        const most = (tree?.parentElement?.clientWidth ?? 1000) * 0.5;
        return (d) => ({ w: Math.round(Math.max(150, Math.min(most, from + d))) });
      }}
    />
  );
}
