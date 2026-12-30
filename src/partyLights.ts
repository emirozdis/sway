// One step per detected attack. The two deck lights also carry a continuous
// glow in proportion to their contribution after the crossfader.
const sweep = [0, 1, 2, 1];
export const lightInterval = 30;

export function createPartyLights() {
  let average = 0, pulse = 0, wash = 0;
  let step = -1, cooldown = 0, silence = 0, share = 0.5;

  return (peak: number, rms: number, a: number, b: number) => {
    // Blend short peaks with sustained energy so heavily limited tracks
    // can still produce accents when their peak barely moves.
    const energy = peak > 0.003 ? 0.35 * peak + 0.65 * rms : 0;
    silence = energy ? 0 : Math.min(450, silence + lightInterval);
    cooldown = Math.max(0, cooldown - lightInterval);
    if (silence >= 450) {
      step = -1;
      share = 0.5;
      average = pulse = wash = cooldown = 0;
      return [0, 0, 0];
    }

    // Compare with recent loudness. Require a fresh rise before advancing
    // again, even when one loud note lasts longer than the cooldown.
    const level = Math.min(1, Math.sqrt(energy * 2));
    if (!cooldown && energy > average * 1.28 && level > wash * 1.08) {
      step = (step + 1) % sweep.length;
      pulse = Math.min(1, level * 1.6);
      cooldown = 210;
    } else {
      pulse *= 0.78;
    }
    average += (energy - average) * 0.12;
    wash = Math.max(level, wash * 0.84);

    const total = a + b;
    if (total > 0 && energy) share += (a / total - share) * 0.4;
    return [share, 0.5, 1 - share].map((weight, i) => {
      const base = wash * (0.12 + 0.36 * weight);
      const accent = sweep[step] === i ? pulse : 0;
      return Math.round(127 * (base + (1 - base) * accent));
    });
  };
}
