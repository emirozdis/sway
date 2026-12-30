"""Transcribe the isolated vocal stem on the original track clock."""
import json
import os
from pathlib import Path
from runtime import HOME
import subprocess
import sys

root = HOME
sys.path.insert(0, str(root / '.build/wordlyrics'))
os.environ['HF_HOME'] = str(root / '.cache/hf')
os.environ['HF_HUB_DISABLE_XET'] = '1'
os.environ['OMP_NUM_THREADS'] = '4'

import numpy as np
from faster_whisper import WhisperModel


def transcribe(path):
    pcm = subprocess.check_output([
        'ffmpeg', '-nostdin', '-v', 'error', '-f', 's16le', '-ar', '44100',
        '-ac', '2', '-i', str(path), '-ac', '1', '-ar', '16000', '-f', 'f32le', '-'
    ])
    audio = np.frombuffer(pcm, dtype='<f4')
    duration = len(audio) / 16000
    if not duration or np.max(np.abs(audio)) < 0.0001:
        return []
    options = dict(device='cpu', compute_type='int8', cpu_threads=4)
    try:
        model = WhisperModel('small', local_files_only=True, **options)
    except Exception:
        model = WhisperModel('small', **options)
    segments, _ = model.transcribe(audio, word_timestamps=True, beam_size=5,
                                   vad_filter=True, condition_on_previous_text=False)
    words = []
    for segment in segments:
        for word in segment.words or []:
            start = max(0, round(word.start, 3))
            end = min(duration, round(word.end, 3))
            text = word.word.strip()
            if text and end > start and word.probability >= 0.2:
                words.append(dict(start=start, end=end, text=text,
                                  confidence=round(word.probability, 3)))
    return sorted(words, key=lambda word: word['start'])


if __name__ == '__main__':
    print(json.dumps(dict(version=1, words=transcribe(Path(sys.argv[1]))), allow_nan=False))
