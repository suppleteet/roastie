import type { Voice } from "./experiment";

type Recognition = {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  start(): void;
  abort(): void;
  onresult: (e: { results: SpeechRecognitionResultList }) => void;
  onerror: (e: { error: string }) => void;
  onend: () => void;
  onspeechend: () => void;
  onspeechstart: () => void;
};

export function speechAPI() {
  type Constructor = new () => Recognition;
  const w = window as Window & { SpeechRecognition?: Constructor; webkitSpeechRecognition?: Constructor };
  return w.SpeechRecognition || w.webkitSpeechRecognition;
}

export function listen(
  interim: (value: string) => void,
  final: (value: string, end?: number) => void,
  error: (message: string) => void,
) {
  const API = speechAPI();
  if (!API) throw new Error("No browser dictation. Use the keyboard.");
  const mic = new API();
  mic.lang = "en-US";
  mic.continuous = false;
  mic.interimResults = true;
  let finished = false;
  let speechEnd: number | undefined;
  const stop = () => {
    finished = true;
    try { mic.abort(); } catch { /* already closed */ }
  };
  mic.onspeechstart = () => { speechEnd = undefined; };
  mic.onspeechend = () => { speechEnd = performance.now(); };
  mic.onresult = ({ results }) => {
    if (finished) return;
    const segments = Array.from(results);
    const value = segments.map(s => s[0].transcript.trim()).join(" ").trim();
    if (!value) return;
    if (segments.every(s => s.isFinal)) {
      stop();
      final(value, speechEnd);
    } else interim(value);
  };
  mic.onerror = ({ error: code }) => {
    if (finished) return;
    finished = true;
    error(code === "not-allowed" ? "Allow microphone access in Chrome, or type below." :
      code === "no-speech" ? "Didn't hear anything. Tap the mic to try again." :
      "Chrome dictation stopped (" + code + "). Try typing.");
  };
  mic.onend = () => {
    if (finished) return;
    finished = true;
    error("No final transcript. Check the words below before sending.");
  };
  mic.start();
  return stop;
}

// Chromium streams the first MP3 frames as they arrive. Other browsers buffer
// the clip. 'playing' measures browser playback, not the speaker's acoustic delay.
async function streamMp3(player: HTMLAudioElement, response: Response, signal: AbortSignal) {
  if (!response.body || !window.MediaSource?.isTypeSupported("audio/mpeg")) {
    const clip = await response.blob();
    signal.throwIfAborted();
    player.src = URL.createObjectURL(clip);
    return player.play();
  }
  const media = new MediaSource();
  const opened = new Promise<void>(ok => media.addEventListener("sourceopen", () => ok(), { once: true }));
  player.src = URL.createObjectURL(media);
  const playing = player.play();
  // Attach a rejection handler even when a user stops before sourceopen.
  void playing.catch(() => {});
  await opened;
  signal.throwIfAborted();
  const buffer = media.addSourceBuffer("audio/mpeg");
  const reader = response.body.getReader();
  while (!signal.aborted) {
    const { value, done } = await reader.read();
    if (done) break;
    await new Promise<void>((ok, fail) => {
      buffer.onupdateend = () => ok();
      buffer.onerror = () => fail(new Error("Invalid voice audio."));
      buffer.appendBuffer(value as Uint8Array<ArrayBuffer>);
    });
  }
  if (media.readyState === "open") media.endOfStream();
  await playing;
}

export function speak(voice: Voice, text: string, started: () => void, ended: (issue?: string) => void) {
  const ctrl = new AbortController();
  const player = new Audio();
  const timer = window.setTimeout(() => finish("Playback timed out. Tap replay."), 30000);
  let speech: SpeechSynthesisUtterance | undefined;
  function release() {
    clearTimeout(timer);
    ctrl.abort();
    if (speech) window.speechSynthesis.cancel();
    if (player.src) {
      player.pause();
      URL.revokeObjectURL(player.src);
      player.removeAttribute("src");
      player.load();
    }
  }
  function finish(issue?: string) {
    if (ctrl.signal.aborted) return;
    release();
    ended(issue);
  }
  function begin() {
    if (!ctrl.signal.aborted) started();
  }
  if (voice === "phone" && window.speechSynthesis) {
    const synth = window.speechSynthesis;
    const local = synth.getVoices().find(v => v.localService && v.lang.startsWith("en"));
    speech = new SpeechSynthesisUtterance(text);
    speech.lang = "en-US";
    if (local) speech.voice = local;
    speech.onstart = begin;
    speech.onend = () => finish();
    speech.onerror = () => finish("Phone voice unavailable. Try ElevenLabs or read the text.");
    synth.speak(speech);
  } else if (voice === "eleven") {
    player.onplaying = () => { player.onplaying = null; begin(); };
    player.onended = () => finish();
    player.onerror = () => finish("Audio stopped. Try replay or switch to phone voice.");
    void fetch("/api/tts", {
      method: "POST", headers: { "Content-Type": "application/json" }, signal: ctrl.signal,
      body: JSON.stringify({
        text: text.slice(0, 400), experienceType: "roast",
        voiceSettings: { stability: 0.5, similarity_boost: 0.5, style: 1, speed: 1, use_speaker_boost: true },
      }),
    }).then(response => {
      if (!response.ok) throw new Error("ElevenLabs unavailable.");
      return streamMp3(player, response, ctrl.signal);
    }).catch(() => finish("Couldn't play ElevenLabs. Try replay or switch to phone voice."));
  } else {
    queueMicrotask(() => finish("Choose a supported voice to listen."));
  }
  return release;
}
