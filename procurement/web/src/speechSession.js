// Browser recognition is best-effort. One controller owns one recognition instance.
export function createSpeechSession({
  Recognition,
  locale,
  initialText,
  onText,
  onInterim,
  onPhase,
  onError,
  maxRestarts = 2,
}) {
  let current,
    stopped = false,
    restarts = 0,
    accumulated = initialText,
    segments = new Map(),
    timer;
  const join = (parts) => parts.filter(Boolean).join(" ");
  const finalText = () =>
    join([
      accumulated.trimEnd(),
      ...[...segments.entries()].sort((a, b) => a[0] - b[0]).map(([, v]) => v),
    ]);
  function end() {
    const text = finalText();
    if (text !== initialText) onText(text);
    accumulated = text;
    segments = new Map();
    onInterim("");
    current = null;
    if (!stopped && restarts < maxRestarts) {
      restarts++;
      begin();
    } else {
      stopped = true;
      clearTimeout(timer);
      onPhase("idle");
    }
  }
  function begin() {
    if (stopped || current) return;
    const recognition = new Recognition();
    current = recognition;
    recognition.lang = locale;
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.onstart = () => {
      if (!stopped) onPhase("listening");
    };
    recognition.onresult = (event) => {
      if (stopped || current !== recognition) return;
      const interim = [];
      // Snapshot all results: indexed final segments replace themselves, never append twice.
      for (let i = 0; i < event.results.length; i++) {
        const result = event.results[i];
        if (result.isFinal) segments.set(i, result[0].transcript.trim());
        else interim.push(result[0].transcript);
      }
      onText(finalText());
      onInterim(interim.join(" "));
    };
    recognition.onerror = (event) => {
      if (current !== recognition) return;
      if (event.error === "no-speech") return; // onend uses the same bounded retry budget.
      stopped = true;
      clearTimeout(timer);
      onError(event.error);
      onInterim("");
      onPhase("idle");
      recognition.abort();
    };
    recognition.onend = () => {
      if (current === recognition) end();
    };
    try {
      onPhase("starting");
      recognition.start();
    } catch {
      stopped = true;
      current = null;
      clearTimeout(timer);
      onError("start-failed");
      onPhase("idle");
    }
  }
  return {
    start() {
      if (current || stopped) return;
      timer = setTimeout(() => this.stop(), 60000);
      begin();
    },
    stop() {
      stopped = true;
      clearTimeout(timer);
      const text = finalText();
      onText(text);
      onInterim("");
      onPhase("idle");
      current?.stop();
    },
    dispose() {
      stopped = true;
      clearTimeout(timer);
      const recognition = current;
      current = null;
      recognition?.abort();
    },
  };
}
