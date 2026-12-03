"""
Checks every game sound for human speech, so no crowd chatter (real or AI-made) slips into a
family game. Run before adding or replacing any audio file:

    pip install faster-whisper numpy      (ffmpeg must be on the PATH)
    python tools/speech_check.py public/audio/music/*.mp3 public/audio/sfx/*.mp3

Uses the Silero voice detector bundled with faster-whisper. Any file it flags must be listened to
and fixed or dropped. Exit code 1 if anything was flagged.
"""
import subprocess, sys
import numpy as np
from faster_whisper.vad import get_speech_timestamps, VadOptions

flagged = 0
for f in sys.argv[1:]:
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", f, "-ac", "1", "-ar", "16000", "-f", "f32le", "-"], capture_output=True, check=True).stdout
    a = np.frombuffer(raw, np.float32).copy()
    ts = get_speech_timestamps(a, VadOptions(threshold=0.5, min_speech_duration_ms=250))
    secs = sum(t["end"] - t["start"] for t in ts) / 16000
    if ts:
        flagged += 1
        print(f"SPEECH {f}: {secs:.1f}s at", [(round(t['start'] / 16000, 1), round(t['end'] / 16000, 1)) for t in ts][:6])
print(f"{len(sys.argv) - 1} files checked, {flagged} with speech")
sys.exit(1 if flagged else 0)
