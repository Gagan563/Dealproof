import React, {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { voiceLocale } from "./voiceLocale.js";
import { createSpeechSession } from "./speechSession.js";
import { createTranscriptInput } from "./transcriptInput.js";
import { translate } from "../../shared/localization.js";
const noop = () => {};
const activeStates = ["requesting_permission", "listening", "processing"];
export default function VoiceField({
  label,
  value,
  onChange,
  languageMode = "en",
  interfaceLanguage = "en",
  disabled = false,
  rows = 4,
  maxLength = 10000,
  placeholder,
  onRecordingChange = noop,
}) {
  const initialValue = useRef(value);
  const id = useId(),
    field = useRef(null),
    run = useRef(null),
    latest = useRef(onChange);
  latest.current = onChange;
  const debug = (event, detail) => {
    try {
      if (window.sessionStorage.getItem("dealproof-voice-debug") !== "1")
        return;
      const entry = { at: new Date().toISOString(), event, ...detail };
      const trace = (window.__dealproofVoiceDiagnostics ??= []);
      trace.push(entry);
      if (trace.length > 100) trace.shift();
      console.debug("[DealProof voice]", entry);
    } catch {} // Diagnostics must never break input, including private browsing.
  };
  const input = useRef(null);
  if (!input.current)
    input.current = createTranscriptInput({
      emit: (text, source) => latest.current(text, source),
      debug,
    });
  const Recognition =
    window.SpeechRecognition || window.webkitSpeechRecognition;
  const supported = Boolean(Recognition && window.isSecureContext);
  const [phase, setPhase] = useState(supported ? "ready" : "unsupported"),
    [interim, setInterim] = useState(""),
    [error, setError] = useState(null);
  const t = (key) => translate(interfaceLanguage, key),
    capturing = activeStates.includes(phase);
  useLayoutEffect(() => input.current.sync(field.current, value), [value]);
  useEffect(() => {
    onRecordingChange(capturing);
    return () => onRecordingChange(false);
  }, [capturing, onRecordingChange]);
  useEffect(() => () => run.current?.dispose(), []);
  useEffect(() => {
    const element = field.current;
    const before = (event) => input.current.beforeInput(event);
    const change = () => input.current.input(element);
    element.addEventListener("beforeinput", before);
    element.addEventListener("change", change);
    return () => {
      element.removeEventListener("beforeinput", before);
      element.removeEventListener("change", change);
    };
  }, []);

  const messages = {
    "not-allowed": "mic_denied",
    "service-not-allowed": "mic_denied",
    "no-speech": "mic_no_speech",
    "no-match": "mic_no_speech",
    "no-results": "mic_no_results",
    "audio-capture": "mic_no_device",
    network: "mic_network",
    "language-not-supported": "mic_language",
    "start-timeout": "mic_timeout",
    "start-failed": "mic_start_failed",
    "stop-failed": "mic_error",
  };
  function start() {
    if (capturing || !supported) return;
    run.current?.dispose();
    setError(null);
    setInterim("");
    run.current = createSpeechSession({
      Recognition,
      locale: voiceLocale(languageMode).browserTag,
      initialText: field.current.value,
      onText: (text) => {
        if (text.length <= maxLength) {
          input.current.replace(field.current, text, "browser-mic");
          setError(null);
        } else setError({ code: "text-limit", key: "mic_text_limit" });
      },
      onInterim: setInterim,
      onPhase: setPhase,
      onError: (code) => setError({ code, key: messages[code] ?? "mic_error" }),
      debug,
    });
    run.current.start();
  }
  return (
    <div className="voice-field">
      <div className="voice-controls actions">
        <button
          type="button"
          disabled={disabled || capturing}
          onPointerDown={(event) => event.preventDefault()}
          onClick={() => {
            input.current.desktop();
            field.current.focus({ preventScroll: true });
          }}
        >
          Dictate with Wispr Flow
        </button>
        <button
          type="button"
          className="secondary"
          disabled={disabled || !supported}
          onClick={capturing ? () => run.current?.stop() : start}
        >
          {capturing ? t("stop_listening") : t("start_listening")}
        </button>
      </div>
      <p id={`${id}-help`} className="voice-help">
        {t("voice_help")}
      </p>
      <p className={`microphone-status microphone-${phase}`} role="status">
        {t(`mic_state_${phase}`)}
        {interim && <span> · {interim}</span>}
      </p>
      {!supported && (
        <p role="note">
          {t(window.isSecureContext ? "mic_unsupported" : "mic_secure_context")}
        </p>
      )}
      {error && (
        <p role="alert">
          {t(error.key)} <small>({error.code})</small>
        </p>
      )}
      <label htmlFor={id}>
        {label}
        <textarea
          id={id}
          ref={field}
          rows={rows}
          maxLength={maxLength}
          defaultValue={initialValue.current}
          placeholder={placeholder}
          readOnly={disabled || capturing}
          aria-describedby={`${id}-help`}
          onPaste={() => input.current.paste()}
          onInput={(event) => input.current.input(event.currentTarget)}
          onChange={(event) => input.current.input(event.currentTarget)}
          onCompositionStart={() => input.current.compositionStart()}
          onCompositionEnd={(event) =>
            input.current.compositionEnd(event.currentTarget)
          }
          onBlur={(event) => input.current.blur(event.currentTarget)}
        />
      </label>
    </div>
  );
}
