import { ApiRequestError, readLimitedJson } from "@/lib/apiRequest";
import { ROAST_MODEL } from "@/lib/constants";
import { generateTextStream } from "@/lib/llmClient";
import { validTurn, type RequestData } from "@/app/local/experiment";

// Available only in the protected developer preview and local development.
// No inference requests are made by the default, local-only experiment.
export async function POST(req: Request) {
  if (process.env.VERCEL_ENV === "production") return new Response(null, { status: 404 });
  if (req.headers.get("sec-fetch-site") === "cross-site" ||
      !req.headers.get("content-type")?.startsWith("application/json")) {
    return new Response(null, { status: 403 });
  }
  try {
    const data = await readLimitedJson<Partial<RequestData>>(req, 20_000);
    if (!validTurn(data)) return new Response("Invalid turn.", { status: 400 });
    if (!process.env.GEMINI_API_KEY) return new Response("No Gemini key in this preview.", { status: 503 });
    const messages = [...data.history, ["user", data.text]].map(([role, text]) =>
      (role === "user" ? "Guest" : "Roastie") + ": " + JSON.stringify(text)).join("\n");
    const start = performance.now();
    const signal = AbortSignal.any([req.signal, AbortSignal.timeout(20000)]);
    let first: number | null = null;
    let text = "";
    for await (const chunk of generateTextStream({
      model: ROAST_MODEL, systemPrompt: data.direction, userParts: [{ text: messages + "\nRoastie:" }],
      maxOutputTokens: 2048, reasoningProfile: "comedy-deliberate", signal, usageRoute: "local-compare",
    })) {
      if (chunk.trim()) first ??= performance.now() - start;
      text += chunk;
      if (text.length > 400) break;
    }
    if (!text.trim()) throw new Error("Empty response");
    return Response.json({ source: ROAST_MODEL, text: text.trim().slice(0, 400), first },
      { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof ApiRequestError) return new Response(error.message, { status: error.status });
    return new Response("Gemini could not finish this turn.", { status: 502 });
  }
}
