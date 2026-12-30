// Both decoders deliver stereo 44.1 kHz PCM. Keep filter history across chunks.
export function bandMeter(length) {
  const bass = new Uint8Array(length),
    treble = new Uint8Array(length);
  const low = [0, 0],
    wide = [0, 0];
  function measure(j, v, channel) {
    low[channel] += 0.03086 * (v - low[channel]);
    wide[channel] += 0.525 * (v - wide[channel]);
    const b = Math.round(100 * Math.abs(low[channel]));
    const t = Math.round(155.26 * Math.abs(v - wide[channel]));
    if (b > bass[j]) bass[j] = Math.min(100, b);
    if (t > treble[j]) treble[j] = Math.min(100, t);
  }
  return { bands: { bass, treble }, measure };
}
