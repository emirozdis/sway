const { statSync } = require("node:fs");
const { join } = require("node:path");

function inspect(dir, report) {
  const size = (name) =>
    statSync(join(dir, name + ".pcm"), { throwIfNoEntry: false })?.size;
  const bytes = size("main");
  const seconds = bytes / 176400;
  const stems =
    !statSync(join(dir, 'publishing'), { throwIfNoEntry: false }) &&
    bytes > 0 &&
    bytes % 4 === 0 &&
    [0, 1, 2, 3].every((i) => size(i) === bytes);
  const a = report || {};
  const finite = Number.isFinite;
  const series = (xs) => Array.isArray(xs) && xs.length > 0 && xs.every(finite);
  const timed = (xs) =>
    series(xs) &&
    xs.every((x, i) => x >= 0 && x <= seconds + 0.1 && (!i || x > xs[i - 1]));
  const checks = {
    stems,
    waveforms:
      Array.isArray(a.stemPeaks) &&
      a.stemPeaks.length === 4 &&
      a.stemPeaks.every(
        (xs) =>
          series(xs) && xs.length === Math.ceil(bytes / 4 / (44100 / 125)),
      ),
    key:
      !!(a.key && a.musical && finite(a.strength)) || a.keyUnavailable === true,
    loudness: finite(a.lufs),
    rhythm: finite(a.bpm) && a.bpm > 0 && timed(a.beats) && timed(a.bars),
    phrases:
      Array.isArray(a.phrases) &&
      a.phrases.length > 0 &&
      a.phrases.every((p) => finite(p?.start) && p.label),
    energy:
      finite(a.energy) &&
      series(a.curve) &&
      a.curve.length === Math.ceil(seconds),
    points:
      Array.isArray(a.points) &&
      (a.points.length > 0 || a.bars?.length <= 2) &&
      a.points.every(
        (p) =>
          p?.label && finite(p.time) && finite(p.beat) && finite(p.confidence),
      ),
  };
  return Object.keys(checks).filter((k) => !checks[k]);
}
module.exports = { inspect };
