/**
 * Inline 4-Channel Discrete PCM Capture AudioWorklet source for Gamepadly Link WASAPI streaming.
 * Kept in its own module so bundlers (Vite/Rollup/Webpack) lazy-load it on demand only when
 * `connectDualSenseCompanion()` is invoked, while `dist/browser.js` bundles it into a single file.
 */
export const HAPTIC_WORKLET_SOURCE = `
const BATCH_FRAMES = 512;
const CHANNELS = 4;

class GamepadlyWasapiCaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this._buf = new Float32Array(BATCH_FRAMES * CHANNELS);
    this._frameOffset = 0;
    this._silentTail = 0;
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || input.length === 0) return true;

    const c0 = input[0];
    const c1 = input[1];
    const c2 = input[2];
    const c3 = input[3];
    const frames = c0 ? c0.length : 128;

    let idx = this._frameOffset * CHANNELS;
    for (let i = 0; i < frames; i++) {
      this._buf[idx++] = c0 ? c0[i] : 0;
      this._buf[idx++] = c1 ? c1[i] : 0;
      this._buf[idx++] = c2 ? c2[i] : 0;
      this._buf[idx++] = c3 ? c3[i] : 0;
    }

    this._frameOffset += frames;
    if (this._frameOffset >= BATCH_FRAMES) {
      let peak = 0;
      for (let i = 0; i < this._buf.length; i++) {
        const a = Math.abs(this._buf[i]);
        if (a > peak) peak = a;
      }

      if (peak > 1e-5) {
        this._silentTail = 3;
        const out = this._buf;
        this._buf = new Float32Array(BATCH_FRAMES * CHANNELS);
        this.port.postMessage(out.buffer, [out.buffer]);
      } else if (this._silentTail > 0) {
        this._silentTail--;
        const out = this._buf;
        this._buf = new Float32Array(BATCH_FRAMES * CHANNELS);
        this.port.postMessage(out.buffer, [out.buffer]);
      }

      this._frameOffset = 0;
    }

    return true;
  }
}

registerProcessor('gamepadly-wasapi-capture', GamepadlyWasapiCaptureProcessor);
`.trim();
