import React, { useEffect, useId, useRef, useState } from "react";
import { toWisprWav } from "./voiceAudio.js";

const browserLanguages = { en: "en-IN", hi: "hi-IN", kn: "kn-IN" };
const recognitionErrors = {
  "not-allowed":
    "Allow microphone access in your browser, or use Wispr Flow desktop.",
  "no-speech": "No speech was detected. Try again.",
  "audio-capture": "No microphone is available.",
  network: "Browser dictation could not connect. Try Wispr Flow desktop.",
  "language-not-supported":
    "Your browser doesn’t support that dictation language.",
};

export default function VoiceField({
  label,
  value,
  onChange,
  token,
  wisprAvailable,
  rows = 3,
  maxLength = 10000,
  placeholder,
  disabled = false,
  onRecordingChange,
}) {
  const fieldId = useId();
  const field = useRef(null);
  const desktopSelected = useRef(false);
  const active = useRef(null);
  const [phase, setPhase] = useState("idle");
  const [message, setMessage] = useState("");
  const [language, setLanguage] = useState("en");
  const Recognition =
    window.SpeechRecognition || window.webkitSpeechRecognition;
  const desktop = /Macintosh|MacIntel/.test(
    navigator.userAgent + navigator.platform,
  )
    ? "Hold Fn (Ctrl + Option on keyboards without Fn), speak, then release."
    : /Windows/.test(navigator.userAgent)
      ? "Hold Ctrl + Windows, speak, then release."
      : "Use your Wispr Flow shortcut or switch to the Flow keyboard, then speak.";
  const recordingSupported = wisprAvailable
    ? Boolean(
        navigator.mediaDevices?.getUserMedia &&
        window.MediaRecorder &&
        window.AudioContext &&
        window.OfflineAudioContext,
      )
    : Boolean(Recognition);
  const capturing = phase !== "idle";

  useEffect(() => {
    onRecordingChange(capturing);
    return () => onRecordingChange(false);
  }, [capturing, onRecordingChange]);

  function release(run) {
    clearTimeout(run.timer);
    run.stream?.getTracks().forEach((track) => track.stop());
  }

  useEffect(
    () => () => {
      const run = active.current;
      active.current = null;
      if (!run) return;
      run.abort.abort();
      run.recognition?.abort();
      if (run.recorder?.state === "recording") run.recorder.stop();
      release(run);
    },
    [],
  );

  function complete(run, dictated, status) {
    if (active.current !== run) return;
    active.current = null;
    release(run);
    setPhase("idle");
    if (dictated) {
      const updated = [value.trimEnd(), dictated.trim()]
        .filter(Boolean)
        .join(" ");
      if (updated.length > maxLength) {
        setMessage(
          "The transcript exceeds this field’s limit. Shorten it and try again.",
        );
        return;
      }
      desktopSelected.current = false;
      onChange(updated, wisprAvailable ? "wispr-api" : "browser-mic");
    }
    setMessage(status);
  }

  function stop() {
    const run = active.current;
    if (!run) return;
    setPhase("processing");
    if (run.recorder?.state === "recording") run.recorder.stop();
    else run.recognition?.stop();
  }

  async function start() {
    if (active.current) return;
    const run = { abort: new AbortController() };
    active.current = run;
    setPhase("starting");
    setMessage("");
    try {
      if (wisprAvailable) {
        run.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        if (active.current !== run) return release(run);
        const chunks = [];
        const recorder = new MediaRecorder(run.stream);
        run.recorder = recorder;
        recorder.ondataavailable = ({ data }) => {
          if (data.size) chunks.push(data);
        };
        recorder.onerror = () =>
          complete(run, "", "The microphone recording failed. Try again.");
        recorder.onstop = async () => {
          release(run);
          if (active.current !== run) return;
          setPhase("processing");
          try {
            const wav = await toWisprWav(
              new Blob(chunks, { type: recorder.mimeType }),
            );
            if (active.current !== run) return;
            const query = language ? `?language=${language}` : "";
            const res = await fetch("/api/voice/transcribe" + query, {
              method: "POST",
              headers: {
                Authorization: `Bearer ${token}`,
                "Content-Type": "audio/wav",
              },
              body: wav,
              signal: run.abort.signal,
            });
            const result = await res.json();
            if (!res.ok) throw Error(result.error || "Transcription failed.");
            complete(
              run,
              result.transcript,
              "Wispr Flow added your transcript. Review it below.",
            );
          } catch (error) {
            complete(
              run,
              "",
              error.message || "Transcription failed. Try again.",
            );
          }
        };
        recorder.start();
        setPhase("recording");
        run.timer = setTimeout(stop, 44000);
        return;
      }

      const recognition = new Recognition();
      run.recognition = recognition;
      recognition.lang = browserLanguages[language] || browserLanguages.en;
      recognition.interimResults = false;
      const results = [];
      recognition.onstart = () => {
        if (active.current !== run) return;
        setPhase("recording");
        run.timer = setTimeout(stop, 44000);
      };
      recognition.onresult = (event) => {
        if (active.current !== run) return;
        for (
          let index = event.resultIndex;
          index < event.results.length;
          index++
        ) {
          if (event.results[index].isFinal)
            results[index] = event.results[index][0].transcript;
        }
      };
      recognition.onerror = ({ error }) =>
        complete(
          run,
          "",
          recognitionErrors[error] ||
            "Browser dictation failed. Try Wispr Flow desktop.",
        );
      recognition.onend = () => {
        const dictated = results.join(" ").trim();
        complete(
          run,
          dictated,
          dictated
            ? "Browser dictation added your transcript. Review it below."
            : "No speech was detected. Try again.",
        );
      };
      recognition.start();
    } catch (error) {
      complete(
        run,
        "",
        error.name === "NotAllowedError"
          ? recognitionErrors["not-allowed"]
          : "Couldn’t start the microphone. Try Wispr Flow desktop.",
      );
    }
  }

  return (
    <div className="voice-field">
      <div className="voice-controls">
        <button
          type="button"
          disabled={disabled || capturing}
          onClick={() => {
            desktopSelected.current = true;
            field.current.focus();
            setMessage(desktop);
          }}
        >
          Dictate with Wispr Flow
        </button>
        {recordingSupported && (
          <>
            <label className="voice-language">
              Language
              <select
                value={language}
                disabled={disabled || capturing}
                onChange={(event) => setLanguage(event.target.value)}
              >
                {wisprAvailable && <option value="">Auto detect</option>}
                <option value="en">English (India)</option>
                <option value="hi">Hindi</option>
                <option value="kn">Kannada</option>
              </select>
            </label>
            <button
              type="button"
              className="secondary"
              disabled={
                disabled || phase === "starting" || phase === "processing"
              }
              onClick={phase === "recording" ? stop : start}
            >
              {phase === "recording"
                ? "Stop microphone"
                : wisprAvailable
                  ? "Record with Wispr Flow"
                  : "Use browser microphone"}
            </button>
          </>
        )}
      </div>
      <p className="voice-help" id={fieldId + "-help"}>
        {desktop}{" "}
        {recordingSupported &&
          wisprAvailable &&
          "In-app recording sends audio to Wispr Flow for transcription."}
        {!wisprAvailable && "In-app Wispr recording: key not set. "}
        {recordingSupported &&
          !wisprAvailable &&
          "Browser microphone uses your browser’s speech service."}
      </p>
      <p className="voice-status" role="status">
        {phase === "starting"
          ? "Waiting for microphone access…"
          : phase === "recording"
            ? "Listening… speak now."
            : phase === "processing"
              ? "Transcribing…"
              : message}
      </p>
      <label htmlFor={fieldId}>
        {label}
        <textarea
          id={fieldId}
          ref={field}
          rows={rows}
          value={value}
          maxLength={maxLength}
          aria-describedby={fieldId + "-help"}
          readOnly={disabled || capturing}
          placeholder={placeholder}
          onChange={(event) => {
            const source = desktopSelected.current ? "wispr-desktop" : "pasted";
            desktopSelected.current = false;
            onChange(event.target.value, source);
          }}
          onBlur={() => {
            desktopSelected.current = false;
          }}
        />
      </label>
    </div>
  );
}
