import type { SlideData, ThemeKind } from "./types";

/** Sample words for a theme's picture, by kind (a scripture theme shows a verse…). */
export const SAMPLE: Record<string, SlideData> = {
  song: { primary: ["O for a thousand tongues to sing", "My great Redeemer’s praise,"], second: ["Meenya ngyiramá apem matow ndwom", "Meyi mo Pomfò ayɛw,"], title: "MHB 1", section: "Verse 1", first: true, last: false },
  chorus: { primary: ["This is my story, this is my song,", "Praising my Saviour all the day long."], second: [], title: "MHB 422", section: "Chorus", first: false, last: false },
  scripture: { primary: ["For God so loved the world that He gave His only begotten Son"], second: [], reference: "John 3:16" },
  lower_third: { primary: ["O for a thousand tongues to sing"], second: ["Meenya ngyiramá apem matow ndwom"], reference: "MHB 1" },
  announcement: { primary: ["Harvest Thanksgiving: Sunday 15 November, 9 am. Bring your harvest offering."], second: [], title: "Harvest" },
};
export const sampleOf = (k: ThemeKind) => SAMPLE[k] ?? SAMPLE.song;
/** The same in one or two languages. */
export function inLanguages(k: string, two: boolean): SlideData {
  const d = SAMPLE[k] ?? SAMPLE.song;
  if (!two) return { ...d, second: [] };
  if (k === "chorus") return { ...d, second: SAMPLE.song.second };
  if (k === "scripture") return { ...d, second: ["Na sɛdeɛ Onyankopɔn dɔɔ wiase nie, sɛ ɔde ne Ba a ɔwoo no korɔ no maeɛ"] };
  return d;
}
