"use client";

import { useEffect, useRef, useState } from "react";
import { fallbackVoices, isPresetName, originalPresets, sampleLine, type Preset } from "@/lib/duplexOptions";
import styles from "./voice.module.css";

function rank(v: Preset) {
  if (originalPresets.includes(v.id)) return -1;
  const text = v.info + " " + (v.description ?? "");
  return (/\bmale\b/i.test(v.info) ? 8 : 0) + (/\b(en-US|american|new york|brooklyn)\b/i.test(text) ? 5 : 0)
    + (/\b(mature|older|elderly|aged|senior)\b/i.test(text) ? 4 : 0)
    + (/gravel|rasp|gruff|wry|sarcas|dry|weathered/i.test(text) ? 3 : 0)
    + (/low pitch/i.test(v.info) ? 1 : 0);
}

const favoritesKey = "roastie.presetStars";
export default function VoicePicker({ voice, choose }: { voice: string; choose: (name: string) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const audio = useRef<HTMLAudioElement>(null);
  const request = useRef<AbortController | null>(null);
  const clips = useRef(new Map<string, Blob>());
  const [library, setLibrary] = useState<Preset[]>();
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState("");
  const [saved, setSaved] = useState<string[]>([]);
  const [onlySaved, setOnlySaved] = useState(false);
  const [limit, setLimit] = useState(40);
  const [playing, setPlaying] = useState("");
  const [status, setStatus] = useState("");

  useEffect(() => {
    try {
      const stars: unknown = JSON.parse(localStorage.getItem(favoritesKey) ?? "[]");
      if (Array.isArray(stars)) setSaved(stars.filter(isPresetName));
    } catch { /* Private browsing may disable storage. */ }
    if (location.hash === "#voices") dialog.current?.showModal();
    const player = audio.current;
    return () => {
      request.current?.abort();
      player?.pause();
      if (player?.src) URL.revokeObjectURL(player.src);
    };
  }, []);

  useEffect(() => {
    const abort = new AbortController();
    setFailed(false);
    fetch("/api/duplex", {
      headers: { "x-roastie-call": "duplex" },
      signal: AbortSignal.any([abort.signal, AbortSignal.timeout(24000)]),
    }).then(async res => {
      if (!res.ok) throw new Error();
      const presets: Preset[] = await res.json();
      if (!presets.length) throw new Error();
      if (!abort.signal.aborted) setLibrary(presets.sort((a, b) => rank(b) - rank(a)));
    }).catch(() => { if (!abort.signal.aborted) setFailed(true); });
    return () => abort.abort();
  }, [attempt]);

  function star(id: string) {
    const next = saved.includes(id) ? saved.filter(x => x !== id) : [...saved, id];
    setSaved(next);
    try { localStorage.setItem(favoritesKey, JSON.stringify(next)); } catch { /* Session only. */ }
  }

  function stop() {
    request.current?.abort();
    const player = audio.current;
    player?.pause();
    if (player?.src) {
      URL.revokeObjectURL(player.src);
      player.removeAttribute("src");
    }
    setPlaying("");
    setStatus("");
  }

  async function listen(id: string) {
    stop();
    const player = audio.current;
    if (playing === id || !player) return;
    const abort = new AbortController();
    request.current = abort;
    setPlaying(id);
    setStatus("Loading " + id + "…");
    try {
      let clip = clips.current.get(id);
      if (!clip) {
        const res = await fetch("/api/duplex", {
          method: "POST", headers: { "Content-Type": "application/json", "x-roastie-call": "duplex" },
          body: JSON.stringify({ sample: true, voice: id, mode: "clean" }),
          signal: AbortSignal.any([abort.signal, AbortSignal.timeout(24000)]),
        });
        if (!res.ok || !res.headers.get("content-type")?.startsWith("audio/")) throw new Error();
        clip = await res.blob();
        if (abort.signal.aborted) return;
        if (clips.current.size >= 40) clips.current.delete([...clips.current.keys()][0]);
        clips.current.set(id, clip);
      }
      player.src = URL.createObjectURL(clip);
      await player.play();
      if (!abort.signal.aborted) setStatus("Playing " + id);
    } catch {
      if (abort.signal.aborted) return;
      stop();
      setStatus("Couldn’t play " + id + ". Try AI Studio.");
    }
  }

  function resetList() {
    setLimit(40);
    list.current?.scrollTo(0, 0);
  }

  const words = query.toLowerCase().trim().split(/\s+/);
  const matches = (library ?? fallbackVoices).filter(v => {
    if (onlySaved && !saved.includes(v.id)) return false;
    const text = [v.id, v.info, v.description].join(" ").toLowerCase();
    return words.every(w => w === "male" ? /\bmale\b/.test(text) : text.includes(w));
  });
  const custom = query.trim();
  const manual = failed && !onlySaved && isPresetName(custom) && !matches.length;
  const rows = manual ? [{ id: custom, info: "Try this preset by name" }] : matches.slice(0, limit);

  return <>
    <button className={styles.browse} onClick={() => dialog.current?.showModal()}>
      Browse voices <span>{voice} ›</span>
    </button>
    <dialog className={styles.catalog} aria-label="Roastie voice library" ref={dialog} onClose={() => {
      stop();
      if (location.hash === "#voices") history.replaceState(null, "", location.pathname + location.search);
    }}>
      <audio ref={audio} onEnded={stop}/>
      <header><h2>Voice library</h2><button onClick={() => dialog.current?.close()}>Done</button></header>
      <p>“{sampleLine}”</p>
      <small>Tap play for a Gemini TTS sample. No mic. Duplex delivery may differ. <a href="https://aistudio.google.com/generate-speech" target="_blank" rel="noreferrer">AI Studio</a></small>
      <input type="search" aria-label="Search voices" placeholder="Try male low, raspy, or a preset name" value={query}
        onChange={e => { setQuery(e.target.value); resetList(); }}/>
      <div className={styles.filters}>
        <button aria-pressed={!onlySaved} onClick={() => { setOnlySaved(false); resetList(); }}>All voices</button>
        <button aria-pressed={onlySaved} onClick={() => { setOnlySaved(true); resetList(); }}>★ Saved {saved.length}</button>
        <small>{matches.length} {matches.length === 1 ? "result" : "results"}</small>
      </div>
      {!library && <div className={styles.notice}>{failed ?
        <>Showing featured presets only. <button onClick={() => setAttempt(n => n + 1)}>Retry</button></> :
        "Loading the full library…"}</div>}
      {status && <div className={styles.notice} role="status">{status}
        {playing && <button onClick={stop}>Stop</button>}</div>}
      <div ref={list} className={styles.list}>
        {rows.map(({ id, info, description }: Preset) => <div className={styles.row} key={id}>
          <button className={styles.listen} aria-label={(playing === id ? "Stop " : "Play ") + id}
            onClick={() => void listen(id)}>
              <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden>
                <path fill="currentColor" d={playing === id ? "M4 4h12v12H4z" : "M5 2 18 10 5 18Z"}/>
              </svg>
          </button>
          <button className={styles.pick} aria-label={"Use " + id} onClick={() => {
            choose(id);
            dialog.current?.close();
          }}>
            <b>{id}{voice === id && " ✓"}</b><small>{[info, description].filter(Boolean).join(" · ")}</small>
          </button>
          <button className={styles.star} aria-label={"Save " + id} aria-pressed={saved.includes(id)}
            onClick={() => star(id)}>{saved.includes(id) ? "★" : "☆"}</button>
        </div>)}
        {!rows.length && <p>{onlySaved && !saved.length ? "Star voices to compare them here." : "No matches. Try fewer words."}</p>}
        {matches.length > limit && <button className={styles.more} onClick={() => setLimit(n => n + 40)}>Show more</button>}
      </div>
      <small>Tap a name to use it for your next call.</small>
    </dialog>
  </>;
}
