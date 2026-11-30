import { Fault } from "../../server/service.js";

export const maxRecordingSeconds = 45;
const sampleRate = 16000;
export const maxWavBytes = 44 + maxRecordingSeconds * sampleRate * 2;

export async function transcribeWithWispr(
  wav,
  language,
  apiKey,
  fetcher = fetch,
) {
  if (!apiKey) throw new Fault(503, "Wispr Flow API is not configured.");
  const validWav =
    Buffer.isBuffer(wav) &&
    wav.length > 44 &&
    wav.length <= maxWavBytes &&
    wav.toString("ascii", 0, 4) === "RIFF" &&
    wav.toString("ascii", 8, 16) === "WAVEfmt " &&
    wav.readUInt32LE(4) === wav.length - 8 &&
    wav.readUInt32LE(16) === 16 &&
    wav.readUInt16LE(20) === 1 &&
    wav.readUInt16LE(22) === 1 &&
    wav.readUInt32LE(24) === sampleRate &&
    wav.readUInt32LE(28) === sampleRate * 2 &&
    wav.readUInt16LE(32) === 2 &&
    wav.readUInt16LE(34) === 16 &&
    wav.toString("ascii", 36, 40) === "data" &&
    wav.readUInt32LE(40) === wav.length - 44 &&
    wav.length % 2 === 0;
  if (!validWav)
    throw new Fault(422, "Expected a mono 16 kHz PCM WAV recording.");
  if (language !== undefined && !["en", "hi", "kn"].includes(language)) {
    throw new Fault(422, "Unsupported dictation language.");
  }

  let data;
  try {
    const response = await fetcher(
      "https://platform-api.wisprflow.ai/api/v1/dash/api",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          audio: wav.toString("base64"),
          ...(language && { language: [language] }),
        }),
        signal: AbortSignal.timeout(20000),
      },
    );
    if (!response.ok) throw Error("Wispr returned an error");
    data = await response.json();
  } catch {
    throw new Fault(
      502,
      "Wispr Flow couldn’t transcribe this recording. Try again or use desktop dictation.",
    );
  }
  const transcript = typeof data?.text === "string" ? data.text.trim() : "";
  if (!transcript)
    throw new Fault(
      422,
      "No speech was transcribed. Try speaking closer to the microphone.",
    );
  return { transcript, provider: "wispr-flow" };
}
