// Short bounded audio queue. When switching scenes discard all old samples.
class StudioOutput extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buffer = new Float32Array(8192);
    this.clear();
    this.port.onmessage = ({ data: port }) => {
      this.source?.close();
      this.clear();
      this.source = port;
      if (port) port.onmessage = ({ data }) => {
        if (!data) return this.clear();
        for (const sample of data) this.buffer[this.write++ % this.buffer.length] = sample;
        if (this.write - this.read > 4000) this.read = this.write - 2400;
      };
    };
  }
  clear() {
    this.read = this.write = 0;
    this.ready = false;
  }
  process(_, outputs) {
    const out = outputs[0][0];
    if (this.write - this.read >= 1920) this.ready = true;
    if (this.ready) {
      for (let i = 0; i < out.length; i++) {
        if (this.read === this.write) { this.ready = false; break; }
        out[i] = this.buffer[this.read++ % this.buffer.length];
      }
    }
    return true;
  }
}
registerProcessor('studio-output', StudioOutput);
