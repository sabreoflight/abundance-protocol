"""Soundtrack for a Mission Abundance social video, scored from the "music" block of
production/social/<slug>.json, in the house style (sine pads with slow LFOs, soft bells, noise-IR reverb):
  0..cut          pressure: low D minor drone with a flat-six rub, building; optional heartbeat that quickens
  cut             the music stops (the silent beat)
  quiet_end       a faint high shimmer under the question
  release         a warm D major pad swells, with a bell trio; optional extra chimes; bell trio at the end card
  hits            optional low thuds (a shove, a door)
Usage: python social_soundtrack.py <slug> <out.wav>
"""
import json, sys, wave
from pathlib import Path
import numpy as np

slug, outp = sys.argv[1], sys.argv[2]
M = json.loads((Path(__file__).resolve().parent.parent / "social" / f"{slug}.json").read_text(encoding="utf-8"))["music"]
SR = 44100; DUR = M["dur"]; N = int(SR * DUR)
t = np.arange(N) / SR
rng = np.random.default_rng(42)
CUT, QEND, REL, END = M["cut"], M["quiet_end"], M["release"], M["end"]
hz = lambda m: 440 * 2 ** ((m - 69) / 12)
L = np.zeros(N); R = np.zeros(N)

def ramp(a, b):
    x = np.clip((t - a) / max(b - a, 1e-6), 0, 1)
    return x * x * (3 - 2 * x)

def pad(notes, env, amp=0.05, lfo_rate=0.04):
    for k, m in enumerate(notes):
        f = hz(m)
        for side, det in ((0, 0.998), (1, 1.002)):
            lfo = 0.75 + 0.25 * np.sin(2 * np.pi * (lfo_rate + 0.013 * k) * t + k + side)
            w = np.sin(2 * np.pi * f * det * t) + 0.35 * np.sin(2 * np.pi * 2 * f * det * t + 1) + 0.12 * np.sin(2 * np.pi * 3 * f * det * t)
            (R if side else L)[:] += amp / (1 + 0.35 * k) * env * lfo * w

def thump(t0, vel, f0=52):
    i0 = int(t0 * SR); n = min(int(0.5 * SR), N - i0)
    if n <= 0: return
    tt = np.arange(n) / SR
    s = np.sin(2 * np.pi * (f0 + 30 * np.exp(-tt / 0.03)) * tt) * np.exp(-tt / 0.11) * np.minimum(1, tt / 0.004)
    L[i0:i0 + n] += vel * s; R[i0:i0 + n] += vel * s

pad([38, 45, 50, 53, 58], (0.35 + 0.65 * ramp(0, CUT)) * ramp(0, 2.5) * (1 - ramp(CUT - 0.05, CUT + 0.35)), amp=0.055, lfo_rate=0.07)
if M.get("heartbeat"):
    h0, h1 = M["heartbeat"]; tb = h0
    while tb < h1:
        x = (tb - h0) / (h1 - h0)
        for off, v in ((0, 1.0), (0.22, 0.6)): thump(tb + off, 0.16 * v * (0.45 + 0.55 * x))
        tb += 60 / (58 + 26 * x ** 1.4)
for h in M.get("hits", []): thump(h, 0.42, 44)
pad([69, 74, 76], ramp(QEND, QEND + 1.5) * (1 - ramp(REL + 1.0, REL + 3.5)), amp=0.018, lfo_rate=0.11)
if M.get("think"):  # optional: an open, unresolved pad (D A E A) under a long "something to consider" stretch
    a, b = M["think"]
    pad([50, 57, 64, 69], ramp(a, a + 3) * (1 - ramp(b - 1.0, b + 1.5)), amp=0.03, lfo_rate=0.05)
pad([38, 45, 50, 54, 57, 64, 69], ramp(REL - 0.3, REL + 2.8) * (1 - ramp(DUR - 4.5, DUR)), amp=0.05 * M.get("release_pad", 1.0))

# ---- optional orchestral layer (only when the json asks for it, so older videos render unchanged) ----
#   "strings": [[t0, t1, [midi notes], vel]]  big, slow ensemble chords (5 detuned voices a note, spread wide)
#   "cello":   [[t0, dur, midi, vel?]]         a bowed line with delayed vibrato and body resonances
# both go through a long hall reverb, so it stays ethereal
if M.get("strings") or M.get("cello"):
    orng = np.random.default_rng(7)   # its own generator: the bells and reverb below stay as they were
    OL = np.zeros(N); OR = np.zeros(N)
    sst = lambda x: (lambda c: c * c * (3 - 2 * c))(np.clip(x, 0, 1))
    def table(f, tilt=1.0, fc=2400, formants=()):
        ph = np.arange(2048) / 2048; w = np.zeros(2048)
        for k in range(1, int(min(48, 9000 / f)) + 1):
            a = np.exp(-k * f / fc) / k ** tilt
            for ff, bw, g in formants: a *= 1 + g * np.exp(-((k * f - ff) / bw) ** 2)
            w += a * np.sin(2 * np.pi * k * ph + 1.3 * k)
        return w / np.abs(w).max()
    def osc(tab, fr, p0):
        idx = ((p0 + np.cumsum(fr) / SR) % 1.0) * 2048; i0 = idx.astype(int); x = idx - i0
        return tab[i0] * (1 - x) + tab[(i0 + 1) % 2048] * x
    for t0, t1, notes, vel in M.get("strings", []):
        att, rel = 2.4, 3.2
        i0, i1 = max(0, int(t0 * SR)), min(N, int((t1 + rel) * SR)); tt = t[i0:i1]
        env = sst((tt - t0) / att) * (1 - sst((tt - t1) / rel)) * (0.86 + 0.14 * np.sin(2 * np.pi * 0.09 * tt + t0))
        for m in notes:
            f = hz(m); tab = table(f, 1.0, 1500 + 900 * vel)
            reg = 1.25 if m < 48 else 1.0 if m < 64 else 0.72
            for j, (cents, pan) in enumerate(((-9, -.85), (-4, -.4), (0, 0), (4, .4), (9, .85))):
                vib = 1 + 0.0016 * np.sin(2 * np.pi * (4.6 + 0.35 * j) * tt + orng.uniform(0, 6.3))
                s = osc(tab, f * 2 ** (cents / 1200) * vib, orng.uniform()) * env * (0.012 * vel * reg)
                OL[i0:i1] += s * (1 - pan) / 2; OR[i0:i1] += s * (1 + pan) / 2
    cello = M.get("cello", [])
    for n, (t0, d, m, *v) in enumerate(cello):
        vel = v[0] if v else 1.0; f = hz(m); t1 = t0 + d + 0.25
        tab = table(f, 0.85, 3200, ((280, 90, 1.4), (620, 170, 0.9), (1500, 420, 0.4)))
        i0, i1 = max(0, int(t0 * SR)), min(N, int((t1 + 1.4) * SR)); tt = t[i0:i1]
        env = sst((tt - t0) / 0.7) * (1 - sst((tt - t1) / 1.4)) * (0.78 + 0.22 * np.sin(np.pi * np.clip((tt - t0) / (d + .3), 0, 1)))
        vib = 1 + 0.0042 * sst((tt - t0 - 0.45) / 0.9) * np.sin(2 * np.pi * 5.2 * tt)
        for cents, pan in ((-4, -.2), (4, .12)):
            s = osc(tab, f * 2 ** (cents / 1200) * vib, orng.uniform()) * env * (0.05 * vel)
            OL[i0:i1] += s * (1 - pan) / 2; OR[i0:i1] += s * (1 + pan) / 2
    hn = int(6 * SR); hall = orng.standard_normal((2, hn)) * np.exp(-np.arange(hn) / SR / 1.7)
    hall[:, :int(.035 * SR)] = 0; hall /= np.sqrt((hall ** 2).sum(axis=1, keepdims=True))
    def fconv(x, h):
        k = 1
        while k < len(x) + len(h): k *= 2
        return np.fft.irfft(np.fft.rfft(x, k) * np.fft.rfft(h, k), k)[:len(x)]
    og = M.get("orch_gain", 1.0)
    L += og * (0.55 * OL + 1.1 * fconv(OL, hall[0])); R += og * (0.55 * OR + 1.1 * fconv(OR, hall[1]))

# ---- optional upbeat layer (only when the json asks for it): "pulse": {bpm, t0, t1, chords: [[midi…] per bar]} ----
#   plucked eighth-note arpeggio through the chords (one chord a bar), a soft kick on each beat, a light shaker
#   on the off-beats. Made for the meditation pre-roll ad; older videos render unchanged.
if M.get("pulse"):
    P = M["pulse"]; beat = 60 / P["bpm"]; prng = np.random.default_rng(3)
    PL = np.zeros(N); PR = np.zeros(N)
    def pluck(t0, m, vel):
        i0 = int(t0 * SR); n = min(int(0.9 * SR), N - i0)
        if n <= 0: return
        tt = np.arange(n) / SR; f = hz(m)
        s = (np.sin(2 * np.pi * f * tt) + 0.5 * np.sin(2 * np.pi * 2 * f * tt) * np.exp(-tt / 0.08) + 0.2 * np.sin(2 * np.pi * 3 * f * tt) * np.exp(-tt / 0.04)) \
            * np.exp(-tt / 0.22) * np.minimum(1, tt / 0.003)
        p = 0.35 * np.sin(m); PL[i0:i0 + n] += vel * s * (1 - p); PR[i0:i0 + n] += vel * s * (1 + p)
    def shaker(t0, vel):
        i0 = int(t0 * SR); n = min(int(0.07 * SR), N - i0)
        if n <= 0: return
        s = np.diff(prng.standard_normal(n + 1)) * np.exp(-np.arange(n) / SR / 0.018)
        PL[i0:i0 + n] += vel * s * 0.8; PR[i0:i0 + n] += vel * s
    k = 0; tb = P["t0"]
    while tb < P["t1"]:
        bar = k // 8; ch = P["chords"][bar % len(P["chords"])]
        swell = 0.55 + 0.45 * min(1.0, (tb - P["t0"]) / 3.0)            # eases in over the first bars
        pluck(tb, ch[[0, 1, 2, 3, 2, 1, 3, 2][k % 8]], 0.05 * swell * (1.2 if k % 2 == 0 else 0.85))
        if k % 2 == 0: thump(tb, 0.11 * swell, 50)
        else: shaker(tb, 0.035 * swell)
        k += 1; tb += beat / 2
    L += PL; R += PR

chime_l = np.zeros(N); chime_r = np.zeros(N)
def bell(t0, m, vel=0.07):
    i0 = int(t0 * SR); n = min(int(7 * SR), N - i0)
    if n <= 0: return
    tt = np.arange(n) / SR; f = hz(m)
    s = (np.sin(2 * np.pi * f * tt) + 0.4 * np.sin(2 * np.pi * f * 2.01 * tt) + 0.15 * np.sin(2 * np.pi * f * 3.97 * tt)) * np.exp(-tt / 1.8) * np.minimum(1, tt / 0.02)
    p = rng.uniform(-.5, .5); chime_l[i0:i0 + n] += vel * s * (1 - p) / 1.5; chime_r[i0:i0 + n] += vel * s * (1 + p) / 1.5
for ts, vel in ((REL + 0.15, 0.10), (END + 0.2, 0.09)):
    bell(ts, 74, vel); bell(ts + 0.7, 81, vel * .75); bell(ts + 1.4, 86, vel * .6)
for ts, m in M.get("chimes", []): bell(ts, m, 0.04)

irn = int(3.2 * SR); ir = rng.standard_normal((2, irn)) * np.exp(-np.arange(irn) / SR / 0.9); ir[:, :int(.02 * SR)] *= np.linspace(0, 1, int(.02 * SR))
ir /= np.sqrt((ir ** 2).sum(axis=1, keepdims=True))
def conv(x, h):
    n = 1
    while n < len(x) + len(h): n *= 2
    return np.fft.irfft(np.fft.rfft(x, n) * np.fft.rfft(h, n), n)[:len(x)]
L += 0.55 * chime_l + 0.9 * conv(chime_l, ir[0]); R += 0.55 * chime_r + 0.9 * conv(chime_r, ir[1])
L = 0.8 * L + 0.25 * conv(L, ir[0]); R = 0.8 * R + 0.25 * conv(R, ir[1])
fade = np.clip(t / 1.0, 0, 1) * np.clip((DUR - t) / 2.5, 0, 1)
L *= fade; R *= fade
g = 0.42 / max(np.abs(L).max(), np.abs(R).max())
with wave.open(outp, 'wb') as w:
    w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes((np.stack([L * g, R * g], axis=1) * 32767).astype('<i2').tobytes())
print('wrote', outp, f'{DUR}s')
