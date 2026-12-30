export type Bands = { bass: Uint8Array; treble: Uint8Array };
export function bandMeter(length: number): {
  bands: Bands;
  measure(j: number, v: number, channel: number): void;
};
