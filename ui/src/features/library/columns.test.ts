import { describe, expect, it } from "vitest";
import { readColumns, songGrid } from "./columns";

describe("the song list's columns", () => {
  it("shows all but the ones hidden, and always the title", () => {
    expect(readColumns(null)).toHaveLength(6);
    expect(readColumns('["copyright","author","title"]')).toEqual(["number", "title", "first_line", "langs"]);
    expect(readColumns("rubbish")).toHaveLength(6);
  });
  it("gives each shown column its width", () => {
    expect(songGrid(["title"])).toBe("minmax(120px, 1.1fr)");
    expect(songGrid(["number", "title"]).startsWith("100px ")).toBe(true);
  });
});
