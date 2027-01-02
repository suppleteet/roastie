import { describe, expect, it, vi, afterEach } from "vitest";
import { defaultDirection, draftKey, recent, validTurn } from "./experiment";
import { LocalRunner } from "./runner";

const turn = { text: "I ride a bike.", direction: defaultDirection, history: [] };

describe("local soundcheck", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("allows a final punctuation edit, but discards a changed premise", () => {
    expect(draftKey("  I ride a BIKE")).toBe(draftKey(turn.text));
    expect(draftKey("I ride a bike sometimes")).not.toBe(draftKey(turn.text));
    expect(draftKey("I don't ride a bike.")).not.toBe(draftKey(turn.text));
  });

  it("retains four accepted exchanges, excluding the other option", () => {
    const reply = { text: "Chosen line", source: "Gemma", timing: { first: 120, done: 400, audio: null } };
    const history = recent(Array.from({length: 6}, (_, i) => ({
      input: String(i), origin: "Send", draft: "Typed", reply, other: { ...reply, text: "Runner up" },
    })));
    expect(history).toHaveLength(8);
    expect(history[0]).toEqual(["user", "2"]);
    expect(history.at(-1)).toEqual(["assistant", "Chosen line"]);
    expect(validTurn({ ...turn, history })).toBe(true);
    expect(validTurn({ ...turn, history: [...history, ...history] })).toBe(false);
    expect(validTurn({ ...turn, text: " ".repeat(30) })).toBe(false);
    expect(validTurn({ ...turn, direction: "x".repeat(1201) })).toBe(false);
  });

  it("keeps drafts private, ignores stale chunks and promotes the last matching draft", async () => {
    const sent = vi.fn();
    let emit: (id: number, type: string, delta?: string) => void;
    class WorkerStub {
      postMessage = sent;
      onmessage?: (e: { data: object }) => void;
      constructor() { emit = (id, type, delta) => this.onmessage?.({data:{id, type, delta}}); }
    }
    vi.stubGlobal("Worker", WorkerStub);
    const stream = vi.fn();
    const runner = new LocalRunner("gemma", turn.direction, vi.fn(), vi.fn());
    runner.start({ ...turn, text: "I ride a car" }, true);
    runner.start({ ...turn, text: "I ride a bike" }, true);
    emit!(1, "text", "Wrong");
    emit!(2, "text", "Right");
    emit!(2, "done");
    expect(stream).not.toHaveBeenCalled();
    const result = await runner.finish(turn, performance.now(), "Gemma", new AbortController().signal, stream);
    expect(sent).toHaveBeenCalledTimes(3);
    expect(result.text).toBe("Right");
    expect(result.timing).toEqual({ first: 0, done: 0, audio: null });
  });
});
