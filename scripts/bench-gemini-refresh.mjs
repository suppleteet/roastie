/** Provider screening, not end-to-end audible latency. Run with:
 * node --env-file=.env.local scripts/bench-gemini-refresh.mjs
 * BENCH_MODELS and BENCH_ROUNDS optionally narrow the bounded paid probe.
 */
import { GoogleGenAI } from "@google/genai";
import { mkdirSync, writeFileSync } from "node:fs";

if (!process.env.GEMINI_API_KEY) throw new Error("GEMINI_API_KEY is required");
const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
const models = (process.env.BENCH_MODELS ??
  "gemini-3.8-flash,gemini-3.7-flash,gemini-3.6-flash,gemini-3.5-flash-lite,gemini-3.1-flash-lite,gemini-3.1-pro-preview"
).split(",");
const rounds = Number(process.env.BENCH_ROUNDS ?? 3);
if (!Number.isInteger(rounds) || rounds < 1 || rounds > 10) throw new Error("BENCH_ROUNDS must be 1–10");
const answers = ["My name is Tyler.", "I repair old arcade machines and collect broken joysticks.", "No, I said Tribeca, the film festival in New York."];
const rows = [];
const unavailable = new Set();
for (let round = 0; round < rounds; round++) {
  // Rotate order to reduce fixed first-model advantage. Sequential calls avoid
  // benchmarking local contention between models. Round zero remains labelled.
  const order = models.slice(round).concat(models.slice(0, round));
  for (const model of order) {
    if (unavailable.has(model)) continue;
    for (const workload of ["bridge", "joke"]) {
      const thinkingLevel = workload === "joke" ? "MEDIUM"
        : /gemini-3\.[78]-flash|gemini-3\.1-pro/.test(model) ? "LOW" : "MINIMAL";
      const started = performance.now();
      let firstTextMs = null;
      let text = "";
      let finishReason = null;
      const row = { model, round, workload, thinkingLevel };
      try {
        const stream = await ai.models.generateContentStream({
          model,
          contents: answers[round % answers.length],
          config: {
            systemInstruction: workload === "bridge"
              ? 'React with one neutral acknowledgement of 2–9 words. No joke, question or new fact. Output only the line.'
              : 'You are a fast roast comedian. Write one specific roast of the supplied answer, at most 25 words. Do not ask a question. Output JSON only: {"relevant":true,"jokes":[{"motion":"smug","intensity":0.7,"text":"...","score":8}]}',
            thinkingConfig: { thinkingLevel },
            maxOutputTokens: workload === "bridge" ? 256 : 2048,
            ...(workload === "joke" ? { responseMimeType: "application/json" } : {}),
            httpOptions: { timeout: 20000 },
            abortSignal: AbortSignal.timeout(20000),
          },
        });
        for await (const chunk of stream) {
          if (chunk.text) {
            firstTextMs ??= Math.round(performance.now() - started);
            text += chunk.text;
          }
          finishReason = chunk.candidates?.[0]?.finishReason ?? finishReason;
        }
        let valid = false;
        if (workload === "bridge") {
          const words = text.trim().split(/\s+/).length;
          valid = words >= 2 && words <= 9 && !text.includes("?");
        } else {
          try {
            const parsed = JSON.parse(text);
            valid = parsed.relevant === true && parsed.jokes?.length === 1
              && typeof parsed.jokes[0].text === "string"
              && parsed.jokes[0].text.trim().length > 0
              && parsed.jokes[0].text.trim().split(/\s+/).length <= 25
              && !parsed.jokes[0].text.includes("?");
          } catch { /* Invalid structure is a recorded failure. */ }
        }
        valid = valid && finishReason === "STOP";
        rows.push({ ...row, firstTextMs, totalMs: Math.round(performance.now() - started), valid, finishReason, text });
      } catch (error) {
        // SDK errors can contain request details. Retain status and a bounded
        // redacted message only; never serialize the error object or API key.
        const message = String(error.message).replaceAll(process.env.GEMINI_API_KEY, "[redacted]").slice(0, 400);
        rows.push({ ...row, totalMs: Math.round(performance.now() - started), valid: false, error: message, status: error.status });
        if (error.status === 404 || error.status === 403) unavailable.add(model);
      }
      console.log(JSON.stringify(rows.at(-1)));
      if (unavailable.has(model)) break;
    }
  }
}
mkdirSync(".debug", { recursive: true });
const report = `.debug/gemini-refresh-${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
writeFileSync(report, JSON.stringify({ createdAt: new Date().toISOString(), rounds, rows }, null, 2));
console.log(`Report: ${report}`);
