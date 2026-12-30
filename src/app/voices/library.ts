import type { Starter, VoiceIndex } from "@/lib/duplexOptions";

export async function readLibrary(
  res: Response, onIndex: (index: VoiceIndex) => void, onClip: (take: Starter) => Promise<void>,
) {
  if (!res.ok || !res.body) throw new Error("No voice library");
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let tail = "";
  let first = true;
  try {
    while (true) {
      const { done, value } = await reader.read();
      const lines = (tail + (value ?? "")).split("\n");
      tail = done ? "" : lines.pop() ?? "";
      for (const line of lines) {
        if (!line) continue;
        if (first) {
          const index: VoiceIndex = JSON.parse(line);
          if (!index.presets?.length) throw new Error("Empty voice library");
          onIndex(index);
          first = false;
        } else {
          await onClip(JSON.parse(line));
        }
      }
      if (done) break;
    }
    if (first) throw new Error("Missing index");
  } finally {
    reader.releaseLock();
  }
}
