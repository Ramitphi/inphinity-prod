#!/usr/bin/env python3
"""
Original score + sound design for the Inphinity launch video, synthesised from scratch (no samples, no licensed
music) and synced to the scene times in launch.html.

  python3 marketing/launch-video/score.py [out.wav]

Mood: settled, unhurried, aspirational. 72 bpm, D major. A warm detuned pad moves through
Dmaj9 → Bm11 → Gmaj7(9) → Asus2 (two bars each), a soft plucked arpeggio keeps time, a sub bass carries the roots,
and the whole thing swells into the closer (50 s) where a high shimmer opens up. Quiet UI sounds land on the
picture: the tape printing, the masthead letters stamping in, typing, the tile taps, the three rubber stamps and the
redeem click. Everything is mixed to leave room for a voiceover.
"""
import sys
import numpy as np

SR = 48_000
DUR = 58.0
BPM = 72
BEAT = 60 / BPM
BAR = 4 * BEAT
N = int(SR * DUR)
t = np.arange(N) / SR
rng = np.random.default_rng(7)

L = np.zeros(N)
R = np.zeros(N)


def midi(n):
    return 440.0 * 2 ** ((n - 69) / 12)


def env(n, a, d, s, r, hold):
    """ADSR for n samples: attack a, decay d, sustain s (level), release r, held for `hold` seconds."""
    out = np.zeros(n)
    i = np.arange(n) / SR
    ha = i < a
    out[ha] = i[ha] / a
    hd = (i >= a) & (i < a + d)
    out[hd] = 1 - (1 - s) * (i[hd] - a) / d
    hs = (i >= a + d) & (i < hold)
    out[hs] = s
    hr = i >= hold
    out[hr] = s * np.exp(-(i[hr] - hold) / max(r, 1e-3) * 4)
    return out


def add(sig, start, pan=0.0):
    """Mix `sig` into L/R at `start` seconds with constant-power pan in [-1, 1]."""
    i0 = int(start * SR)
    if i0 >= N:
        return
    sig = sig[: N - i0]
    g = (pan + 1) / 2 * np.pi / 2
    L[i0 : i0 + len(sig)] += sig * np.cos(g)
    R[i0 : i0 + len(sig)] += sig * np.sin(g)


def lp_fft(x, cutoff, order=2):
    """Lowpass via FFT (Butterworth-shaped magnitude). Fast for long signals."""
    X = np.fft.rfft(x)
    f = np.fft.rfftfreq(len(x), 1 / SR)
    H = 1 / np.sqrt(1 + (f / cutoff) ** (2 * order))
    return np.fft.irfft(X * H, n=len(x))


def hp_fft(x, cutoff, order=2):
    X = np.fft.rfft(x)
    f = np.fft.rfftfreq(len(x), 1 / SR)
    H = 1 / np.sqrt(1 + (cutoff / np.maximum(f, 1e-6)) ** (2 * order))
    return np.fft.irfft(X * H, n=len(x))


def reverb(x, seconds=2.8, mix=0.35, pre=0.02):
    """Convolution with a synthetic decaying-noise impulse response: a wide, soft hall."""
    n = int(seconds * SR)
    ir = rng.standard_normal(n) * np.exp(-np.arange(n) / SR * (6 / seconds))
    ir = lp_fft(ir, 4500)
    ir[: int(pre * SR)] = 0
    ir /= np.sqrt(np.sum(ir ** 2)) * 6
    wet = np.fft.irfft(np.fft.rfft(x, len(x) + n) * np.fft.rfft(ir, len(x) + n))[: len(x)]
    return x * (1 - mix) + wet * mix


# ── harmony ──────────────────────────────────────────────────────────────────────────────────────────────────
D, E, Fs, G, A, B, Cs = 62, 64, 66, 67, 69, 71, 73  # MIDI around D4
CHORDS = [  # two bars each; (root midi, pad notes, arp notes ascending)
    (D - 24, [D, Fs, A, Cs + 0, E + 12], [D, A, Cs + 12, E + 12]),          # Dmaj9
    (B - 24, [B - 12, D, Fs, A, E + 12], [B - 12, Fs, A, E + 12]),          # Bm11
    (G - 24, [G - 12, B - 12, D, Fs, A], [G - 12, D, Fs, A + 12]),          # Gmaj7(9)
    (A - 24, [A - 12, B - 12, E, A, B], [A - 12, E, B, E + 12]),            # Asus2
]
PROG_START = 0.0
CHORD_LEN = 2 * BAR  # 6.67 s


def chord_at(time):
    k = int((time - PROG_START) // CHORD_LEN)
    return CHORDS[k % len(CHORDS)]


# Pad: detuned triangle+sine stacks, slow attack, lowpassed. Intensity rises into the closer.
def pad_voice(freq, seconds, gain):
    n = int(seconds * SR)
    i = np.arange(n) / SR
    out = np.zeros(n)
    for det, g in ((-0.35, .6), (0, 1), (0.35, .6)):
        f = freq * 2 ** (det / 1200)
        ph = 2 * np.pi * f * i + rng.uniform(0, 6.28)
        tri = 2 / np.pi * np.arcsin(np.sin(ph))
        out += g * (0.55 * np.sin(ph) + 0.45 * tri)
    out *= env(n, 1.8, 0.0, 1.0, 2.2, seconds - 2.2) * gain
    return out


time = PROG_START
k = 0
while time < DUR:
    root, notes, _ = CHORDS[k % 4]
    intensity = 0.45 + 0.55 * min(1, max(0, (time - 36) / 14))  # swell from 36 s into the closer
    for j, nmid in enumerate(notes):
        v = pad_voice(midi(nmid), CHORD_LEN + 2.5, 0.11 * intensity * (0.85 if j else 1.0))
        add(lp_fft(v, 2200 + 2600 * intensity), time, pan=(-0.5 + j * 0.25))
        if time >= 43:  # an octave above joins for the last chords
            v2 = pad_voice(midi(nmid + 12), CHORD_LEN + 2.5, 0.035 * intensity)
            add(lp_fft(v2, 5000), time, pan=(0.5 - j * 0.25))
    # sub bass: sine an octave below, gentle attack
    n = int((CHORD_LEN + 0.8) * SR)
    i = np.arange(n) / SR
    sub = np.sin(2 * np.pi * midi(root) * i) * env(n, 0.35, 0, 1, 0.8, CHORD_LEN) * 0.09 * (0.9 + 0.1 * intensity)
    add(sub, time)
    time += CHORD_LEN
    k += 1

# Arpeggio: soft electric-piano pluck, 8th notes, from 5 s to 56 s, quieter during the stack scene
def pluck(freq, seconds=1.2, gain=0.09):
    n = int(seconds * SR)
    i = np.arange(n) / SR
    tone = np.sin(2 * np.pi * freq * i) + 0.35 * np.sin(2 * np.pi * freq * 2 * i) * np.exp(-i * 6) + 0.12 * np.sin(2 * np.pi * freq * 3 * i) * np.exp(-i * 9)
    e = np.exp(-i * 3.2) * (1 - np.exp(-i * 400))
    return tone * e * gain


time = 5.0
step = BEAT / 2
pos = 0
while time < 56.0:
    _, _, arp = chord_at(time)
    pattern = arp + arp[::-1][1:-1]  # up and down
    note = pattern[pos % len(pattern)]
    busy = 1.0 if (15 <= time < 44) else 0.7
    vel = (0.8 + 0.2 * np.sin(pos * 1.3)) * busy
    add(pluck(midi(note), gain=0.11 * vel), time, pan=(-0.35 if pos % 2 else 0.35))
    pos += 1
    time += step

# Shimmer at the closer: high octave sines fading in from 50 s
n = int(8 * SR)
i = np.arange(n) / SR
shimmer = np.zeros(n)
for nmid in (D + 24, Fs + 24, A + 24, E + 36):
    shimmer += np.sin(2 * np.pi * midi(nmid) * i + rng.uniform(0, 6)) * (1 + 0.3 * np.sin(2 * np.pi * 0.2 * i))
shimmer *= env(n, 3.0, 0, 1, 2.0, 6.0) * 0.06
add(shimmer, 50.0)

MUSIC_L, MUSIC_R = L.copy(), R.copy()
L[:] = 0
R[:] = 0

# ── sound design, on cue (times from launch.html) ────────────────────────────────────────────────────────────
def click(gain=0.08, f=2800, length=0.012):
    n = int(length * SR)
    i = np.arange(n) / SR
    return np.sin(2 * np.pi * f * i) * np.exp(-i * 600) * gain


def thud(gain=0.25):
    n = int(0.25 * SR)
    i = np.arange(n) / SR
    body = np.sin(2 * np.pi * (90 * np.exp(-i * 12) + 50) * i) * np.exp(-i * 18)
    snap = rng.standard_normal(n) * np.exp(-i * 350) * 0.6
    return (body + lp_fft(snap, 3000)) * gain


def tap(gain=0.12):
    n = int(0.06 * SR)
    i = np.arange(n) / SR
    return (np.sin(2 * np.pi * 1200 * i) * np.exp(-i * 180) + rng.standard_normal(n) * np.exp(-i * 900) * 0.3) * gain


# tape printing 0.2–1.6 s: ticks that get closer together
tt = 0.2
while tt < 1.6:
    add(click(0.05, 3200), tt, pan=-0.6 + (tt - 0.2) / 1.4 * 1.2)
    tt += 0.075 - 0.03 * (tt - 0.2) / 1.4
# side text typing 0.6–2.2
for j in range(36):
    add(click(0.02, 2200, 0.008), 0.6 + j * 1.6 / 36, pan=-0.7)
# INPHINITY letters stamping 1.0 + i*0.13
for j in range(9):
    add(thud(0.14), 1.0 + j * 0.13, pan=-0.4 + j * 0.1)
# headline typing (indexes 5.2–6.6, stack 44.1–45.5) and lede
for a, b, nchar in ((5.2, 6.6, 33), (6.5, 8.0, 60), (44.1, 45.5, 37), (45.2, 46.2, 40)):
    for j in range(nchar):
        add(click(0.018, 2400, 0.008), a + j * (b - a) / nchar, pan=0.1)
# board rows printing 8.0 + k*0.5
for j in range(4):
    add(tap(0.06), 8.0 + j * 0.5, pan=0.2)
# rubber stamps: 9.6, 24.4, 43.0
for s in (9.6, 24.4, 43.0):
    add(thud(0.32), s, pan=0.3)
# tile taps 18.2 + k*0.5, then sliders gliding 22.6–24.0 (a soft rising whoosh)
for j in range(7):
    add(tap(0.14), 18.2 + j * 0.5, pan=-0.3 + j * 0.1)
n = int(1.6 * SR)
i = np.arange(n) / SR
noise = rng.standard_normal(n)
sweep = i / 1.6  # the band opens up as the sliders glide
whoosh = hp_fft(lp_fft(noise, 900) * (1 - sweep) + lp_fft(noise, 2600) * sweep, 400) * np.sin(np.pi * sweep) * 0.012
add(whoosh, 22.5)
# NAV count-up 30.6–31.8: a gentle riser tone
n = int(1.3 * SR)
i = np.arange(n) / SR
riser = np.sin(2 * np.pi * (440 * 2 ** (i / 1.3)) * i) * np.sin(np.pi * i / 1.3) * 0.035
add(lp_fft(riser, 2500), 30.6, pan=-0.2)
# amount typing 38.2 (250) and 41.6 (25); redeem click 41.2
for s, nchar in ((38.2, 3), (41.6, 2)):
    for j in range(nchar):
        add(click(0.03, 2000, 0.01), s + j * 0.2, pan=0.5)
add(tap(0.16), 41.2, pan=0.5)
# closer: a soft low "settle" at 50.4
add(thud(0.2), 50.4, pan=0)

SFX_L, SFX_R = L.copy(), R.copy()

# ── mix ──────────────────────────────────────────────────────────────────────────────────────────────────────
mL = reverb(MUSIC_L, 2.8, 0.38) + reverb(SFX_L, 1.2, 0.18)
mR = reverb(MUSIC_R, 2.8, 0.38) + reverb(SFX_R, 1.2, 0.18)
# room tone: very quiet filtered noise, so silence never feels dead
room = lp_fft(rng.standard_normal(N), 900) * 0.006
mL += room
mR += lp_fft(rng.standard_normal(N), 900) * 0.006
# fades
fade_in = np.minimum(1, t / 1.2)
fade_out = np.minimum(1, (DUR - t) / 1.8)
mL *= fade_in * fade_out
mR *= fade_in * fade_out
# soft limiter
def soft(x, thr=0.85):
    return np.where(np.abs(x) < thr, x, np.sign(x) * (thr + (1 - thr) * np.tanh((np.abs(x) - thr) / (1 - thr))))

peak = max(np.max(np.abs(mL)), np.max(np.abs(mR)))
mL = soft(mL / peak * 0.9)
mR = soft(mR / peak * 0.9)

out = sys.argv[1] if len(sys.argv) > 1 else 'score.wav'
pcm = (np.stack([mL, mR], axis=1) * 32767).astype('<i2')
import wave
with wave.open(out, 'wb') as w:
    w.setnchannels(2)
    w.setsampwidth(2)
    w.setframerate(SR)
    w.writeframes(pcm.tobytes())
print(f'{out}: {DUR:.0f}s, 48 kHz stereo, peak after limiting {max(np.max(np.abs(mL)), np.max(np.abs(mR))):.2f}')
