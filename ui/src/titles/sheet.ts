import type { Title } from "../api";

/** Where a title's list comes from: a file or a link, and which column fills which field. */
export interface SheetLink {
  at: string;
  heads: boolean;
  columns: (number | null)[];
}
const plain = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
// the headings people give these columns
const ALSO: Record<string, string[]> = { name: ["full name", "names", "speaker", "person", "member"], role: ["title", "position", "office", "job", "post", "duty"], church: ["society", "branch", "congregation", "circuit"] };

/** Columns by their headings, and the others in their order. */
export function guessSheet(at: string, cells: string[][], t: Pick<Title, "fields" | "pictures">): SheetLink {
  const head = (cells[0] ?? []).map(plain);
  const words = t.fields.map((_, i) => !t.pictures?.includes(i));
  const columns: (number | null)[] = t.fields.map((f, i) => {
    if (!words[i]) return null;
    const want = [plain(f), ...(ALSO[plain(f)] ?? [])];
    const c = want.map((w) => head.indexOf(w)).find((k) => k >= 0);
    return c ?? null;
  });
  const heads = columns.some((c) => c != null);
  // the others in their order; with headings, an unknown one is not guessed for a second field
  if (!heads) {
    let c = 0;
    words.forEach((w, i) => w && (columns[i] = c < head.length ? c++ : null));
  } else if (columns[0] == null && words[0]) columns[0] = head.findIndex((h, c) => !!h && !columns.includes(c));
  if (columns[0] === -1) columns[0] = null;
  return { at, heads, columns };
}

/** The list as the sheet has it. Photos, and scores that are not in the sheet, stay with
 *  their name. */
export function fromSheet(t: Pick<Title, "fields" | "numbers" | "rows">, cells: string[][], s: SheetLink): string[][] {
  const first = s.columns.findIndex((c) => c != null);
  if (first < 0) return [];
  return cells
    .slice(s.heads ? 1 : 0)
    .map((r) => t.fields.map((_, i) => (s.columns[i] == null ? null : (r[s.columns[i]!] ?? "").trim())))
    .filter((r) => r.some(Boolean))
    .map((r) => {
      const was = t.rows.find((o) => o[first] === r[first]);
      return r.map((v, i) => (v == null ? was?.[i] ?? (t.numbers?.includes(i) ? "0" : "") : t.numbers?.includes(i) ? v.replace(/\D.*$/, "").slice(0, 4) || "0" : v));
    });
}
/** "names.xlsx", or "Google Sheets" */
export const sheetName = (s: SheetLink) => (s.at.startsWith("https://docs.google.com/") ? "Google Sheets" : s.at.startsWith("https://") ? s.at.replace(/^https:\/\//, "").split("/")[0] : s.at.split(/[\\/]/).pop() || s.at);
