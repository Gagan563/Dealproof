import React, { useEffect, useId, useRef, useState } from "react";
import { voiceLocale } from "./voiceLocale.js";
import { createSpeechSession } from "./speechSession.js";
import { translate } from "../../shared/localization.js";
const noop = () => {};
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
  const id = useId(),
    field = useRef(null),
    run = useRef(null),
    desktop = useRef(false),
    latest = useRef(onChange);
  latest.current = onChange;
  const [phase, setPhase] = useState("idle"),
    [interim, setInterim] = useState(""),
    [message, setMessage] = useState("");
  const t = (key) => translate(interfaceLanguage, key);
  useEffect(() => {
    onRecordingChange(phase !== "idle");
    return () => onRecordingChange(false);
  }, [phase, onRecordingChange]);
  useEffect(() => () => run.current?.dispose(), []);
  function start() {
    if (phase !== "idle") return;
    run.current?.dispose();
    setMessage("");
    const Recognition =
      window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!Recognition) {
      setMessage(t("mic_error"));
      return;
    }
    run.current = createSpeechSession({
      Recognition,
      locale: voiceLocale(languageMode).browserTag,
      initialText: value,
      onText: (text) => {
        if (text.length <= maxLength) latest.current(text, "browser-mic");
        else {
          setMessage(
            "Transcript limit reached. Stop listening and review the text.",
          );
        }
      },
      onInterim: setInterim,
      onPhase: setPhase,
      onError: (error) =>
        setMessage(
          t(
            ["not-allowed", "service-not-allowed"].includes(error)
              ? "mic_denied"
              : "mic_error",
          ),
        ),
    });
    run.current.start();
  }
  const capturing = phase !== "idle";
  return (
    <div className="voice-field">
      <div className="voice-controls actions">
        <button
          type="button"
          disabled={disabled || capturing}
          onClick={() => {
            desktop.current = true;
            field.current.focus();
            setMessage(t("voice_help"));
          }}
        >
          Dictate with Wispr Flow
        </button>
        {(window.SpeechRecognition || window.webkitSpeechRecognition) && (
          <button
            type="button"
            className="secondary"
            disabled={disabled}
            onClick={capturing ? () => run.current?.stop() : start}
          >
            {capturing ? t("stop_listening") : t("start_listening")}
          </button>
        )}
      </div>
      <p id={`${id}-help`} className="voice-help">
        {t("voice_help")} Browser recognition depends on browser speech services
        and permissions; mixed-language recognition varies. For Hinglish or
        Kanglish, use Wispr Flow when browser recognition is insufficient.
      </p>
      <p role="status">
        {capturing ? t("listening") : message}
        {interim && (
          <span>
            {" "}
            {interim} <small>(interim)</small>
          </span>
        )}
      </p>
      <label htmlFor={id}>
        {label}
        <textarea
          id={id}
          ref={field}
          rows={rows}
          maxLength={maxLength}
          value={value}
          placeholder={placeholder}
          readOnly={disabled || capturing}
          aria-describedby={`${id}-help`}
          onPaste={() => {
            desktop.current = false;
            field.current.dataset.source = "pasted";
          }}
          onChange={(e) => {
            onChange(
              e.target.value,
              desktop.current
                ? "wispr-desktop"
                : field.current.dataset.source || "typed",
            );
            delete field.current.dataset.source;
          }}
          onBlur={() => {
            desktop.current = false;
          }}
        />
      </label>
    </div>
  );
}
