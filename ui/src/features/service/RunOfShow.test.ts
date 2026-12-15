import { describe, expect, it } from "vitest";
import type { ProgramItem } from "../../api";
import { standing } from "./RunOfShow";

const song = (title: string, planned: number): ProgramItem => ({ kind: "song", song_id: 1, title, planned });
const items: ProgramItem[] = [song("Opening", 240), { kind: "header", title: "Word" }, { kind: "scripture", reference: "Jn 3:16", versions: ["KJV"], planned: 180 }, song("Closing", 300)];
const min = 60_000;
const t0 = Date.UTC(2026, 11, 20, 9, 0);

describe("the run of show", () => {
  it("adds up the plan and waits for the first Go live", () => {
    expect(standing(items, { start: null, at: {} }, null, t0)).toEqual({ total: 720, started: false });
  });

  it("is on time when each item starts when planned", () => {
    const s = standing(items, { start: t0, at: { 0: t0, 2: t0 + 4 * min } }, 2, t0 + 5 * min);
    expect(s.started && Math.round(s.drift)).toBe(0);
    // 2 min left of the reading, then 5 for the closing song
    expect(s.started && s.ends).toBe(t0 + 12 * min);
  });

  it("is over when an item starts late, and later still when it runs past its length", () => {
    const late = standing(items, { start: t0, at: { 0: t0, 2: t0 + 10 * min } }, 2, t0 + 11 * min);
    expect(late.started && late.drift / 60).toBe(6);
    const past = standing(items, { start: t0, at: { 0: t0, 2: t0 + 10 * min } }, 2, t0 + 15 * min);
    expect(past.started && past.drift / 60).toBe(8); // 6 late + 2 past its 3 minutes
    expect(past.started && past.ends).toBe(t0 + 20 * min);
  });

  it("is ahead when items start early", () => {
    const s = standing(items, { start: t0, at: { 0: t0, 2: t0 + 1 * min } }, 2, t0 + 1 * min);
    expect(s.started && s.drift / 60).toBe(-3);
  });
});
