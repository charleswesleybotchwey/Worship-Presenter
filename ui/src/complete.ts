// Completing what is typed: a Bible book after a letter or two, a song by its title or first
// line. Letters that a keyboard lacks count as their plain ones (ɛ = e, ɔ = o).

export interface BookName {
  no: number;
  name: string;
  short: string[];
  also: string[];
  chapters: number | null;
}

/** One plain letter for each letter, so that places in the text stay the same. */
export const plain = (s: string) =>
  Array.from(s, (c) => ({ ɛ: "e", ɔ: "o", ŋ: "n", "’": "'", "‘": "'" })[c.toLowerCase()] ?? (c.normalize("NFD")[0] ?? c).toLowerCase()).join("");

/** What is missing of `full` after `typed`; "" when `full` does not begin with it. */
export function restOf(typed: string, full: string | null | undefined): string {
  if (!typed || !full || full.length !== Array.from(full).length || typed.length >= full.length) return "";
  return plain(full).startsWith(plain(typed)) && full.slice(typed.length).trim() ? full.slice(typed.length) : "";
}

// among the books that begin alike, the ones read most come first (j: John, not Joshua)
const READ_MOST = [43, 19, 40, 45, 1, 23, 20, 42, 46, 49, 50, 58, 59, 44, 41, 2, 66, 24, 5, 6, 60, 51, 27, 21];
const often = (no: number) => (READ_MOST.includes(no) ? READ_MOST.indexOf(no) : 100 + no);
const tight = (s: string) => plain(s).replace(/[\s.]+/g, "");

/** The books `typed` may be the beginning of, best first, each by the name it matched. */
export function booksFor(typed: string, books: BookName[]): { book: BookName; name: string }[] {
  const t = tight(typed);
  if (!t || /^\d*$/.test(t) || !/^[1-4]?\p{L}+$/u.test(t)) return [];
  const out: { book: BookName; name: string; rank: number }[] = [];
  for (const book of books) {
    const names = [book.name, ...book.also];
    const whole = names.find((n) => tight(n) === t);
    const starts = names.find((n) => tight(n).startsWith(t));
    if (whole) out.push({ book, name: whole, rank: -2000 + often(book.no) });
    else if (book.short.some((s) => tight(s) === t)) out.push({ book, name: starts ?? book.name, rank: -1000 + often(book.no) });
    else if (starts) out.push({ book, name: starts, rank: often(book.no) });
    // "cor": 1 and 2 Corinthians
    else if (t.length > 1 && /^\d/.test(tight(book.name)) && tight(book.name).slice(1).startsWith(t)) out.push({ book, name: book.name, rank: 1000 + book.no });
  }
  return out.sort((a, b) => a.rank - b.rank);
}

/** A chapter typed straight after the letters: "jn3", "joh 3" become "John 3"; "1co" gets its
 *  space. `now` is the text with its new last letter. Null: it stays as typed. */
export function toChapter(now: string, books: BookName[], notBooks: string[] = []): string | null {
  const joined = /^([1-4])(\p{L}{2})$/u.exec(now);
  if (joined) return booksFor(now, books).length ? `${joined[1]} ${joined[2]}` : null;
  const m = /^(\s*[1-4]?\s*\p{L}[\p{L}\s.]*?)\s*(\d)$/u.exec(now);
  if (!m || notBooks.some((c) => tight(c) === tight(m[1]))) return null;
  const b = booksFor(m[1], books)[0];
  return b && !/^\d/.test(m[1].trim()) && /^\d/.test(b.name) ? null : b ? `${b.name} ${m[2]}` : null;
}

/** Is a reference being typed: a book and a figure after it. */
export function isReference(typed: string, books: BookName[]): boolean {
  const m = /^\s*([1-4]?\s*\p{L}[\p{L}\s.]*?)\s*\d/u.exec(typed);
  return !!m && booksFor(m[1], books).length > 0;
}

/** The first song whose title, else first line, begins with what is typed. */
export function songFor<T extends { title: string; first_line?: string | null }>(typed: string, songs: T[]): { song: T; full: string } | null {
  if (typed.trim().length < 2) return null;
  for (const of of [(s: T) => s.title, (s: T) => s.first_line]) {
    const song = songs.find((s) => plain(of(s) ?? "").startsWith(plain(typed)));
    if (song) return { song, full: of(song)! };
  }
  return null;
}
