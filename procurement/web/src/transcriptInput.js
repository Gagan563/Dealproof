// The DOM owns in-progress native/composition edits. Always read the complete
// textarea value: event.data may contain only the latest word from dictation.
export function createTranscriptInput({ emit, debug = () => {} }) {
  let composing = false,
    desktop = false,
    source = "typed",
    last;
  const publish = (element) => {
    const text = element.value;
    if (text === last) return;
    last = text;
    debug("transcript-update", {
      length: text.length,
      source: desktop ? "wispr-desktop" : source,
    });
    emit(text, desktop ? "wispr-desktop" : source);
    source = "typed";
  };
  return {
    replace(element, text, origin) {
      element.value = text;
      last = text;
      debug("transcript-update", { length: text.length, source: origin });
      emit(text, origin);
    },
    desktop() {
      desktop = true;
    },
    blur(element) {
      if (!composing) publish(element);
      desktop = false;
    },
    beforeInput(event) {
      debug("beforeinput", { inputType: event.inputType });
      if (event.inputType === "insertFromPaste") source = "pasted";
    },
    paste() {
      source = "pasted";
    },
    input(element) {
      debug("native-input", { length: element.value.length, composing });
      if (!composing) publish(element);
    },
    compositionStart() {
      debug("compositionstart", {});
      composing = true;
    },
    compositionEnd(element) {
      debug("compositionend", { length: element.value.length });
      composing = false;
      publish(element);
    },
    sync(element, value) {
      // Ignore ordinary rerenders and parent acknowledgments of emitted text.
      if (composing || value === last || element.value === value) return;
      const focused = element.ownerDocument?.activeElement === element;
      const start = element.selectionStart,
        end = element.selectionEnd;
      element.value = value;
      last = value;
      if (focused)
        element.setSelectionRange(
          Math.min(start, value.length),
          Math.min(end, value.length),
        );
    },
  };
}
