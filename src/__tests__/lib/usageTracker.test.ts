import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  estimateTokenCount,
  estimateCostUsd,
  estimateTtsCostUsd,
  getLlmUsageSnapshot,
  getUsageSnapshot,
  recordGeminiUsage,
  recordLlmUsage,
  recordTtsUsage,
  resetLlmUsageForTests,
} from "@/lib/usageTracker";

beforeEach(() => {
  resetLlmUsageForTests();
});

afterEach(() => vi.useRealTimers());

describe("usageTracker", () => {
  it.each(["gemini-3.7-flash", "gemini-3.6-flash"])("expires the launch discount for %s", (model) => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-31T23:59:59.999Z"));
    expect(estimateCostUsd(model, 1_000_000, 1_000_000)).toBe(4.5);
    vi.setSystemTime(new Date("2027-01-01T00:00:00.000Z"));
    expect(estimateCostUsd(model, 1_000_000, 1_000_000)).toBe(9);
  });
  it("estimates token counts from text", () => {
    expect(estimateTokenCount("")).toBe(0);
    expect(estimateTokenCount("abcd")).toBe(1);
    expect(estimateTokenCount("abcde")).toBe(2);
  });

  it("aggregates LLM cost and tokens", () => {
    recordLlmUsage({
      route: "test",
      provider: "openai",
      model: "gpt-5.4-mini",
      inputTokens: 1000,
      outputTokens: 500,
      exact: true,
    });
    const snapshot = getLlmUsageSnapshot();
    expect(snapshot.calls).toBe(1);
    expect(snapshot.inputTokens).toBe(1000);
    expect(snapshot.outputTokens).toBe(500);
    expect(snapshot.estimatedCostUsd).toBeCloseTo(0.003);
  });

  it("aggregates ElevenLabs character cost", () => {
    recordTtsUsage({
      route: "tts-ws",
      characters: 500,
    });
    expect(estimateTtsCostUsd(500)).toBeCloseTo(0.15);
    const snapshot = getUsageSnapshot();
    expect(snapshot.tts.calls).toBe(1);
    expect(snapshot.tts.characters).toBe(500);
    expect(snapshot.tts.estimatedCostUsd).toBeCloseTo(0.15);
    expect(snapshot.totalEstimatedCostUsd).toBeCloseTo(0.15);
  });

  it("records direct Gemini vision usage", () => {
    recordGeminiUsage({
      route: "analyze-vision",
      model: "gemini-3.5-flash",
      text: "{}",
      userText: "look at this",
      imageCount: 1,
      usageMetadata: {
        promptTokenCount: 300,
        candidatesTokenCount: 20,
        totalTokenCount: 320,
      },
    });
    const snapshot = getUsageSnapshot();
    expect(snapshot.llm.calls).toBe(1);
    expect(snapshot.llm.inputTokens).toBe(300);
    expect(snapshot.llm.outputTokens).toBe(20);
  });
});
