# Original Marginfolk launch score

A light instrumental at 100 BPM, composed for the 38.767-second launch demo: warm mallet/plucked tones, quiet chord pads, a rounded bass, and soft percussion. The introduction fades in and the ending resolves and fades out.

All sounds are synthesized by [compose-score.py](compose-score.py), using a deterministic seed. No samples, soundfonts, third-party songs, or external music-generation service are used. The composition and source are available under the repository's MIT license.

## Reproduce

With Python 3 and NumPy available, run:

```sh
python compose-score.py
```

This writes a stereo 44.1 kHz WAV beside the script. From the launch documentation directory, add it to the silent video with FFmpeg:

```sh
ffmpeg -i marginfolk-launch.mp4 -i audio/marginfolk-score.wav -map 0:v:0 -map 1:a:0 -c:v copy -c:a aac -b:a 192k -ar 48000 -af "volume=-0.94dB" -shortest -movflags +faststart marginfolk-launch-with-music.mp4
```

The released mix measures approximately -18 LUFS integrated and -3.8 dBTP after AAC encoding. The video stream is copied directly, preserving the original footage and captions. The WAV is generated locally and is not included in the repository.
