// Fine adjustments around neutral, with the full cut and boost at the stops.
export function eqDb(value: number) {
  const x = (value - 50) / 50;
  return x * (0.25 + 0.75 * Math.abs(x)) * (x < 0 ? 48 : 18);
}
export const eqGain = (value: number) => 10 ** (eqDb(value) / 20);
