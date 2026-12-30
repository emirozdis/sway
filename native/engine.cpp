#include "routing.h"
#define MA_NO_NULL
#define MA_NO_ENCODING
#define MA_NO_DECODING
#define MA_NO_RESOURCE_MANAGER
#define MA_NO_NODE_GRAPH
#define MA_NO_ENGINE
#define MINIAUDIO_IMPLEMENTATION
#include "miniaudio.h"
#include "signalsmith-stretch.h"
#include <fcntl.h>
#include <memory>
#include <vector>
#include <mutex>
#include <node_api.h>
#include <stdexcept>
#include <string>
#include <sys/mman.h>
#include <sys/stat.h>
#include <unistd.h>
using namespace std;
constexpr int R = 44100, N = 256;
template<class T, int Channels> struct Mapping {
  const T *data = nullptr;
  long frames = 0;
  Mapping(const string &file) {
    int fd = open(file.c_str(), O_RDONLY);
    struct stat st{};
    if (fd < 0)
      return;
    if (!fstat(fd, &st) && st.st_size > 0 && st.st_size % (Channels * sizeof(T)) == 0) {
      void *p = mmap(nullptr, st.st_size, PROT_READ, MAP_SHARED, fd, 0);
      if (p != MAP_FAILED) {
        data = (const T *)p;
        frames = st.st_size / (Channels * sizeof(T));
      }
    }
    close(fd);
  }
  ~Mapping() {
    if (data)
      munmap((void *)data, frames * Channels * sizeof(T));
  }
  Mapping(const Mapping &) = delete;
  Mapping &operator=(const Mapping &) = delete;
};
struct PCM : Mapping<int16_t, 2> {
  using Mapping::Mapping;
  float read(long pos, int c) const {
    return pos >= 0 && pos < frames ? data[2 * pos + c] / 32768.f : 0;
  }
};
struct Track {
  string dir;
  PCM main;
  unique_ptr<PCM> stems[4];
  bool separated = true;
  using Ranges = vector<pair<long,long>>;
  Ranges ranges;
  string previewPath;
  long generation;
  unique_ptr<Mapping<float, 8>> preview;
  // Immutable intervals are handed over under the mixer lock, outside render.
  float coverage(long pos, bool interpolate) const {
    if (!preview) return separated ? 1.f : 0.f;
    auto it = lower_bound(ranges.begin(), ranges.end(), pos,
                          [](auto range, long p) { return range.second <= p; });
    if (it == ranges.end() || pos < it->first || pos + interpolate >= it->second) return 0;
    long left = it->first ? pos - it->first : 512;
    long right = it->second < main.frames ? it->second - pos - 1 : 512;
    return min({left, right, 512L}) / 512.f;
  }
  Track(string d, string file, long version) : dir(d), main(d + "/main.pcm"),
      previewPath(file), generation(version) {
    if (!main.frames)
      throw runtime_error("Missing decoded audio");
    if (!file.empty()) {
      preview = make_unique<Mapping<float, 8>>(file);
      if (preview->frames != main.frames) throw runtime_error("Invalid stem preview");
      separated = false;
      return;
    }
    if (access((d + "/publishing").c_str(), F_OK) == 0) {
      separated = false;
      return;
    }
    for (int j = 0; j < 4; j++) {
      stems[j] = make_unique<PCM>(d + "/" + to_string(j) + ".pcm");
      if (stems[j]->frames != main.frames)
        separated = false;
    }
  }
};
// Two first-order shelves in series give a steeper cut. Each stage
// receives the square root of the knob gain. Coefficients are
// tan(pi*f/R)/(1+tan(pi*f/R)) for 220 and 4800 Hz.
struct Tone {
  float low[2]{}, wide[2]{};
  static float pole(float x, float &state, float a) {
    float d = a * (x - state);
    float y = state + d;
    state = y + d;
    return y;
  }
  float apply(float x, float bass, float high) {
    for (int j = 0; j < 2; ++j) {
      x += (bass - 1) * pole(x, low[j], .01543f);
      x += (high - 1) * (x - pole(x, wide[j], .2625f));
    }
    return x;
  }
};
struct Equalizer {
  Tone fallback[2];
  float blend[2]{1,1};
  float vocals = 1, instrumental = 1, targetVocals = 1, targetInstrumental = 1;
  void set(double *p, bool reset) {
    targetVocals = p[7];
    targetInstrumental = p[9];
    if (reset) {
      vocals = targetVocals;
      instrumental = targetInstrumental;
    }
  }
  void advance() {
    auto smooth = [](float &v, float target) {
      v += .005f * (target - v);
      if (abs(v - target) < .00003f) v = target;
    };
    if (vocals == targetVocals && instrumental == targetInstrumental) return;
    smooth(vocals, targetVocals);
    smooth(instrumental, targetInstrumental);
    if (vocals == 1 && instrumental == 1)
      for (auto &tone : fallback) tone = {};
  }
  float read(const Track &t, long at, int c, int mask, float fraction = 0) {
    auto sample = [&](const PCM &pcm) {
      float x = pcm.read(at, c);
      return fraction ? x + fraction * (pcm.read(at + 1, c) - x) : x;
    };
    float coverage = t.coverage(at, fraction != 0);
    // Fade in a newly completed region. Across a hole, keep the master playing.
    blend[c] = min(coverage, blend[c] + 1.f / 512);
    if (!mask && vocals == 1 && instrumental == 1) return sample(t.main);
    float dry = 0;
    if (blend[c] < 1) {
      dry = fallback[c].apply(sample(t.main), sqrtf(instrumental), sqrtf(vocals));
      if (blend[c] == 0) return dry;
    }
    auto stem = [&](int k) {
      if (!t.preview) return sample(*t.stems[k]);
      auto value = t.preview->data + at * 8 + k * 2 + c;
      return fraction ? lerp(value[0], value[8], fraction) : value[0];
    };
    // Keep the original mix at the shared level. Add only the difference
    // from isolated stems so the separation residual fades with either cut.
    float shared = mask ? 0.f : min(vocals, instrumental);
    float result = shared ? shared * sample(t.main) : 0.f;
    if (vocals != shared && !(mask & 1))
      result += (vocals - shared) * stem(0);
    if (instrumental != shared)
      for (int k = 1; k < 4; ++k)
        if (!(mask & (1 << k)))
          result += (instrumental - shared) * stem(k);
    return blend[c] == 1 ? result : lerp(dry, result, blend[c]);
  }
};
struct Filter {
  float low = 0, wide = 0, delay[R]{};
  int cursor = 0;
  float apply(float v, double *p) {
    low += .0253f * (v - low);
    wide += .575f * (v - wide);
    float s = v;
    int k = int(p[15]);
    if (k == 1)
      s = low;
    if (k == 2)
      s = v - wide;
    if (k == 3)
      s = tanhf(s * 3) * .75f;
    float echo = delay[cursor];
    delay[cursor] = s + (k == 4 ? .52f * echo : 0);
    cursor = (cursor + 1) % (R / 3);
    if (k == 4)
      s += .45f * echo;
    return k ? lerp(v, s, float(p[8])) : v;
  }
};
struct Deck {
  shared_ptr<Track> track;
  // play, position, seek sequence, rate, channel gain (including crossfader),
  // trim, pfl, vocals, FX wet gain, instrumental,
  // loop start/end, mute bits, reserved, platter mode, effect
  long samplePos = -1, sampleEnd = 0;
  double p[19]{}, pos = 0, readPos = 0, fraction = 0, peak = 0, squares = 0;
  // Mode -1 follows the absolute platter position from either input.
  bool following() const { return p[14] == -1; }
  double wheelSpeed = 0;
  bool prime = true;
  double speed = 1;
  int ramp = 0, fade = 0;
  long dryPos = 0;
  static constexpr int fadeLength = 512;
  Filter fx[2];
  Equalizer eq, dryEq, sampleEq;
  signalsmith::stretch::SignalsmithStretch<float> stretch;
  float input[2][32768]{}, out[2][N]{};
  Deck() { stretch.presetCheaper(2, R); }
  void update(double *next, shared_ptr<Track> t) {
    bool newSong = track != t && (!track || !t || track->dir != t->dir);
    const bool dragging = next[14] == -1;
    const bool seek = newSong || (next[2] != p[2] && !(dragging && following()));
    if (seek || !dragging) wheelSpeed = 0;
    if (seek)
      eq = Equalizer{};
    eq.set(next, seek || (!p[0] && !dragging));
    dryEq.set(next, false);
    if (newSong || next[17] != p[17]) sampleEq = Equalizer{};
    sampleEq.set(next, newSong || next[17] != p[17]);
    track = t;
    if (newSong) {
      for (auto &f : fx)
        f = Filter{};
    }
    if (newSong || next[2] != p[2] || next[10] != p[10]) {
      if (seek)
        pos = round(next[1] * R);
      prime = true;
      fraction = 0;
      fade = 0;
    }
    if (newSong || next[2] != p[2] || !p[0] || !next[0]) {
      speed = clamp(next[3], .25, 4.);
      ramp = 0;
    } else if (next[3] != p[3]) {
      ramp = R / 50;
    }
    if (newSong || next[17] != p[17] || next[16] < 0) {
      samplePos = next[16] < 0 ? -1 : round(next[16] * R);
      sampleEnd = samplePos + round(next[18] * R);
    }
    copy_n(next, 19, p);
  }
  long wrap(long x) {
    long a = lround(p[10] * R), b = lround(p[11] * R);
    return a >= 0 && b > a && x >= b ? a + (x - a) % (b - a) : x;
  }
  void fill(long from, int count, Equalizer &tone) {
    for (int j = 0; j < count; j++) {
      long at = wrap(from + j);
      tone.advance();
      for (int c = 0; c < 2; c++)
        input[c][j] = tone.read(*track, at, c, int(p[12]));
    }
  }
  void render(int count) {
    for (auto &chan : out)
      fill_n(chan, count, 0.f);
    if (!track || (!p[0] && !following()))
      return;
    int n = count;
    const double target = clamp(p[3], .25, 4.);
    if (!following() && pos >= track->main.frames)
      return;
    if (following()) {
      const double last = track->main.frames - 1;
      const double goal = clamp(p[1] * R, 0., last);
      for (int j = 0; j < n; ++j) {
        // Damped position follower smooths irregular input event intervals.
        double desired = clamp((goal - pos) / (.012 * R), -6., 6.);
        wheelSpeed += (desired - wheelSpeed) / (.003 * R);
        if (abs(goal - pos) < .01 && abs(wheelSpeed) < .001) {
          pos = goal;
          wheelSpeed = 0;
          break;
        }
        double next = clamp(pos + wheelSpeed, 0., last);
        float level = min(1., abs(next - pos) * 12);
        eq.advance();
        for (int c = 0; c < 2; c++)
          out[c][j] = level * eq.read(*track, long(pos), c, int(p[12]), pos - long(pos));
        pos = next;
      }
      prime = true;
      fade = 0;
      fraction = 0;
      return;
    }
    // Integrate the ramp so the transport and fractional input cursor agree.
    const double initial = speed;
    const int steps = min(n, ramp);
    if (ramp) {
      speed = steps == ramp ? target : speed + (target - speed) * steps / ramp;
      ramp -= steps;
    }
    const double rate = speed + (initial - speed) * .5 * steps / n;
    // Stay in the same stretch stream even when returning to original BPM.
    if (prime && rate == 1) {
      fill(lround(pos), n, eq);
      for (int c = 0; c < 2; c++)
        copy_n(input[c], n, out[c]);
    } else {
      if (prime) {
        if (initial == 1) {
          fade = fadeLength;
          dryPos = lround(pos);
          dryEq = eq;
        }
        int pre = stretch.outputSeekLength(initial);
        fill(lround(pos), pre, eq);
        stretch.outputSeek(input, pre);
        readPos = pos + pre;
        prime = false;
      }
      fraction += n * rate;
      int m = int(fraction);
      fraction -= m;
      fill(lround(readPos), m, eq);
      float *dest[] = {out[0], out[1]};
      stretch.process(input, m, dest, n);
      readPos += m;
      if (fade) {
        // Blend the remaining direct PCM into the first stretched samples.
        int len = min(n, fade);
        fill(dryPos, len, dryEq);
        dryPos += len;
        for (int j = 0; j < len; ++j, --fade)
          for (int c = 0; c < 2; ++c)
            dest[c][j] = lerp(dest[c][j], input[c][j], float(fade) / fadeLength);
      }
    }
    pos += n * rate;
    if (p[10] >= 0 && p[11] > p[10] && pos >= round(p[11] * R)) {
      double diff = round(p[11] * R) - round(p[10] * R);
      if (diff > 0)
        pos -= diff * floor((pos - round(p[10] * R)) / diff);
    }
  }
};
struct Recorder {
  static constexpr size_t cap = R * 20;
  int16_t ring[cap]{};
  size_t written = 0;
  bool recording = false, overflow = false;
  void append(double y) {
    if (!recording) return;
    if (written < cap) ring[written++] = lround(y * 32767);
    else overflow = true;
  }
};
struct Program {
  Deck decks[2];
  double master = 1, head = .25, cueGain = 1, mixGain = 0, peak = 0, squares = 0;
  long samples = 0;

  float monitor(double cue, double mix) const {
    return clamp(head * (cue * cueGain + mix * mixGain), -1., 1.);
  }
  // Both programs run identical deck DSP. Only the mixer owns output
  // routing and recording, so a rehearsal cannot write to either master channel.
  template<class Sink> void render(int n, Sink output) {
    for (int i = 0; i < 2; i++)
      decks[i].render(n);
    for (int j = 0; j < n; j++) {
      for (int c = 0; c < 2; c++) {
        double main = 0, cue = 0;
        for (int i = 0; i < 2; i++) {
          auto &d = decks[i];
          auto p = d.p;
          float sample = 0;
          if (d.track && d.samplePos >= 0 && d.samplePos < d.sampleEnd) {
            if (!c) d.sampleEq.advance();
            sample = d.sampleEq.read(*d.track, d.samplePos, c, int(p[12]));
            if (c == 1)
              d.samplePos++;
          }
          double v = d.fx[c].apply((d.out[c][j] + sample) * p[5], p);
          if (p[6])
            cue += v;
          v *= p[4];
          d.peak = max(d.peak, abs(v));
          d.squares += v * v;
          main += v;
        }
        double y = clamp(main * master, -1., 1.);
        peak = max(peak, abs(y));
        squares += y * y;
        samples++;
        output(j * 4 + c, y, cue, main);
      }
    }
  }
  void readState(double *p) {
    for (int i = 0; i < 2; i++) {
      auto &d = decks[i];
      p[i] = d.pos / R;
      p[2 + i] = d.peak;
      p[5 + i] = sqrt(d.squares / max(1L, samples));
      d.peak = d.squares = 0;
    }
    p[4] = peak;
    p[7] = sqrt(squares / max(1L, samples));
    samples = 0;
    peak = squares = 0;
  }
};
struct Mixer {
  Program live;
  Recorder recorder;
  mutex liveLock;
  // Only the control thread creates and destroys the extra DSP. Never
  // block or silence master playback while a sandbox packet is applied.
  mutex sandboxLock;
  unique_ptr<Program> sandbox;
  void discardSandbox() {
    unique_ptr<Program> retired;
    lock_guard guard(sandboxLock);
    retired.swap(sandbox);
  }
  void render(float *dst, int frames) {
    for (int n; frames; frames -= n, dst += n * 4) {
      n = min(N, frames);
      live.render(n, [&](int i, double y, double cue, double main) {
        dst[i] = y;
        dst[i + 2] = live.monitor(cue, main);
        recorder.append(y);
      });
      unique_lock guard(sandboxLock, try_to_lock);
      if (!guard) {
        for (int j = 0; j < n; j++)
          dst[j * 4 + 2] = dst[j * 4 + 3] = 0;
      } else if (sandbox) {
        sandbox->render(n, [&](int i, double y, double cue, double) {
          dst[i + 2] = sandbox->monitor(cue, y);
        });
      }
    }
  }
} mix;
ma_context context;
ma_device device, headphones;
bool opened = false, second = false, initialized = false;
CueQueue cueQueue;
struct Endpoint {
  ma_device_id id;
  string key, label;
  unsigned channels, offset;
  bool isDefault, party;
};
Endpoint master{}, cue{};
void stop() {
  if (opened)
    ma_device_uninit(&device);
  if (second)
    ma_device_uninit(&headphones);
  opened = second = false;
  cueQueue.reset();
}
void cleanup(void *) {
  stop();
  if (initialized)
    ma_context_uninit(&context);
  initialized = false;
}
vector<Endpoint> endpoints() {
  if (!initialized &&
      ma_context_init(nullptr, 0, nullptr, &context) != MA_SUCCESS)
    throw runtime_error("Audio backend unavailable");
  initialized = true;
  ma_device_info *list = nullptr;
  ma_uint32 count = 0;
  if (ma_context_get_devices(&context, &list, &count, nullptr, nullptr) !=
      MA_SUCCESS)
    throw runtime_error("Cannot list audio outputs");
  vector<Endpoint> result;
  for (unsigned i = 0; i < count; i++) {
    auto info = list[i];
    ma_device_info detail{};
    if (ma_context_get_device_info(&context, ma_device_type_playback, &info.id,
                                   &detail) != MA_SUCCESS ||
        !detail.nativeDataFormatCount)
      continue;
    unsigned channels = detail.nativeDataFormats[0].channels;
    if (channels > MA_MAX_CHANNELS)
      continue;
    string name = info.name;
    transform(name.begin(), name.end(), name.begin(),
              [](unsigned char c) { return tolower(c); });
    bool party = name.find("party mix") != string::npos ||
                 name.find("partymix") != string::npos;
    for (unsigned j = 0; j + 1 < channels; j += 2) {
      string label =
          string(info.name) + " · " + to_string(j + 1) + "/" + to_string(j + 2);
      result.push_back({info.id, to_string(j) + ":" + info.id.coreaudio, label,
                        channels, j, bool(info.isDefault), party});
    }
  }
  return result;
}
void callback(ma_device *d, void *output, const void *, ma_uint32 n) {
  auto out = (float *)output;
  unsigned channels = d->playback.channels;
  if (d == &headphones) {
    cueQueue.pull(out, n, channels, cue.offset);
    return;
  }
  unique_lock guard(mix.liveLock, try_to_lock);
  if (!guard.owns_lock()) {
    fill_n(out, n * channels, 0.f);
    return;
  }
  float bus[N * 4];
  while (n) {
    unsigned count = min<unsigned>(n, N);
    mix.render(bus, count);
    distribute(bus, out, count, channels, master.offset,
               second || cue.key.empty() ? -1 : int(cue.offset));
    if (second)
      cueQueue.push(bus, count);
    n -= count;
    out += count * channels;
  }
}
void initDevice(ma_device &d, Endpoint &ep, bool &active) {
  auto config = ma_device_config_init(ma_device_type_playback);
  config.sampleRate = R;
  config.periodSizeInFrames = N;
  config.playback.format = ma_format_f32;
  config.playback.channels = ep.channels;
  config.playback.pDeviceID = &ep.id;
  config.dataCallback = callback;
  if (ma_device_init(&context, &config, &d) != MA_SUCCESS)
    throw runtime_error("Cannot open " + ep.label);
  active = true;
  if (d.playback.internalChannels != ep.channels)
    throw runtime_error("Channel count changed on " + ep.label);
}
void openPair(Endpoint m, Endpoint h) {
  stop();
  master = m;
  cue = h;
  try {
    initDevice(device, master, opened);
    if (!cue.key.empty() && strcmp(master.id.coreaudio, cue.id.coreaudio)) {
      initDevice(headphones, cue, second);
      if (ma_device_start(&headphones) != MA_SUCCESS)
        throw runtime_error("Cannot start headphones");
    }
    if (ma_device_start(&device) != MA_SUCCESS)
      throw runtime_error("Cannot start master");
  } catch (...) {
    stop();
    throw;
  }
}
void start(string mainKey, string cueKey) {
  auto available = endpoints();
  auto find = [&](string key) {
    for (auto &ep : available)
      if (ep.key == key)
        return ep;
    throw runtime_error("Output disconnected. Rescan audio.");
  };
  auto m = find(mainKey), h = cueKey.empty() ? Endpoint{} : find(cueKey);
  if (m.key == h.key)
    throw runtime_error("Choose separate stereo pairs");
  auto oldM = master, oldH = cue;
  bool restore = opened;
  try {
    openPair(m, h);
  } catch (...) {
    if (restore) {
      try {
        openPair(oldM, oldH);
      } catch (...) {
        throw runtime_error("Audio disconnected. Rescan outputs.");
      }
    }
    throw;
  }
}
napi_value call(napi_env env, napi_callback_info info) {
  napi_value a[7], ret;
  size_t argc = 7;
  napi_get_cb_info(env, info, &argc, a, nullptr, nullptr);
  napi_get_undefined(env, &ret);
  auto str = [&](int i) {
    char s[4096]{};
    size_t n = 0;
    if (i >= argc ||
        napi_get_value_string_utf8(env, a[i], s, sizeof s, &n) != napi_ok)
      throw runtime_error("String expected");
    return string(s, n);
  };
  auto buffer = [&](int i, size_t len) {
    void *p = nullptr;
    size_t size = 0;
    if (i >= argc || napi_get_buffer_info(env, a[i], &p, &size) != napi_ok ||
        size < len)
      throw runtime_error("Invalid audio packet");
    return (double *)p;
  };
  try {
    string cmd = str(0);
    if (cmd == "devices") {
      auto list = endpoints();
      napi_create_array_with_length(env, list.size(), &ret);
      unsigned i = 0;
      for (auto &e : list) {
        napi_value obj, value;
        napi_create_object(env, &obj);
        auto field = [&](const char *k, string v) {
          napi_create_string_utf8(env, v.c_str(), NAPI_AUTO_LENGTH, &value);
          napi_set_named_property(env, obj, k, value);
        };
        field("id", e.key);
        field("label", e.label);
        field("device", e.id.coreaudio);
        napi_get_boolean(env, e.isDefault, &value);
        napi_set_named_property(env, obj, "isDefault", value);
        napi_get_boolean(env, e.party, &value);
        napi_set_named_property(env, obj, "party", value);
        napi_create_uint32(env, e.offset, &value);
        napi_set_named_property(env, obj, "offset", value);
        napi_set_element(env, ret, i++, obj);
      }
    } else if (cmd == "start") {
      start(str(1), str(2));
    } else if (cmd == "stop")
      stop();
    else if (cmd == "discardSandbox")
      mix.discardSandbox();
    else if (cmd == "set" || cmd == "sandbox") {
      bool rehearsal = cmd == "sandbox";
      unique_ptr<Program> fresh;
      if (rehearsal && !mix.sandbox) fresh = make_unique<Program>();
      auto &program = fresh ? *fresh : rehearsal ? *mix.sandbox : mix.live;
      auto p = buffer(1, 44 * sizeof(double));
      shared_ptr<Track> t[2], old[2];
      Track::Ranges ranges[2];
      size_t offset = 0;
      for (int i = 0; i < 2; i++) {
        auto path = str(2 + i);
        auto file = argc >= 7 ? str(4+i) : "";
        long version = 0;
        if (argc >= 7) {
          const auto info = buffer(6, (offset + 2) * sizeof(double));
          version = long(info[offset++]);
          double count = info[offset++];
          if (!(count >= 0 && count <= 100000 && count == floor(count)))
            throw runtime_error("Invalid stem range count");
          buffer(6, (offset + size_t(count)*2) * sizeof(double));
          for (int j = 0; j < count; j++, offset += 2)
            ranges[i].emplace_back(long(info[offset]), long(info[offset+1]));
        }
        old[i] = program.decks[i].track;
        if (path.empty()) continue;
        bool reuse = old[i] && old[i]->dir == path && old[i]->previewPath == file &&
                     old[i]->generation == version;
        t[i] = reuse ? old[i] : make_shared<Track>(path, file, version);
        long end = 0;
        for (auto [a,b] : ranges[i]) {
          if (a < end || b <= a || b > t[i]->main.frames)
            throw runtime_error("Invalid stem interval");
          end = b;
        }
      }
      lock_guard guard(rehearsal ? mix.sandboxLock : mix.liveLock);
      for (int i = 0; i < 2; i++)
        if (t[i]) t[i]->ranges.swap(ranges[i]);
      // Advance the incoming phase by the audio rendered since the UI clock sample.
      for (int i = 0; i < 2; i++) {
        const double beat = p[42 + i];
        if (beat <= 0 || !t[i]) continue;
        auto in = p + 19 * i, ref = p + 19 * (1 - i);
        auto &leader = program.decks[1 - i];
        if (!leader.p[0] || ref[3] <= 0 || leader.p[2] != ref[2]) continue;
        double elapsed = (leader.pos / R - ref[1]) / ref[3];
        double target = in[1] + remainder(elapsed * in[3], beat);
        if (target < max(0., in[10])) target += beat;
        if (target >= double(t[i]->main.frames) / R) target -= beat;
        in[1] = max(0., target);
      }
      for (int i = 0; i < 2; i++)
        program.decks[i].update(p + 19 * i, t[i]);
      program.master = p[38];
      program.head = p[39];
      program.cueGain = p[40];
      program.mixGain = p[41];
      if (fresh) mix.sandbox.swap(fresh);
    } else if (cmd == "state" || cmd == "sandboxState") {
      double p[8]{};
      {
        bool rehearsal = cmd == "sandboxState";
        lock_guard guard(rehearsal ? mix.sandboxLock : mix.liveLock);
        if (!rehearsal) mix.live.readState(p);
        else if (mix.sandbox) mix.sandbox->readState(p);
      }
      napi_create_buffer_copy(env, sizeof p, p, nullptr, &ret);
    } else if (cmd == "record" || cmd == "drain" || cmd == "finish") {
      vector<int16_t> data(Recorder::cap);
      size_t len;
      {
        lock_guard guard(mix.liveLock);
        if (cmd == "record") {
          mix.recorder.written = 0;
          mix.recorder.recording = true;
          mix.recorder.overflow = false;
        }
        if (cmd == "finish")
          mix.recorder.recording = false;
        if (mix.recorder.overflow)
          throw runtime_error("Recording buffer overflow");
        len = mix.recorder.written;
        copy_n(mix.recorder.ring, len, data.data());
        mix.recorder.written = 0;
      }
      napi_create_buffer_copy(env, len * 2, data.data(), nullptr, &ret);
    } else if (cmd == "offline") {
      auto p = buffer(1, 8);
      if (opened || !(p[0] > 0 && p[0] <= R))
        throw runtime_error("Invalid offline block");
      int n = p[0];
      vector<float> out(4 * n);
      mix.render(out.data(), n);
      napi_create_buffer_copy(env, out.size() * 4, out.data(), nullptr, &ret);
    }
  } catch (exception &e) {
    napi_throw_error(env, nullptr, e.what());
  }
  return ret;
}
NAPI_MODULE_INIT() {
  napi_add_env_cleanup_hook(env, cleanup, nullptr);
  napi_value fn;
  napi_create_function(env, "audio", 5, call, nullptr, &fn);
  return fn;
}
