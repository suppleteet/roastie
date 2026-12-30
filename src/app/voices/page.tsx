"use client";

import { useEffect, useRef, useState } from "react";
import { auditionKey, direction, quickStyle, favoritesKey, isPresetName, quickLine, rank, type Preset } from "@/lib/duplexOptions";
import TagPicker from "./TagPicker";
import { groups, matchesTags, toggleTag, type Tags } from "@/lib/voiceTags";
import { Player, prepareClip, type Clip } from "./player";
import { readLibrary } from "./library";
import styles from "./page.module.css";

type Take = Preset & { clip: Clip };
const cacheName = "roastie-quick-clips-v1";
const headers = { "x-roastie-call": "duplex" };
const cacheKey = (id: string) => "/voices/clips/" + encodeURIComponent(id);
const matches = (v: Preset, query: string) => {
  const text = [v.id, v.info, v.description, ...Object.values(v.tags ?? {}).flat()].join(" ").toLowerCase();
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
  const [tags, setTags] = useState<Tags>({});
  const [notes, setNotes] = useState(quickStyle);
  const [variants, setVariants] = useState(new Map<string, Map<string, Clip>>());
  const [preparing, setPreparing] = useState(false);
  const [making, setMaking] = useState("");
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    const abort = new AbortController();
    const deck = new Player();
    player.current = deck;
    const stop = () => { pending.current?.abort(); deck.stop(); setPlaying(""); };
    window.addEventListener("pagehide", stop);
    try { setNotes(sessionStorage.getItem(auditionKey) || quickStyle); } catch { /* Session only. */ }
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
  const base = (catalog ?? []).filter(v => (scope === "all" || v.newYork || (scope === "us" && v.americanMale))
    && (!starsOnly || saved.includes(v.id)) && matches(v, query));
  const filtered = base.filter(v => matchesTags(v, tags));
  const style = notes.trim() || quickStyle;
  const edited = style !== quickStyle;
  const ready = edited ? variants.get(style) ?? new Map<string, Clip>()
    : new Map(takes.map(t => [t.id, t.clip]));
  const remaining = filtered.filter(v => !ready.has(v.id));
  const available = filtered.length - remaining.length;
  const allTags = groups.flatMap(group => (tags[group] ?? []).map(label => ({ group, label })));
  const visible = filtered.filter(v => ready.has(v.id) || (edited && scope !== "all"));
  // Keep the extended catalog browsable without generating unseen combinations.
  if (scope === "all" && !busy) visible.push(...remaining.slice(0, 60));

  function stop() {
    player.current?.stop();
    setPlaying("");
    if (making) pending.current?.abort();
  }

  function edit(text: string) {
    stop();
    pending.current?.abort();
    setNotes(text);
    setError("");
    try { sessionStorage.setItem(auditionKey, text.trim() || quickStyle); } catch { /* Session only. */ }
  }

  async function prepare(batch: Preset[], audition = false) {
    const deck = player.current;
    if (!deck || !batch.length || (pending.current && !making)) return;
    if (audition) {
      stop();
      // Unlock the audio output within the original tap, before waiting for TTS.
      void deck.context.resume().catch(() => undefined);
    }
    const abort = new AbortController();
    pending.current = abort;
    setPreparing(!audition);
    setMaking(audition ? batch[0].id : "");
    setError("");
    setLimited(false);
    let failures = 0;
    const add = async (v: Preset) => {
      try {
        const res = await fetch("/api/duplex", {
          method: "POST", headers: { ...headers, "Content-Type": "application/json" },
          body: JSON.stringify({ sample: true, short: true, voice: v.id, mode: "clean", direction: style }),
          signal: AbortSignal.any([abort.signal, AbortSignal.timeout(24000)]),
        });
        if (abort.signal.aborted) return;
        if (res.status === 429) { setLimited(true); abort.abort(); return; }
        if (!res.ok) throw new Error();
        const bytes = await res.arrayBuffer();
        const clip = prepareClip(await deck.context.decodeAudioData(bytes.slice(0)));
        if (abort.signal.aborted) return;
        if (audition) play({ ...v, clip });
        if (edited) {
          setVariants(prev => {
            const next = new Map(prev);
            next.set(style, new Map(prev.get(style)).set(v.id, clip));
            return next;
          });
          return;
        }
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
    if (pending.current !== abort) return;
    pending.current = null;
    setMaking("");
    setPreparing(false);
    if (failures && !abort.signal.aborted) setError("Some clips failed. Try again in a minute.");
  }

  function play(take: Take) {
    const deck = player.current;
    if (!deck) return;
    if (playing === take.id && !making) {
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
      <details className={styles.direction}>
        <summary>Actor direction <span>{style === quickStyle ? "Short" : style === direction ? "Full Roastie" : "Custom"}</span></summary>
        <textarea aria-label="Sample actor direction" value={notes} maxLength={650} rows={5}
          onChange={e => edit(e.target.value)} placeholder={quickStyle}/>
        <div>
          <button onClick={() => edit(quickStyle)} aria-pressed={!edited}>Short</button>
          <button onClick={() => edit(direction)} aria-pressed={style === direction}>Full Roastie</button>
          <small>{notes.length}/650</small>
        </div>
        <p>{edited ? "Try live carries this direction into the call. Switch to Short for the original clips."
          : "These clips use the short direction above. Live calls default to the full Roastie direction."}</p>
      </details>
      <div className={styles.scope} role="group" aria-label="Voice group">
        <button aria-pressed={scope === "us"} onClick={() => setScope("us")}>US men + NY</button>
        <button aria-pressed={scope === "ny"} onClick={() => setScope("ny")}>New York {catalog && ny}</button>
        <button aria-pressed={scope === "all"} onClick={() => setScope("all")}>All presets</button>
      </div>
      <div className={styles.tools}>
        <input type="search" aria-label="Search presets" placeholder="Search voices" value={query}
          onChange={e => setQuery(e.target.value)}/>
        <TagPicker voices={base} selected={tags} apply={setTags}/>
        <button aria-pressed={starsOnly} onClick={() => setStarsOnly(!starsOnly)}>★ Saved {saved.length}</button>
      </div>
      {allTags.length > 0 && <div className={styles.chips}>
        {allTags.map(({group, label}) => <button key={group + label} aria-label={"Remove " + label}
          onClick={() => setTags(toggleTag(tags, group, label))}>{label} ×</button>)}
        <button onClick={() => setTags({})}>Clear</button>
      </div>}
      <div className={styles.summary} role="status">
        <span>{available} of {filtered.length} ready {busy && "· Loading…"}</span>
        {selected && <a href={"/duplex?voice=" + encodeURIComponent(selected) + (edited ? "&audition=1" : "")}>Try {selected} live →</a>}
      </div>
      {preparing ? <button className={styles.generate} onClick={() => pending.current?.abort()}>Stop preparing</button>
        : edited && remaining.length > 0 && <div className={styles.notice}>
          <p>Tap + to generate one clip with this direction. New clips use Gemini quota.</p>
          {scope !== "all" && remaining.length > 1 && !busy && <button className={styles.generate}
            disabled={!!making} onClick={() => void prepare(remaining)}>Generate all {remaining.length} missing clips</button>}
        </div>}
      {limited && <p>Google’s quota paused generation. Ready clips still play.</p>}
      {!busy && catalog && !ny && scope !== "all" && <p>No New York labels found in Google’s catalog.</p>}
      {error && <p role="alert">{error}</p>}
      <ul>
        {visible.map(take => {
          const clip = ready.get(take.id);
          const active = playing === take.id;
          const waiting = making === take.id;
          const caption = [...(take.tags?.Age ?? []), ...(take.tags?.Texture ?? []),
            ...(take.tags?.Delivery ?? []), take.info || take.description].filter(Boolean).join(" · ");
          return <li key={take.id} data-playing={active}>
            <button className={styles.listen} disabled={!clip && preparing}
              aria-label={(waiting ? "Cancel " : active ? "Stop " : clip ? "Play " : "Generate ") + take.id}
              onClick={() => {
                if (waiting) return stop();
                if (!clip) return void prepare([take], true);
                if (making) pending.current?.abort();
                play({ ...take, clip });
              }}>
              <span className={styles.icon}>{waiting ? "…" : !clip ? "+" : <svg viewBox="0 0 20 20" width="21" height="21" aria-hidden>
                <path fill="currentColor" d={active ? "M4 4h12v12H4z" : "M5 2 18 10 5 18Z"}/>
              </svg>}</span>
              <span className={styles.name}><strong>{take.id}</strong><small>{take.newYork && "NY match · "}{caption}</small></span>
              {clip && <svg className={styles.wave} viewBox="0 0 108 36" aria-hidden>
                {clip.peaks.map((height, i) => <rect key={i} x={3*i} y={18-height/2} width="2" height={height} rx="1" fill="currentColor"/>)}
              </svg>}
            </button>
            <button className={styles.star} aria-label={"Save " + take.id} aria-pressed={saved.includes(take.id)} onClick={() => star(take.id)}>
              <svg width="23" height="23" viewBox="0 0 24 24" aria-hidden>
                <path d="m12 2 3 6.5 7 .9-5.2 5 1.4 7-6.2-3.5-6.2 3.5 1.4-7-5.2-5 7-.9Z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" fill={saved.includes(take.id) ? "currentColor" : "none"}/>
              </svg>
            </button>
          </li>;
        })}
      </ul>
      {!busy && !filtered.length && catalog && (scope !== "ny" || ny > 0) && <p>{starsOnly && !saved.length ? "Star a voice to save it here." : "No matches. Try clearing tags or search."}</p>}
      <div className={styles.more}>
        {!preparing && !making && !busy && !edited && remaining.length > 0 && scope !== "all" && <>
          <button onClick={() => void prepare(remaining)}>Generate {remaining.length === 1 ? remaining[0].id : "all " + remaining.length + " missing clips"}</button>
          <small>Uses Gemini TTS quota. Playing ready clips is free.</small>
        </>}
        {scope === "all" && !edited && remaining.length > 0 && <small>Tap + to generate a new clip using Gemini quota.{remaining.length > 60 && " Showing the first 60 unprepared voices. Narrow the list with tags."}</small>}
        <small>New York matches come from Google’s voice descriptions.</small>
        <a href="https://aistudio.google.com/generate-speech">Google AI Studio ↗</a>
      </div>
    </div>
  </main>;
}
