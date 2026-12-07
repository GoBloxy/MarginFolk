"""Original sample-free instrumental score for the Marginfolk launch video.

The composition and synthesized sounds are provided under the repository MIT
license. No downloaded recordings, soundfonts, or third-party music are used.
Requires Python 3 and NumPy. Writes a stereo 44.1 kHz WAV.
"""
from pathlib import Path
import json
import wave
import numpy as np

ROOT = Path(__file__).resolve().parent
SR = 44100
DURATION = 38.766666666666666
BPM = 100
BEAT = 60 / BPM
BAR = BEAT * 4
N = int(round(DURATION * SR))
mix = np.zeros((N, 2), dtype=np.float64)
wet = np.zeros_like(mix)
rng = np.random.default_rng(74128)


def hz(midi):
    return 440 * 2 ** ((midi - 69) / 12)


def add(sound, at, gain=1.0, pan=0.0, reverb=0.0):
    start = int(round(at * SR))
    if start < 0 or start >= N:
        return
    sound = np.asarray(sound[:N-start]) * gain
    left = np.cos((pan + 1) * np.pi / 4)
    right = np.sin((pan + 1) * np.pi / 4)
    stereo = np.column_stack((sound * left, sound * right))
    mix[start:start+len(sound)] += stereo
    if reverb:
        wet[start:start+len(sound)] += stereo * reverb


def pluck(midi, duration=1.4, mellow=False):
    t = np.arange(int(duration * SR)) / SR
    f = hz(midi)
    # Gently struck, rounded mallet: a fundamental with a quickly fading bloom.
    phase = 2 * np.pi * f * t
    bloom = 0.8 * np.sin(phase * 2.003) * np.exp(-t * 11)
    s = np.sin(phase + bloom) + .17 * np.sin(phase * 2) * np.exp(-t * 5)
    env = (1 - np.exp(-t * 160)) * np.exp(-t * (3.5 if mellow else 4.8))
    env *= np.minimum(1, (duration - t) / .08)
    return s * env


def pad(midi, duration=3.0):
    t = np.arange(int(duration * SR)) / SR
    f = hz(midi)
    s = (np.sin(2*np.pi*f*t) + .4*np.sin(2*np.pi*f*1.002*t)
         + .12*np.sin(2*np.pi*f*2*t)) / 1.52
    env = np.minimum(1, t/.28) * np.minimum(1, (duration-t)/.7)
    return s * env * (.96 + .04*np.sin(2*np.pi*.7*t))


def bass(midi, duration=.48):
    t = np.arange(int(duration * SR)) / SR
    phase = 2*np.pi*hz(midi)*t
    s = np.sin(phase) + .12*np.sin(phase*2) + .035*np.sin(phase*3)
    return s * (1-np.exp(-t*140)) * np.exp(-t*4) * np.minimum(1,(duration-t)/.06)


def kick():
    t = np.arange(int(.38 * SR)) / SR
    phase = 2*np.pi*(48*t + 55*.025*(1-np.exp(-t/.025)))
    env = (1-np.exp(-t*1400))*np.exp(-t*13)
    return np.sin(phase)*env


def hat(open_hat=False):
    duration=.13 if open_hat else .055
    t=np.arange(int(duration*SR))/SR
    noise=rng.normal(0,.7,len(t))
    # Remove low frequencies; remain a soft shaker rather than a harsh click.
    spectrum=np.fft.rfft(noise)
    freqs=np.fft.rfftfreq(len(noise),1/SR)
    spectrum *= np.minimum(1,(freqs/5500)**3) * np.exp(-(freqs/14500)**6)
    s=np.fft.irfft(spectrum,n=len(noise))
    return s*np.exp(-t*(32 if open_hat else 85))*np.minimum(1,t/.002)


def rim():
    t=np.arange(int(.12*SR))/SR
    noise=rng.normal(0,.5,len(t))
    s=.6*np.sin(2*np.pi*420*t)+.25*np.sin(2*np.pi*810*t)+noise*.2
    return s*np.exp(-t*53)*np.minimum(1,t/.001)


# Four-bar harmonic phrase, varied across sixteen bars, resolving to C major.
chords = [[48,55,59,64],[45,52,55,60],[41,48,52,57],[43,50,55,57]]
roots = [36,33,29,31]
motifs = [[76,79,74,79],[76,72,69,72],[72,76,79,76],[74,71,69,67]]
for bar in range(16):
    at=bar*BAR
    idx=bar%4
    if bar==15:
        idx=0
    chord=chords[idx]
    for j,note in enumerate(chord):
        add(pad(note),at,.028,pan=(j-1.5)*.4,reverb=.38)
        add(pluck(note+12,1.8,True),at+j*.026,.049,pan=(j-1.5)*.28,reverb=.32)
    if bar>=1:
        for beat in [0,1.5,2.75]:
            if bar==15 and beat>1.5:
                continue
            add(bass(roots[idx]),at+beat*BEAT,.16)
    if bar<15:
        rhythm=[.5,1.5,2.25,3.25]
        if bar%4==3:
            rhythm=[.25,1.25,2,3]
        notes=motifs[idx]
        for j,(note,beat) in enumerate(zip(notes,rhythm)):
            if bar in [0,4,8,12] and j==3:
                continue
            add(pluck(note,1.4),at+beat*BEAT,.085 if bar<8 else .098,
                pan=(-.18 if j%2==0 else .18),reverb=.6)
    else:
        for j,note in enumerate([72,76,79]):
            add(pluck(note,2.2,True),at+j*.08,.09,pan=(j-1)*.2,reverb=.65)
    if 1<=bar<15:
        for beat,gain in [(0,.19),(1.75,.1),(2.5,.15)]:
            add(kick(),at+beat*BEAT,gain)
        for beat in [1,3]:
            add(rim(),at+beat*BEAT,.045,pan=.08,reverb=.1)
        for eighth in range(8):
            swing=.028 if eighth%2 else 0
            add(hat(eighth==7),at+eighth*BEAT/2+swing,
                .019 if eighth%2 else .026,pan=(-.35 if eighth%2 else .35))

# Small stereo room with increasingly darkened, quiet reflections.
for delay,gain in [(.113,.24),(.173,.18),(.257,.12),(.389,.07)]:
    offset=int(delay*SR)
    mix[offset:] += wet[:-offset,::-1]*gain

# Intro lift and a clean closing cadence.
t=np.arange(N)/SR
envelope=np.minimum(1,t/.55)*np.minimum(1,np.maximum(0,DURATION-t)/1.9)
mix *= envelope[:,None]
# Gentle saturation, DC removal, and conservative peak control before loudness mix.
mix=np.tanh(mix*1.08)
mix -= mix.mean(axis=0)
peak=float(np.max(np.abs(mix)))
mix *= .72/max(peak,1e-8)
pcm=(np.clip(mix,-1,1)*32767).astype('<i2')
output=ROOT/'marginfolk-score.wav'
with wave.open(str(output),'wb') as wav:
    wav.setnchannels(2)
    wav.setsampwidth(2)
    wav.setframerate(SR)
    wav.writeframes(pcm.tobytes())
print(json.dumps({'file':str(output),'duration':DURATION,'bpm':BPM,'peak_dbfs':20*np.log10(np.max(np.abs(mix))), 'original_peak':peak,'rms_dbfs':20*np.log10(np.sqrt(np.mean(mix**2)))}))
