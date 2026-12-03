import { describe, expect, it } from "vitest";
import { nextMedia, setMediaQueue } from "./mediaQueue";
import { parseTime } from "../features/editors/CueEditor";
import type { MediaItem } from "../api";

const m = (id: number, kind: MediaItem["kind"] = "video", missing = false) => ({ id, kind, missing, title: `M${id}`, path: "", duration_ms: 1000, width: null, height: null, thumb: null, tags: null, bytes: 0 }) as MediaItem;

describe("media playlists and cues", () => {
  it("plays through the list it came from, skipping pictures and missing files", () => {
    setMediaQueue([m(1), m(2, "image"), m(3, "video", true), m(4)]);
    expect(nextMedia(1)?.id).toBe(4);
    expect(nextMedia(4)).toBeNull();
    expect(nextMedia(9)).toBeNull();
  });
  it("reads trim times", () => {
    expect(parseTime("1:05.5")).toBe(65_500);
    expect(parseTime("12")).toBe(12_000);
    expect(parseTime("soon")).toBeNull();
  });
});
