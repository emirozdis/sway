#pragma once
#include <algorithm>
#include <atomic>
#include <cstdint>

// The master device owns the transport. A second output consumes only cue
// samples, with a small rate correction for independent device clocks.
struct CueQueue {
  static constexpr unsigned capacity = 16384, target = 768;
  float data[capacity][2]{};
  std::atomic<uint64_t> written{0}, read{0};
  double fraction = 0;
  bool primed = false;
  void reset() {
    written = 0;
    read = 0;
    fraction = 0;
    primed = false;
  }
  void push(const float *bus, unsigned frames) {
    auto w = written.load(std::memory_order_relaxed);
    auto r = read.load(std::memory_order_acquire);
    for (unsigned j = 0; j < frames && w - r < capacity; j++, w++) {
      data[w % capacity][0] = bus[j * 4 + 2];
      data[w % capacity][1] = bus[j * 4 + 3];
    }
    written.store(w, std::memory_order_release);
  }
  void pull(float *out, unsigned frames, unsigned channels, unsigned pair) {
    std::fill_n(out, frames * channels, 0.f);
    auto r = read.load(std::memory_order_relaxed);
    auto w = written.load(std::memory_order_acquire);
    if (!primed && w - r < target + frames)
      return;
    primed = true;
    if (w - r > target + frames + 2048)
      r = w - target - frames;
    double rate = 1 + std::clamp((double(w - r) - target - frames) * .000001,
                                 -.002, .002);
    for (unsigned j = 0; j < frames; j++) {
      if (r + 1 >= w) {
        primed = false;
        fraction = 0;
        break;
      }
      for (int c = 0; c < 2; c++) {
        float a = data[r % capacity][c], b = data[(r + 1) % capacity][c];
        out[j * channels + pair + c] = a + (b - a) * fraction;
      }
      fraction += rate;
      r += unsigned(fraction);
      fraction -= unsigned(fraction);
    }
    read.store(r, std::memory_order_release);
  }
};
inline void distribute(const float *bus, float *out, unsigned frames,
                       unsigned channels, int master, int cue) {
  std::fill_n(out, frames * channels, 0.f);
  for (unsigned j = 0; j < frames; j++) {
    for (int c = 0; c < 2; c++) {
      out[j * channels + master + c] = bus[j * 4 + c];
      if (cue >= 0)
        out[j * channels + cue + c] = bus[j * 4 + 2 + c];
    }
  }
}
