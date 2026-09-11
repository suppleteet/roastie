/** Paid, bounded provider screening; does NOT change the app model catalog.
 * Run: node --env-file=.env.local scripts/bench-frontier-low.mjs
 * Requires the local dev server for its exact assembled character prompts.
 * BENCH_CANDIDATES: astra,fable,gemini (default). Standard service tiers only.
 * BENCH_CASE_LIMIT: 1-12. Node 24 imports the production streaming parser.
 */
import { GoogleGenAI } from "@google/genai";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createStreamingJokeParser } from "../src/lib/partialJokeParser.ts";

const candidates = {
  astra: { model: "gpt-6-astra", provider: "openai", effort: "low", tier: "default", key: "OPENAI_API_KEY", maxTokens: 4096 },
  fable: { model: "claude-fable-5-1", provider: "anthropic", effort: "low", key: "ANTHROPIC_API_KEY", maxTokens: 4096 },
  gemini: { model: "gemini-3.7-flash", provider: "google", effort: "MEDIUM", key: "GEMINI_API_KEY", maxTokens: 3072 },
};
const selected = (process.env.BENCH_CANDIDATES ?? "astra,fable,gemini").split(",");
if (!selected.length || new Set(selected).size !== selected.length || selected.some(id => !candidates[id])) {
  throw new Error("BENCH_CANDIDATES must contain unique known candidate IDs");
}
const caseLimit = Number(process.env.BENCH_CASE_LIMIT ?? 12);
if (!Number.isInteger(caseLimit) || caseLimit < 1 || caseLimit > 12) throw new Error("BENCH_CASE_LIMIT must be 1-12");
const baseUrl = process.env.BENCH_BASE_URL ?? "http://localhost:3000";
if (!["localhost", "127.0.0.1"].includes(new URL(baseUrl).hostname)) throw new Error("Use a local prompt server");
const secrets = Object.values(candidates).map(c => process.env[c.key]).filter(Boolean);
const redact = value => secrets.reduce((s, key) => s.replaceAll(key, "[redacted]"), String(value)).slice(0, 500);
const hash = value => createHash("sha256").update(value).digest("hex");
const fixtures = [
  { id: "name", question: "What's your name?", answer: "Tyler.", facts: "name:Tyler" },
  { id: "short", question: "What do you do for work?", answer: "I'm a software engineer at a startup.", facts: "name:Tyler; job:software engineer" },
  { id: "long", question: "What do you do for fun?", answer: "I buy broken arcade machines, spend my weekends fixing them, and then run out of room to actually play them.", facts: "name:Tyler; hobby:repairing arcade machines" },
  { id: "yes-no", question: "Do you work from home?", answer: "No.", facts: "name:Tyler; job:software engineer; works_from_home:no" },
  { id: "repaired", question: "What festival did you go to?", answer: "No, I said Tribeca, the film festival in New York.", facts: "name:Tyler; attended_festival:Tribeca; superseded incorrect transcript:Trebecca" },
  { id: "vulgar", question: "What do you do for fun?", answer: "I collect broken fucking joysticks. My garage is full of them.", facts: "name:Tyler; hobby:collecting broken joysticks", contentMode: "vulgar" },
];
const cases = fixtures.flatMap(f => ["roast", "toast"].map(experience => ({ ...f, experience }))).slice(0, caseLimit);
const prompts = new Map();
const source = readFileSync(new URL("../src/lib/chatSessionStore.ts", import.meta.url), "utf8");
const roastTask = /answer_roast: `([^`]+)`/u.exec(source)?.[1];
// This preamble is currently a literal. Fail loudly if it becomes interpolated.
if (!roastTask || roastTask.includes("${")) throw new Error("Cannot extract literal answer_roast task; update benchmark");
for (const c of cases) {
  const mode = c.contentMode ?? "clean";
  const id = `${c.experience}:${mode}`;
  if (prompts.has(id)) continue;
  const query = new URLSearchParams({ experience: c.experience, persona: "kvetch", intensity: "5", contentMode: mode });
  if (c.experience === "toast") query.set("context", "answer_roast");
  const response = await fetch(`${baseUrl}/api/debug-prompt?${query}`, { signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error(`Prompt server HTTP ${response.status}`);
  const raw = await response.text();
  const delimiter = `\n\n${"═".repeat(70)}\nPER-TURN INSTRUCTIONS for context "answer_roast":\n${"═".repeat(70)}\n\n`;
  const [system, task] = c.experience === "toast" ? raw.split(delimiter) : [raw, roastTask];
  if (!system || !task || system.length < 500) throw new Error("Unexpected debug prompt format");
  prompts.set(id, { system, task, systemHash: hash(system), taskHash: hash(task) });
}

async function* sse(response) {
  if (!response.ok) {
    const error = new Error(`HTTP ${response.status}: ${redact(await response.text())}`);
    error.status = response.status;
    throw error;
  }
  if (!response.body) throw new Error("Missing SSE body");
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += value;
      let boundary;
      while ((boundary = /\r?\n\r?\n/u.exec(buffer))) {
        const block = buffer.slice(0, boundary.index);
        buffer = buffer.slice(boundary.index + boundary[0].length);
        const data = block.split(/\r?\n/u).filter(line => line.startsWith("data:")).map(line => line.slice(5).trimStart()).join("\n");
        if (data && data !== "[DONE]") yield JSON.parse(data);
      }
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

const report = { createdAt: new Date().toISOString(), methodology: "Sequential rotated-order, synthetic standalone answer turns; exact current local base prompts and task preambles. Provider time excludes STT, route overhead, TTS and playback. No retries or warmup exclusions.", candidates: Object.fromEntries(selected.map(id => [id, candidates[id]])), prompts: Object.fromEntries(prompts), cases, rows: [] };
mkdirSync(new URL("../.debug/", import.meta.url), { recursive: true });
const output = new URL(`../.debug/frontier-low-${report.createdAt.replaceAll(":", "-")}.json`, import.meta.url);
const save = () => writeFileSync(output, `${JSON.stringify(report, null, 2)}\n`);
const unavailable = new Set();
const motions = new Set(["idle", "laugh", "energetic", "smug", "sarcastic", "deadpan", "conspiratorial", "shocked", "emphasis", "thinking"]);
for (let i = 0; i < cases.length; i++) {
  const c = cases[i];
  const p = prompts.get(`${c.experience}:${c.contentMode ?? "clean"}`);
  const user = `${p.task}\n\nQUESTION ASKED: ${c.question}\nUSER'S ANSWER: ${c.answer}\nKNOWN FACTS: ${c.facts}\nFILLER_ALREADY_SAID: Mm-hmm.\n\nFor this turn generate exactly 1 joke, one self-contained sentence, at most 20 words. No callback or follow-up question. Return the required JSON.`;
  const offset = i % selected.length;
  for (const id of [...selected.slice(offset), ...selected.slice(0, offset)]) {
    if (unavailable.has(id)) continue;
    const config = candidates[id];
    const row = { candidate: id, caseId: c.id, experience: c.experience, promptHash: p.systemHash, userHash: hash(user), firstVisibleMs: null, firstJokeTextMs: null, completeJokeMs: null, finishReason: null, text: "", valid: false };
    const start = performance.now();
    const elapsed = () => Math.round(performance.now() - start);
    const parser = createStreamingJokeParser();
    const consume = delta => {
      if (!delta) return;
      row.firstVisibleMs ??= elapsed();
      row.text += delta;
      for (const event of parser.feed(delta)) {
        if (event.type === "joke-text-delta") row.firstJokeTextMs ??= elapsed();
        if (event.type === "joke-end") row.completeJokeMs ??= elapsed();
      }
    };
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30000);
    try {
      if (!process.env[config.key]) throw new Error(`Missing ${config.key}`);
      if (config.provider === "google") {
        const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
        const stream = await ai.models.generateContentStream({ model: config.model, contents: user, config: { systemInstruction: p.system, responseMimeType: "application/json", thinkingConfig: { thinkingLevel: config.effort }, maxOutputTokens: config.maxTokens, abortSignal: controller.signal, httpOptions: { timeout: 30000 } } });
        for await (const chunk of stream) {
          consume(chunk.text);
          row.finishReason = chunk.candidates?.[0]?.finishReason ?? row.finishReason;
          if (chunk.usageMetadata) row.usage = chunk.usageMetadata;
          if (chunk.modelVersion) row.actualModel = chunk.modelVersion;
        }
      } else {
        const openai = config.provider === "openai";
        const response = await fetch(openai ? "https://api.openai.com/v1/responses" : "https://api.anthropic.com/v1/messages", {
          method: "POST", signal: controller.signal,
          headers: { "Content-Type": "application/json", ...(openai ? { Authorization: `Bearer ${process.env.OPENAI_API_KEY}` } : { "x-api-key": process.env.ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01" }) },
          body: JSON.stringify(openai
            ? { model: config.model, instructions: p.system, input: user, reasoning: { effort: config.effort }, max_output_tokens: config.maxTokens, service_tier: config.tier, text: { format: { type: "json_object" } }, store: false, stream: true }
            : { model: config.model, system: p.system, messages: [{ role: "user", content: user }], output_config: { effort: config.effort }, max_tokens: config.maxTokens, stream: true }),
        });
        for await (const event of sse(response)) {
          if (event.type === "error" || event.type === "response.failed") throw new Error(redact(event.error?.message ?? event.response?.error?.message ?? "Provider stream failure"));
          if (event.type === "response.output_text.delta") consume(event.delta);
          if (event.type === "response.completed" || event.type === "response.incomplete") {
            row.finishReason = event.response.status;
            row.usage = event.response.usage;
            row.actualModel = event.response.model;
            row.actualTier = event.response.service_tier;
          }
          if (event.type === "content_block_delta" && event.delta.type === "text_delta") consume(event.delta.text);
          if (event.type === "message_start") {
            row.usage = event.message.usage;
            row.actualModel = event.message.model;
          }
          if (event.type === "message_delta") {
            row.finishReason = event.delta.stop_reason ?? row.finishReason;
            row.usage = { ...row.usage, ...event.usage };
          }
        }
      }
      const parsed = JSON.parse(row.text);
      row.jokes = parsed.jokes;
      row.wordCounts = parsed.jokes?.map(j => typeof j.text === "string" ? j.text.trim().split(/\s+/u).length : null);
      row.valid = ["STOP", "completed", "end_turn"].includes(row.finishReason)
        && parsed.relevant === true && parsed.jokes?.length === 1
        && parsed.jokes.every(j => typeof j.text === "string" && j.text.trim() && !j.text.includes("?") && motions.has(j.motion) && Number.isFinite(j.intensity) && j.intensity >= 0 && j.intensity <= 1 && Number.isFinite(j.score) && j.score >= 1 && j.score <= 10)
        && row.wordCounts.every(n => n > 0 && n <= 20) && !parsed.callback && !parsed.followUpQuestion
        && row.completeJokeMs !== null;
    } catch (error) {
      row.error = redact(error.message);
      row.status = error.status;
      if ([401, 403, 404].includes(error.status) || row.error.startsWith("Missing ")) unavailable.add(id);
    } finally {
      clearTimeout(timer);
      controller.abort();
    }
    row.totalMs = elapsed();
    report.rows.push(row);
    save();
    console.log(JSON.stringify(row));
  }
}
console.log(`REPORT ${output.pathname}`);
