import { ThinkingLevel, type ThinkingConfig } from "@google/genai";

export type GeminiWorkload = "creative" | "comedy-deliberate" | "realtime-utility";

function requiresThinkingReserve(model: string): boolean {
  return model === "gemini-3.7-flash";
}

/** These models share their output ceiling with reasoning. Preserve the route's
 * visible allowance plus a bounded reserve; prompts still constrain speech. */
export function geminiOutputTokenLimit(
  model: string,
  workload: GeminiWorkload,
  visibleTokenLimit: number | undefined,
): number | undefined {
  if (!requiresThinkingReserve(model) || visibleTokenLimit === undefined) return visibleTokenLimit;
  return Math.min(65_536, visibleTokenLimit + (workload === "comedy-deliberate" ? 2048 : 1024));
}

/**
 * Gemini 3.x replaced numeric thinking budgets with thinking levels. Creative
 * joke generation gets a small reasoning allowance for quality; vision/STT
 * utility calls stay minimal so they do not add avoidable turn latency.
 *
 * Gemini 2.x still uses the legacy token budget, so keep its explicit
 * zero-thinking configuration for backward-compatible fallback models.
 */
export function geminiThinkingConfig(
  model: string,
  workload: GeminiWorkload,
): ThinkingConfig {
  if (model.startsWith("gemini-3")) {
    // These newer Flash releases reject MINIMAL (Google model guides,
    // September 2026). LOW is their lowest supported utility setting.
    const minimum = requiresThinkingReserve(model)
      ? ThinkingLevel.LOW
      : ThinkingLevel.MINIMAL;
    return {
      thinkingLevel:
        workload === "comedy-deliberate"
          ? ThinkingLevel.MEDIUM
          : workload === "creative"
            ? ThinkingLevel.LOW
            : minimum,
    };
  }

  return { thinkingBudget: 0 };
}
