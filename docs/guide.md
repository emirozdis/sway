# Sway studio guide

## Import and analysis

Import a folder or individual tracks. Sway saves the complete audio in IndexedDB for playback and copies each imported or downloaded file to **`~/Documents/Music/Sway Library`**. You can move or remove the source after import. The desktop app and local web server share this folder. Each checks its own library on startup and copies any missing files in the background. Allow access to Documents when macOS prompts. Each filename includes a short SHA-256 fingerprint so different recordings can share a title.

Delete removes the track from the app and keeps the independent folder copy. To recover a song after clearing app storage, add its file from the folder. Playlists, notes and cues belong to the app database.

FFmpeg decodes stereo PCM at 44.1 kHz. Once decoding finishes, you can play with a provisional tempo estimate. HTDemucs separation, CPU analysis and lyric transcription have independent queues. The eight-model harmonix-all ensemble still computes the final beat grid and phrases. A full first pass can take minutes per song. It uses the EDMA key profile, integrated loudness and spectral and stem envelopes. The energy line updates once per second. Hover over track statistics to inspect results. In the track menu, Analyze now puts the track next in the desktop analysis queue or runs analysis again if it finished earlier.

Enable **Auto analyze when idle** in Audio settings to defer automatic analysis of imports and scan unanalyzed library tracks after one minute of inactivity with playback and recording stopped. It skips cached results, starts one track at a time, and lets the current analysis finish when you return or disable the setting. Deck loading and Analyze now still run immediately. The preference is saved between launches. Failed tracks can be retried manually.

Sway keeps workers warm for 60 seconds. Loaded decks take priority between separation steps. HTDemucs uses one time shift and 25% overlap, with two concurrent windows on CPU or one on the accelerator. Stem pads and vocal/instrument knobs work as soon as the playhead is in a completed region. **Buffering** means the original mix plays, including any muted parts, until the new position is ready. Wait for full separation before performing cuts that must stay isolated across seeks. Preview levels can differ slightly from the final per-stem peak scaling. Temporary float mappings require about 85 MB per minute of audio per active separation. Sway publishes all four PCM files before detailed analysis and can reuse them after a later failure.

The default device is MPS when available, with CPU fallback. A local benchmark profile overrides that choice for the same PyTorch version. Set `SWAY_STEM_DEVICE=cpu`, `mps` or `coreml` to override the profile.

The native FP32 attention kernels target the Harmonix model dimensions on Apple silicon and fall back to NATTEN for unsupported inputs or a missing library.

Word-level lyrics are generated locally with multilingual Faster-Whisper small (INT8 CPU) from the isolated vocal stem, independently of the deck's vocal mute state. The first run downloads model weights to $SWAY_HOME/.cache/hf. Results are cached per audio hash in word-lyrics-v1.json; older analyzed tracks are upgraded when loaded without rerunning their stem or phrase analysis. The lyric strip highlights the current word, shows upcoming words and adjusts the countdown to the playback tempo. Gold marks along the bottom of the waveform are word onsets; individual word labels appear at closer zoom levels. The top ruler has a tick at every detected beat, with longer deck-colored downbeats. Gray ticks indicate a BPM-based fallback before analysis. LRCLIB line sync remains available during transcription or if it fails. Word timestamps and recognized lyrics are model estimates, not guaranteed exact lyrics. A track's Refresh lyrics action retries the lyric stages. The browser-only build cannot run the local vocal model.

In the packaged app, `$SWAY_HOME` means `~/Library/Application Support/Sway`. For source builds it defaults to the directory above the checkout. The cache at $SWAY_HOME/.cache/sway-v1 stores reports in SQLite and audio by SHA-256. Allow about 53 MB per minute for decoded audio and four stems, plus temporary working space. Clearing browser storage leaves this cache on disk.

Space and slash control decks A and B. Snap aligns beats on launch and keeps each deck’s BPM. Press Sync to align beats and follow the other deck’s tempo. Press it again to stop following at the current BPM. On Party Mix, move the speed fader to the on-screen pitch position, then move it to adjust tempo and release Sync. Beyond ±16%, pick up at the corresponding end stop. Double-click the on-screen pitch fader to restore the original BPM. Variable-tempo music can drift. Click Remix Points again to see the second bank. Suggested cues and section boundaries are estimates. Use the pencil to correct a cue on the current deck.

## Track names

Open a track’s **…** menu in the library or a playlist and choose **Edit track info**. Enter a title and optional artist, then choose **Save changes**. Every playlist and loaded deck uses the same library entry. To undo edits, reopen the editor, choose **Restore original**, and save. Changes are local to Sway and leave the audio files and their tags intact.

## Playlists

Choose **New playlist** in the sidebar. Name the playlist and select tracks from across the library, or create it empty. **Add tracks** lets you search by title, artist or folder. You can also drag a track onto a sidebar playlist or use **Add to playlist** in its track menu.

Open a playlist to rename it or remove it. In the track menu, **Move up** and **Move down** change the saved order when the search field is clear. **Remove from playlist** removes only that entry. Removing a playlist keeps its tracks in the library.

## Track notes

Choose **Add note** from a track’s **…** menu or click the note icon on a loaded deck. Press **Save note** or **⌘ Enter** (Ctrl Enter on Windows) to save. Click the deck preview or the note icon on the cover to edit it. To delete a note, clear the text and choose **Remove note**.

The **Notes** switch in the header shows or hides previews on both decks and the icons on library covers. Sway remembers the setting. Each note stays with its track in the local library, including in playlists.

## Mixer controls

The crossfader passes both decks at full channel level in the center. Moving left fades only B. Moving right fades only A. Double-click to center it. Leave some master headroom when both decks are playing, since their peaks can add together.

Channel, master and headphone levels use a squared curve. Half travel is about −12 dB and the bottom is silent. Hover over a fader to read its gain. EQ and stem knobs make small changes near the center and reach −48 dB and +18 dB at the stops. Double-click a knob to return to 0 dB.

On desktop, choose an effect under **Audio** to reveal its amount slider. At minimum you hear the original signal, halfway mixes in 25% of the processed signal, and maximum gives the full effect. The headphone cue/master knob uses an equal-power blend.

## Sandbox

On desktop, choose different stereo pairs for **Master output** and **Headphones**. Click **Sandbox** in the studio header to rehearse on copies of both decks. The center meter and any WAV recording stay on the live master. The original decks keep playing, looping or finishing normally.

Headphones start on the sandbox mix. Load tracks from the library, seek, scratch, change cues or try a transition with the mixer and Party Mix. The header volume controls the rehearsal. For individual deck monitoring, select the deck's headphone button and move **Cue / sandbox** toward Cue. Library edits, device settings and recording controls are unavailable during rehearsal.

Click **Exit sandbox** to discard the rehearsal and return to the live decks at their current positions. Paused tracks stay where you left them. Headphone routing, mixer settings, cues, played history and the library view return to their live values. The browser player has a single output, so Sandbox is available only in the desktop app.

## Vinyl scratching

**Scratch** starts off independently on each deck. Toggle it on screen or with the Party Mix Scratch button. The controller LED follows the same setting. With Scratch off, turning the wheel nudges the speed temporarily during playback or seeks while paused.

With Scratch on, hold the on-screen record to stop it. Turn clockwise to play forward or counterclockwise to reverse. Release to continue from that point or stay paused. Moving the record exits a loop. The original Party Mix sends rotation increments, so Sway infers release after 50 ms without movement. Browser scratch audio becomes available after decoding.

## YouTube Music

Install the optional search and import tools with `brew install yt-dlp deno`. Sway also uses FFmpeg for conversion.

New MP3, M4A and WAV downloads embed the YouTube thumbnail as front cover art when available, plus the source URL, title, artist and available album, release year, track number and genre. Edits in the download form take priority. Sway stores the cover locally for offline display.

Sway saves downloaded audio as a blob in the `sway.audio` IndexedDB database. The web build uses the browser profile for its own origin. The desktop analysis cache holds separate decoded audio, stems and reports.

## Original Numark Party Mix

With Party Mix enabled, sharp hits in the master mix move an accent back and forth across the three lights. The glow follows the balance between decks and fades to dark during silence. During sandbox rehearsal the lights follow what the audience hears.

At startup, connect USB and check **Audio setup**. Choose **Master output** and **Headphones**, then select **Enter studio**. The **Party Mix** switch enables MIDI control and LED feedback independently of audio routing. Sway remembers this switch and listens for USB connections while it is on. Use **Rescan** to retry detection. Press Escape to keep the current audio routing.

Automatic routing sends master to 1/2 and cue to 3/4 on the Party Mix. Open Audio, select Master output and Headphones, then click Apply outputs. Pick different stereo pairs on one interface or use two devices. Off disables headphone monitoring. Your choices are remembered across launches. Use Rescan after reconnecting a device. A missing manually selected master stops output, and a missing headphone device disables cue. Independent devices can have different latencies. The MIDI mapping targets the original model. Party Mix II and Live are different controllers.

On analyzed desktop tracks, Treble controls **Vocals** and Bass controls **Inst** (drums, bass and all other instruments). Center both knobs for the original mix. Stem pads still mute individual parts. Before separation finishes and in the browser, the knobs retain their Treble and Bass EQ functions.

Browse turns through the filtered grid. Load places the selected track on A or B. Scratch toggles vinyl mode. The other wheel mode nudges or seeks. Pad Mode cycles from Hot Cues to Remix Points to Stems and back on each deck. Tracks without separated audio skip Stems. Tap Remix Points again on screen to use points 5 to 8. Lit pads indicate saved positions or audible stems. Headphone buttons select the pre-fader signal. Cue mix blends it with the mix. The MIDI reference is the [Mixxx controller mapping](https://github.com/mixxxdj/mixxx/blob/main/res/controllers/Numark-Party-Mix.midi.xml).

For a hardware check, start at low levels. Load different tracks on both decks. With the crossfader fully left and only B selected for headphones, check that B is isolated in headphones at the cue end of the cue mix knob. Repeat in reverse. Check jog direction, both pitch faders, transport, LEDs, pad modes, reconnect and recording before a live set.

## Recording

Audio contains Record WAV for recording the live master output.
