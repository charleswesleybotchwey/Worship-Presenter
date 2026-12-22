import { describe, expect, it } from "vitest";
import { bitrate, sourceState } from "./StreamMonitor";

const s = { source: "stream", name: "Stream", seconds: 60, fps: 30, captured: 1, sent: 1800, process_ms: 3, connections: 1, width: 1920, height: 1080 };

describe("stream monitor", () => {
  it("says who receives an output, and when it is slow", () => {
    expect(sourceState(s, 30)).toEqual({ tone: "ok", text: "Received by 1 program" });
    expect(sourceState({ ...s, connections: 2 }, null).text).toBe("Received by 2 programs");
    expect(sourceState(s, 12)).toEqual({ tone: "bad", text: "Slow: 12 of 30 pictures a second" });
    // one picture a second is by design while nobody receives it, not slow
    expect(sourceState({ ...s, connections: 0 }, 1)).toEqual({ tone: "warn", text: "Nothing is receiving it" });
    expect(sourceState({ ...s, width: 0 }, null).text).toBe("No picture yet");
  });
  it("reads the live stream's speed", () => {
    expect(bitrate("frame=  930 fps= 30 bitrate=4421.6kbits/s speed=1x")).toBe("4.4 Mbit/s");
    expect(bitrate("")).toBeNull();
  });
});
