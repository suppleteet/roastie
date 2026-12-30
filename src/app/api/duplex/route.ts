import { GoogleGenAI } from "gemini-live-sdk";
import { readLimitedJson, ApiRequestError } from "@/lib/apiRequest";
import { direction, isPresetName, sampleLine, type Preset } from "@/lib/duplexOptions";
import { duplexPersona } from "@/lib/duplexPersona";

function reply(data: Record<string, string>, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
}

// This endpoint is for local development and the Vercel preview only.
function authorize(req: Request) {
  if (process.env.VERCEL_ENV === "production") return new Response(null, { status: 404 });
  // Next can reconstruct req.url with an internal host behind a proxy.
  // Use the browser's fetch metadata when available.
  const site = req.headers.get("sec-fetch-site");
  const sameOrigin = site ? site === "same-origin" : req.headers.get("origin") === new URL(req.url).origin;
  if (!sameOrigin ||
      req.headers.get("x-roastie-call") !== "duplex") {
    return reply({ error: "Open the call page again and retry." }, 403);
  }
  const key = process.env.GEMINI_API_KEY;
  if (!key) return reply({ error: "The Gemini key is missing from this preview." }, 503);
  return new GoogleGenAI({ apiKey: key, apiVersion: "v1beta" });
}

export async function GET(req: Request) {
  const ai = authorize(req);
  if (ai instanceof Response) return ai;
  const voices = new Map<string, Preset>();
  const tokens = new Set<string>();
  let page_token: string | undefined;
  try {
    const signal = AbortSignal.any([req.signal, AbortSignal.timeout(20000)]);
    do {
      const page = await ai.voices.list({
        api_version: "v1beta", type: ["prebuilt"], page_size: 1000, page_token,
      }, { signal });
      for (const v of page.voices ?? []) {
        if (v.type !== "prebuilt" || !isPresetName(v.id)) continue;
        const info = [v.display_name !== v.id && v.display_name, v.gender,
          v.pitch && v.pitch + " pitch", v.accent, v.language_code, v.persona, v.context]
          .filter(Boolean).join(" · ");
        voices.set(v.id, { id: v.id, info, description: v.description });
      }
      page_token = page.next_page_token;
      if (page_token && tokens.has(page_token)) throw new Error("Repeated catalog page");
      if (page_token) tokens.add(page_token);
    } while (page_token);
    if (voices.size === 0) throw new Error("Empty catalog");
    return Response.json([...voices.values()], {
      headers: { "Cache-Control": "private, max-age=3600" },
    });
  } catch {
    return reply({ error: "Couldn’t load the voice library." }, 502);
  }
}

export async function POST(req: Request) {
  const ai = authorize(req);
  if (ai instanceof Response) return ai;
  let settings: Record<string, unknown>;
  try {
    settings = await readLimitedJson(req, 4096);
  } catch (err) {
    return reply({ error: "Invalid settings." }, err instanceof ApiRequestError ? err.status : 400);
  }
  if (settings.mode !== "clean" && settings.mode !== "vulgar") {
    return reply({ error: "Choose a comedy setting." }, 400);
  }

  const voice = settings.voice ?? "Fola";
  const notes = settings.direction ?? direction;
  if (!isPresetName(voice) || typeof notes !== "string" || notes.length > 650) {
    return reply({ error: "Choose a preset and keep actor directions under 650 characters." }, 400);
  }
  // Auditions read a fixed line. Never open a Live session or mint a token here.
  if (settings.sample === true) {
    try {
      const clip = await ai.interactions.create({
        api_version: "v1beta", model: "gemini-3.8-flash-tts", store: false,
        input: [{ type: "user_input", content: [{
          type: "text", text: sampleLine,
          annotations: [{ type: "speech_metadata", style: "Dry, impatient, conversational. A tiny pause after hello." }],
        }] }],
        response_format: { type: "audio" },
        generation_config: { speech_config: [{ voice }] },
      }, { signal: req.signal, timeout_ms: 20000 });
      const data = clip.output_audio?.data;
      if (!data) throw new Error("Missing clip");
      return new Response(Buffer.from(data, "base64"), {
        headers: { "Content-Type": "audio/wav", "Cache-Control": "private, no-store" },
      });
    } catch {
      return reply({ error: "Sample unavailable. Try Google AI Studio." }, 502);
    }
  }
  try {
    const interaction = await ai.interactions.create({
      model: "gemini-live-duplex-1",
      store: false,
      system_instruction: duplexPersona(settings.mode, notes),
      generation_config: {
        thinking_level: "low",
        speech_config: [{ voice, language: "en-US" }],
      },
      api_version: "v1beta",
    });
    if (!interaction.id || req.signal.aborted) throw new Error("No active call");
    const { auth_token } = await ai.interactions.authTokens.create(
      interaction.id, { api_version: "v1beta" },
    );
    if (!auth_token) throw new Error("No call token");
    return reply({ interactionId: interaction.id, authToken: auth_token });
  } catch (err) {
    // Provider errors may carry credentials or request contents. Return only a category.
    const code = err instanceof Error && "status" in err ? err.status : undefined;
    if (code === 429) return reply({ error: "Gemini is at its call limit. Try again in a minute." }, 429);
    if (code === 403 || code === 401) return reply({ error: "Gemini denied access to Duplex for this project." }, 403);
    if (code === 400 || code === 404) return reply({ error: "Gemini rejected this call setup. Try the Fola preset." }, 502);
    return reply({ error: "Couldn’t start Gemini Live. Try calling again." }, 502);
  }
}
