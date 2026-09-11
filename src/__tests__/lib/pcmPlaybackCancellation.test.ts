import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { usePcmPlayback } from "@/components/audio/usePcmPlayback";

const originalAudioContext = window.AudioContext;
afterEach(() => {
  // setup.ts defines this writable property as non-configurable; stubGlobal
  // attempts to redefine the descriptor, so replace/restore only its value.
  Reflect.set(window, "AudioContext", originalAudioContext);
  vi.unstubAllGlobals();
});

function audioMock() {
  let resolveDecode: (value: { duration: number }) => void = () => {};
  const decoded = new Promise<{ duration: number }>(resolve => { resolveDecode = resolve; });
  const source = vi.fn(() => ({ connect: vi.fn(), start: vi.fn(), stop: vi.fn() }));
  const constructed = vi.fn();
  class Context {
    state = "running";
    currentTime = 0;
    sampleRate = 48000;
    destination = {};
    constructor() { constructed(); }
    addEventListener() {}
    createAnalyser() { return { connect() {}, getFloatTimeDomainData() {} }; }
    createGain() { return { connect() {}, gain: { value: 1 } }; }
    createMediaStreamDestination() { return { stream: {} }; }
    createBufferSource = source;
    createBuffer() { return { duration: .1 }; }
    decodeAudioData() { return decoded; }
    close() { this.state = "closed"; return Promise.resolve(); }
  }
  Reflect.set(window, "AudioContext", Context);
  vi.stubGlobal("requestAnimationFrame", () => 1);
  vi.stubGlobal("cancelAnimationFrame", () => {});
  return { resolveDecode, source, constructed };
}

describe("decoded preview audio cancellation", () => {
  it("drops an aborted decode before it can schedule a source", async () => {
    const mock = audioMock();
    const { result, unmount } = renderHook(usePcmPlayback);
    const abort = new AbortController();
    const pending = result.current.decodeAndEnqueue(new ArrayBuffer(8), 1, abort.signal);
    abort.abort();
    await act(async () => { mock.resolveDecode({ duration: .1 }); await pending; });
    expect(mock.source).not.toHaveBeenCalled();
    unmount();
  });
  it("never recreates an AudioContext after unmount during decoding", async () => {
    const mock = audioMock();
    const { result, unmount } = renderHook(usePcmPlayback);
    const pending = result.current.decodeAndEnqueue(new ArrayBuffer(8));
    unmount();
    await act(async () => { mock.resolveDecode({ duration: .1 }); await pending; });
    expect(mock.source).not.toHaveBeenCalled();
    expect(mock.constructed).toHaveBeenCalledTimes(1);
  });
  it("does not create a context for an already aborted request", async () => {
    const mock = audioMock();
    const { result, unmount } = renderHook(usePcmPlayback);
    const abort = new AbortController(); abort.abort();
    await result.current.decodeAndEnqueue(new ArrayBuffer(8), 1, abort.signal);
    expect(mock.constructed).not.toHaveBeenCalled();
    unmount();
  });
});
