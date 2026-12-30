// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/duplex/route";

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
