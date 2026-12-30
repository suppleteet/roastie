import { unstable_cache } from "next/cache";
import { GoogleGenAI } from "gemini-live-sdk";
import { batchSize, fallbackVoices, quickLine, rank, type Starter } from "@/lib/duplexOptions";
import { listPresets, renderSample } from "@/lib/voiceSamples";

// A static, preview-only file. Page views and Play taps never trigger generation.
export const dynamic = "force-static";

export async function GET() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || process.env.VERCEL_ENV !== "preview" ||
      process.env.VERCEL_GIT_COMMIT_REF !== "codex/roastie-duplex") return Response.json([]);

  const ai = new GoogleGenAI({ apiKey, apiVersion: "v1beta" });
  const deadline = AbortSignal.timeout(38000);
  const catalog = await listPresets(ai, AbortSignal.timeout(9000)).catch(() => fallbackVoices);
  const picks = catalog.sort((a, b) => rank(b) - rank(a)).slice(0, batchSize);
  const prepare = unstable_cache(
    (id: string) => renderSample(ai, id, deadline, true),
    ["duplex-audition-v1", quickLine],
  );
  const clips: Starter[] = [];
  // Limit concurrent TTS requests and keep successful clips if a quota is hit.
  for (let i = 0; i < picks.length && !deadline.aborted; i += 3) {
    const group = await Promise.allSettled(picks.slice(i, i + 3).map(async v => ({
      ...v, wav: await prepare(v.id),
    })));
    for (const result of group) {
      if (result.status === "fulfilled") clips.push(result.value);
    }
    if (group.every(r => r.status === "rejected")) break;
  }
  console.info("Prepared %d Roastie voice clips", clips.length);
  return Response.json(clips);
}
