import { describe, expect, it, vi } from "vitest";
import { busy, jobsNow, startJob } from "./progress";

describe("the progress bar's jobs", () => {
  it("a quick call shows nothing; a slow one shows Working… until it ends", async () => {
    vi.useFakeTimers();
    expect(await busy(Promise.resolve(5))).toBe(5);
    expect(jobsNow()).toHaveLength(0);
    let release!: (v: number) => void;
    const slow = busy(new Promise<number>((r) => (release = r)), "Importing");
    vi.advanceTimersByTime(1600);
    expect(jobsNow().map((j) => j.label)).toEqual(["Importing"]);
    release(1);
    await slow;
    expect(jobsNow()).toHaveLength(0);
    vi.useRealTimers();
  });

  it("a job reports how far along it is", () => {
    const j = startJob("Adding the media files");
    j.at(3, 10);
    expect(jobsNow()[0]).toMatchObject({ done: 3, total: 10 });
    j.end();
    expect(jobsNow()).toHaveLength(0);
  });
});
