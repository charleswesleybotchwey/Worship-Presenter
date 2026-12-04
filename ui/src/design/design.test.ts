import { describe, expect, it } from "vitest";
import { fromReflow, toReflow } from "../features/editors/AnnouncementEditor";
import { newObject, restack, tidy } from "./objects";
import type { DeckSlide } from "../api";

describe("slide editor", () => {
  const slides: DeckSlide[] = [
    { kind: "text", title: "Welcome", body: "We are glad you are here.", image: null, seconds: 8 },
    { kind: "picture", title: "Map", body: "", image: "images/map.png", seconds: null },
    { kind: "text", title: "This week", body: "Bible study Wednesday", image: null, seconds: null },
  ];
  it("reflows text slides and keeps the others where they are", () => {
    const t = toReflow(slides);
    expect(t).toBe("# Welcome\nWe are glad you are here.\n\n[Picture slide 2: Map]\n\n# This week\nBible study Wednesday");
    const back = fromReflow(t.replace("Bible study Wednesday", "Bible study Wednesday\n\n# Prayer\nFriday 6:30 pm"), slides);
    expect(back.map((s) => s.title)).toEqual(["Welcome", "Map", "This week", "Prayer"]);
    expect(back[0].seconds).toBe(8);
    expect(back[1].image).toBe("images/map.png");
    expect(back[3].body).toBe("Friday 6:30 pm");
  });
  it("keeps a picture slide whose line was deleted", () => {
    const back = fromReflow("# Welcome\nWe are glad you are here.", slides);
    expect(back.map((s) => s.title)).toEqual(["Welcome", "Map"]);
  });
  it("keeps objects on the slide and restacks them", () => {
    expect(tidy({ ...newObject("shape"), x: 500, w: 0 }).x).toBe(98);
    const [a, b, c] = [newObject("text"), newObject("shape"), newObject("image")];
    expect(restack([a, b, c], a.id, "front").map((o) => o.id)).toEqual([b.id, c.id, a.id]);
    expect(restack([a, b, c], c.id, -1).map((o) => o.id)).toEqual([a.id, c.id, b.id]);
  });
});
