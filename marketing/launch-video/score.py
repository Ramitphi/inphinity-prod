#!/usr/bin/env python3
"""
Original lofi score + sound design for the Inphinity launch video, synthesised from scratch (no samples, no licensed
music) and synced to the scene times in launch.html.

  python3 marketing/launch-video/score.py [out.wav]

Mood: lofi, a little upbeat, engaging but unhurried. 88 bpm, D major, swung 8ths. Same harmony as the first score:
Dmaj9 → Bm11 → Gmaj7(9) → Asus2, two bars each.

Layers: a warm pad; Rhodes-style chord comping with tremolo and tape wow; a round bass that ducks under the kick
(sidechain); a boom-bap kit (kick, soft snare, swung hats with ghost notes); a soft bell hook from 30 s; vinyl
crackle and hiss; a gentle lowpass and saturation on the master.

Arrangement (bars of 2.73 s):
  0–5.5 s     intro: pad, keys, crackle; hats and a filtered kick creep in from 2.7 s
  5.5–43.6 s  groove (Indexes → Create → MAG7); arpeggio from 15 s; hook from 30 s
  43.6–49.1 s breakdown under "the stack": kick and snare drop out, hats and keys stay, a riser builds
  49.1–54.5 s closer: full groove with the hook and a shimmer
  54.5–58 s   drums stop, the last chord rings out and fades

UI sounds land on the picture (tape ticks, masthead stamps, typing, tile taps, rubber stamps, redeem click).
"""
import sys
import wave
import numpy as np

SR = 48_000
DUR = 58.0
BPM = 88
BEAT = 60 / BPM
BAR = 4 * BEAT
SWING = 0.09  # fraction of a beat the off-beat 8ths are delayed
N = int(SR * DUR)
T = np.arange(N) / SR
rng = np.random.default_rng(11)


def midi(n):
    return 440.0 * 2 ** ((n - 69) / 12)


def lp_fft(x, cutoff, order=2):
    X = np.fft.rfft(x)
    f = np.fft.rfftfreq(len(x), 1 / SR)
    return np.fft.irfft(X / np.sqrt(1 + (f / cutoff) ** (2 * order)), n=len(x))


def hp_fft(x, cutoff, order=2):
    X = np.fft.rfft(x)
    f = np.fft.rfftfreq(len(x), 1 / SR)
    return np.fft.irfft(X / np.sqrt(1 + (cutoff / np.maximum(f, 1e-6)) ** (2 * order)), n=len(x))


def reverb(x, seconds=2.2, mix=0.3, pre=0.015):
    n = int(seconds * SR)
    ir = rng.standard_normal(n) * np.exp(-np.arange(n) / SR * (6 / seconds))
    ir = lp_fft(ir, 4000)
    ir[: int(pre * SR)] = 0
    ir /= np.sqrt(np.sum(ir ** 2)) * 6
    wet = np.fft.irfft(np.fft.rfft(x, len(x) + n) * np.fft.rfft(ir, len(x) + n))[: len(x)]
    return x * (1 - mix) + wet * mix


class Bus:
    """A stereo bus to mix sounds into."""

    def __init__(self):
        self.L = np.zeros(N)
        self.R = np.zeros(N)

    def add(self, sig, start, pan=0.0):
        i0 = int(start * SR)
        if i0 >= N or i0 + len(sig) <= 0:
            return
        if i0 < 0:
            sig, i0 = sig[-i0:], 0
        sig = sig[: N - i0]
        g = (pan + 1) / 2 * np.pi / 2
        self.L[i0 : i0 + len(sig)] += sig * np.cos(g)
        self.R[i0 : i0 + len(sig)] += sig * np.sin(g)


music, drums, sfx = Bus(), Bus(), Bus()

# ── timing helpers ───────────────────────────────────────────────────────────────────────────────────────────
def at(bar, beat):
    """Time of a beat position in a bar, with swing applied to off-beat 8ths."""
    frac = beat % 1
    swing = SWING if abs(frac - 0.5) < 1e-6 else 0
    return bar * BAR + (beat + swing) * BEAT


N_BARS = int(DUR / BAR) + 1
GROOVE = range(2, 16)       # 5.45 → 43.6 s
BREAK = range(16, 18)       # 43.6 → 49.1 s
CLOSER = range(18, 20)      # 49.1 → 54.5 s
D, E, Fs, G, A, B, Cs = 62, 64, 66, 67, 69, 71, 73
CHORDS = [  # (bass root, pad/keys voicing, arp notes, hook notes with beats)
    (D - 24, [D, Fs, A, Cs, E + 12], [D, A, Cs + 12, E + 12], [(0, A + 12), (1.5, Fs + 12), (2.5, E + 12), (3.5, D + 12)]),
    (B - 24, [B - 12, D, Fs, A, E + 12], [B - 12, Fs, A, E + 12], [(0, Fs + 12), (1.5, D + 12), (2.5, E + 12), (3.5, B)]),
    (G - 24, [G - 12, B - 12, D, Fs, A], [G - 12, D, Fs, A + 12], [(0, D + 12), (1.5, B), (2.5, A), (3.5, Fs)]),
    (A - 24, [A - 12, B - 12, E, A, B], [A - 12, E, B, E + 12], [(0, E + 12), (1.5, B), (2, A), (3, E + 12)]),
]


def chord_of(bar):
    return CHORDS[(bar // 2) % 4]


# ── instruments ──────────────────────────────────────────────────────────────────────────────────────────────
def wow(i, depth=0.0025, rate=0.55, phase=0.0):
    """Tape wow: slow pitch drift, returned as an integrated phase multiplier."""
    return 1 + depth * np.sin(2 * np.pi * rate * i + phase)


def pad_note(freq, seconds, gain):
    n = int(seconds * SR)
    i = np.arange(n) / SR
    out = np.zeros(n)
    for det, g in ((-6, .6), (0, 1), (6, .6)):
        f = freq * 2 ** (det / 1200)
        ph = 2 * np.pi * np.cumsum(f * wow(i, phase=det)) / SR + rng.uniform(0, 6.28)
        out += g * (0.6 * np.sin(ph) + 0.4 * (2 / np.pi) * np.arcsin(np.sin(ph)))
    a = np.minimum(1, i / 1.2) * np.minimum(1, np.maximum(0, (seconds - i) / 1.5))
    return out * a * gain


def rhodes(freq, seconds, gain):
    n = int(seconds * SR)
    i = np.arange(n) / SR
    ph = 2 * np.pi * np.cumsum(freq * wow(i)) / SR
    tone = np.sin(ph) + 0.3 * np.sin(2 * ph) * np.exp(-i * 4) + 0.1 * np.sin(3 * ph) * np.exp(-i * 8) + 0.05 * np.sin(7.1 * ph) * np.exp(-i * 25)
    e = (1 - np.exp(-i * 250)) * np.exp(-i * 1.5) * np.minimum(1, np.maximum(0, (seconds - i) / 0.08))
    trem = 1 + 0.12 * np.sin(2 * np.pi * 4.2 * i)
    return tone * e * trem * gain


def bell(freq, seconds, gain):
    n = int(seconds * SR)
    i = np.arange(n) / SR
    ph = 2 * np.pi * np.cumsum(freq * wow(i, 0.002, 0.7)) / SR
    tone = np.sin(ph) + 0.25 * np.sin(2 * ph) + 0.12 * np.sin(ph * 3.01) * np.exp(-i * 5)
    return tone * (1 - np.exp(-i * 300)) * np.exp(-i * 2.4) * gain


def bass_note(freq, seconds, gain):
    n = int(seconds * SR)
    i = np.arange(n) / SR
    tone = np.sin(2 * np.pi * freq * i) + 0.18 * np.sin(4 * np.pi * freq * i)
    e = (1 - np.exp(-i * 120)) * np.exp(-i * 0.9) * np.minimum(1, np.maximum(0, (seconds - i) / 0.05))
    return np.tanh(tone * 1.4) * e * gain


def kick(gain=0.55):
    n = int(0.45 * SR)
    i = np.arange(n) / SR
    f = 48 + 75 * np.exp(-i * 28)
    body = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-i * 7.5)
    click = rng.standard_normal(n) * np.exp(-i * 500) * 0.25
    return np.tanh((body + lp_fft(click, 2500)) * 1.6) * gain


def snare(gain=0.28):
    n = int(0.32 * SR)
    i = np.arange(n) / SR
    noise = hp_fft(lp_fft(rng.standard_normal(n), 5200), 280) * np.exp(-i * 16)
    body = np.sin(2 * np.pi * 185 * i) * np.exp(-i * 26) * 0.7
    return (noise * 0.9 + body) * gain


def hat(gain=0.07, open_=False):
    n = int((0.22 if open_ else 0.05) * SR)
    i = np.arange(n) / SR
    noise = hp_fft(rng.standard_normal(n), 7000)
    return noise * np.exp(-i * (14 if open_ else 75)) * gain


# ── arrangement ──────────────────────────────────────────────────────────────────────────────────────────────
KICK_TIMES = []
for bar in range(N_BARS):
    t0 = bar * BAR
    if t0 >= DUR:
        break
    root, voicing, arp, hook = chord_of(bar)
    first_of_chord = bar % 2 == 0
    in_groove = bar in GROOVE or bar in CLOSER
    lift = 1.0 if bar >= 5 else 0.8  # a touch more from Create onwards

    # pad: one long note per chord
    if first_of_chord:
        swell = 1.0 + 0.4 * min(1, max(0, (t0 - 36) / 13))
        for j, n in enumerate(voicing):
            music.add(lp_fft(pad_note(midi(n), 2 * BAR + 1.6, 0.06 * swell), 2600), t0, pan=-0.5 + j * 0.25)

    # Rhodes comping: beat 0 (long) and the swung "and" of 2 (short), every bar until the outro
    if bar < 21:
        for beat, dur, vel in ((0, 1.6, 1.0), (1.5, 0.55, 0.7), (3.5, 0.35, 0.45 if bar % 2 else 0)):
            if vel == 0:
                continue
            for j, n in enumerate(voicing[:4]):
                music.add(rhodes(midi(n), dur * BEAT + 0.6, 0.07 * vel), at(bar, beat) + j * 0.006, pan=-0.3 + j * 0.2)

    # bass: from bar 1, root on 1, fifth on the swung "and" of 3, approach note before the next chord
    if 1 <= bar < 20 and bar not in BREAK:
        fifth = root + 7
        music.add(bass_note(midi(root), 1.8 * BEAT, 0.20), at(bar, 0))
        music.add(bass_note(midi(fifth), 0.8 * BEAT, 0.13), at(bar, 2.5))
        if not first_of_chord:
            nxt = chord_of(bar + 1)[0]
            music.add(bass_note(midi(nxt - 1 if nxt % 12 != root % 12 else nxt + 2), 0.45 * BEAT, 0.10), at(bar, 3.5))
    if bar in BREAK and first_of_chord:
        music.add(bass_note(midi(root), 3.5 * BEAT, 0.12), at(bar, 0))

    # arpeggio: swung 8ths from Create (15 s) to the end of the closer, quieter in the breakdown
    if 5 <= bar < 20:
        pattern = arp + arp[::-1][1:-1]
        for k in range(8):
            n = pattern[(bar * 8 + k) % len(pattern)]
            vel = (0.55 if bar in BREAK else 1.0) * (1.0 if k % 2 == 0 else 0.7)
            music.add(rhodes(midi(n + 12), 0.5, 0.034 * vel), at(bar, k / 2), pan=(-0.45 if k % 2 else 0.45))

    # hook: soft bell from the MAG7 scene (bar 11 ≈ 30 s) and again in the closer
    if (11 <= bar < 16 or bar in CLOSER) and first_of_chord:
        for beat, n in hook:
            music.add(bell(midi(n), 1.6, 0.07), at(bar, beat), pan=0.15)
        if bar in CLOSER:
            for beat, n in hook:  # an octave double for the closer
                music.add(bell(midi(n + 12), 1.2, 0.018), at(bar, beat) + 0.01, pan=-0.2)

    # drums
    if bar == 1:  # intro build: hats and a filtered kick
        for k in range(8):
            drums.add(hat(0.03 + 0.004 * k), at(bar, k / 2), pan=0.3)
        for beat in (0, 1.5, 2.5, 3.5):
            drums.add(lp_fft(kick(0.3), 300), at(bar, beat))
    if in_groove:
        for beat in ((0, 1.5, 2.75) if bar % 2 else (0, 1.5)):
            drums.add(lp_fft(kick(0.36 * lift), 1800), at(bar, beat))
            KICK_TIMES.append(at(bar, beat))
        for beat in (1, 3):
            drums.add(lp_fft(snare(0.17 * lift), 3800), at(bar, beat), pan=0.05)
        drums.add(snare(0.05), at(bar, 3.75), pan=0.05)  # ghost
        for k in range(8):
            accent = 1.0 if k % 2 == 0 else 0.6
            drums.add(lp_fft(hat(0.045 * accent * lift), 9000), at(bar, k / 2), pan=0.3)
        if bar % 4 == 3:
            drums.add(hat(0.05, open_=True), at(bar, 3.5), pan=0.35)
    if bar in BREAK:
        for k in range(8):
            drums.add(hat(0.045 * (1.0 if k % 2 == 0 else 0.6)), at(bar, k / 2), pan=0.3)

# final chord rings out after the drums stop (bar 20 = 54.5 s)
t_end = 20 * BAR
for j, n in enumerate(CHORDS[0][1]):
    music.add(rhodes(midi(n), 3.4, 0.05), t_end + j * 0.012, pan=-0.3 + j * 0.15)
music.add(bass_note(midi(D - 24), 3.2, 0.14), t_end)

# shimmer from the closer
n = int(8 * SR)
i = np.arange(n) / SR
shim = sum(np.sin(2 * np.pi * midi(m) * i + rng.uniform(0, 6)) for m in (D + 24, Fs + 24, A + 24, E + 36))
music.add(shim * np.minimum(1, i / 2.5) * np.minimum(1, (8 - i) / 2) * 0.012, 50.0)

# risers into Create (15 s) and into the closer (49 s)
for start, length in ((13.0, 2.4), (46.0, 3.1)):
    n = int(length * SR)
    i = np.arange(n) / SR
    noise = rng.standard_normal(n)
    p = i / length
    music.add(hp_fft(lp_fft(noise, 800) * (1 - p) + lp_fft(noise, 5000) * p, 300) * p ** 2 * 0.035, start)

# ── sidechain: music ducks under each kick ───────────────────────────────────────────────────────────────────
duck = np.ones(N)
for tk in KICK_TIMES:
    i0 = int(tk * SR)
    n = min(int(0.35 * SR), N - i0)
    if n > 0:
        k = np.arange(n) / SR
        duck[i0 : i0 + n] = np.minimum(duck[i0 : i0 + n], 1 - 0.22 * np.exp(-k / 0.12))
music.L *= duck
music.R *= duck

# ── sound design on cue (times from launch.html), softened for the lofi mix ──────────────────────────────────
def click(gain=0.04, f=2800, length=0.012):
    n = int(length * SR)
    i = np.arange(n) / SR
    return np.sin(2 * np.pi * f * i) * np.exp(-i * 600) * gain


def thud(gain=0.18):
    n = int(0.25 * SR)
    i = np.arange(n) / SR
    body = np.sin(2 * np.pi * (90 * np.exp(-i * 12) + 50) * i) * np.exp(-i * 18)
    snap = rng.standard_normal(n) * np.exp(-i * 350) * 0.6
    return (body + lp_fft(snap, 3000)) * gain


def tap(gain=0.08):
    n = int(0.06 * SR)
    i = np.arange(n) / SR
    return (np.sin(2 * np.pi * 1200 * i) * np.exp(-i * 180) + rng.standard_normal(n) * np.exp(-i * 900) * 0.3) * gain


tt = 0.2
while tt < 1.6:
    sfx.add(click(0.03, 3200), tt, pan=-0.6 + (tt - 0.2) / 1.4 * 1.2)
    tt += 0.075 - 0.03 * (tt - 0.2) / 1.4
for j in range(9):
    sfx.add(thud(0.10), 1.0 + j * 0.13, pan=-0.4 + j * 0.1)
for a, b, nchar in ((0.6, 2.2, 36), (5.2, 6.6, 33), (6.5, 8.0, 60), (44.1, 45.5, 37), (45.2, 46.2, 40)):
    for j in range(nchar):
        sfx.add(click(0.012, 2400, 0.008), a + j * (b - a) / nchar, pan=0.1)
for j in range(4):
    sfx.add(tap(0.04), 8.0 + j * 0.5, pan=0.2)
for s in (9.6, 24.4, 43.0):
    sfx.add(thud(0.22), s, pan=0.3)
for j in range(7):
    sfx.add(tap(0.09), 18.2 + j * 0.5, pan=-0.3 + j * 0.1)
for s, nchar in ((38.2, 3), (41.6, 2)):
    for j in range(nchar):
        sfx.add(click(0.02, 2000, 0.01), s + j * 0.2, pan=0.5)
sfx.add(tap(0.11), 41.2, pan=0.5)

# ── vinyl: crackle and hiss across the whole piece ───────────────────────────────────────────────────────────
crackle = np.zeros(N)
pops = rng.integers(0, N, size=int(DUR * 9))
crackle[pops] = rng.standard_normal(len(pops)) * rng.uniform(0.2, 1.0, len(pops))
crackle = hp_fft(lp_fft(crackle, 6000), 900) * 0.10
hiss = hp_fft(lp_fft(rng.standard_normal(N), 9000), 2000) * 0.0035

# ── mix and master ───────────────────────────────────────────────────────────────────────────────────────────
mL = reverb(music.L, 2.2, 0.28) + reverb(drums.L, 0.9, 0.12) + reverb(sfx.L, 1.0, 0.15) + crackle + hiss
mR = reverb(music.R, 2.2, 0.28) + reverb(drums.R, 0.9, 0.12) + reverb(sfx.R, 1.0, 0.15) + np.roll(crackle, 731) + np.roll(hiss, 997)
# lofi warmth: roll off the top, gentle tape saturation
mL = np.tanh(lp_fft(mL, 7500) * 1.5) / 1.5
mR = np.tanh(lp_fft(mR, 7500) * 1.5) / 1.5
fade = np.minimum(1, T / 1.0) * np.minimum(1, (DUR - T) / 2.0)
mL *= fade
mR *= fade
peak = max(np.max(np.abs(mL)), np.max(np.abs(mR)))
mL = mL / peak * 0.89
mR = mR / peak * 0.89

out = sys.argv[1] if len(sys.argv) > 1 else 'score.wav'
with wave.open(out, 'wb') as w:
    w.setnchannels(2)
    w.setsampwidth(2)
    w.setframerate(SR)
    w.writeframes((np.stack([mL, mR], axis=1) * 32767).astype('<i2').tobytes())
print(f'{out}: {DUR:.0f}s, 48 kHz stereo, {BPM} bpm, {len(KICK_TIMES)} kicks')
