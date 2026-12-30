// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/voices/starter/route";
import { readLibrary } from "@/app/voices/library";
import { quickLine, type Starter, type VoiceIndex } from "@/lib/duplexOptions";
import { auditionTags } from "@/lib/voiceSamples";

vi.mock("next/cache", () => ({ unstable_cache: (fn: unknown) => fn }));
vi.mock("node:timers/promises", () => ({ default: { setTimeout: async () => undefined }, setTimeout: vi.fn(async () => undefined) }));

async function readClips() {
  const clips: Starter[] = [];
  const indices: VoiceIndex[] = [];
  await readLibrary(await GET(), i => indices.push(i), async c => { clips.push(c); });
  return { clips, index: indices[0] };
}

function preview() {
  vi.stubEnv("GEMINI_API_KEY", "test");
  vi.stubEnv("VERCEL_ENV", "preview");
  vi.stubEnv("VERCEL_GIT_COMMIT_REF", "codex/roastie-duplex");
}

describe("static voice samples", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("uses English US metadata and includes regional New York matches", () => {
    expect(auditionTags({gender:"male",language_code:"en-US",accent:"Southern"})).toEqual({americanMale:true});
    expect(auditionTags({gender:"Male",region_code:"US",language_code:"en"})).toEqual({americanMale:true});
    expect(auditionTags({gender:"male",accent:"American"})).toEqual({americanMale:true});
    expect(auditionTags({gender:"male",accent:"Bronx"})).toEqual({newYork:true,americanMale:true});
    expect(auditionTags({gender:"female",description:"New Yorker"})).toEqual({newYork:true});
    expect(auditionTags({gender:"female",language_code:"en-US"})).toEqual({});
    expect(auditionTags({gender:"male",language_code:"en-GB",accent:"Yorkshire"})).toEqual({});
    expect(auditionTags({gender:"male",language_code:"es-US",region_code:"US"})).toEqual({});
  });

  it("does not spend quota outside the preview branch", async () => {
    preview();
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubGlobal("fetch", vi.fn());
    expect((await (await GET()).json()).available).toBe(0);
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("VERCEL_GIT_COMMIT_REF", "another-branch");
    expect((await (await GET()).json()).available).toBe(0);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("renders the complete matching catalog with New York first, retaining partial successes", async () => {
    preview();
    const calls: unknown[] = [];
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const req = new Request(input, init);
      if (req.method === "GET") {
        return Response.json({ voices: [
          ...Array.from({ length: 100 }, (_, i) => ({
            type: "prebuilt", id: "Choice" + i, gender: "male", language_code: "en-US", key: "private",
          })),
          { type: "prebuilt", id: "Other", gender: "male", language_code: "en-GB" },
          { type: "prebuilt", id: "City", gender: "male", accent: "Brooklyn" },
          { type: "prebuilt", id: "East", gender: "female", description: "NYC accent" },
        ] });
      }
      calls.push(await req.json());
      if (calls.length === 3) return Response.json({});
      return Response.json({ id: "test", status: "completed", steps: [{
        type: "model_output", content: [{ type: "audio", data: "UklGRg==", mime_type: "audio/wav" }],
      }] });
    });
    const { clips, index } = await readClips();
    expect(calls).toHaveLength(102);
    expect(calls[0]).toMatchObject({
      model: "gemini-3.8-flash-tts", store: false,
      input: [{ content: [{ text: quickLine }] }],
    });
    expect(index.presets).toHaveLength(102);
    expect(index.available).toBe(101);
    expect(clips).toHaveLength(101);
    expect(clips.slice(0, 3).map(c => c.id)).toEqual(["City","East","Choice1"]);
    expect(JSON.stringify(index)).not.toContain("private");
  });

  it("stops on a persistent rate limit after one probe", async () => {
    preview();
    let requests = 0;
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const req = new Request(input, init);
      if (req.method === "GET") return Response.json({ voices: Array.from({ length: 30 }, (_, i) => ({
        id: "Test"+i, gender: "male", type:"prebuilt", language_code:"en-US",
      })) });
      requests++;
      return Response.json({error: {code:429, message:"limit",status:"RESOURCE_EXHAUSTED"}},{status:429});
    });
    const { clips, index } = await readClips();
    expect(clips).toHaveLength(0);
    expect(index.limited).toBe(true);
    expect(requests).toBe(4);
  });
});
