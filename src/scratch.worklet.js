// Follow the same damped position curve as the native deck.
class ScratchProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.port.onmessage = ({ data }) => {
      if (data.channels !== undefined) this.channels = data.channels;
      if (data.start !== undefined) {
        this.position = data.start * sampleRate;
        this.speed = 0;
      }
      this.target = data.target;
    };
  }
  process(_, [output]) {
    if (!this.channels || this.target == null) return true;
    const last = this.channels[0].length - 1;
    const bound = (x) => Math.max(0, Math.min(last, x));
    const goal = bound(this.target * sampleRate);
    this.position = bound(this.position);
    for (let i = 0; i < output[0].length; i++) {
      const distance = goal - this.position;
      const desired = Math.max(
        -6,
        Math.min(6, distance / (0.012 * sampleRate)),
      );
      this.speed += (desired - this.speed) / (0.003 * sampleRate);
      if (Math.abs(distance) < 0.01 && Math.abs(this.speed) < 0.001) {
        this.position = goal;
        this.speed = 0;
        break;
      }
      const next = bound(this.position + this.speed);
      const level = Math.min(1, Math.abs(next - this.position) * 12);
      const at = Math.floor(this.position);
      for (let c = 0; c < output.length; c++) {
        const pcm = this.channels[c] || this.channels[0];
        output[c][i] =
          level *
          (pcm[at] +
            (this.position - at) * (pcm[Math.min(at + 1, last)] - pcm[at]));
      }
      this.position = next;
    }
    return true;
  }
}
registerProcessor("sway-scratch", ScratchProcessor);
