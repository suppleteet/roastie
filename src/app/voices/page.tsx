"use client";

import { useEffect, useRef, useState } from "react";
import { favoritesKey, isPresetName, quickLine, rank, type Preset } from "@/lib/duplexOptions";
import { Player, prepareClip, type Clip } from "./player";
import { readLibrary } from "./library";
import styles from "./page.module.css";

type Take = Preset & { clip: Clip };
const cacheName = "roastie-quick-clips-v1";
const headers = { "x-roastie-call": "duplex" };
const cacheKey = (id: string) => "/voices/clips/" + encodeURIComponent(id);
const matches = (v: Preset, query: string) => {
  const text = [v.id, v.info, v.description].join(" ").toLowerCase();
  return query.toLowerCase().trim().split(/\s+/).every(w => w === "male" ? /\bmale\b/.test(text) : text.includes(w));
};

export default function VoiceSamples() {
  const player = useRef<Player | null>(null);
  const pending = useRef<AbortController | null>(null);
  const [catalog, setCatalog] = useState<Preset[]>();
  const [scope, setScope] = useState<"us" | "ny" | "all">("us");
  const [limited, setLimited] = useState(false);
  const [takes, setTakes] = useState<Take[]>([]);
  const [busy, setBusy] = useState(true);
  const [playing, setPlaying] = useState("");
  const [selected, setSelected] = useState("");
  const [saved, setSaved] = useState<string[]>([]);
  const [starsOnly, setStarsOnly] = useState(false);
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    const abort = new AbortController();
    const deck = new Player();
    player.current = deck;
    const stop = () => { deck.stop(); setPlaying(""); };
    window.addEventListener("pagehide", stop);
    try {
      const ids: unknown = JSON.parse(localStorage.getItem(favoritesKey) ?? "[]");
      if (Array.isArray(ids)) setSaved(ids.filter(isPresetName));
    } catch { /* Stars still work for this session. */ }

    async function load() {
      const ready: Take[] = [];
      let all: Preset[] = [];
      const signal = AbortSignal.any([abort.signal, AbortSignal.timeout(180000)]);
      try {
        const res = await fetch("/voices/starter", { signal });
        await readLibrary(res, index => {
          if (abort.signal.aborted) return;
          all = index.presets;
          setCatalog(all);
          setLimited(index.limited);
        }, async ({ wav, ...v }) => {
          if (abort.signal.aborted) return;
          try {
            const bytes = Uint8Array.from(atob(wav), c => c.charCodeAt(0));
            const clip = prepareClip(await deck.context.decodeAudioData(bytes.buffer));
            ready.push({ ...v, clip });
            if (!abort.signal.aborted && (ready.length <= 4 || ready.length % 8 === 0)) setTakes(ready.slice());
          } catch { /* Corrupt samples can be retried without replaying other voices. */ }
        });
      } catch {
        if (abort.signal.aborted) return;
        if (all.length) setError("Download interrupted. Reload to get the rest of the stored clips.");
      }
      if (abort.signal.aborted) return;
      setTakes(ready.slice());
      // Preserve access to the rest of the catalog without synthesizing it.
      try {
        const response = await fetch("/api/duplex", {
          headers, signal: AbortSignal.any([abort.signal, AbortSignal.timeout(25000)]),
        });
        if (!response.ok) throw new Error();
        const library: Preset[] = await response.json();
        const known = new Set(all.map(v => v.id));
        all = [...all, ...library.filter(v => !known.has(v.id)).sort((a,b) => rank(b) - rank(a))];
        if (!abort.signal.aborted) setCatalog(all);
      } catch {
        if (!all.length && !abort.signal.aborted) setError("Google’s catalog is unavailable. Try AI Studio below.");
      }
      if (abort.signal.aborted) return;
      try {
        const cache = await caches.open(cacheName);
        const index = new Map(all.map(v => [cacheKey(v.id), v]));
        for (const key of await cache.keys()) {
          if (abort.signal.aborted) return;
          const v = index.get(new URL(key.url).pathname);
          if (!v || ready.some(x => x.id === v.id)) continue;
          const cached = await cache.match(key);
          if (!cached) continue;
          try {
            const clip = prepareClip(await deck.context.decodeAudioData(await cached.arrayBuffer()));
            ready.push({ ...v, clip });
          } catch { await cache.delete(key); }
        }
      } catch { /* Cache storage may be unavailable. */ }
      if (abort.signal.aborted) return;
      setTakes(ready);
      setBusy(false);
    }
    void load();
    return () => {
      abort.abort();
      pending.current?.abort();
      window.removeEventListener("pagehide", stop);
      deck.close();
    };
  }, []);

  const ny = (catalog ?? []).filter(v => v.newYork).length;
  const filter = (v: Preset) => (scope === "all" || v.newYork || (scope === "us" && v.americanMale))
    && (!starsOnly || saved.includes(v.id)) && matches(v, query);
  const shown = takes.filter(filter);
  const readyIds = new Set(takes.map(v => v.id));
  const remaining = (catalog ?? []).filter(v => !readyIds.has(v.id) && filter(v));
  const batch = scope === "all" ? remaining.slice(0, 1) : remaining;
  const total = shown.length + remaining.length;

  async function prepare() {
    const deck = player.current;
    if (!deck || busy || pending.current) return;
    const abort = new AbortController();
    pending.current = abort;
    setBusy(true);
    setError("");
    setLimited(false);
    let failures = 0;
    const add = async (v: Preset) => {
      try {
        const res = await fetch("/api/duplex", {
          method: "POST", headers: { ...headers, "Content-Type": "application/json" },
          body: JSON.stringify({ sample: true, short: true, voice: v.id, mode: "clean" }),
          signal: AbortSignal.any([abort.signal, AbortSignal.timeout(24000)]),
        });
        if (res.status === 429) { setLimited(true); abort.abort(); return; }
        if (!res.ok) throw new Error();
        const bytes = await res.arrayBuffer();
        const clip = prepareClip(await deck.context.decodeAudioData(bytes.slice(0)));
        if (abort.signal.aborted) return;
        setTakes(prev => [...prev, { ...v, clip }]);
        try {
          const cache = await caches.open(cacheName);
          await cache.put(cacheKey(v.id), new Response(bytes));
        } catch { /* Keep this clip in memory. */ }
      } catch { failures++; }
    }
    for (let i = 0; i < batch.length && !abort.signal.aborted; i += 2) {
      await Promise.all(batch.slice(i, i + 2).map(add));
      if (failures >= 2) break;
    }
    pending.current = null;
    setBusy(false);
    if (failures && !abort.signal.aborted) setError("Some clips couldn’t be prepared. Try again in a minute.");
  }

  function play(take: Take) {
    const deck = player.current;
    if (!deck) return;
    if (playing === take.id) {
      deck.stop();
      setPlaying("");
      return;
    }
    setSelected(take.id);
    setPlaying(take.id);
    void deck.play(take.clip, () => setPlaying("")).catch(() => {
      setPlaying("");
      setError("Audio is paused. Tap the voice again.");
    });
  }

  function star(id: string) {
    const next = saved.includes(id) ? saved.filter(s => s !== id) : [...saved, id];
    setSaved(next);
    try { localStorage.setItem(favoritesKey, JSON.stringify(next)); } catch { /* Session only. */ }
  }

  return <main className={styles.page}>
    <div className={styles.sheet}>
      <header><span>Roastie</span><span>VOICE TEST</span></header>
      <h1>“{quickLine}”</h1>
      <p className={styles.intro}>Tap a voice to listen. Tap another to cut it off.</p>
      <div className={styles.scope} role="group" aria-label="Voice group">
        <button aria-pressed={scope === "us"} onClick={() => setScope("us")}>US men + NY</button>
        <button aria-pressed={scope === "ny"} onClick={() => setScope("ny")}>New York {catalog && ny}</button>
        <button aria-pressed={scope === "all"} onClick={() => setScope("all")}>All presets</button>
      </div>
      <div className={styles.tools}>
        <input type="search" aria-label="Search presets" placeholder="Search name or tone" value={query}
          onChange={e => setQuery(e.target.value)}/>
        <button aria-pressed={starsOnly} onClick={() => setStarsOnly(!starsOnly)}>★ Saved {saved.length}</button>
      </div>
      <div className={styles.summary} role="status">
        <span>{shown.length} of {total} ready {busy && (pending.current ? "· Preparing…" : "· Loading…")}</span>
        {selected && <a href={"/duplex?voice=" + encodeURIComponent(selected)}>Try {selected} live →</a>}
      </div>
      {limited && <p>Google’s quota paused generation. Ready clips still play.</p>}
      {!busy && catalog && !ny && scope !== "all" && <p>No New York labels found in Google’s catalog.</p>}
      {error && <p role="alert">{error}</p>}
      <ul>
        {shown.map(take => {
          const active = playing === take.id;
          return <li key={take.id} data-playing={active}>
            <button className={styles.listen} aria-label={(active ? "Stop " : "Play ") + take.id} onClick={() => play(take)}>
              <span className={styles.icon}><svg viewBox="0 0 20 20" width="21" height="21" aria-hidden>
                <path fill="currentColor" d={active ? "M4 4h12v12H4z" : "M5 2 18 10 5 18Z"}/>
              </svg></span>
              <span className={styles.name}><strong>{take.id}</strong><small>{take.newYork && "NY match · "}{take.info || take.description}</small></span>
              <svg className={styles.wave} viewBox="0 0 108 36" aria-hidden>
                {take.clip.peaks.map((height, i) => <rect key={i} x={3*i} y={18-height/2} width="2" height={height} rx="1" fill="currentColor"/>)}
              </svg>
            </button>
            <button className={styles.star} aria-label={"Save " + take.id} aria-pressed={saved.includes(take.id)} onClick={() => star(take.id)}>
              <svg width="23" height="23" viewBox="0 0 24 24" aria-hidden>
                <path d="m12 2 3 6.5 7 .9-5.2 5 1.4 7-6.2-3.5-6.2 3.5 1.4-7-5.2-5 7-.9Z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" fill={saved.includes(take.id) ? "currentColor" : "none"}/>
              </svg>
            </button>
          </li>;
        })}
      </ul>
      {!busy && !shown.length && !batch.length && catalog && (scope !== "ny" || ny > 0) && <p>{starsOnly && !saved.length ? "Star a voice to save it here." : "No matches. Try fewer words."}</p>}
      <div className={styles.more}>
        {pending.current ? <button onClick={() => pending.current?.abort()}>Stop preparing</button> :
          !busy && batch.length > 0 && <>
            <button onClick={prepare}>Generate {batch.length === 1 ? batch[0].id : "all " + batch.length + " missing clips"}</button>
            <small>Uses Gemini TTS quota. Playing ready clips is free.</small>
          </>}
        <small>New York matches come from Google’s voice descriptions.</small>
        <a href="https://aistudio.google.com/generate-speech">Google AI Studio ↗</a>
      </div>
    </div>
  </main>;
}
