// A single instance remains owned until onend, including final results after Stop.
export function createSpeechSession({
  Recognition,
  locale,
  initialText,
  onText,
  onInterim,
  onPhase,
  onError,
  debug = () => {},
  maxRestarts = 2,
  startupTimeoutMs = 12000,
  noResultTimeoutMs = 15000,
  stopTimeoutMs = 3000,
  restartDelayMs = 250,
  defer = setTimeout,
  cancelDefer = clearTimeout,
}) {
  let lastPublished = initialText;
  const publish = (text) => {
    if (text !== lastPublished) {
      lastPublished = text;
      onText(text);
    }
  };
  let current,
    stopRequested = false,
    disposed = false,
    terminal = false;
  let restarts = 0,
    accumulated = initialText,
    segments = new Map();
  let startupTimer, stopTimer, sessionTimer, restartTimer, resultTimer;
  const phase = (value) => {
    debug("state", { state: value });
    if (!disposed) onPhase(value);
  };
  const finalText = () => {
    const spoken = [...segments]
      .sort((a, b) => a[0] - b[0])
      .map(([, v]) => v)
      .filter(Boolean)
      .join(" ");
    return !spoken
      ? accumulated
      : accumulated +
          (!accumulated || /\s$/.test(accumulated) ? "" : " ") +
          spoken;
  };
  const clear = () => {
    for (const timer of [
      startupTimer,
      stopTimer,
      sessionTimer,
      restartTimer,
      resultTimer,
    ])
      cancelDefer(timer);
  };
  const commit = () => {
    const value = finalText();
    if (!disposed) {
      publish(value);
      onInterim("");
    }
    accumulated = value;
    segments.clear();
  };
  function fail(code, detail) {
    if (disposed || terminal) return;
    terminal = true;
    stopRequested = true;
    clear();
    debug("error", { code, detail });
    onError(code, detail);
    phase(
      ["not-allowed", "service-not-allowed"].includes(code)
        ? "permission_denied"
        : "recognition_error",
    );
    const instance = current;
    current = null;
    try {
      instance?.abort();
    } catch {}
  }
  function begin() {
    if (disposed || stopRequested || terminal || current) return;
    phase("requesting_permission");
    try {
      const instance = new Recognition();
      current = instance;
      instance.lang = locale;
      instance.continuous = true;
      instance.interimResults = true;
      instance.onstart = () => {
        if (current !== instance || disposed) return;
        cancelDefer(startupTimer);
        debug("start", { locale });
        resultTimer = defer(() => {
          if (current === instance && !disposed && !stopRequested) {
            debug("no-results", {});
            onError("no-results");
          }
        }, noResultTimeoutMs);
        phase(stopRequested ? "processing" : "listening");
      };
      for (const name of ["audiostart", "audioend", "soundstart", "soundend"]) {
        instance[`on${name}`] = () => {
          if (current === instance && !disposed) debug(name, {});
        };
      }
      instance.onnomatch = () => {
        if (current === instance && !disposed) {
          debug("nomatch", {});
          onError("no-match");
        }
      };
      instance.onspeechstart = () => {
        if (current === instance && !stopRequested) {
          debug("speechstart", {});
          phase("listening");
        }
      };
      instance.onspeechend = () => {
        if (current === instance && !disposed) {
          debug("speechend", {});
          phase("processing");
        }
      };
      instance.onresult = (event) => {
        if (current !== instance || disposed || terminal) return;
        cancelDefer(resultTimer);
        const interim = [];
        for (let i = 0; i < event.results.length; i++) {
          const result = event.results[i];
          if (result.isFinal) segments.set(i, result[0].transcript.trim());
          else interim.push(result[0].transcript);
        }
        debug("result", {
          resultIndex: event.resultIndex,
          finalSegments: segments.size,
          interimSegments: interim.length,
        });
        publish(finalText());
        onInterim(interim.join(" "));
        if (!stopRequested) phase(interim.length ? "listening" : "processing");
      };
      instance.onerror = (event) => {
        if (current !== instance || disposed || terminal) return;
        debug("recognition-error", { code: event.error });
        if (event.error === "no-speech") return; // onend retries within a fixed budget.
        if (stopRequested && event.error === "aborted") return;
        fail(event.error || "unknown", event.message);
      };
      instance.onend = () => {
        if (current !== instance || disposed) return;
        cancelDefer(startupTimer);
        cancelDefer(stopTimer);
        cancelDefer(resultTimer);
        current = null;
        debug("end", { stopRequested, restarts });
        commit();
        if (terminal) return;
        if (!stopRequested && restarts < maxRestarts) {
          restarts++;
          phase("processing");
          restartTimer = defer(begin, restartDelayMs);
        } else {
          clear();
          stopRequested = true;
          if (accumulated === initialText && !terminal) {
            onError("no-speech");
            phase("stopped");
          } else phase("stopped");
        }
      };
      startupTimer = defer(() => fail("start-timeout"), startupTimeoutMs);
      instance.start();
    } catch (error) {
      fail(
        error.name === "NotAllowedError" ? "not-allowed" : "start-failed",
        error.name,
      );
    }
  }
  return {
    start() {
      if (current || disposed || terminal || stopRequested) return;
      sessionTimer = defer(() => this.stop(), 60000);
      begin();
    },
    stop() {
      if (disposed || terminal || stopRequested) return;
      stopRequested = true;
      cancelDefer(restartTimer);
      cancelDefer(startupTimer);
      cancelDefer(resultTimer);
      phase("processing");
      if (!current) {
        clear();
        commit();
        phase("stopped");
        return;
      }
      const instance = current;
      stopTimer = defer(() => {
        if (current !== instance) return;
        commit();
        current = null;
        clear();
        try {
          instance.abort();
        } catch {}
        phase("stopped");
      }, stopTimeoutMs);
      try {
        instance.stop();
      } catch (error) {
        fail("stop-failed", error.name);
      }
    },
    dispose() {
      disposed = true;
      stopRequested = true;
      clear();
      const instance = current;
      current = null;
      try {
        instance?.abort();
      } catch {}
    },
  };
}
