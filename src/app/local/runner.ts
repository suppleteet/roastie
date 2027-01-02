import { draftKey, type RequestData, type Reply } from "./experiment";

type Draft = {
  id: number;
  key: string;
  output: string;
  first?: number;
  done?: number;
  error?: string;
  changed?: () => void;
  early: boolean;
};

export type Progress = { label: string; loaded: number; total: number };
type WorkerEvent = Progress & {
  type: "loading" | "ready" | "text" | "done" | "error";
  id?: number;
  message: string;
  delta: string;
};

export class LocalRunner {
  private worker = new Worker("/roastie-local.js");
  private request = 0;
  private draft?: Draft;

  constructor(model: string, system: string, progress: (value: Progress | null) => void, fail: (reason: string) => void) {
    this.worker.onerror = e => fail(e.message || "The local model stopped. Try the smaller model.");
    this.worker.onmessage = ({ data }: MessageEvent<WorkerEvent>) => {
      if (data.type === "loading") return progress(data);
      if (data.type === "ready") return progress(null);
      if (data.type === "error" && !data.id) return fail(data.message);
      const draft = this.draft;
      if (!draft || data.id !== draft.id) return;
      if (data.type === "text") {
        draft.output += data.delta;
        if (draft.output.trim()) draft.first ??= performance.now();
      } else if (data.type === "done") {
        draft.done = performance.now();
        if (!draft.output.trim()) draft.error = "Empty response. Try a shorter prompt.";
      } else if (data.type === "error") {
        draft.error = data.message;
      }
      draft.changed?.();
    };
    this.worker.postMessage({ type: "load", model, system });
  }

  // Nothing from an interim transcript reaches the UI, TTS or the cloud.
  start(data: RequestData, early: boolean) {
    const key = draftKey(data.text);
    if (this.draft?.key === key && !this.draft.error) return this.draft;
    const id = ++this.request;
    const draft: Draft = { id, early, key, output: "" };
    this.draft = draft;
    this.worker.postMessage({ type: "generate", id, system: data.direction, text: data.text, history: data.history });
    return draft;
  }

  finish(data: RequestData, origin: number, source: string, signal: AbortSignal, stream: (s: string) => void) {
    const draft = this.start(data, false);
    return new Promise<Reply>((resolve, reject) => {
      const abort = () => reject(new Error("Generation stopped"));
      signal.addEventListener("abort", abort, { once: true });
      draft.changed = () => {
        if (signal.aborted) return abort();
        const text = draft.output.trim().replace(/^Roastie:\s*/i, "");
        stream(text);
        if (draft.done === undefined && !draft.error) return;
        signal.removeEventListener("abort", abort);
        this.draft = undefined;
        if (draft.done === undefined || draft.error || !text) return reject(new Error(draft.error || "No words returned."));
        resolve({ text, source, timing: {
          first: Math.max(0, (draft.first ?? draft.done) - origin),
          done: Math.max(0, draft.done - origin), audio: null,
        }});
      };
      draft.changed();
    });
  }

  stop() {
    if (this.draft) this.worker.postMessage({ type: "stop" });
    this.draft = undefined;
  }

  dispose() {
    this.worker.onmessage = null;
    this.worker.onerror = null;
    this.worker.terminate();
  }
}

export async function compare(data: RequestData, origin: number, signal: AbortSignal): Promise<Reply> {
  const response = await fetch("/api/local-compare", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data), signal,
  });
  if (!response.ok) throw new Error("Gemini is unavailable.");
  const { text, source } = await response.json();
  if (!text?.trim()) throw new Error("Empty Gemini response.");
  // This route returns a complete line. Don't compare its server-side TTFT
  // against client-visible streaming time.
  return { text, source, timing: { first: null, done: performance.now() - origin, audio: null } };
}
