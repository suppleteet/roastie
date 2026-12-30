import type { Tags } from "@/lib/voiceTags";

export const originalPresets = ["Algenib", "Charon", "Orus", "Gacrux", "Schedar", "Kore", "Fola"];
// Google’s featured studio presets plus the Duplex default, for offline catalog fallback.
const featured = {
  Enceladus: "Breathy", Rasalgethi: "Informative", Sadaltager: "Knowledgeable",
  Zubenelgenubi: "Casual", Umbriel: "Easy-going", Achird: "Friendly", Fenrir: "Excitable",
  Alnilam: "Firm", Algieba: "Smooth", Iapetus: "Clear", Sadachbia: "Lively", Puck: "Upbeat",
  Pulcherrima: "Forward", Sulafat: "Warm", Vindemiatrix: "Gentle", Zephyr: "Bright",
  Leda: "Youthful", Aoede: "Breezy", Callirrhoe: "Easy-going", Autonoe: "Bright",
  Despina: "Smooth", Erinome: "Clear", Laomedeia: "Upbeat", Achernar: "Soft",
  Algenib: "Gravelly", Charon: "Informative", Orus: "Firm", Gacrux: "Mature",
  Schedar: "Even", Kore: "Firm", Fola: "Duplex default",
};

export type Preset = { id: string; info: string; description?: string; newYork?: boolean; americanMale?: boolean; tags?: Tags };
export const fallbackVoices: Preset[] = Object.entries(featured).map(([id, info]) => ({ id, info }));
export function isPresetName(id: unknown): id is string {
  return typeof id === "string" && !/^voice(key)?_/i.test(id) &&
    /^[\p{L}\d][\p{L}\p{M}\d_ .’'-]{0,127}$/u.test(id) && id === id.trim();
}
export const sampleLine = "Well, hello. I had my coat on. What’s your name?";
export const direction = "You're 78, a Jewish comic from Brooklyn working the last table at a Catskills supper club. You've got your coat on. These people are keeping you from going home. Keep it low, dry and conversational. Take their most ridiculous detail very seriously. Rush the setup, pause a hair, then drop the last word like a bill on the table. Never laugh at your own joke.";

export function rank(v: Preset) {
  if (originalPresets.includes(v.id)) return -1;
  const text = v.info + " " + (v.description ?? "");
  return (/\bmale\b/i.test(v.info) ? 8 : 0) + (/\b(en-US|american|new york|brooklyn)\b/i.test(text) ? 5 : 0)
    + (/\b(mature|older|elderly|aged|senior)\b/i.test(text) ? 4 : 0)
    + (/gravel|rasp|gruff|wry|sarcas|dry|weathered/i.test(text) ? 3 : 0)
    + (/low pitch/i.test(v.info) ? 1 : 0);
}

export const favoritesKey = "roastie.presetStars";
export const auditionKey = "roastie.previewDirection";
export const quickStyle = "Dry, wry, slightly exasperated. Quick and conversational.";
export const quickLine = "Oh, you’re kidding me.";
export type VoiceIndex = { presets: Preset[]; available: number; limited: boolean };
export type Starter = Preset & { wav: string };
