# Astra / Fable low-effort screening — September 11, 2026

## Scope and method

This is a credentialed provider benchmark, not an app model migration. No model picker, defaults, bridge, audio, or state-machine behavior changed.

Run `node --env-file=.env.local scripts/bench-frontier-low.mjs` against a local dev server. The script fetches the exact assembled Roastie/Kvetch and Toastie system prompts, uses their existing answer-turn preambles, and adds the same single-joke/20-word constraint to every provider. Twelve standalone synthetic turns per main candidate cover name, short job, long hobby, no, corrected festival name, and vulgar hobby answers in both experiences. These are not owner recordings or real personal facts. Calls run sequentially with rotated provider order, 30-second cancellation, no retries, and no warmup exclusion.

Configuration:

| Candidate | Endpoint | Reasoning | Total output ceiling |
| --- | --- | --- | --- |
| GPT-6 Astra | Responses, standard tier, JSON object mode | low | 4,096 |
| Claude Fable 5.1 | Messages, standard tier, prompt-enforced JSON | low effort, default adaptive thinking | 4,096 |
| Gemini 3.7 Flash | GenerateContent streaming, JSON MIME | medium, matching app deliberate comedy | 3,072, matching app joke allowance plus reasoning reserve |

The base prompts are identical across providers for each fixture, not token-identical (tokenizers differ). Reasoning controls are native provider settings, not equivalent compute budgets. Gemini 3.7 is the recently validated selectable comparison, **not** the unchanged 3.6 app default. No history replay is included. Prompt hashes, full synthetic prompts, model IDs, returned tiers, finish reasons, usage and outputs are saved in ignored `.debug/frontier-low-*.json` reports.

Measurements distinguish first visible JSON, first spoken-text characters emitted by the production `partialJokeParser`, complete joke emitted by that parser, and full response completion. All begin at provider dispatch; none include STT, route/session work, TTS or audible playback. Complete-joke time is a conservative comparison point, not the instant audio must start.

The automated acceptance check requires a normal provider finish, valid JSON, relevant=true, exactly one nonempty joke, valid motion/intensity/score, at most 20 whitespace-delimited words, no question mark/callback/follow-up field, and a completed production-parser event. It does not prove semantic accuracy, safety, funny material, or one-sentence cadence. Qualitative review below is separate.

## Results

All 36 main requests completed normally with valid JSON, no clipping, one parsed joke, and no emitted question. Fable missed the explicit 20-word limit once (21 words). Timings below include that completed but overlength output so failures are not silently excluded.

| Model/configuration | Turns | Median first visible JSON | Median first joke characters | Median complete joke | Complete-joke range | Strict acceptance |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Gemini 3.7 Flash / medium | 12 | 3.04s | 3.15s | 3.15s | 2.58–5.14s | 12/12 |
| Claude Fable 5.1 / low | 12 | 2.60s | 3.38s | 4.58s | 3.53–8.23s | 11/12 |
| GPT-6 Astra / low, standard | 12 | 5.01s | 5.50s | 5.85s | 3.63–8.76s | 12/12 |

Fable often begins JSON first, but Gemini reaches a complete usable joke sooner. Fable reported zero thinking tokens in 10/12 calls; the other two used 380 and 303 thinking tokens and took 8.23s and 8.13s to complete the joke. Astra reported reasoning tokens on all twelve low-effort calls. Its longest call emitted no visible JSON until 8.20s, relevant to the app's no-progress watchdog. No provider exceeded the 30-second probe timeout.

Standard Astra responses all returned `service_tier: default`; Fable and Gemini usage reported standard tiers. OpenAI reported prompt-cache reads on eight calls; Fable had no explicit cache configuration and reported no cache reads. This measures these specific request configurations, not each provider's best achievable caching performance.

**Recommendation:** keep Gemini 3.7 as the stronger latency candidate from these tests. Neither frontier model is a compelling replacement for the immediate bridge lane. Fable low is usable as an optional joke-quality experiment, but its intermittent thinking pauses need real route/audio validation. Astra produced some good specific twists, but the observed delay does not justify a default switch. App defaults remain Gemini 3.6 for jokes and Gemini 3.5 Flash-Lite for the bridge.

Raw main evidence: `.debug/frontier-low-2026-09-11T13-39-09.513Z.json`. The owner stopped a subsequently started Fast-mode check; its two completed results are excluded from this comparison, and the reusable probe no longer offers Fast mode.

## Comedy review

The comedy skill informed a qualitative review for specificity, short setup, a final-word payoff, self-contained delivery, and character voice. These are subjective editorial ratings, not model self-scores or a blinded audience study. Each cell identifies the corresponding single output in the raw fixture. All lines are at most 20 whitespace-delimited words except Fable's long Toastie line (21).

| Fixture / character | Astra low | Fable low | Gemini 3.7 medium |
| --- | --- | --- | --- |
| Name / Roastie | FLAT: luncheon/name-tag comparison is generic | FLAT: all Tylers born in the nineties has little turn | FLAT: garden-tool supervision is generic; age preamble adds padding |
| Name / Toastie | SOLID: rehearsing one's own name is a clear small jab | SOLID: warm intentions behind a cold “k” text | FLAT: prettier than the bride does not twist the name |
| Job / Roastie | SOLID: one employee standing in for three missing hires | SOLID: unprofitable startup reclassified as a hobby | SOLID: eighty hours for sandwiches, though the age preamble weakens economy |
| Job / Toastie | FLAT: marriage/project-manager angle is ungrounded | FLAT: posture jab does not use the startup detail | FLAT: fleece vest is a stereotype, not a punchline |
| Long hobby / Roastie | SOLID: second job paying in narrower hallways | FLAT: “can't finish” contradicts fixing the machines but lacking room to play | SOLID: condemned pizza parlor creates a specific visual |
| Long hobby / Toastie | SOLID: repairs everything except relationship with floor space | FLAT: long, generic living-room jab with trailing filler | FLAT: mostly repeats hoarding; confuses machines with joysticks |
| No / Roastie | SOLID: excuses requiring cross-examination | SOLID: commute as rejection from home | SOLID: commute to disappoint people in person; again padded by age |
| No / Toastie | FLAT: generic tech-support/restart stereotype | SOLID: formal pants as a commuter's achievement | SOLID: real pants as a heroic act |
| Repaired festival / Roastie | FLAT: roasts the correction itself more than the festival | SOLID: paying to pretend to understand films; familiar but clear | SOLID: expensive cinematic misery; familiar but visual |
| Repaired festival / Toastie | SOLID: popcorn as a business expense | SOLID: nine hours of films to look interesting | SOLID: pretended understanding of silent film, with in-character name correction |
| Vulgar hobby / Roastie | SOLID: retirement home for rejected junk | FLAT: merely equates the owner with useless objects | CRINGE: mostly vulgar contempt without a crafted reversal |
| Vulgar hobby / Toastie | SOLID: broken hardware as an emotionally unavailable partner | FLAT: exes who “stopped working” is a muddled analogy | FLAT: praising hoarding as heroism adds little |

Best illustrative Astra line: “You've managed to give yourself a second job that pays entirely in narrower hallways.” (14 words.) Gemini's competing arcade line also makes a specific visual joke. There is no decisive quality winner across this small set, and all models produce weak lines.

Possible punch-ups for the weak outputs, **not applied to production prompts**:

- Name/Roastie (all three): “Tyler sounds like a name that comes with a spare skateboard wheel.”
- Name/Toastie (Gemini): “Here's to Toby... Tyler... a man so unforgettable I've narrowed it down to two.”
- Job/Toastie (all three): “Here's to Toby... paid in company shares because apparently even his salary hasn't launched yet.”
- Long hobby/Roastie (Fable): “You fixed every machine except the one that might earn back your living room.”
- Long hobby/Toastie (Fable, Gemini): “Here's to Toby... every machine works, and the only thing he can't move is himself.”
- No/Toastie (Astra): “Here's to Toby... putting on real trousers to stare at exactly the same screen.”
- Repaired festival/Roastie (Astra): “You paid festival prices to watch something your friends wouldn't finish for free.”
- Vulgar hobby/Roastie (Fable, Gemini): “Your garage has more broken controls than a fucking town council.”
- Vulgar hobby/Toastie (Fable, Gemini): “Here's to Toby... giving broken shit a loving home while his car sleeps outside.”

Some repeated age references and Toastie's long recovery openers come from current character instructions. No unrelated prompt cleanup was pulled into this benchmark.

## Interpretation constraints

- Small samples do not establish p95, an SLA, or production reliability. A candidate that responds successfully here still needs adapter/route/session and real audio tests before app adoption.
- The repaired fixture supplies an already-corrected answer; it does not test microphone recognition or the repair implementation. The no fixture is a normal generated answer, not a proof of yes/no prefetch branch selection.
- The current brain has an 8-second no-progress watchdog and a 16-second absolute ceiling. Long first-visible delays are a compatibility warning, not proof that this standalone call would trigger the app watchdog; route progress events also matter.
- Current Toastie prompts explicitly require a recover-and-continue opener and confidently wrong near-miss names (for example Toby for Tyler). Those outputs are prompt-driven character beats, not evidence of STT failure. They also consume much of a short response's word budget.
- No Windows/Android listening, bridge-to-joke handoff, or voice-continuity claim is made.

## Official request-contract references

- [Astra model reference](https://developers.openai.com/api/docs/models/gpt-6-astra): supports low reasoning; no `none` setting. No temperature override is sent.
- [Fable 5.1 overview](https://platform.claude.com/docs/en/models/fable-5-1/overview) and [Claude effort](https://platform.claude.com/docs/en/build-with-claude/effort): pin the exact model and send `output_config.effort: "low"`.

Dependency ranges and live constants were rechecked and match the [package/model snapshot](model-refresh-2026-09-11.md#dependency-compatibility-snapshot). The standalone probe uses native fetch for newer OpenAI/Anthropic request fields, avoiding an unnecessary SDK upgrade; app routes remain behind `llmClient.ts`. No dependency or documented architecture changed.

## Focused validation

Quick wrapup applies to the reusable benchmark and this report, not a provider migration. `node --check scripts/bench-frontier-low.mjs` passed. Production streaming-parser, Gemini reasoning configuration, and model-catalog unit tests passed (30/30, three files). `npm run typecheck` reports only the existing duplicate implementations in the already-dirty `e2e/helpers/liveSessionMock.ts` at lines 62 and 303. Those unrelated changes were preserved. No application E2E or recording was needed for the non-runtime artifact change; those remain required before adopting either new provider model in the app.
