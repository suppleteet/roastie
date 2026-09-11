"use client";
import { Suspense, useEffect, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import SammyCharacter from "@/components/puppet/SammyCharacter";
import type { SammySignals } from "@/puppet/sammy/SammyRig";
import { usePcmPlayback } from "@/components/audio/usePcmPlayback";
import { useSessionStore } from "@/store/useSessionStore";

function Envelope({ controls, mode }: { controls: React.RefObject<SammySignals>; mode: string }) {
  useFrame(({ clock }) => {
    if (mode === "voice") controls.current.audioAmplitude = useSessionStore.getState().audioAmplitude;
    if (mode === "demo") {
      const t = clock.elapsedTime;
      controls.current.audioAmplitude = Math.max(0, Math.sin(t * 2.1)) * (.12 + .3 * Math.max(0, Math.sin(t * 16)));
    }
  }, -1);
  return null;
}

function Framing({ close }: { close: boolean }) {
  const camera = useThree(state => state.camera);
  useEffect(() => {
    camera.position.set(close ? 1.05 : 3, close ? 2.38 : 2.2, close ? 2.15 : 5.8);
  }, [camera, close]);
  return <OrbitControls target={close ? [0, 2.27, 0] : [0, 1.35, 0]} minDistance={.6} maxDistance={8} />;
}

export default function SammyPage() {
  const controls = useRef<SammySignals>({ audioAmplitude: 0, bindPose: true, animate: true, secondaryMotion: true, expression: 0 });
  const [mode, setMode] = useState("bind");
  const [wireframe, setWireframe] = useState(false);
  const [close, setClose] = useState(false);
  const [message, setMessage] = useState("A-pose • slightly open bind mouth • no animation clips");
  const [busy, setBusy] = useState(false);
  const request = useRef<AbortController | null>(null);
  const playback = usePcmPlayback();
  const playbackRef = useRef(playback);
  playbackRef.current = playback;
  useEffect(() => () => { request.current?.abort(); }, []);
  const choosePose = (pose: string) => {
    request.current?.abort();
    void playback.flush();
    controls.current.bindPose = pose === "bind";
    controls.current.audioAmplitude = 0;
    setMode(pose);
  };
  const voiceTest = async () => {
    if (busy) return;
    choosePose("voice");
    const abort = new AbortController();
    request.current = abort;
    const timeout = setTimeout(() => abort.abort(), 20000);
    setBusy(true); setMessage("Preparing a short ElevenLabs voice test…");
    try {
      await playbackRef.current.warmUp();
      const response = await fetch("/api/tts", {
        method: "POST", headers: { "Content-Type": "application/json" }, signal: abort.signal,
        body: JSON.stringify({ text: "Tyler, you've given me arms, legs, and a tie. At my age, I was hoping for a pension.", experienceType: "roast" }),
      });
      if (!response.ok) throw new Error(`Voice test failed (${response.status}). Try the silent talk-cycle control.`);
      const audio = await response.arrayBuffer();
      if (abort.signal.aborted) return;
      await playbackRef.current.decodeAndEnqueue(audio, 1, abort.signal);
      if (abort.signal.aborted) return;
      setMessage("Live playback envelope drives the jaw. The voice itself has not been redesigned.");
    } catch (error) {
      if (request.current === abort) setMessage(abort.signal.aborted ? "Voice test cancelled or timed out. Silent controls remain available." : error instanceof Error ? error.message : "Voice test unavailable.");
    } finally {
      clearTimeout(timeout); setBusy(false);
    }
  };
  return (
    <main style={{ height: "100dvh", display: "flex", flexDirection: "column", background: "#242522", color: "#eee5d2" }}>
      <header style={{ padding: "18px 22px 12px", display: "flex", alignItems: "baseline", gap: 18, flexWrap: "wrap" }}>
        <h1 style={{ fontSize: 22, fontWeight: 700 }}>Sammy Schmooz</h1>
        <span style={{ color: "#b4ae9f", fontSize: 13 }}>Character workshop / first pass</span>
        <a href="/" style={{ marginLeft: "auto", textDecoration: "underline", fontSize: 13 }}>Back to Roastie</a>
      </header>
      <section style={{ flex: 1, minHeight: 0 }} aria-label="Sammy 3D preview">
        <Canvas dpr={[1, 1.5]} camera={{ position: [3, 2.2, 5.8], fov: 31 }} gl={{ antialias: true }}>
          <color attach="background" args={["#242522"]} />
          <hemisphereLight args={["#fff1d5", "#464745", 2.3]} />
          <directionalLight position={[-3, 5, 4]} intensity={3.2} color="#ffe0b4" />
          <directionalLight position={[3, 3, -2]} intensity={3} color="#bdd6ff" />
          <Suspense fallback={null}><SammyCharacter controls={controls} wireframe={wireframe} /></Suspense>
          <Envelope controls={controls} mode={mode} />
          <Framing close={close} />
          <gridHelper args={[4, 20, "#56594f", "#363a34"]} />
        </Canvas>
      </section>
      <footer style={{ padding: "14px 22px 20px", display: "grid", gap: 12, fontSize: 13, background: "#1c1e1b" }}>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "center" }}>
          {[["bind", "A-pose"], ["idle", "Performance pose"], ["demo", "Silent talk cycle"]].map(([pose, label]) => (
            <button key={pose} onClick={() => choosePose(pose)} aria-pressed={mode === pose} style={{ border: "1px solid #746b55", borderRadius: 5, padding: "8px 12px", background: mode === pose ? "#615137" : "transparent" }}>{label}</button>
          ))}
          <button disabled={busy} onClick={() => void voiceTest()} style={{ border: "1px solid #746b55", borderRadius: 5, padding: "8px 12px" }}>Play voice test</button>
          <button onClick={() => setClose(value => !value)} style={{ border: "1px solid #746b55", borderRadius: 5, padding: "8px 12px" }}>{close ? "Full body" : "Inspect face"}</button>
          <label><input type="checkbox" checked={wireframe} onChange={e => setWireframe(e.target.checked)} /> Wireframe</label>
          <label><input type="checkbox" defaultChecked onChange={e => { controls.current.secondaryMotion = e.target.checked; }} /> Arm / foot simulation</label>
          <label>Brow attitude <input type="range" aria-label="Brow attitude" min="-1" max="1" step="0.01" defaultValue="0" onChange={e => { controls.current.expression = Number(e.target.value); }} /></label>
        </div>
        <p role="status" style={{ color: "#bbb4a5" }}>{message}</p>
        <p style={{ color: "#888c81", fontSize: 12 }}>Drag to orbit · scroll or pinch to inspect · preview only; existing call puppet unchanged</p>
      </footer>
    </main>
  );
}
