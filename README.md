<img src="docs/images/sway.jpg" width="100%" alt="Sway DJ Studio">

<div align="center">

**Two decks, a native macOS mixer and local AI analysis for your music library.**

[Download for Apple silicon](https://github.com/emirozdis/sway/releases/latest) · [Installation](#install-on-macos) · [Studio guide](docs/guide.md) · [Build from source](#build-from-source)

</div>

## Mix with the beat grid and phrase map

Load a track and start mixing as soon as it decodes. Sway shows an initial BPM estimate while the desktop analysis engine separates stems and maps the arrangement. The waveforms show where each phrase starts, so you can line up a build on deck A with a drop on deck B.

![Sway’s two decks, phrase markers, stem pads, mixer and library with sample tracks](docs/images/studio.png)

*Captured in Sway with a fictional library and illustrative analysis data.*

| On-device analysis | How to use it in a set |
| --- | --- |
| **AI BPM and beat grid** | The eight-model All-In-One ensemble locates beats and downbeats. Sway refines the tempo over 16-beat spans. Use **Snap** to launch on beat or **Sync** to follow the other deck’s tempo. |
| **AI stems** | HTDemucs separates vocals, drums, bass and other instruments. Use the **Stems** pads to take out a vocal or cut the drums. Controls become available as each section finishes processing. |
| **AI phrase detection** | Colored sections above each deck show the arrangement. Line up two section boundaries, then use **Remix Points** to jump to likely mix-ins, breaks, drops or vocal entries. |
| **Key and energy** | Check the Camelot key, loudness and energy curve. **Recommended** finds harmonically compatible tracks within 5% of the deck tempo and skips tracks already played. |
| **Timed lyrics** | Faster-Whisper follows the isolated vocal. Word markers on the waveform help you spot where a line ends before bringing in the next vocal. |

> **During separation** · If a deck shows **Buffering**, you’ll hear the original mix in that region, including muted parts. Wait for separation to finish before relying on stem cuts across a seek.

## Behind the decks

- **Rehearse in headphones.** Route master and headphones to different stereo pairs, then open **Sandbox**. Try a transition on copies of both decks while the live mix and recording continue.
- **Perform and record.** Scratch the platters, set hot cues, loop a section, or connect an original Numark Party Mix for MIDI control and pad feedback. Choose **Record WAV** in Audio to capture the master.
- **Prepare a set.** Import files or folders, organize playlists and pin track notes. Enable **Auto analyze when idle** to work through the library between sessions.

## Install on macOS

<img align="right" src="docs/images/icon.png" alt="Sway app icon" width="104">

1. Download the **macOS arm64 ZIP** from [Releases](https://github.com/emirozdis/sway/releases/latest), unzip it and move **Sway.app** into Applications. The app uses an ad-hoc signature. Apple has not notarized this build.
2. Install FFmpeg for playback. The AI setup also needs the Xcode command line tools, Git and uv. With Homebrew, run `brew install ffmpeg uv`.
3. Run the following once in Terminal to install the analysis environment and download the separation and phrase models. This step compiles Python extensions and needs an internet connection.

```bash
SWAY_HOME="$HOME/Library/Application Support/Sway" \
  bash "/Applications/Sway.app/Contents/Resources/app/scripts/setup-analysis.sh"
```

4. Open **Sway**, choose your master and headphone outputs, then enter the studio. Import a folder and choose **Analyze now** from a track’s menu to prioritize it.

The first word transcription downloads the Whisper model. Stem separation, beat tracking and transcription run locally. Online search and synced lyric lookup use external services. Allow about **53 MB per minute** for decoded audio and stems, plus working space. See the [studio guide](docs/guide.md) for library storage, MIDI mappings and recording.

## Build from source

Use an Apple silicon Mac with Node.js 24 and its headers, Xcode command line tools, Git, FFmpeg and uv. The source setup uses the parent directory for the Python environment and model cache. Clone inside a dedicated workspace.

```bash
mkdir sway-workspace && cd sway-workspace
git clone https://github.com/emirozdis/sway.git
cd sway
npm ci
npm run analysis
npm run desktop
```

| Command | Output |
| --- | --- |
| `npm run package` | Builds the C++ mixer and UI, signs the app locally and creates `release/Sway.app` and a ZIP. |
| `npm run dev` | Starts the Vite browser preview with browser audio. |
| `npm run build` | Type-checks the renderer and produces the single-file UI in `dist/`. |

The mixer uses Core Audio, [miniaudio](https://github.com/mackron/miniaudio) and [Signalsmith Stretch](https://github.com/Signalsmith-Audio/signalsmith-stretch). The analysis pipeline combines [Demucs](https://github.com/facebookresearch/demucs), [All-In-One](https://github.com/mir-aidj/all-in-one), [Essentia](https://github.com/MTG/essentia) and [Faster-Whisper](https://github.com/SYSTRAN/faster-whisper). The setup script applies a [local patch](scripts/allin1.patch) to pass stem data directly to All-In-One.
