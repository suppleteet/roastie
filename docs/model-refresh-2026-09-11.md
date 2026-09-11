# Gemini model refresh — 2026-09-11

## Decision

Add **Gemini 3.7 Flash** as a shared Roastie/Toastie developer choice. Keep Gemini 3.6 Flash as the joke/vision default and Gemini 3.5 Flash-Lite pinned to bridges. The sample is too small for a default migration or a joke-quality superiority claim.

**Do not ship Gemini 3.8 Flash as selectable yet.** It is the latest release and worked at the provider level, but a representative Toastie turn took 10.407 seconds to first model text, exceeding the app's 8-second stall window. Successful eventual audio is insufficient evidence of conversational viability. No watchdog extension or reduction of the requested medium joke reasoning was made to accommodate it.

Gemini 3.1 Pro Preview was also screened: its joke first-text median was 6.417 seconds with a short synthetic prompt. That offers no demonstrated latency advantage for this app, so it was not added. Existing 3.1 Flash-Lite remains accepted for persisted selections; 3.5 Flash-Lite is the visible speed option.

## Official sources and compatibility

- [Google model catalog](https://ai.google.dev/gemini-api/docs/models): verified 3.8 Flash, 3.7 Flash, 3.5 Flash-Lite and 3.1 Pro Preview. No newer general-purpose Lite appears in the catalog.
- [Gemini 3.7 model guide](https://ai.google.dev/gemini-api/docs/models/gemini-3.7-flash), [3.8 model guide](https://ai.google.dev/gemini-api/docs/models/gemini-3.8-flash): text output, multimodal input, structured outputs, and low/medium/high thinking; minimal is explicitly unsupported. Both were callable with the installed Google SDK; no package upgrade required.
- [Thinking guide](https://ai.google.dev/gemini-api/docs/generate-content/thinking?hl=en): the output limit includes thought tokens. A small limit can terminate reasoning with empty or clipped output.
- [Standard pricing](https://ai.google.dev/gemini-api/docs/pricing): 3.6/3.7/3.8 have promotional input/output rates of $0.75/$3.75 per million tokens through December 31, 2026, then $1.50/$7.50. The app now expires the discount automatically for its supported 3.6/3.7 entries. These are estimates; existing usage accounting does not fully itemize hidden reasoning or cache discounts.

## Measurements

Synthetic answers only; no microphone recordings or personal session data were sent. Requests used the project's credential from the local environment. Provider screening was sequential with rotated model order, three different inputs per model/workload, and bounded 20-second requests. Samples include the initial round (no claim of fully warmed equivalence).

### Direct provider screening

Milliseconds to first nonempty response text, before TTS. Median of completed responses only; three samples unless noted. Joke calls used medium reasoning, structured JSON, and a 2,048 total-token ceiling. Bridge screening used minimal where supported, low for 3.7/3.8/Pro, and a **256 total-token ceiling**.

| Model | Reaction first text, median | Joke first text, median | Completion |
| --- | ---: | ---: | --- |
| 3.5 Flash-Lite | 592 ms | 1,737 ms | 6/6 |
| 3.1 Flash-Lite | 686 ms | 1,692 ms | 6/6 |
| 3.7 Flash | 1,785 ms (2 completed) | 2,294 ms | 5/6 |
| 3.8 Flash | 1,503 ms | 2,561 ms | 6/6 |
| 3.6 Flash | 3,503 ms | 5,523 ms | 6/6 |
| 3.1 Pro Preview | 3,517 ms (2 completed) | 6,417 ms | 5/6 |

One 3.7 and one Pro reaction stopped at MAX_TOKENS. The initial raw file marks those rows structurally valid because its check predated finish-reason validation; this report correctly excludes them as completed results, and the reusable script now rejects them. A 256-token screening failure does **not** prove failure under the final application utility configuration, which provides reasoning headroom. The utility and application tests below determine 3.7 viability.

These samples show 3.5 Flash-Lite as the fastest reaction candidate in this run. They do not establish a population p95, universal speed ranking, semantic bridge safety, or perceptual audio latency. Existing bridge validation remains responsible for grounded output.

### Actual application routes

The test created paired joke/bridge sessions, called generate-speak with streaming TTS using each character's voice, consumed SSE through done/audio-end, and deleted both sessions. Each model had a name and longer hobby/pets answer for each character.

Initial checks found a clipped 3.7 rephrase (“So Tyler”) and empty Toastie deliveries with the old 1,024-token joke ceiling (also seen on the unchanged 3.6 baseline). The new-model token reserve resolved the tested new-model cases.

After reserves, all 8 new-model joke requests produced complete PCM/audio-end and all 4 rephrases returned complete, changed questions:

| Candidate | Completed joke/audio turns | Request to first PCM mean | Range |
| --- | ---: | ---: | ---: |
| 3.7 Flash | 4/4 | 4,036 ms | 1,797–4,974 ms |
| 3.8 Flash (withheld) | 4/4 | 8,079 ms | 5,983–10,907 ms |

3.7 rephrase times were 3,603 ms (Roast) and 1,810 ms (Toast). 3.8 rephrases ranged 3,271–4,666 ms. The question service can return its authored fallback, so HTTP 200 alone was not counted as generated-text proof; these returned complete wording different from the supplied question.

These route numbers include server/model/TTS timing and are **not** answer-to-audible latency: the browser bridge coordinator/playback is outside this probe. Some retest work overlapped a mocked browser run and local route compilation, so use the numbers as compatibility/timing samples rather than a controlled leaderboard. The 3.8 stall-window concern is based on model text readiness, not TTS delay.

Small-output spot checks showed no clear quality winner. 3.7 produced specific arcade/pet material but also generic name jokes; Toastie retained its deliberately incorrect-name character beat. No comedy prompt was changed and no quality-superiority claim is made.

Local raw reports (ignored by Git):
- .debug/gemini-refresh-2026-09-11T13-13-17-409Z.json
- .debug/gemini-app-2026-09-11T13-16-00-411Z.json (before reserve)
- .debug/gemini-app-2026-09-11T13-18-41-770Z.json (after reserve, while 3.8 was temporarily enabled)

## Implementation

- Add 3.7 to the central route allowlist and landing developer picker.
- Keep shared session architecture, bridge pin, and defaults unchanged.
- Use low for 3.7 utility/creative work and medium for deliberate jokes.
- Add 1,024 reasoning tokens to utility/creative output allowances and 2,048 to deliberate comedy, capped at 65,536. Apply once in both standalone adapter calls and native-chat creation/stream overrides; session metadata retains the original visible allowance.
- Suggest the existing 3.6 model on a 3.7 outage.
- Add configuration, pricing-expiry, catalog, fallback, and browser selection regressions.
- Retain reproducible, bounded provider/application probes under scripts/.

## Relevant audio candidates

[Gemini 3.5 Transcribe Live](https://ai.google.dev/gemini-api/docs/live-api/live-transcribe?authuser=8) is particularly relevant to Roastie's STT architecture: it supports incremental input transcription over WebSockets, TEXT modality, vocabulary biasing, and explicit speech-end signaling. It is not a joke model and should not appear in the joke picker. Adoption needs separate token/setup, VAD/finalization, correction/yes-no safety, and Windows/Android recognition comparisons; those were not performed here.

[Gemini 3.1 Flash Live Preview](https://ai.google.dev/gemini-api/docs/models/gemini-3.1-flash-live-preview) is another audio candidate, but replacing the current STT-only Live connection requires checking its session configuration and turn behavior. The existing Live model and ElevenLabs voices remain unchanged. Media generation, translation and image-generation releases do not directly improve the current joke pipeline.

## Validation and limitations

- Independent task-scoped review: APPROVE; benchmark ceiling/fallback qualifications incorporated above.
- Full unit suite and typecheck run. Only baseline typecheck errors remain in the owner's already-dirty e2e/helpers/liveSessionMock.ts:62 and :303 (duplicate method implementation).
- Browser model selection passes; the default remains 3.6 and 3.8 is excluded.
- Mocked six-answer conversation passes. Saved session log has no empty deliveries, generation watchdog exits, or double state transitions. It does show expected short rephrase timeouts falling back to authored questions; each answer still receives speech.
- Credentialed browser integration with INTEGRATION_ROAST_MODEL=gemini-3.7-flash passes five Q&A cycles (1.7 minutes), six distinct questions and zero test-reported flow/hard-rule issues. This exercises the brain with real generation, while microphone/vision and browser TTS are mocked. The separate route probe above supplies real ElevenLabs verification. Fixed test answers sometimes do not match the chosen questions; the test proves flow rather than human conversational relevance.
- The real route probes cover both characters and TTS completion. Windows/Android listening cadence and STT quality have not been revalidated by this model refresh.
- Package versions and constant-model documentation match. Existing unmatched library test names and unrelated dirty-tree findings are baseline, not part of this change.

## Dependency compatibility snapshot

### Production dependencies

| Package | Declared range |
| --- | --- |
| @anthropic-ai/sdk | ^0.39.0 |
| @google/genai | ^1.45.0 |
| @react-three/drei | ^10.3.5 |
| @react-three/fiber | ^9.1.2 |
| @ricky0123/vad-web | ^0.0.30 |
| @vercel/blob | ^2.3.3 |
| autoprefixer | ^10.4.27 |
| elevenlabs | ^1.57.0 |
| googleapis | ^172.0.0 |
| next | ^16.2.11 |
| openai | ^6.34.0 |
| postcss | ^8.5.22 |
| react | ^19.0.0 |
| react-dom | ^19.0.0 |
| simplex-noise | ^4.0.3 |
| tailwindcss | ^3.4.19 |
| three | ^0.175.0 |
| ws | ^8.21.1 |
| zustand | ^5.0.3 |

### Development dependencies

| Package | Declared range |
| --- | --- |
| @playwright/test | ^1.58.2 |
| @testing-library/jest-dom | ^6.9.1 |
| @testing-library/react | ^16.3.2 |
| @testing-library/user-event | ^14.6.1 |
| @types/node | ^20 |
| @types/react | ^19 |
| @types/react-dom | ^19 |
| @types/three | ^0.175.0 |
| @types/ws | ^8.18.1 |
| @vitejs/plugin-react | ^6.0.1 |
| @vitest/ui | ^4.1.10 |
| eslint | ^9 |
| eslint-config-next | ^16.2.11 |
| jsdom | ^29.0.0 |
| typescript | ^5 |
| vitest | ^4.1.10 |

API notes: Google GenAI 1.x uses GoogleGenAI.models.generateContent (and generateContentStream); route provider access remains in the adapter. Zustand v5 uses create<State>((set) => ...). React 19 supports ref cleanup callbacks; forwardRef remains valid. Three geometry APIs and the Anthropic SDK were not changed. Anthropic calls remain behind llmClient; no new Anthropic model is introduced.

| Constant | Current model/value | Purpose |
| --- | --- | --- |
| VISION_MODEL | gemini-3.6-flash | Camera analysis |
| ROAST_MODEL | gemini-3.6-flash | Default joke generation |
| BRIDGE_MODEL | gemini-3.5-flash-lite | Short reaction lane |
| ELEVENLABS_VOICE_ID | EXAVITQu4vr4xnSDxMaL | Default Roastie voice (environment override supported) |

These are declared ranges — resolved versions in node_modules may be newer within the range. Target the minimum of the declared range when writing code.
