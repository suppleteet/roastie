/** Credentialed local session + streaming joke/TTS smoke comparison.
 * node scripts/bench-gemini-app.mjs (requires running Next server)
 * Uses synthetic answers only. Writes generated measurements under .debug.
 */
import { mkdirSync, writeFileSync } from "node:fs";
const base = process.env.ROASTIE_BASE_URL ?? "http://localhost:3000";
const models = (process.env.BENCH_MODELS ?? "gemini-3.6-flash,gemini-3.7-flash").split(",");
const rows = [];
const samples = [
  { question: "What's your name?", userAnswer: "Tyler" },
  { question: "What do you do for fun?", userAnswer: "I restore arcade machines and have two cats called Pickle and Biscuit." },
];
async function post(route, body) {
  return fetch(`${base}/api/${route}`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body), signal: AbortSignal.timeout(30000),
  });
}
for (const experienceType of ["roast", "toast"]) {
  for (const model of [...models].reverse()) {
    let session;
    try {
      const response = await post("comedian-session", { model, experienceType, persona: "kvetch", contentMode: "clean", burnIntensity: 5 });
      session = await response.json();
      if (!response.ok || !session.sessionId) throw new Error(`session HTTP ${response.status}`);
      for (const sample of samples) {
        const start = performance.now();
        const response = await post("generate-speak", {
          model, experienceType, sessionId: session.sessionId, ...sample,
          context: "answer_roast", persona: "kvetch", contentMode: "clean", burnIntensity: 5,
          maxJokes: 1, streamingTts: true,
          baseVoiceSettings: { stability: 0.5, similarity_boost: 0.75, style: 0, use_speaker_boost: true, speed: 1 },
        });
        if (!response.ok || !response.body) throw new Error(`generate-speak HTTP ${response.status}`);
        const row = { model, experienceType, answer: sample.userAnswer, firstTokenMs: null, firstJokeMs: null, firstAudioMs: null, totalMs: null, jokes: [], audioEnds: [], errors: [], meta: [], done: false };
        const decoder = new TextDecoder();
        let buffer = "";
        for await (const chunk of response.body) {
          buffer += decoder.decode(chunk, { stream: true });
          let end;
          while ((end = buffer.indexOf("\n\n")) >= 0) {
            const eventBlock = buffer.slice(0, end);
            buffer = buffer.slice(end + 2);
            for (const line of eventBlock.split("\n")) {
              if (!line.startsWith("data: ")) continue;
              const event = JSON.parse(line.slice(6));
              const ms = Math.round(performance.now() - start);
              if (event.type === "progress" && event.stage === "model-first-token") row.firstTokenMs ??= ms;
              if (event.type === "joke") { row.firstJokeMs ??= ms; row.jokes.push(event.text); }
              if (event.type === "audio") row.firstAudioMs ??= ms;
              if (event.type === "audio-end") row.audioEnds.push(event);
              if (event.type === "error") row.errors.push(event);
              if (event.type === "meta") row.meta.push(event);
              if (event.type === "done") row.done = true;
            }
          }
        }
        row.totalMs = Math.round(performance.now() - start);
        row.ok = row.done && row.jokes.length > 0 && row.firstAudioMs !== null
          && row.audioEnds.length === row.jokes.length && row.audioEnds.every((end) => !end.failed)
          && row.errors.length === 0;
        rows.push(row);
        console.log(JSON.stringify(row));
      }
      const start = performance.now();
      const utility = await post("rephrase-question", { model, experienceType, persona: "kvetch", question: "What do you do for fun?", knownFacts: ["name:Tyler"], previousLine: "That explains the arcade machines." });
      const body = await utility.json();
      const row = { model, experienceType, utility: true, totalMs: Math.round(performance.now() - start), status: utility.status, body };
      rows.push(row); console.log(JSON.stringify(row));
    } catch (error) {
      rows.push({ model, experienceType, error: String(error.message).slice(0, 200) });
      console.log(JSON.stringify(rows.at(-1)));
    } finally {
      if (session?.sessionId) await fetch(`${base}/api/comedian-session`, {
        method: "DELETE", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId: session.sessionId, bridgeSessionId: session.bridgeSessionId }),
        signal: AbortSignal.timeout(5000),
      }).catch(() => {});
    }
  }
}
mkdirSync(".debug", { recursive: true });
const path = `.debug/gemini-app-${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
writeFileSync(path, JSON.stringify({ createdAt: new Date().toISOString(), rows }, null, 2));
console.log(`Report: ${path}`);
