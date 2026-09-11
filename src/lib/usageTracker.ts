import { DEFAULT_ELEVENLABS_MODEL_ID } from "@/lib/constants";

export type LlmProvider = "gemini" | "openai" | "anthropic";

export interface LlmUsageEntry {
  id: string;
  ts: number;
  route: string;
  provider: LlmProvider;
  model: string;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  estimatedCostUsd: number;
  exact: boolean;
}

export interface LlmUsageSnapshot {
  calls: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  estimatedCostUsd: number;
  recent: LlmUsageEntry[];
}

export interface TtsUsageEntry {
  id: string;
  ts: number;
  route: string;
  provider: "elevenlabs";
  model: string;
  characters: number;
  estimatedCostUsd: number;
}

export interface TtsUsageSnapshot {
  calls: number;
  characters: number;
  estimatedCostUsd: number;
  recent: TtsUsageEntry[];
}

export interface UsageSnapshot {
  llm: LlmUsageSnapshot;
  tts: TtsUsageSnapshot;
  totalEstimatedCostUsd: number;
}

const llmUsageEntries: LlmUsageEntry[] = [];
const ttsUsageEntries: TtsUsageEntry[] = [];

const MODEL_PRICE_PER_MILLION: Record<string, { input: number; output: number }> = {
  "gemini-3.6-flash": { input: 1.5, output: 7.5 },
  "gemini-3.5-flash": { input: 0.3, output: 2.5 },
  "gemini-3.5-flash-lite": { input: 0.3, output: 2.5 },
  "gemini-3.1-flash-lite": { input: 0.25, output: 1.5 },
  "gpt-5.6-terra": { input: 2.5, output: 15 },
  "gpt-5.6-luna": { input: 1, output: 6 },
  "gpt-5.4-mini": { input: 0.75, output: 4.5 },
  "claude-sonnet-4-6": { input: 3, output: 15 },
  "claude-haiku-4-5-20251001": { input: 1, output: 5 },
};

const ELEVENLABS_ESTIMATED_COST_PER_1K_CHARS =
  Number(process.env.ELEVENLABS_ESTIMATED_COST_PER_1K_CHARS ?? "0.30");

function priceForModel(model: string): { input: number; output: number } {
  // Google's standard inference launch discount expires at the start of 2027.
  // Keep estimates date-aware rather than baking the promotional rate in forever.
  // https://ai.google.dev/gemini-api/docs/pricing (verified 2026-09-11)
  if (["gemini-3.7-flash", "gemini-3.6-flash"].includes(model)) {
    return Date.now() < Date.UTC(2027, 0, 1)
      ? { input: 0.75, output: 3.75 }
      : { input: 1.5, output: 7.5 };
  }
  if (MODEL_PRICE_PER_MILLION[model]) return MODEL_PRICE_PER_MILLION[model];
  if (model.startsWith("gpt-")) return { input: 0.75, output: 4.5 };
  if (model.startsWith("claude-haiku")) return { input: 1, output: 5 };
  if (model.startsWith("claude-")) return { input: 3, output: 15 };
  return { input: 0.3, output: 2.5 };
}

export function estimateTokenCount(text: string): number {
  if (!text.trim()) return 0;
  return Math.max(1, Math.ceil(text.length / 4));
}

export function estimateUserPartsTokens(parts: Array<{ text?: string; inlineData?: unknown }>): number {
  return parts.reduce((sum, part) => {
    if (typeof part.text === "string") return sum + estimateTokenCount(part.text);
    // A 512px JPEG vision prompt is provider-dependent; this keeps debug costs directionally useful.
    return sum + 260;
  }, 0);
}

export function estimateCostUsd(model: string, inputTokens: number, outputTokens: number): number {
  const price = priceForModel(model);
  return (inputTokens * price.input + outputTokens * price.output) / 1_000_000;
}

export function estimateTtsCostUsd(characters: number): number {
  return (Math.max(0, characters) / 1000) * ELEVENLABS_ESTIMATED_COST_PER_1K_CHARS;
}

export function recordLlmUsage(input: {
  route: string;
  provider: LlmProvider;
  model: string;
  inputTokens: number;
  outputTokens: number;
  exact: boolean;
}): LlmUsageEntry {
  const inputTokens = Math.max(0, Math.round(input.inputTokens));
  const outputTokens = Math.max(0, Math.round(input.outputTokens));
  const entry: LlmUsageEntry = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    ts: Date.now(),
    route: input.route,
    provider: input.provider,
    model: input.model,
    inputTokens,
    outputTokens,
    totalTokens: inputTokens + outputTokens,
    estimatedCostUsd: estimateCostUsd(input.model, inputTokens, outputTokens),
    exact: input.exact,
  };
  llmUsageEntries.push(entry);
  llmUsageEntries.splice(0, Math.max(0, llmUsageEntries.length - 250));
  return entry;
}

export function recordGeminiUsage(input: {
  route: string;
  model: string;
  text: string;
  systemPrompt?: string;
  userText?: string;
  imageCount?: number;
  usageMetadata?: {
    promptTokenCount?: number;
    candidatesTokenCount?: number;
    totalTokenCount?: number;
  };
}): LlmUsageEntry {
  const estimatedInput =
    estimateTokenCount(input.systemPrompt ?? "") +
    estimateTokenCount(input.userText ?? "") +
    (input.imageCount ?? 0) * 260;
  return recordLlmUsage({
    route: input.route,
    provider: "gemini",
    model: input.model,
    inputTokens: input.usageMetadata?.promptTokenCount ?? estimatedInput,
    outputTokens: input.usageMetadata?.candidatesTokenCount ?? estimateTokenCount(input.text),
    exact: Boolean(input.usageMetadata?.totalTokenCount),
  });
}

export function recordTtsUsage(input: {
  route: string;
  model?: string;
  characters: number;
}): TtsUsageEntry {
  const characters = Math.max(0, Math.round(input.characters));
  const entry: TtsUsageEntry = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    ts: Date.now(),
    route: input.route,
    provider: "elevenlabs",
    model: input.model ?? DEFAULT_ELEVENLABS_MODEL_ID,
    characters,
    estimatedCostUsd: estimateTtsCostUsd(characters),
  };
  ttsUsageEntries.push(entry);
  ttsUsageEntries.splice(0, Math.max(0, ttsUsageEntries.length - 250));
  return entry;
}

export function getLlmUsageSnapshot(): LlmUsageSnapshot {
  const totals = llmUsageEntries.reduce(
    (acc, entry) => ({
      calls: acc.calls + 1,
      inputTokens: acc.inputTokens + entry.inputTokens,
      outputTokens: acc.outputTokens + entry.outputTokens,
      totalTokens: acc.totalTokens + entry.totalTokens,
      estimatedCostUsd: acc.estimatedCostUsd + entry.estimatedCostUsd,
    }),
    { calls: 0, inputTokens: 0, outputTokens: 0, totalTokens: 0, estimatedCostUsd: 0 },
  );
  return {
    ...totals,
    recent: llmUsageEntries.slice(-10).reverse(),
  };
}

export function getTtsUsageSnapshot(): TtsUsageSnapshot {
  const totals = ttsUsageEntries.reduce(
    (acc, entry) => ({
      calls: acc.calls + 1,
      characters: acc.characters + entry.characters,
      estimatedCostUsd: acc.estimatedCostUsd + entry.estimatedCostUsd,
    }),
    { calls: 0, characters: 0, estimatedCostUsd: 0 },
  );
  return {
    ...totals,
    recent: ttsUsageEntries.slice(-10).reverse(),
  };
}

export function getUsageSnapshot(): UsageSnapshot {
  const llm = getLlmUsageSnapshot();
  const tts = getTtsUsageSnapshot();
  return {
    llm,
    tts,
    totalEstimatedCostUsd: llm.estimatedCostUsd + tts.estimatedCostUsd,
  };
}

export function resetLlmUsageForTests(): void {
  llmUsageEntries.length = 0;
  ttsUsageEntries.length = 0;
}
