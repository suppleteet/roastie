"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { InteractionWebRTCConnection, InteractionWebRTCTransport } from "gemini-live-sdk/web";
import { auditionKey, direction, isPresetName, originalPresets } from "@/lib/duplexOptions";
import VoicePicker from "./VoicePicker";
import styles from "./voice.module.css";

type Call = {
  abort: AbortController;
  mic?: MediaStream;
  transport?: InteractionWebRTCTransport;
  session?: InteractionWebRTCConnection;
  timer?: number;
};

function release(call: Call) {
  call.abort.abort();
  clearInterval(call.timer);
  call.mic?.getTracks().forEach(track => track.stop());
  const session = call.session;
  if (!session) return call.transport?.close();
  session.transport.setAudioElement(null);
  void session.cancel().catch(() => session.detach());
}

function Handset({ down }: { down?: boolean }) {
  return <svg viewBox="0 0 24 24" width="23" height="23" aria-hidden style={{ transform: down ? "rotate(135deg)" : undefined }}>
    <path fill="currentColor" d="M6.6 10.8a15 15 0 0 0 6.6 6.6l2.2-2.2a1.2 1.2 0 0 1 1.3-.25c1.17.4 2.4.61 3.7.61.87 0 1.6.62 1.6 1.54v3.35c0 .87-.74 1.55-1.6 1.55C10.2 22 2 13.8 2 3.6 2 2.7 2.7 2 3.55 2H7c.87 0 1.5.69 1.5 1.56 0 1.3.2 2.53.6 3.7.17.44.09.94-.26 1.3z"/>
  </svg>;
}

export default function DuplexPage() {
  const current = useRef<Call | null>(null);
  const output = useRef<HTMLAudioElement>(null);
  const [phase, setPhase] = useState<"idle" | "mic" | "connecting" | "live" | "ended">("idle");
  const [mode, setMode] = useState<"clean" | "vulgar">("clean");
  const [voice, setVoice] = useState(originalPresets[0]);
  const [notes, setNotes] = useState(direction);
  const [muted, setMuted] = useState(false);
  const [error, setError] = useState("");
  const [paused, setPaused] = useState(false);
  const [seconds, setSeconds] = useState(0);

  const end = useCallback((message = "") => {
    const call = current.current;
    if (!call) return;
    current.current = null;
    release(call);
    setError(message);
    setPhase("ended");
    setPaused(false);
    setMuted(false);
  }, []);
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const preset = params.get("voice");
    if (params.get("audition") === "1") {
      try {
        const note = sessionStorage.getItem(auditionKey);
        if (note && note.length <= 650) setNotes(note);
      } catch { /* Keep the default live direction if storage is unavailable. */ }
    }
    if (isPresetName(preset)) setVoice(preset);
    const stop = () => end();
    window.addEventListener("pagehide", stop);
    return () => {
      window.removeEventListener("pagehide", stop);
      stop();
    };
  }, [end]);

  async function start() {
    const audio = output.current;
    if (current.current || !audio) return;
    setError("");
    if (!navigator.mediaDevices?.getUserMedia || !window.RTCPeerConnection) {
      setError("Open this link in Chrome with microphone access enabled.");
      return;
    }
    const call: Call = { abort: new AbortController() };
    current.current = call;
    setPhase("mic");
    setSeconds(0);
    let failure = "Allow microphone access in Chrome, then call again.";
    try {
      const mic = await navigator.mediaDevices.getUserMedia({
        video: false,
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      if (current.current !== call) return mic.getTracks().forEach(t => t.stop());
      call.mic = mic;
      mic.getAudioTracks()[0]?.addEventListener("ended", () => {
        if (current.current === call) end("Microphone disconnected.");
      }, { once: true });
      setPhase("connecting");
      failure = "Couldn’t reach the call server. Try again in Chrome.";
      const [res, sdk] = await Promise.all([
        fetch("/api/duplex", {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-roastie-call": "duplex" },
          body: JSON.stringify({ mode, voice, direction: notes }),
          signal: AbortSignal.any([call.abort.signal, AbortSignal.timeout(20000)]),
        }),
        import("gemini-live-sdk/web"),
      ]);
      const data = await res.json();
      if (current.current !== call) return;
      if (!res.ok || !data.interactionId || !data.authToken) {
        end(typeof data.error === "string" ? data.error : failure);
        return;
      }
      failure = "Gemini couldn’t connect the audio. Try again on a different network.";
      const client = new sdk.GoogleGenAI({ apiKey: data.authToken, apiVersion: "v1beta" });
      const transport = new sdk.InteractionWebRTCTransport({ mediaStream: mic, audioElement: audio });
      call.transport = transport;
      const session = await client.interactions.connect(data.interactionId,
        { transport, api_version: "v1beta" }, { timeout_ms: 25000 });
      if (current.current !== call) return void session.cancel().catch(() => session.detach());
      call.session = session;
      setPhase("live");
      const began = Date.now();
      call.timer = window.setInterval(() => {
        if (current.current !== call) return;
        const elapsed = Math.floor((Date.now() - began) / 1000);
        setSeconds(elapsed);
        if (elapsed >= 180) end();
        else if (elapsed >= 2) setPaused(audio.paused);
      }, 500);
      failure = "The audio connection dropped. Call again to restart.";
      for await (const event of session.receive()) {
        if (current.current !== call) return;
        if (event.event_type === "error" || event.event_type === "interaction.requires_reconnection") {
          end(failure);
          return;
        }
      }
      if (current.current === call) end();
    } catch {
      if (current.current === call) end(failure);
    }
  }

  const live = phase === "live";
  const busy = live || phase === "connecting" || phase === "mic";
  const status = live ? (muted ? "Muted" : "On air") :
    phase === "mic" ? "Waiting for microphone" : phase === "connecting" ? "Calling Roastie" :
    phase === "ended" ? "Call ended" : "Voice only";
  return <main className={styles.room}>
    <audio ref={output} autoPlay playsInline />
    <section className={styles.phone}>
      <header><strong>Puppet Line</strong><span>Duplex 1</span></header>
      <div className={styles.stage}>
        <div className={styles.photo} data-live={live && !muted}><img src="/puppets/roastie.png" alt=""/></div>
        <h1>Roastie</h1>
        <p role="status">{status}{busy && " · " + voice}</p>
        {live && <time>{Math.floor(seconds/60)}:{String(seconds%60).padStart(2, "0")}</time>}
      </div>
      <div className={styles.controls}>
        {error && <p role="alert">{error}</p>}
        {!busy && <div className={styles.options}>
          <VoicePicker voice={voice} choose={setVoice}/>
          <details onToggle={e => { if (e.currentTarget.open) e.currentTarget.scrollIntoView({ block: "nearest" }); }}>
            <summary>Actor directions</summary>
            <textarea aria-label="Actor directions" rows={6} maxLength={650} value={notes} onChange={e => setNotes(e.target.value)}/>
            <button type="button" onClick={() => setNotes(direction)}>Restore original</button>
          </details>
        </div>}
        {!busy && <div className={styles.modes} role="group" aria-label="Language">
          <button aria-pressed={mode === "clean"} onClick={() => setMode("clean")}>Clean</button>
          <button aria-pressed={mode === "vulgar"} onClick={() => setMode("vulgar")}>Unfiltered</button>
        </div>}
        {live && paused && <button className={styles.sound} onClick={() => void output.current?.play().catch(() => setPaused(true))}>Tap for sound</button>}
        <div className={styles.actions}>
          {live && <button className={styles.mute} onClick={() => {
            current.current?.transport?.setAudioEnabled(muted);
            setMuted(!muted);
          }}>{muted ? "Unmute" : "Mute"}</button>}
          {busy ? <button className={styles.stop} onClick={() => end()}><Handset down/>{live ? "Hang up" : "Cancel"}</button>
            : <button className={styles.start} onClick={start}><Handset/>{phase === "ended" ? "Call again" : "Call Roastie"}</button>}
        </div>
        <small>Gemini Live hears your mic during the call.<br/>Camera off · 3 minute limit</small>
      </div>
    </section>
  </main>;
}
