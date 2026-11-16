#!/usr/bin/env python3
"""
Original score + sound design for the Inphinity launch video, synthesised from scratch (no samples, no licensed
music) and synced to the scene times in launch.html.

  python3 marketing/launch-video/score.py [out.wav]

Mood: aspirational and a bit upbeat; bright, open, forward-moving. 96 bpm, so one bar is exactly 2.5 s and every
section change lands on a scene cut (5, 15, 30, 45, 50 s). D major, the uplifting I–V–vi–IV: D → A/C# → Bm → G,
one bar each.

Layers: bright detuned-saw pads that pump gently with the kick; a 16th-note pluck arpeggio, ping-ponged; a pulsing
octave bass; a clean four-on-the-floor kick, claps on 2 and 4, off-beat hats, a 16th shaker; crashes at section
starts; snare-roll builds and risers into Create and the closer; a soaring lead melody from the MAG7 scene, doubled
an octave up in the closer.

Arrangement (bars of 2.5 s):
  0–5 s     intro: pads swell in, the arpeggio rises through an opening filter
  5–15 s    Indexes: kick, hats, bass pulse, arpeggio; claps join at 10 s; snare roll into 15 s
  15–30 s   Create: full groove, crash, shaker, piano stabs
  30–45 s   MAG7: the lead melody enters, crash
  45–50 s   "the stack": breakdown, drums out, pads and piano breathe, a riser and roll build into the closer
  50–55 s   closer: everything, crash, the lead doubled an octave up
  55–58 s   the final D chord rings out with a shimmer and fades

UI sounds land on the picture (tape ticks, masthead stamps, typing, tile taps, rubber stamps, redeem click).
"""
import sys
import wave
import numpy as np

SR = 48_000
DUR = 58.0
BPM = 96
BEAT = 60 / BPM          # 0.625 s
BAR = 4 * BEAT           # 2.5 s
N = int(SR * DUR)
T = np.arange(N) / SR
rng = np.random.default_rng(21)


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


def reverb(x, seconds=2.4, mix=0.3, pre=0.02):
    n = int(seconds * SR)
    ir = rng.standard_normal(n) * np.exp(-np.arange(n) / SR * (6 / seconds))
    ir = lp_fft(ir, 7000)
    ir[: int(pre * SR)] = 0
    ir /= np.sqrt(np.sum(ir ** 2)) * 6
    wet = np.fft.irfft(np.fft.rfft(x, len(x) + n) * np.fft.rfft(ir, len(x) + n))[: len(x)]
    return x * (1 - mix) + wet * mix


class Bus:
    def __init__(self):
        self.L = np.zeros(N)
        self.R = np.zeros(N)

    def add(self, sig, start, pan=0.0):
        i0 = int(round(start * SR))
        if i0 >= N or i0 + len(sig) <= 0:
            return
        if i0 < 0:
            sig, i0 = sig[-i0:], 0
        sig = sig[: N - i0]
        g = (pan + 1) / 2 * np.pi / 2
        self.L[i0 : i0 + len(sig)] += sig * np.cos(g)
        self.R[i0 : i0 + len(sig)] += sig * np.sin(g)


synths, drums, lead, sfx = Bus(), Bus(), Bus(), Bus()


def at(bar, beat=0.0):
    return bar * BAR + beat * BEAT


# ── harmony: D → A/C# → Bm → G, one bar each ───────────────────────────────────────────────────────────────
D4, E4, Fs4, G4, A4, B4, Cs5, D5, E5, Fs5, G5, A5, B5 = 62, 64, 66, 67, 69, 71, 73, 74, 76, 78, 79, 81, 83
CHORDS = [
    # bass root, pad voicing, arpeggio notes
    (38, [D4, Fs4, A4, D5, E5], [D4, Fs4, A4, D5, Fs5, A4]),      # D(add9)
    (37, [Cs5 - 12, E4, A4, Cs5, E5], [A4 - 12, E4, A4, Cs5, E5, A4]),  # A/C#
    (35, [D4, Fs4, B4, D5, Fs5], [B4 - 12, Fs4, B4, D5, Fs5, B4]),   # Bm
    (31, [D4, G4, B4, D5, A5 - 12], [G4 - 12, D4, G4, B4, D5, G4]),  # G(add9)
]
chord_of = lambda bar: CHORDS[bar % 4]

# Lead melody, one phrase per 4 bars: (bar offset, beat, midi, beats long)
PHRASE = [
    (0, 0, A5, 1.5), (0, 1.5, Fs5, 0.5), (0, 2, E5, 1), (0, 3, D5, 1),
    (1, 0, E5, 2), (1, 2, Cs5 + 12 - 12, 1), (1, 3, E5, 1),
    (2, 0, Fs5, 1.5), (2, 1.5, D5, 0.5), (2, 2, B4, 1), (2, 3, D5, 1),
    (3, 0, D5, 1), (3, 1, E5, 1), (3, 2, Fs5, 2),
]

# ── instruments ──────────────────────────────────────────────────────────────────────────────────────────────
def saw(freq, i, phase=0.0):
    return 2 * ((freq * i + phase) % 1) - 1


def pad(freq, seconds, gain, cutoff=3200):
    n = int(seconds * SR)
    i = np.arange(n) / SR
    out = sum(saw(freq * 2 ** (d / 1200), i, rng.uniform()) for d in (-14, -7, 0, 7, 14)) / 5
    out = lp_fft(out, cutoff)
    a = np.minimum(1, i / 0.35) * np.minimum(1, np.maximum(0, (seconds - i) / 0.6))
    return out * a * gain


def pluck(freq, gain, brightness=4500, length=0.32):
    n = int(length * SR)
    i = np.arange(n) / SR
    tone = 0.6 * saw(freq, i) + 0.4 * np.sin(2 * np.pi * freq * i)
    return lp_fft(tone, brightness) * (1 - np.exp(-i * 900)) * np.exp(-i * 11) * gain


def piano(freq, seconds, gain):
    n = int(seconds * SR)
    i = np.arange(n) / SR
    tone = np.sin(2 * np.pi * freq * i) + 0.4 * np.sin(4 * np.pi * freq * i) * np.exp(-i * 3) + 0.15 * np.sin(6 * np.pi * freq * i) * np.exp(-i * 6)
    return tone * (1 - np.exp(-i * 600)) * np.exp(-i * 1.4) * np.minimum(1, np.maximum(0, (seconds - i) / 0.2)) * gain


def lead_note(freq, seconds, gain):
    n = int(seconds * SR)
    i = np.arange(n) / SR
    vib = 1 + 0.004 * np.sin(2 * np.pi * 5.2 * i) * np.minimum(1, i / 0.4)
    ph = np.cumsum(freq * vib) / SR
    tone = 0.55 * np.sin(2 * np.pi * ph) + 0.3 * (2 * (ph % 1) - 1) + 0.15 * np.sin(4 * np.pi * ph)
    tone = lp_fft(tone, 5200)
    e = np.minimum(1, i / 0.02) * (0.75 + 0.25 * np.exp(-i * 4)) * np.minimum(1, np.maximum(0, (seconds - i) / 0.12))
    return tone * e * gain


def bass(freq, seconds, gain):
    n = int(seconds * SR)
    i = np.arange(n) / SR
    tone = np.sin(2 * np.pi * freq * i) + 0.35 * saw(freq, i)
    tone = lp_fft(tone, 700)
    return tone * np.minimum(1, i / 0.005) * np.exp(-i * 2.5) * np.minimum(1, np.maximum(0, (seconds - i) / 0.03)) * gain


def kick(gain=0.5):
    n = int(0.35 * SR)
    i = np.arange(n) / SR
    f = 50 + 110 * np.exp(-i * 35)
    body = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-i * 9)
    click = lp_fft(rng.standard_normal(n) * np.exp(-i * 700), 6000) * 0.3
    return (body + click) * gain


def clap(gain=0.18):
    n = int(0.3 * SR)
    i = np.arange(n) / SR
    noise = hp_fft(lp_fft(rng.standard_normal(n), 7000), 900)
    env = np.zeros(n)
    for k, d in enumerate((0, 0.009, 0.019)):  # three quick hits make a clap
        j = int(d * SR)
        env[j:] += np.exp(-(i[j:] - d) * (90 if k < 2 else 18))
    return noise * env * gain


def hat(gain=0.05, length=0.06, decay=60):
    n = int(length * SR)
    i = np.arange(n) / SR
    return hp_fft(rng.standard_normal(n), 8000) * np.exp(-i * decay) * gain


def crash(gain=0.09):
    n = int(2.6 * SR)
    i = np.arange(n) / SR
    return hp_fft(rng.standard_normal(n), 5000) * np.exp(-i * 2.4) * (1 - np.exp(-i * 400)) * gain


def snare_hit(gain):
    n = int(0.15 * SR)
    i = np.arange(n) / SR
    return (hp_fft(lp_fft(rng.standard_normal(n), 8000), 400) * 0.8 + np.sin(2 * np.pi * 200 * i) * 0.5) * np.exp(-i * 25) * gain


def riser(length, gain=0.05):
    n = int(length * SR)
    i = np.arange(n) / SR
    p = i / length
    noise = rng.standard_normal(n)
    return hp_fft(lp_fft(noise, 1200) * (1 - p) + lp_fft(noise, 9000) * p, 400) * p ** 2.2 * gain


# ── arrangement ──────────────────────────────────────────────────────────────────────────────────────────────
INTRO, VERSE, CREATE, MAG7, BREAK, CLOSER, OUTRO = range(0, 2), range(2, 6), range(6, 12), range(12, 18), range(18, 20), range(20, 22), range(22, 24)
KICKS = []

for bar in range(24):
    root, voicing, arp = chord_of(bar)
    full = bar in CREATE or bar in MAG7 or bar in CLOSER
    groove = bar in VERSE or full

    # pads: every bar except the outro (which gets its own final chord)
    if bar not in OUTRO:
        level = {**{b: .07 for b in INTRO}, **{b: .065 for b in VERSE}, **{b: .075 for b in CREATE}, **{b: .08 for b in MAG7},
                 **{b: .085 for b in BREAK}, **{b: .095 for b in CLOSER}}[bar]
        cutoff = 1500 + 1700 * bar / 2 if bar in INTRO else (2600 if bar in BREAK else 4200)
        for j, n in enumerate(voicing):
            synths.add(pad(midi(n), BAR + 0.5, level, cutoff), at(bar), pan=-0.6 + j * 0.3)

    # arpeggio: 16ths; in the intro it fades in with an opening filter
    if bar not in OUTRO:
        for k in range(16):
            n = arp[k % len(arp)] + 12
            t = at(bar, k / 4)
            if bar in INTRO:
                prog = (bar * 16 + k) / 32
                g, br = 0.055 * (0.3 + 0.7 * prog), 1200 + 3500 * prog
            elif bar in BREAK:
                g, br = 0.045, 2600
            else:
                g, br = 0.06 if full else 0.055, 5000
            accent = 1.0 if k % 4 == 0 else 0.75
            synths.add(pluck(midi(n), g * accent, br), t, pan=(-0.5 if k % 2 else 0.5))

    # bass: pulsing 8ths alternating root and octave
    if groove:
        for k in range(8):
            f = midi(root + (12 if k % 2 else 0))
            synths.add(bass(f, BEAT / 2 * 0.9, 0.26 if k % 2 == 0 else 0.18), at(bar, k / 2))
    if bar in BREAK:
        synths.add(bass(midi(root), BAR * 0.95, 0.14), at(bar))

    # piano: chord on 1 everywhere except the verse; stabs on the "and" of 2 and 4 in full sections
    if bar in INTRO or bar in BREAK or full:
        for j, n in enumerate(voicing[:4]):
            synths.add(piano(midi(n), BAR * 0.9, 0.07), at(bar) + j * 0.004, pan=-0.2 + j * 0.13)
        if full:
            for beat in (1.5, 3.5):
                for j, n in enumerate(voicing[1:4]):
                    synths.add(piano(midi(n + 12), 0.35, 0.025), at(bar, beat), pan=0.25)

    # drums
    if groove:
        for beat in range(4):
            drums.add(kick(0.3), at(bar, beat))
            KICKS.append(at(bar, beat))
        for beat in range(4):
            drums.add(hat(0.04), at(bar, beat + 0.5), pan=0.3)
        if bar >= 4:  # claps from 10 s
            for beat in (1, 3):
                drums.add(clap(0.11 if bar in VERSE else 0.13), at(bar, beat), pan=-0.05)
        if full:
            for k in range(16):  # shaker
                drums.add(hat(0.018 * (1.0 if k % 2 else 0.6), 0.05, 80), at(bar, k / 4), pan=-0.35)
    if bar in BREAK:
        for beat in range(4):
            drums.add(hat(0.03), at(bar, beat + 0.5), pan=0.3)

    # lead melody: MAG7 section and the closer
    if bar in MAG7 or bar in CLOSER:
        off = bar - (MAG7.start if bar in MAG7 else CLOSER.start)
        for (b, beat, n, ln) in PHRASE:
            if b == off % 4:
                lead.add(lead_note(midi(n), ln * BEAT * 0.95, 0.1), at(bar, beat), pan=0.05)
                if bar in CLOSER:
                    lead.add(lead_note(midi(n + 12), ln * BEAT * 0.95, 0.04), at(bar, beat), pan=-0.1)

# crashes at section starts
for s in (5.0, 15.0, 30.0, 50.0):
    drums.add(crash(0.03), s, pan=0.2)
# snare-roll builds into Create (13.75–15) and the closer (47.5–50)
for start, length in ((13.75, 1.25), (47.5, 2.5)):
    steps = int(length / (BEAT / 4))
    for k in range(steps):
        p = k / steps
        drums.add(snare_hit(0.02 + 0.07 * p ** 1.5), start + k * BEAT / 4, pan=0.1)
# risers
for start, length in ((2.5, 2.5), (12.5, 2.5), (46.0, 4.0)):
    synths.add(riser(length, 0.04), start)

# outro: the final D chord with shimmer
for j, n in enumerate([38, 50, D4, Fs4, A4, D5, E5]):
    synths.add(pad(midi(n), 4.0, 0.05, 3500) if n > 40 else bass(midi(n), 3.5, 0.16), at(22), pan=-0.4 + j * 0.13)
    if n > 50:
        synths.add(piano(midi(n), 3.5, 0.05), at(22) + j * 0.01)
n = int(8 * SR)
i = np.arange(n) / SR
shim = sum(np.sin(2 * np.pi * midi(m) * i + rng.uniform(0, 6)) for m in (D5 + 12, Fs5 + 12, A5 + 12, E5 + 24))
synths.add(shim * np.minimum(1, i / 2) * np.minimum(1, (8 - i) / 2) * 0.012, 50.0)

# sidechain pump on the synths from the kick
duck = np.ones(N)
for tk in KICKS:
    i0 = int(tk * SR)
    n = min(int(0.3 * SR), N - i0)
    if n > 0:
        k = np.arange(n) / SR
        duck[i0 : i0 + n] = np.minimum(duck[i0 : i0 + n], 1 - 0.3 * np.exp(-k / 0.09))
synths.L *= duck
synths.R *= duck

# ── sound design on cue (times from launch.html) ─────────────────────────────────────────────────────────────
def click(gain=0.035, f=2800, length=0.012):
    n = int(length * SR)
    i = np.arange(n) / SR
    return np.sin(2 * np.pi * f * i) * np.exp(-i * 600) * gain


def thud(gain=0.16):
    n = int(0.25 * SR)
    i = np.arange(n) / SR
    body = np.sin(2 * np.pi * (90 * np.exp(-i * 12) + 50) * i) * np.exp(-i * 18)
    return (body + lp_fft(rng.standard_normal(n) * np.exp(-i * 350) * 0.6, 3000)) * gain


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
    sfx.add(thud(0.2), s, pan=0.3)
for j in range(7):
    sfx.add(tap(0.08), 18.2 + j * 0.5, pan=-0.3 + j * 0.1)
for s, nchar in ((38.2, 3), (41.6, 2)):
    for j in range(nchar):
        sfx.add(click(0.02, 2000, 0.01), s + j * 0.2, pan=0.5)
sfx.add(tap(0.1), 41.2, pan=0.5)

# ── mix and master: bright and clean ─────────────────────────────────────────────────────────────────────────
mL = reverb(synths.L, 2.4, 0.3) + reverb(lead.L, 2.8, 0.38) + reverb(drums.L, 1.0, 0.12) + reverb(sfx.L, 1.0, 0.15)
mR = reverb(synths.R, 2.4, 0.3) + reverb(lead.R, 2.8, 0.38) + reverb(drums.R, 1.0, 0.12) + reverb(sfx.R, 1.0, 0.15)
mL = hp_fft(mL, 28)
mR = hp_fft(mR, 28)
fade = np.minimum(1, T / 0.8) * np.minimum(1, (DUR - T) / 2.0)
mL *= fade
mR *= fade


def limit(x, thr=0.8):
    return np.where(np.abs(x) < thr, x, np.sign(x) * (thr + (1 - thr) * np.tanh((np.abs(x) - thr) / (1 - thr))))


peak = max(np.max(np.abs(mL)), np.max(np.abs(mR)))
mL = limit(mL / peak * 1.35) * 0.86
mR = limit(mR / peak * 1.35) * 0.86

out = sys.argv[1] if len(sys.argv) > 1 else 'score.wav'
with wave.open(out, 'wb') as w:
    w.setnchannels(2)
    w.setsampwidth(2)
    w.setframerate(SR)
    w.writeframes((np.stack([mL, mR], axis=1) * 32767).astype('<i2').tobytes())
print(f'{out}: {DUR:.0f}s, 48 kHz stereo, {BPM} bpm, {len(KICKS)} kicks')
