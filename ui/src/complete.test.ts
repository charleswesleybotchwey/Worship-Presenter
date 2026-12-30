import { describe, expect, it } from "vitest";
import { booksFor, isReference, restOf, songFor, toChapter, type BookName } from "./complete";

const b = (no: number, name: string, short: string[] = [], also: string[] = []): BookName => ({ no, name, short, also, chapters: 1 });
const BOOKS = [b(6, "Joshua", ["Jos"]), b(18, "Job", ["Jb"]), b(19, "Psalms", ["Ps", "Psalm"]), b(43, "John", ["Jn"], ["Yohane"]), b(46, "1 Corinthians", ["1 Cor"]), b(47, "2 Corinthians", ["2 Cor"]), b(50, "Philippians", ["Phil", "Php"]), b(1, "Genesis", ["Gen"], ["Gyɛnɛsis"])];
const first = (t: string) => booksFor(t, BOOKS)[0]?.name;

describe("completing a book", () => {
  it("takes the one read most, by any of its names", () => {
    expect(first("j")).toBe("John");
    expect(first("jos")).toBe("Joshua");
    expect(first("yo")).toBe("Yohane");
    expect(first("gyen")).toBe("Gyɛnɛsis");
    expect(first("1co")).toBe("1 Corinthians");
    expect(booksFor("cor", BOOKS).map((x) => x.name)).toEqual(["1 Corinthians", "2 Corinthians"]);
    expect(first("jn")).toBe("John");
    expect(first("living water")).toBeUndefined();
    expect(first("50")).toBeUndefined();
  });
  it("fills the rest in, whatever the keyboard has", () => {
    expect(restOf("jo", "John")).toBe("hn");
    expect(restOf("gyen", "Gyɛnɛsis")).toBe("ɛsis");
    expect(restOf("John", "John")).toBe("");
    expect(restOf("x", "John")).toBe("");
  });
  it("a chapter after the letters makes the book whole, but a hymnbook's code stays", () => {
    expect(toChapter("jo3", BOOKS)).toBe("John 3");
    expect(toChapter("jn 3", BOOKS)).toBe("John 3");
    expect(toChapter("1 cor 1", BOOKS)).toBe("1 Corinthians 1");
    expect(toChapter("cor 1", BOOKS)).toBeNull();
    expect(toChapter("PH 5", BOOKS, ["PH", "MHB"])).toBeNull();
    expect(toChapter("MHB 5", BOOKS)).toBeNull();
    expect(toChapter("John 31", BOOKS)).toBeNull();
    expect(toChapter("5", BOOKS)).toBeNull();
    expect(toChapter("1co", BOOKS)).toBe("1 co");
    expect(toChapter("50a", BOOKS)).toBeNull();
    expect(isReference("John 3:16", BOOKS)).toBe(true);
    expect(isReference("MHB 1", BOOKS)).toBe(false);
    expect(isReference("10000 reasons", BOOKS)).toBe(false);
  });
  it("a song by its title, else its first line", () => {
    const songs = [{ title: "MHB 50", first_line: "Come, let us join" }, { title: "Come, Thou fount", first_line: "x" }];
    expect(songFor("come", songs)!.full).toBe("Come, Thou fount");
    expect(songFor("come, let", songs)!.full).toBe("Come, let us join");
    expect(songFor("c", songs)).toBeNull();
  });
});
