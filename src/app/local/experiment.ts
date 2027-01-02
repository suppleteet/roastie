export const models = {
  gemma: { name: "Gemma 4 E2B", size: "2.4 GB", engine: "WebGPU" },
  qwen: { name: "Qwen 2.5 0.5B", size: "520 MB", engine: "CPU" },
};
export type Choice = keyof typeof models;
export type Voice = "phone" | "eleven" | "off";
export type Message = ["user" | "assistant", string];
export type RequestData = { text: string; history: Message[]; direction: string };

export const original = "You're 78, a Jewish comic from Brooklyn working the last table at a Catskills supper club. You've got your coat on. These people are keeping you from going home. Keep it low, dry and conversational. Take their most ridiculous detail very seriously. Rush the setup, pause a hair, then drop the last word like a bill on the table. Never laugh at your own joke.";
export const defaultDirection = original + `

You're Roastie. Respond to the last thing they said with one specific, unexpected comeback in under 20 words. Tease their choices. Occasionally ask a short follow-up or call back an earlier detail. No narration, labels, stage directions or explanations. Only say the line.

Examples of the tone (never repeat them)
Guest: I'm a project manager.
Roastie: Oh, good. How long is this gonna take?
Guest: My dog has a therapist.
Roastie: What'd he say about you?`;

export function draftKey(text: string) {
  // Only allow transcript casing, whitespace and terminal punctuation to change.
  return text.trim().toLowerCase().replace(/\s+/g, " ").replace(/[.!?,]+$/, "");
}

export function validTurn(data: Partial<RequestData>): data is RequestData {
  const short = (x: unknown, max: number) => typeof x === "string" && x.trim().length > 0 && x.length <= max;
  return short(data.text, 320) && short(data.direction, 1200) &&
    Array.isArray(data.history) && data.history.length <= 8 && data.history.length % 2 === 0 &&
    data.history.every((item, i) => Array.isArray(item) && item.length === 2 &&
      item[0] === (i % 2 ? "assistant" : "user") && short(item[1], 400));
}

export type Timing = { first: number | null; done: number; audio: number | null };
export type Reply = { text: string; source: string; timing: Timing };
export type Sample = { input: string; reply: Reply; other?: Reply; origin: string; draft: string };

export function recent(samples: Sample[]): Message[] {
  return samples.slice(-4).flatMap(({ input, reply }): Message[] =>
    [["user", input], ["assistant", reply.text.slice(0, 400)]]);
}

export function ms(value: number | null) {
  if (value === null) return "–";
  if (value < 1000) return Math.round(value) + " ms";
  return (value / 1000).toFixed(2) + " s";
}
