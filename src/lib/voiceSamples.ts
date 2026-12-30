import { catalogTags } from "@/lib/voiceTags";
import type { GoogleGenAI } from "gemini-live-sdk";
import { isPresetName, quickLine, quickStyle, sampleLine, type Preset } from "@/lib/duplexOptions";

// Use Google's region and locale even for regional labels like "Northwest".
// A New York mention in the catalog is a lead, not a verified performance.
export function auditionTags(v: {
  gender?: string; language_code?: string; region_code?: string; accent?: string;
  description?: string; display_name?: string; persona?: string;
}) {
  const text = [v.accent, v.display_name, v.description, v.persona].join(" ");
  const newYork = /\b(new[ -]?york(?:er)?|nyc|brooklyn|bronx|queens|manhattan|staten island|long island|ny)\b/i.test(text);
  const english = !v.language_code || /^en([-_]|$)/i.test(v.language_code);
  const american = /^en[-_]US(\b|_)/i.test(v.language_code ?? "") || /^US$/i.test(v.region_code ?? "") ||
    /\b(american|united states|usa|u\.s\.)\b/i.test(v.accent ?? "") ||
    /\b(american (english|accent)|general american|us english)\b/i.test(text);
  const male = v.gender ? /^male$/i.test(v.gender.trim()) : /\b(male|man|masculine)\b/i.test(text);
  return {
    ...(newYork && { newYork: true }),
    ...(male && english && (american || newYork) && { americanMale: true }),
  };
}

export async function listPresets(ai: GoogleGenAI, signal: AbortSignal): Promise<Preset[]> {
  const voices = new Map<string, Preset>();
  const tokens = new Set<string>();
  let page_token: string | undefined;
  do {
    const page = await ai.voices.list({
      api_version: "v1beta", type: ["prebuilt"], page_size: 1000, page_token,
    }, { signal });
    for (const v of page.voices ?? []) {
      if (v.type !== "prebuilt" || !isPresetName(v.id)) continue;
      const info = [v.display_name !== v.id && v.display_name, v.gender,
        v.pitch && v.pitch + " pitch", v.accent, v.language_code, v.persona, v.context]
        .filter(Boolean).join(" · ");
      const region = auditionTags(v);
      voices.set(v.id, { id: v.id, info, description: v.description, ...region, tags: catalogTags(v, region.newYork) });
    }
    page_token = page.next_page_token;
    if (page_token && tokens.has(page_token)) throw new Error("Repeated catalog page");
    if (page_token) tokens.add(page_token);
  } while (page_token);
  if (voices.size === 0) throw new Error("Empty catalog");
  return [...voices.values()];
}

export async function renderSample(ai: GoogleGenAI, voice: string, signal: AbortSignal, short: boolean, notes?: string) {
  const style = short ? notes?.trim() || quickStyle
    : "Dry, impatient, conversational. A tiny pause after hello.";
  const clip = await ai.interactions.create({
    api_version: "v1beta", model: "gemini-3.8-flash-tts", store: false,
    input: [{ type: "user_input", content: [{
      type: "text", text: short ? quickLine : sampleLine,
      annotations: [{ type: "speech_metadata", style }],
    }] }],
    response_format: { type: "audio" },
    generation_config: { speech_config: [{ voice }] },
  }, { signal, timeout_ms: 20000, retries: { strategy: "none" } });
  const data = clip.output_audio?.data;
  if (!data) throw new Error("Missing clip");
  return data;
}
