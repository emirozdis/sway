// Keep positions linear in the UI and MIDI store. Both engines consume gains.
const unit = (value: number) => Math.max(0, Math.min(1, value));

// Audio taper with a true mute and about -12 dB at half travel.
export const levelGain = (position: number) => unit(position) ** 2;

// Trim has a unity detent and up to 2x boost (+6 dB).
export const trimGain = (position: number) =>
  position <= 1 ? levelGain(position) : 2 ** unit(position - 1);

// Smoothstep meets the full-gain plateau with zero slope at the center.
export function crossGain(xf: number, deck: number) {
  const x = unit((deck === 0 ? 100 - xf : xf) / 50);
  return x * x * (3 - 2 * x);
}

export const channelGain = (volume: number, xf: number, deck: number) =>
  levelGain(volume / 100) * crossGain(xf, deck);

// Headphones blend two sources at equal power, independently of the main bus.
export function monitorGains(blend: number) {
  const x = unit(blend);
  return [
    Math.sin((1 - x) * Math.PI / 2),
    Math.sin(x * Math.PI / 2),
  ] as const;
}

// Both middle values of a 7-bit controller land exactly on the detent.
export const centeredMidi = (v: number) =>
  v === 63 || v === 64 ? 0.5 : v / 127;

export const gainLabel = (gain: number) =>
  gain === 0 ? "Mute" : (20 * Math.log10(gain)).toFixed(1) + " dB";
