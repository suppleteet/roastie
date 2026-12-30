// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/voices/starter/route";
import { quickLine } from "@/lib/duplexOptions";

vi.mock("next/cache", () => ({ unstable_cache: (fn: unknown) => fn }));

describe("static voice samples", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("does not spend quota outside the preview branch", async () => {
    vi.stubEnv("GEMINI_API_KEY", "test");
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("VERCEL_GIT_COMMIT_REF", "codex/roastie-duplex");
    vi.stubGlobal("fetch", vi.fn());
    expect(await (await GET()).json()).toEqual([]);
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("VERCEL_GIT_COMMIT_REF", "another-branch");
    expect(await (await GET()).json()).toEqual([]);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("renders a bounded set of short, fixed samples and keeps partial successes", async () => {
    vi.stubEnv("GEMINI_API_KEY", "test");
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("VERCEL_GIT_COMMIT_REF", "codex/roastie-duplex");
    const calls: unknown[] = [];
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const req = new Request(input, init);
      if (req.method === "GET") {
        return Response.json({ voices: Array.from({ length: 100 }, (_, i) => ({
          type: "prebuilt", id: "Choice" + i, gender: "male", key: "private",
        })) });
      }
      calls.push(await req.json());
      if (calls.length === 2) return Response.json({});
      return Response.json({ id: "test", status: "completed", steps: [{
        type: "model_output", content: [{ type: "audio", data: "UklGRg==", mime_type: "audio/wav" }],
      }] });
    });
    const clips = await (await GET()).json();
    expect(calls).toHaveLength(12);
    expect(calls[0]).toMatchObject({
      model: "gemini-3.8-flash-tts", store: false,
      input: [{ content: [{ text: quickLine }] }],
    });
    expect(clips).toHaveLength(11);
    expect(clips[0]).toEqual({ id: "Choice0", info: "male", wav: "UklGRg==" });
    expect(clips[1].id).toBe("Choice2");
  });
});
