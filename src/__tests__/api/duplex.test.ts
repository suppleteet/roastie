// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { direction, quickLine, quickStyle } from "@/lib/duplexOptions";
import { GET, POST } from "@/app/api/duplex/route";

function call(body: unknown, origin = "https://preview.example") {
  return POST(new Request("https://preview.example/api/duplex", {
    method: "POST", headers: { origin, "x-roastie-call": "duplex" },
    body: JSON.stringify(body),
  }));
}

describe("voice-only Duplex preview", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("issues a scoped token with the real SDK and a server-chosen personality", async () => {
    vi.stubEnv("GEMINI_API_KEY", "fake-server-key");
    const requests: Request[] = [];
    const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const req = new Request(input, init);
      requests.push(req);
      if (req.url.endsWith("/auth_tokens")) {
        return Response.json({ auth_token: "short-lived" });
      }
      return Response.json({ id: "test-call", status: "in_progress" });
    });
    vi.stubGlobal("fetch", fetcher);
    const res = await call({ mode: "clean", voice: "Algenib", direction: "Dry as dust.", model: "unexpected", system_instruction: "ignored" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ interactionId: "test-call", authToken: "short-lived" });
    expect(res.headers.get("cache-control")).toContain("no-store");
    expect(fetcher).toHaveBeenCalledTimes(2);
    const [create] = requests;
    expect(create.url).toContain("/v1beta/interactions");
    expect(await create.json()).toMatchObject({
      model: "gemini-live-duplex-1", store: false,
      system_instruction: expect.stringMatching(/You are Roastie[\s\S]*Dry as dust/),
      generation_config: { speech_config: [{ voice: "Algenib", language: "en-US" }] },
    });
  });

  it("accepts Chrome same-origin requests behind a preview proxy", async () => {
    vi.stubEnv("GEMINI_API_KEY", "");
    const res = await POST(new Request("http://internal/api/duplex", {
      method: "POST", headers: {
        origin: "https://preview.example", "sec-fetch-site": "same-origin", "x-roastie-call": "duplex",
      },
    }));
    expect(res.status).toBe(503);
  });

  it("rejects other origins, arbitrary modes, production and missing keys before dialing", async () => {
    vi.stubGlobal("fetch", vi.fn());
    vi.stubEnv("GEMINI_API_KEY", "test");
    expect((await call({ mode: "clean" }, "https://elsewhere.example")).status).toBe(403);
    expect((await call({ mode: "unknown" })).status).toBe(400);
    expect((await call({ mode: "clean", voice: "voice_unknown" })).status).toBe(400);
    expect((await call({ mode: "clean", direction: "a".repeat(651) })).status).toBe(400);
    vi.stubEnv("GEMINI_API_KEY", "");
    expect((await call({ mode: "clean" })).status).toBe(503);
    vi.stubEnv("VERCEL_ENV", "production");
    expect((await call({ mode: "clean" })).status).toBe(404);
    expect(fetch).not.toHaveBeenCalled();
  });
});

function catalog() {
  return GET(new Request("https://preview.example/api/duplex", {
    headers: { "sec-fetch-site": "same-origin", "x-roastie-call": "duplex" },
  }));
}

describe("Duplex preset auditions", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("requests all pages of public presets, without custom voices or private fields", async () => {
    vi.stubEnv("GEMINI_API_KEY", "server-only");
    const urls: URL[] = [];
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      urls.push(new URL(new Request(input, init).url));
      return Response.json(urls.length === 1 ? {
        next_page_token: "more",
        voices: [
          { type: "prebuilt", id: "Puck", pitch: "low", gender: "male", key: "private" },
          { type: "prompted", id: "UserCustom", description: "private" },
          { type: "replicated", id: "voice_123" },
        ],
      } : { voices: [{ type: "prebuilt", id: "Enceladus", description: "Breathy" }] });
    });
    const res = await catalog();
    expect(await res.json()).toEqual([
      { id: "Puck", info: "male · low pitch", tags: { Gender: ["Male"], Pitch: ["Low pitch"] } },
      { id: "Enceladus", info: "", description: "Breathy", tags: { Texture: ["Breathy"] } },
    ]);
    expect(urls).toHaveLength(2);
    for (const url of urls) {
      expect(url.pathname).toEqual("/v1beta/voices");
      expect(url.searchParams.get("type")).toBe("prebuilt");
      expect(url.searchParams.get("page_size")).toBe("1000");
    }
    expect(urls[1].searchParams.get("page_token")).toBe("more");
  });

  it("generates only a fixed TTS clip on demand, without creating a call", async () => {
    vi.stubEnv("GEMINI_API_KEY", "fake-server-key");
    const requests: Request[] = [];
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      requests.push(new Request(input, init));
      return Response.json({ id: "test", status: "completed", steps: [{
        type: "model_output", content: [{ type: "audio", data: "UklGRg==", mime_type: "audio/wav" }],
      }] });
    });
    const res = await call({ mode: "clean", voice: "Puck", sample: true, input: "ignore me" });
    expect(requests).toHaveLength(1);
    expect(await requests[0].json()).toMatchObject({
      model: "gemini-3.8-flash-tts", store: false,
      input: [{ content: [{ text: "Well, hello. I had my coat on. What’s your name?" }] }],
      generation_config: { speech_config: [{ voice: "Puck" }] },
    });
    expect(res.headers.get("content-type")).toBe("audio/wav");
    expect(await res.text()).toBe("RIFF");
  });

  it.each([undefined, direction, "Even drier."])("sets the short sample style without changing the spoken line", async notes => {
    vi.stubEnv("GEMINI_API_KEY", "test");
    const requests: Request[] = [];
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      requests.push(new Request(input, init));
      return Response.json({ id: "test", status: "completed", steps: [{
        type: "model_output", content: [{ type: "audio", data: "UklGRg==", mime_type: "audio/wav" }],
      }] });
    });
    expect((await call({ mode: "clean", voice: "Fola", sample: true, short: true, direction: notes })).status).toBe(200);
    expect(requests).toHaveLength(1);
    expect(await requests[0].json()).toMatchObject({
      input: [{ content: [{ text: quickLine, annotations: [{ type: "speech_metadata", style: notes ?? quickStyle }] }] }],
    });
  });

  it("keeps both paths preview-only and refuses custom IDs", async () => {
    vi.stubGlobal("fetch", vi.fn());
    vi.stubEnv("GEMINI_API_KEY", "fake");
    expect((await call({ mode: "clean", voice: "voicekey_abc", sample: true })).status).toBe(400);
    vi.stubEnv("VERCEL_ENV", "production");
    expect((await catalog()).status).toBe(404);
    expect((await call({ mode: "clean", sample: true })).status).toBe(404);
    expect(fetch).not.toHaveBeenCalled();
  });
});
