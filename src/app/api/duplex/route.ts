import { GoogleGenAI } from "gemini-live-sdk";
import { readLimitedJson, ApiRequestError } from "@/lib/apiRequest";
import { direction, isPresetName } from "@/lib/duplexOptions";
import { listPresets, renderSample } from "@/lib/voiceSamples";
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
  try {
    const signal = AbortSignal.any([req.signal, AbortSignal.timeout(20000)]);
    const presets = await listPresets(ai, signal);
    return Response.json(presets, {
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
      const data = await renderSample(ai, voice, req.signal, settings.short === true,
        settings.direction === undefined ? undefined : notes);
      return new Response(Buffer.from(data, "base64"), {
        headers: { "Content-Type": "audio/wav", "Cache-Control": "private, no-store" },
      });
    } catch (err) {
      if (err instanceof Error && (("status" in err && err.status === 429) ||
          ("statusCode" in err && err.statusCode === 429))) {
        return reply({ error: "Gemini TTS quota reached." }, 429);
      }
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
