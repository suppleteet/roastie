import { unstable_cache } from "next/cache";
import { setTimeout as wait } from "node:timers/promises";
import { GoogleGenAI } from "gemini-live-sdk";
import { quickLine, rank, type Preset, type VoiceIndex } from "@/lib/duplexOptions";
import { listPresets, renderSample } from "@/lib/voiceSamples";

// A static, preview-only file. Page views and Play taps never trigger generation.
export const dynamic = "force-static";

function bundle(presets: Preset[], clips: Map<string, string>, limited = false) {
  // One record per line lets a phone decode the first voices as the rest arrive.
  const index: VoiceIndex = { presets, available: clips.size, limited };
  const parts = [JSON.stringify(index) + "\n"];
  for (const v of presets) {
    const wav = clips.get(v.id);
    if (wav) parts.push(JSON.stringify({ ...v, wav }) + "\n");
  }
  return new Response(parts.join(""), { headers: { "Content-Type": "application/x-ndjson" } });
}

function priority(v: Preset) {
  return (v.newYork ? 100 : 0) + (v.americanMale ? 30 : 0) + rank(v);
}

export async function GET() {
  const clips = new Map<string, string>();
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || process.env.VERCEL_ENV !== "preview" ||
      process.env.VERCEL_GIT_COMMIT_REF !== "codex/roastie-duplex") return bundle([], clips);

  const ai = new GoogleGenAI({ apiKey, apiVersion: "v1beta" });
  const deadline = AbortSignal.timeout(18 * 60_000);
  const catalog = await listPresets(ai, AbortSignal.timeout(25000)).catch(() => []);
  const picks = catalog.filter(v => v.americanMale || v.newYork)
    .sort((a, b) => priority(b) - priority(a));
  const prepare = unstable_cache(
    (id: string) => renderSample(ai, id, deadline, true),
    ["duplex-audition-v1", quickLine],
  );

  // Move through every match. On a rate limit, give the minute window time to
  // clear and probe with one voice before resuming. Stop on persistent quota errors.
  const queue = [...picks];
  let probing = false;
  let limited = false;
  let errors = 0;
  while (queue.length && !deadline.aborted) {
    const group = queue.splice(0, probing ? 1 : 3);
    const results = await Promise.allSettled(group.map(v => prepare(v.id)));
    const throttled: Preset[] = [];
    let denied = false;
    for (const [i, result] of results.entries()) {
      if (result.status === "fulfilled") {
        clips.set(group[i].id, result.value);
        errors = 0;
      } else {
        const status = result.reason?.status ?? result.reason?.statusCode;
        if (status === 429) throttled.push(group[i]);
        else if (status === 401 || status === 403) denied = true;
        else errors++;
      }
    }
    if (denied || errors >= 9) break;
    if (throttled.length) {
      if (probing) { limited = true; break; }
      queue.unshift(...throttled);
      await wait(61000, undefined, { signal: deadline }).catch(() => undefined);
    }
    probing = throttled.length > 0;
  }
  console.info("Prepared %d of %d voices including %d New York matches",
    clips.size, picks.length, picks.filter(v => v.newYork && clips.has(v.id)).length);
  return bundle(picks, clips, limited);
}
