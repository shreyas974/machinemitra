// Copies each block of microphone samples off the audio thread for the recorder (web/src/app/recorder.ts).
registerProcessor('mm-tap', class extends AudioWorkletProcessor {
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (ch) this.port.postMessage(ch.slice(0));
    return true;
  }
});
