// Classic worker so LiteRT's Wasm loader can use importScripts. Only the selected
// runtime is loaded. Terminating this worker releases the model and its GPU device.
const GEMMA = "https://huggingface.co/litert-community/gemma-4-E2B-it-litert-lm/resolve/c6a1202a829ddd234650c1adaebfa7215c935c8b/gemma-4-E2B-it-gpu.litertlm";
const QWEN = "onnx-community/Qwen2.5-0.5B-Instruct";
let lastProgress = -Infinity;
function progress(label, loaded = 0, total = 0) {
  if (loaded && loaded < total && performance.now() - lastProgress < 150) return;
  lastProgress = performance.now();
  postMessage({ type: "loading", label, loaded, total });
}

async function loadGemma(system) {
  if (!await navigator.gpu?.requestAdapter()) {
    throw new Error("WebGPU is unavailable. Try Chrome or switch to Qwen.");
  }
  const { Engine } = await import("https://cdn.jsdelivr.net/npm/@litert-lm/core@0.21.0/+esm");
  const engine = await Engine.create({
    model: {
      url: GEMMA, size: 2386877044,
      sha256: "3128b3d7ac7f261fce24d69fb25f1c6138be9abda54f54d6693c759564121396",
    },
    maxNumTokens: 2048, persistentStorage: false,
    onModelLoadProgress({ source, loadedBytes, totalBytes }) {
      progress(source === "cache" ? "Reading cache" : "Downloading Gemma", loadedBytes, totalBytes || 2386877044);
    },
  });
  let chat, prefix;
  // Reuse the KV cache only while it exactly describes the visible conversation.
  // An abandoned partial, edited direction or blind vote can change the prefix.
  async function prepare({ system, history }) {
    const key = JSON.stringify([system, history]);
    if (chat && prefix === key) return;
    await chat?.close();
    chat = null;
    chat = await engine.createConversation({
      systemMessage: system,
      initialMessages: history.map(([role, text]) => ({ role, content: [{ type: "text", text }] })),
      sessionConfig: { maxOutputTokens: 64, visionModalityEnabled: false, audioModalityEnabled: false },
      thinkingConfig: { enableThinking: false },
      prefillPrefaceOnInit: true,
    });
    prefix = key;
  }
  if (system) {
    progress("Preparing Roastie");
    await prepare({ system, history: [] });
  }
  return async (job, write) => {
    await prepare(job);
    if (job.cancelled) return;
    prefix = null;
    job.stop = () => chat.cancel();
    let answer = "";
    for await (const chunk of chat.sendMessageStream(job.text)) {
      if (job.cancelled) return;
      if (chunk.finish_reason === "max_tokens") throw new Error("Out of context space. Start a new chat or shorten the direction.");
      const content = chunk.content;
      const delta = typeof content === "string" ? content :
        (content || []).filter(p => p.type === "text").map(p => p.text).join("");
      if (delta) { answer += delta; write(delta); }
    }
    prefix = JSON.stringify([job.system, [...job.history, ["user", job.text], ["assistant", answer.trim()]]]);
  };
}

async function loadQwen() {
  const lib = await import("https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.4.0/dist/transformers.min.js");
  lib.env.allowLocalModels = false;
  lib.env.backends.onnx.wasm.numThreads = 1;
  const revision = "22942cb7d7ba4cc81bb4673549ca4d4614469b5e";
  const tokenizer = await lib.AutoTokenizer.from_pretrained(QWEN, { revision });
  const model = await lib.AutoModelForCausalLM.from_pretrained(QWEN, {
    revision, device: "wasm", dtype: "q8",
    progress_callback(e) {
      if (e.status === "progress" && e.file?.endsWith(".onnx"))
        progress("Loading Qwen", e.loaded, e.total || 512096557);
    },
  });
  return async (job, write) => {
    const tokens = tokenizer.apply_chat_template([
      { role: "system", content: job.system },
      ...job.history.map(([role, content]) => ({ role, content })),
      { role: "user", content: job.text },
    ], { tokenize: true, add_generation_prompt: true, return_dict: true });
    const stopper = new lib.InterruptableStoppingCriteria();
    job.stop = () => stopper.interrupt();
    const streamer = new lib.TextStreamer(tokenizer, {
      skip_prompt: true, skip_special_tokens: true, callback_function: write,
    });
    await model.generate({
      ...tokens, streamer, max_new_tokens: 56, do_sample: true,
      temperature: 0.65, top_k: 40, top_p: 0.9, repetition_penalty: 1.12,
      stopping_criteria: [stopper],
    });
  };
}

let generate, current;
let serial = Promise.resolve();
async function run(job) {
  if (job.cancelled) return;
  try {
    if (job.type === "load") {
      progress("Starting runtime");
      generate = await (job.model === "gemma" ? loadGemma(job.system) : loadQwen());

      postMessage({ type: "ready" });
      return;
    }
    await generate(job, delta => {
      if (!job.cancelled && delta) postMessage({ type: "text", id: job.id, delta });
    });
    if (!job.cancelled) postMessage({ type: "done", id: job.id });
  } catch (e) {
    if (!job.cancelled) postMessage({ type: "error", id: job.id, message: String(e?.message || e).slice(0, 250) });
  } finally {
    if (job === current) current = undefined;
  }
}
self.onmessage = ({ data }) => {
  if (current && !current.cancelled) {
    current.cancelled = true;
    try { current.stop?.(); } catch { /* already drained */ }
  }
  if (data.type === "stop") return;
  current = data;
  serial = serial.then(() => run(data));
};
