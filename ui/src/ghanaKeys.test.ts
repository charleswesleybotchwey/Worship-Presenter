import { describe, expect, it } from "vitest";
import { ghanaianKey, keyFor } from "./ghanaKeys";

const k = (code: string, more: Partial<{ shiftKey: boolean; ctrlKey: boolean; altKey: boolean; altGraph: boolean }> = {}) =>
  ghanaianKey({ code, ctrlKey: true, altKey: true, shiftKey: false, metaKey: false, ...more });

describe("Ghanaian letters from the keyboard", () => {
  it("types ɛ ɔ ŋ ɣ ʒ and their capitals", () => {
    expect([k("KeyE"), k("KeyO"), k("KeyN"), k("KeyG"), k("KeyZ")]).toEqual(["ɛ", "ɔ", "ŋ", "ɣ", "ʒ"]);
    expect([k("KeyE", { shiftKey: true }), k("KeyO", { shiftKey: true }), k("KeyN", { shiftKey: true })]).toEqual(["Ɛ", "Ɔ", "Ŋ"]);
    expect(k("KeyE", { ctrlKey: false, altKey: false, altGraph: true })).toBe("ɛ");
  });
  it("adds tone marks to the letter before", () => {
    expect(("e" + k("Quote")).normalize("NFC")).toBe("é");
    expect(("o" + k("Backquote")).normalize("NFC")).toBe("ò");
    expect(("a" + k("Backquote", { shiftKey: true })).normalize("NFC")).toBe("ã");
  });
  it("leaves every other key alone", () => {
    expect(k("KeyA")).toBeNull();
    expect(k("KeyE", { altKey: false })).toBeNull();
    expect(k("KeyE", { ctrlKey: false })).toBeNull();
  });
  it("names the keys for tooltips", () => {
    expect(keyFor("ɔ")).toBe("Ctrl+Alt+O");
    expect(keyFor("Ŋ")).toBe("Ctrl+Alt+Shift+N");
  });
});
