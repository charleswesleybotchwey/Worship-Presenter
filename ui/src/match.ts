// Forgiving matching for the app's short lists (commands, fonts, Bibles to download), as the
// library's search: Ghanaian letters typed plainly (ɛ as e, ɔ as o), accents ignored, words
// in any order, each word the start of a word (or a slip away from one).

export function fold(s: string): string {
  return s
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/ɛ/g, "e")
    .replace(/ɔ/g, "o")
    .replace(/ŋ/g, "n")
    .replace(/ɣ/g, "g")
    .replace(/ʒ/g, "z")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/** Letters added, dropped, changed or two swapped side by side. */
export function distance(a: string, b: string): number {
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  return d[a.length][b.length];
}

const allowed = (n: number) => (n <= 3 ? 0 : n <= 6 ? 1 : 2);

/** How well `text` answers `typed`: null when it doesn't; lower is better (0 it begins
 *  with it, 1 the words as a phrase, 2 every word begins a word, 3 with slips). */
export function rank(text: string, typed: string): number | null {
  const q = fold(typed);
  if (!q) return 0;
  const t = fold(text);
  if (t.startsWith(q)) return 0;
  if (` ${t} `.includes(` ${q} `)) return 1;
  const words = t.split(" ");
  let slips = false;
  for (const w of q.split(" ")) {
    if (words.some((x) => x.startsWith(w))) continue;
    const most = allowed(w.length);
    if (!most || !words.some((x) => Math.min(distance(w, x), distance(w, x.slice(0, w.length))) <= most)) return null;
    slips = true;
  }
  return slips ? 3 : 2;
}

/** The items that answer `typed`, best first (in their own order within each rank). */
export function find<T>(items: T[], typed: string, text: (x: T) => string): T[] {
  if (!typed.trim()) return items;
  return items
    .map((x, i) => ({ x, i, r: rank(text(x), typed) }))
    .filter((e) => e.r !== null)
    .sort((a, b) => a.r! - b.r! || a.i - b.i)
    .map((e) => e.x);
}
