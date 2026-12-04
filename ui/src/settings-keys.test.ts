// @ts-nocheck: reads the Rust source with Node, outside the app
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// The app stores only the settings it knows (src-tauri SETTINGS); the browser stand-in takes
// any. A key the interface saves but the app does not know fails silently in the real app.
const here = __dirname;
const files = (d: string): string[] => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? files(join(d, f)) : /\.tsx?$/.test(f) && !/mock|\.test\./.test(f) ? [join(d, f)] : []));

describe("settings the interface saves", () => {
  it("are all known to the app", () => {
    const lib = readFileSync(join(here, "../../src-tauri/src/lib.rs"), "utf8");
    const allowed = new Set([...lib.match(/const SETTINGS: &\[&str\] = &\[([\s\S]*?)\];/)![1].matchAll(/"([a-z_]+)"/g)].map((m) => m[1]));
    const src = files(here).map((f) => readFileSync(f, "utf8")).join("\n");
    const consts = Object.fromEntries([...src.matchAll(/const ([A-Z_]+_KEY) = "([a-z_]+)"/g)].map((m) => [m[1], m[2]]));
    const used = new Set([...src.matchAll(/setSetting\(\s*(?:"([a-z_]+)"|([A-Z_]+_KEY))/g)].map((m) => m[1] ?? consts[m[2]]));
    expect([...used].filter((k) => !allowed.has(k))).toEqual([]);
  });
});
