"""Soundtrack for the social video "The Weight" (41.4 s), in the house style of ambient_soundtrack.py
(sine pads with slow LFOs, soft bells through a noise-IR reverb), scored to the story:
  0-22.6   pressure: a low, slightly sour drone that builds, with a soft heartbeat that quickens
  22.6     the music stops (the silent beat)
  24.4     a faint high shimmer under "What if it isn't more effort?"
  27.4     release: a warm D major pad swells, with a bell trio; chimes; bell trio at the end card
Usage: python the_weight_soundtrack.py <out.wav>
"""
import sys, wave
import numpy as np

SR = 44100; DUR = 41.4; N = int(SR * DUR)
t = np.arange(N) / SR
rng = np.random.default_rng(42)
P_END, BEAT_END, REL, END = 22.6, 24.4, 27.4, 35.4
hz = lambda m: 440 * 2 ** ((m - 69) / 12)
L = np.zeros(N); R = np.zeros(N)

def ramp(a, b):  # 0 before a, 1 after b, smooth between
    x = np.clip((t - a) / max(b - a, 1e-6), 0, 1)
    return x * x * (3 - 2 * x)

def pad(notes, env, amp=0.05, lfo_rate=0.04):
    for k, m in enumerate(notes):
        f = hz(m)
        for side, det in ((0, 0.998), (1, 1.002)):
            lfo = 0.75 + 0.25 * np.sin(2 * np.pi * (lfo_rate + 0.013 * k) * t + k + side)
            w = np.sin(2 * np.pi * f * det * t) + 0.35 * np.sin(2 * np.pi * 2 * f * det * t + 1) + 0.12 * np.sin(2 * np.pi * 3 * f * det * t)
            (R if side else L)[:] += amp / (1 + 0.35 * k) * env * lfo * w

# pressure: D minor with a flat-six rub (Bb against A), building, cut at the silence
press_env = (0.35 + 0.65 * ramp(0, P_END)) * ramp(0, 2.5) * (1 - ramp(P_END - 0.05, P_END + 0.35))
pad([38, 45, 50, 53, 58], press_env, amp=0.055, lfo_rate=0.07)
# heartbeat: two soft low thumps per beat, tempo 58 -> 84 bpm across the pressure section
bpm = lambda x: 58 + 26 * (x / P_END) ** 1.4
tb = 1.2
while tb < P_END - 0.4:
    for off, vel in ((0, 1.0), (0.22, 0.6)):
        i0 = int((tb + off) * SR); n = int(0.35 * SR); tt = np.arange(n) / SR
        thump = np.sin(2 * np.pi * (52 + 30 * np.exp(-tt / 0.03)) * tt) * np.exp(-tt / 0.09) * np.minimum(1, tt / 0.004)
        g = 0.16 * vel * (0.45 + 0.55 * tb / P_END)
        L[i0:i0 + n] += g * thump[:N - i0]; R[i0:i0 + n] += g * thump[:N - i0]
    tb += 60 / bpm(tb)
# the question: a faint, high, open shimmer
pad([69, 74, 76], ramp(BEAT_END, BEAT_END + 1.5) * (1 - ramp(REL + 1.0, REL + 3.5)), amp=0.018, lfo_rate=0.11)
# release: warm D major (add 9), swelling over ~2.5 s, held to the end
pad([38, 45, 50, 54, 57, 64, 69], ramp(REL - 0.3, REL + 2.8) * (1 - ramp(DUR - 4.5, DUR)), amp=0.05)

# bells
chime_l = np.zeros(N); chime_r = np.zeros(N)
def bell(t0, m, vel=0.07):
    i0 = int(t0 * SR); n = min(int(7 * SR), N - i0)
    if n <= 0: return
    tt = np.arange(n) / SR; f = hz(m)
    s = (np.sin(2 * np.pi * f * tt) + 0.4 * np.sin(2 * np.pi * f * 2.01 * tt) + 0.15 * np.sin(2 * np.pi * f * 3.97 * tt)) * np.exp(-tt / 1.8) * np.minimum(1, tt / 0.02)
    p = rng.uniform(-.5, .5); chime_l[i0:i0 + n] += vel * s * (1 - p) / 1.5; chime_r[i0:i0 + n] += vel * s * (1 + p) / 1.5
for ts, vel in ((REL + 0.15, 0.10), (END + 0.2, 0.09)):
    bell(ts, 74, vel); bell(ts + 0.7, 81, vel * .75); bell(ts + 1.4, 86, vel * .6)
for ts, m in ((31.0, 78), (33.6, 81)):
    bell(ts, m, 0.04)

irn = int(3.2 * SR); ir = rng.standard_normal((2, irn)) * np.exp(-np.arange(irn) / SR / 0.9); ir[:, :int(.02 * SR)] *= np.linspace(0, 1, int(.02 * SR))
ir /= np.sqrt((ir ** 2).sum(axis=1, keepdims=True))
def conv(x, h):
    n = 1
    while n < len(x) + len(h): n *= 2
    return np.fft.irfft(np.fft.rfft(x, n) * np.fft.rfft(h, n), n)[:len(x)]
L += 0.55 * chime_l + 0.9 * conv(chime_l, ir[0]); R += 0.55 * chime_r + 0.9 * conv(chime_r, ir[1])
# a little room on the pads too, so the cut at the silence has a tail rather than a click
L = 0.8 * L + 0.25 * conv(L, ir[0]); R = 0.8 * R + 0.25 * conv(R, ir[1])
fade = np.clip(t / 1.0, 0, 1) * np.clip((DUR - t) / 2.5, 0, 1)
L *= fade; R *= fade
g = 0.42 / max(np.abs(L).max(), np.abs(R).max())
pcm = (np.stack([L * g, R * g], axis=1) * 32767).astype('<i2')
with wave.open(sys.argv[1], 'wb') as w:
    w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes(pcm.tobytes())
print('wrote', sys.argv[1], f'{DUR}s')
