"use client";

import { useEffect, useRef, useState } from "react";
import {
  defaultDirection, models, ms, recent, type Choice, type Reply,
  type RequestData, type Sample, type Voice,
} from "./experiment";
import { compare, LocalRunner, type Progress } from "./runner";
import { listen, speak, speechAPI } from "./speech";
import styles from "./page.module.css";

const examples = ["I bought a Peloton.", "I manage a team of one.", "I have three rescue cats."];
const mic = <svg aria-hidden="true" viewBox="0 0 24 24" stroke="currentColor" fill="none" strokeWidth="2" strokeLinecap="round"><rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10v1a7 7 0 0014 0v-1 M12 18v4 M9 22h6"/></svg>;
const play = <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor"><path d="M6 3 21 12 6 21z"/></svg>;
const send = <svg aria-hidden="true" viewBox="0 0 24 24" stroke="currentColor" fill="none" strokeWidth="2.5" strokeLinecap="round"><path d="M12 20V4m-7 7 7-7 7 7"/></svg>;
const stop = <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor"><rect x="5" y="5" width="14" height="14" rx="2"/></svg>;
type Stage = "idle" | "loading" | "ready" | "listening" | "writing" | "judging" | "speaking";
type Pair = { input: string; replies: [Reply, Reply]; origin: string; draft: string };
type Line = { input: string; output: string };
const clock = () => performance.now();
const errorText = (e: unknown) => e instanceof Error ? e.message : String(e);

function Elapsed() {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const start = clock();
    const id = window.setInterval(() => setSeconds(Math.floor((clock() - start) / 1000)), 1000);
    return () => clearInterval(id);
  }, []);
  return <span>{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}</span>;
}

export default function LocalPage() {
  const [model, select] = useState<Choice>("gemma");
  const [voice, setVoice] = useState<Voice>("phone");
  const [stage, setStage] = useState<Stage>("idle");
  const [progress, setProgress] = useState<Progress | null>(null);
  const [problem, issue] = useState("");
  const [direction, edit] = useState(defaultDirection);
  const [early, setEarly] = useState(true);
  const [blind, setBlind] = useState(false);
  const [canListen, setCanListen] = useState(false);
  const [value, type] = useState("");
  const [samples, record] = useState<Sample[]>([]);
  const [pending, display] = useState<Line | null>(null);
  const [pair, setPair] = useState<Pair | null>(null);
  const [drafting, showDraft] = useState(false);
  const [playing, setPlaying] = useState("");
  const runner = useRef<LocalRunner | null>(null);
  const cancelSpeech = useRef<(() => void) | null>(null);
  const controller = useRef<AbortController | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const draftTimer = useRef<number | undefined>(undefined);
  const draftCount = useRef(0);
  const selected = models[model];
  const ready = stage === "ready";
  const loading = stage === "loading";
  const loaded = stage !== "idle" && !loading;
  const listening = stage === "listening";
  const busy = loaded && !ready;
  const previous = samples.at(-1);
  const votes = samples.filter(s => s.other);
  const localVotes = votes.filter(s => !s.reply.source.startsWith("gemini")).length;

  function halt() {
    clearTimeout(timer.current);
    clearTimeout(draftTimer.current);
    controller.current?.abort();
    cancelSpeech.current?.();
    cancelSpeech.current = null;
    runner.current?.stop();
    showDraft(false);
    display(null);
    setPlaying("");
    setStage(runner.current ? "ready" : "idle");
  }

  function unload() {
    runner.current?.dispose();
    runner.current = null;
    halt();
    setProgress(null);
    setPair(null);
  }

  useEffect(() => {
    setCanListen(!!speechAPI());
    window.speechSynthesis?.getVoices();
    const close = () => {
      clearTimeout(timer.current);
      clearTimeout(draftTimer.current);
      controller.current?.abort();
      cancelSpeech.current?.();
      runner.current?.dispose();
      runner.current = null;
    };
    const hide = close;
    const restore = (e: PageTransitionEvent) => { if (e.persisted) window.location.reload(); };
    window.addEventListener("pagehide", hide);
    window.addEventListener("pageshow", restore);
    return () => {
      window.removeEventListener("pagehide", hide);
      window.removeEventListener("pageshow", restore);
      close();
    };
  }, []);

  function load() {
    issue("");
    setStage("loading");
    setProgress({ label: "Opening worker", loaded: 0, total: 0 });
    const fail = (message: string) => { unload(); issue(message); };
    const watch = (preparing = false) => {
      clearTimeout(timer.current);
      // WebGPU can spend minutes compiling and processing the initial prompt
      // on software adapters. Keep this separate from download and turn timing.
      timer.current = window.setTimeout(() => fail(preparing
        ? "Gemma couldn't finish setup. Switch to Qwen to try the CPU."
        : "No progress for two minutes. Check Wi-Fi and retry."), preparing ? 360000 : 120000);
    };
    watch();
    try {
      runner.current = new LocalRunner(model, direction.trim() || defaultDirection, p => {
        setProgress(p);
        if (p) return watch(p.label === "Preparing Roastie");
        clearTimeout(timer.current);
        setStage("ready");
      }, fail);
    } catch (e) { fail(errorText(e)); }
  }

  function request(text: string): RequestData {
    return { text: text.trim(), direction: direction.trim() || defaultDirection, history: recent(samples) };
  }

  function read(line: string, sample?: Sample, origin?: number, judging = false) {
    const after = judging ? "judging" : "ready";
    cancelSpeech.current?.();
    setPlaying("");
    if (voice === "off" || playing === line) { setStage(after); return; }
    setPlaying(line);
    setStage("speaking");
    cancelSpeech.current = speak(voice, line, () => {
      if (origin !== undefined && sample) {
        const audio = clock() - origin;
        record(old => old.map(s => s === sample ?
          { ...s, reply: { ...s.reply, timing: { ...s.reply.timing, audio } } } : s));
      }
    }, problem => {
      cancelSpeech.current = null;
      setPlaying("");
      if (problem) issue(problem);
      setStage(after);
    });
  }

  function vote(index: number) {
    if (!pair) return;
    cancelSpeech.current?.();
    cancelSpeech.current = null;
    setPlaying("");
    record(old => [...old, { input: pair.input, origin: pair.origin, draft: pair.draft,
      reply: pair.replies[index], other: pair.replies[1 - index] }]);
    setPair(null);
    setStage("ready");
  }

  async function submit(text: string, byMic = false, end?: number) {
    const instance = runner.current;
    const data = request(text);
    if (!instance || !data.text) return;
    clearTimeout(draftTimer.current);
    clearTimeout(timer.current);
    showDraft(false);
    if (data.text.length > 320) { halt(); issue("Try a shorter answer, up to 320 characters."); return; }
    const start = end ?? clock();
    const origin = !byMic ? "Send" : end === undefined ? "Final transcript" : "Speech-end event";
    const draft = instance.start(data, false);
    const note = !byMic ? "Typed" : !early ? "Drafts off" :
      draft.early ? "Draft reused" : draftCount.current ? "Draft replaced" : "No interim draft";
    const ctrl = new AbortController();
    controller.current = ctrl;
    issue("");
    setStage("writing");
    type("");
    display({ input: data.text, output: "" });
    timer.current = window.setTimeout(() => {
      halt(); type(data.text); issue("This turn took over 90 seconds. Retry or change models.");
    }, 90000);
    try {
      const local = instance.finish(data, start, selected.name, ctrl.signal, output => {
        if (!blind && !ctrl.signal.aborted) display({ input: data.text, output });
      });
      const [reply, rival] = await Promise.all([
        local, blind ? compare(data, start, ctrl.signal).catch(() => null) : null,
      ]);
      if (ctrl.signal.aborted) return;
      clearTimeout(timer.current);
      display(null);
      if (rival) {
        const replies: [Reply, Reply] = Math.random() < 0.5 ? [rival, reply] : [reply, rival];
        setPair({ input: data.text, replies, origin, draft: note });
        setStage("judging");
      } else {
        if (blind) issue("Gemini didn't reply. Showing the local result only.");
        const sample = { input: data.text, reply, origin, draft: blind ? note + " · A/B failed" : note };
        record(old => [...old, sample]);
        read(reply.text, sample, blind ? undefined : start);
      }
    } catch (err) {
      if (ctrl.signal.aborted) return;
      halt(); type(data.text); issue(errorText(err));
    }
  }

  function talk() {
    issue("");
    draftCount.current = 0;
    type("");
    setStage("listening");
    const fail = (message: string) => { halt(); issue(message); };
    try {
      cancelSpeech.current = listen(partial => {
        type(partial);
        if (!early || partial.length > 320) return;
        clearTimeout(draftTimer.current);
        if (partial.split(/\s+/).length < 3) return;
        draftTimer.current = window.setTimeout(() => {
          runner.current?.start(request(partial), true);
          draftCount.current++;
          showDraft(true);
        }, 180);
      }, (text, end) => {
        cancelSpeech.current = null;
        void submit(text, true, end);
      }, fail);
      timer.current = window.setTimeout(() => fail("Mic stopped after 30 seconds."), 30000);
    } catch (e) { fail(errorText(e)); }
  }

  const stopping = stage === "writing" || stage === "speaking" || listening;
  const replay = (reply: Reply, judging = false) => voice !== "off" &&
    <button type="button" className={styles.replay} aria-label={playing === reply.text ? "Stop playback" : "Play reply"}
      onClick={() => read(reply.text, undefined, undefined, judging)}>{playing === reply.text ? stop : play}</button>;
  const percent = progress?.total ? Math.min(100, Math.round(100 * progress.loaded / progress.total)) : null;
  const caption = listening ? drafting ? "Drafting while you talk" : "Listening…" :
    stage === "writing" ? blind ? "Waiting for both replies…" : "Writing…" :
    stage === "speaking" ? "Speaking" : pair ? "Blind test" : loaded ? "Ready" : loading ? "Loading" : "On-device test";
  return <main className={styles.page}>
    <article className={styles.panel}>
      <header className={styles.header}>
        <div><h1>Roastie</h1><span>Soundcheck</span></div>
        <button disabled={!samples.length || busy} onClick={() => { record([]); type(""); issue(""); }}>New chat</button>
      </header>

      <section className={styles.stage}>
        <div className={styles.portrait} aria-hidden="true"><img src="/puppets/roastie.png" alt=""/></div>
        <div className={styles.speech}>
          <div className={styles.eyebrow}><i data-active={loaded}/>{caption}</div>
          <p aria-live="polite">{listening ? value || "Go ahead, I’m listening." : pair ? "Which one’s funnier?" :
            pending ? pending.output || (blind ? "Two comics. Same setup." : "…") :
            previous?.reply.text || (ready ? "So, what do you do for a living?" : "I had my coat on. Make it quick.")}</p>
          {loaded && !pending && !pair && previous && !listening && replay(previous.reply)}
        </div>
      </section>

      <div className={styles.body}>
        {!loaded && <div className={styles.setup}>
          <h2>Choose a local model</h2>
          <div className={styles.models}>
            {(["gemma","qwen"] as Choice[]).map(key => <button key={key} disabled={loading}
              aria-pressed={model === key} onClick={() => {select(key);issue("");}}>
              <b>{models[key].name}</b><small>{models[key].size} · {models[key].engine}</small>
            </button>)}
          </div>
          {loading ? <div className={styles.progress}>
            <div><b>{progress?.label}</b>{percent !== null && <span>{percent}%</span>}<Elapsed/></div>
            <progress max={100} value={percent ?? undefined}/>
            {progress?.label === "Preparing Roastie" && <p className={styles.helper}>The model is loaded. Preparing the first conversation can take a few minutes on slower devices.</p>}
            <button onClick={unload}>Cancel</button>
          </div> : <button className={styles.primary} onClick={load}>Load {selected.name}<span aria-hidden="true">↓</span></button>}
          <p className={styles.helper}>Use Wi-Fi and keep this tab open. Chrome can cache the model. If Gemma runs out of memory, choose Qwen.</p>
        </div>}

        {loaded && <>
          <div className={styles.modelbar}><b>{selected.name} · {selected.engine}</b>
            <button disabled={busy} onClick={() => { unload(); issue(""); }}>Change model</button></div>
          {pair ? <div className={styles.pair}>
            <p>You said “{pair.input}”</p>
            {pair.replies.map((r, i) => <div key={i}><button className={styles.pick} onClick={() => vote(i)}>
              <strong>Pick {i ? "B" : "A"}</strong> {r.text}</button>{replay(r, true)}</div>)}
            <small>Pick a line to reveal both models and keep your favorite in the conversation.</small>
          </div> : <>
            {(pending || previous) && !listening && <p className={styles.inputLine}>You · {pending?.input || previous?.input}</p>}
            {previous && !pending && !listening && <TimingStrip sample={previous}/>}
            {ready && !previous && <div className={styles.examples}>
              {examples.map(s => <button key={s} onClick={() => type(s)}>{s}</button>)}
            </div>}
            <form className={styles.entry} onSubmit={e => { e.preventDefault(); if (ready) void submit(value); }}>
              <input placeholder={listening ? "Listening…" : "Type your answer"} maxLength={320} aria-label="Your answer"
                value={value} onChange={e => type(e.target.value)} disabled={!ready} autoComplete="off" enterKeyHint="send"/>
              <button aria-label="Send" disabled={!ready || !value.trim()}>{send}</button>
            </form>
            {(canListen || stopping) && <button className={styles.primary} disabled={!ready && !stopping}
              onClick={stopping ? halt : talk}>{stopping ? stop : mic}{stopping ? "Stop" : "Tap to talk"}</button>}
            {canListen ? <p className={styles.helper}>One tap per turn. Chrome may send speech to its dictation service.</p> : <p className={styles.helper}>No browser dictation here. Use your keyboard mic or open in Chrome.</p>}
          </>}
        </>}

        {problem && <div role="alert" className={styles.alert}>{problem}</div>}
        <fieldset disabled={busy || loading} className={styles.settings}>
          <label className={styles.option}>Voice
            <select aria-label="Voice" value={voice} onChange={e => setVoice(e.target.value as Voice)}>
              <option value="phone">Phone voice</option><option value="eleven">ElevenLabs</option><option value="off">Text only</option>
            </select>
          </label>
          <p className={styles.helper}>{voice === "eleven" ? "Sends each played line to ElevenLabs using the Roastie voice." :
            voice === "phone" ? "Uses your system voice, which may use a network service." : "No spoken playback."}</p>
          <label className={styles.option}>Draft while I speak<input type="checkbox" checked={early} onChange={e => setEarly(e.target.checked)}/></label>
          <label className={styles.option}>Blind A/B with Gemini<input type="checkbox" checked={blind} onChange={e => setBlind(e.target.checked)}/></label>
          <p className={styles.helper}>{blind ? "Sends your line, direction and up to four previous exchanges to Gemini 3.6 Flash. Uses API credits." :
            "Replies are written on this device. Turn on A/B to compare with the cloud."}</p>
          <details><summary>Actor direction</summary>
            <textarea aria-label="Actor direction" value={direction} onChange={e => edit(e.target.value)} maxLength={1200} rows={9}/>
            <button type="button" onClick={() => edit(defaultDirection)}>Restore original</button>
          </details>
        </fieldset>
        {!!samples.length && <details className={styles.history}><summary>Session results · {samples.length} {samples.length === 1 ? "turn" : "turns"}</summary>
          {!!votes.length && <p>Local wins {localVotes} of {votes.length} blind votes</p>}
          <p className={styles.helper}>Times start at Send, the browser’s speech-end event or the final transcript if speech-end is missing. Playback uses the browser’s start event. First text can be ready before you finish. Only the last four exchanges go into the next prompt.</p>
          {[...samples].reverse().map((s,i) => <section key={samples.length-i}>
            <small>You · {s.input}</small>
            <p>{s.reply.text}</p>
            <TimingStrip sample={s}/>
          </section>)}
        </details>}
      </div>
    </article>
  </main>;
}

function TimingStrip({ sample }: { sample: Sample }) {
  const { timing } = sample.reply;
  return <div className={styles.times}>
    {sample.other && <><b>Picked {sample.reply.source} · {ms(timing.done)}</b>
      <p>{sample.other.source} · {ms(sample.other.timing.done)}<br/>{sample.other.text}</p></>}
    {!sample.other && <div>
      <span>First text<b>{ms(timing.first)}</b></span>
      <span>Full line<b>{ms(timing.done)}</b></span>
      <span>Playback<b>{ms(timing.audio)}</b></span>
    </div>}
    <small>{sample.origin} · {sample.draft}{!sample.other && " · " + sample.reply.source}</small>
  </div>;
}
