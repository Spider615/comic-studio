#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""本地合成现代都市言情氛围BGM（纯标准库，确定性 seed）
用法: python3 gen_bgm.py <输出wav路径> [时长秒=75]
节奏点按比例对齐：crash1 在 36% 处（打脸1）、crash2 在 77% 处（打脸2）、告白琶音 78% 起。
"""
import math, random, wave, os, array, sys

SR = 44100
DUR = float(sys.argv[2]) if len(sys.argv) > 2 else 75.0
OUT = sys.argv[1]
if DUR <= 0:
    raise SystemExit("时长必须为正数")
N = int(SR * DUR)
random.seed(7)

CRASH1 = DUR * 0.36
CRASH2 = DUR * 0.77
BEAT_START = DUR * 0.185     # 原 13/70
PIANO_START = DUR * 0.785    # 原 55/70
FADE_END = DUR - 5.0

mono = [0.0] * N

def add_osc(freq, amp_env):
    ph = 0.0
    for i in range(N):
        t = i / SR
        a = amp_env(t)
        if a:
            mono[i] += a * math.sin(ph)
        ph += 2.0 * math.pi * freq / SR

def add_pulse(t0, freq, amp, tau, length=1.2, harm=((1.0, 1.0),)):
    i0 = int(t0 * SR)
    i1 = min(i0 + int(length * SR), N)
    ph = 0.0
    for i in range(i0, i1):
        t = (i - i0) / SR
        env = amp * math.exp(-t / tau)
        v = sum(a * math.sin(ph * r) for r, a in harm)
        mono[i] += env * v
        ph += 2.0 * math.pi * freq / SR

def add_noise_burst(t0, amp, tau, length=1.0):
    i0 = int(t0 * SR)
    i1 = min(i0 + int(length * SR), N)
    for i in range(i0, i1):
        t = (i - i0) / SR
        mono[i] += amp * math.exp(-t / tau) * random.uniform(-1, 1)

def freq(midi_note):  # A4=440 = midi 69
    return 440.0 * 2 ** ((midi_note - 69) / 12)

AM = [freq(45), freq(57), freq(60), freq(64)]   # A2, A3, C4, E4
F  = [freq(41), freq(53), freq(57), freq(60)]   # F2, F3, A3, C4
C  = [freq(48), freq(55), freq(60), freq(64)]   # C3, G3, C4, E4
G  = [freq(43), freq(50), freq(55), freq(59)]   # G2, D3, G3, B3

CHORDS = [
    (0, 8, AM), (8, 16, F), (16, 24, C), (24, 32, G),
    (32, 40, AM), (40, 48, F), (48, 56, C), (DUR * 0.747, DUR * 0.853, G), (DUR * 0.853, DUR, C),
]

def global_fade(t):
    if t < 2.0:
        return (t / 2.0) ** 2
    if t > FADE_END:
        return max(0.0, math.cos((t - FADE_END) / 5.0 * (math.pi / 2)) ** 2)
    return 1.0

def in_chord(t):
    for (a, b, tones) in CHORDS:
        if a <= t < b:
            return tones
    return CHORDS[-1][2]

# ---- 温暖 pad（和弦内音，轻微失谐加宽，段落渐强） ----
def pad_env(ft):
    def env(t):
        chord = in_chord(t)
        if ft != chord[1] and abs(ft / chord[1] - 1.0) > 0.01:
            return 0.0
        if t < CRASH1:
            g = 0.050
        elif t < CRASH2:
            g = 0.065
        else:
            g = 0.075
        lfo = 1.0 + 0.10 * math.sin(2 * math.pi * 0.04 * t + ft)
        return g * lfo
    return env

for (a, b, tones) in CHORDS:
    for ft in tones[1:3]:
        add_osc(ft, pad_env(ft))
        add_osc(ft * 1.003, pad_env(ft))

# ---- 贝斯（13s 起，每拍根音脉冲） ----
BPM = 84.0
BEAT = 60.0 / BPM
t = BEAT_START
while t < FADE_END:
    root = in_chord(t)[0] / 2.0
    on = 1.0 if t < CRASH2 else 0.9
    add_pulse(t, root, 0.20 * on, 0.18, length=0.5, harm=((1.0, 1.0), (2.0, 0.25)))
    t += BEAT

# ---- 底鼓（13s 起 4-on-floor） ----
t = BEAT_START
while t < FADE_END:
    add_pulse(t, 55.0, 0.5, 0.12, length=0.35)
    add_noise_burst(t, 0.08, 0.03, length=0.15)
    t += BEAT

# ---- 爽点 crash ----
def crash(t0, amp):
    add_noise_burst(t0, amp, 0.35, length=0.6)
    for r, a in ((1.0, 0.5), (1.4, 0.25), (1.9, 0.18), (2.4, 0.12), (3.1, 0.06)):
        add_pulse(t0, 196.0 * r, a * amp, 2.2, length=6.0)
crash(CRASH1, 0.9)
crash(CRASH2, 1.0)

# ---- 钢琴琶音（55s 起告白段） ----
t = PIANO_START
idx = 0
note_len = BEAT / 2
while t < FADE_END:
    chord = in_chord(t)
    tone = chord[1 + (idx % 3)] * 4.0
    add_pulse(t, tone, 0.10, 0.5, length=1.2, harm=((1.0, 1.0), (2.0, 0.4), (3.0, 0.15)))
    t += note_len
    idx += 1

# ---- 高音余晖（55s 起） ----
for f in (880.0, 1318.51, 1760.0):
    def sh_env(f=f):
        def env(t):
            if t < PIANO_START:
                return 0.0
            on = min((t - PIANO_START) / 6.0, 1.0)
            return 0.020 * on * (1 + 0.3 * math.sin(2 * math.pi * 0.07 * t))
        return env
    add_osc(f, sh_env())

# ---- 立体声宽度 + 全局淡入淡出 + 峰值归一化 ----
L = [0.0] * N
R = [0.0] * N
for i in range(N):
    t = i / SR
    w = 0.85 + 0.15 * math.sin(2 * math.pi * 0.03 * t)
    v = mono[i] * global_fade(t)
    L[i] = v * w
    R[i] = v * (1.7 - w)

peak = max(max(abs(x) for x in L), max(abs(x) for x in R))
g = 0.55 / peak
arr = array.array("h")
for i in range(N):
    arr.append(int(max(-1.0, min(1.0, L[i] * g)) * 32767))
    arr.append(int(max(-1.0, min(1.0, R[i] * g)) * 32767))

os.makedirs(os.path.dirname(os.path.abspath(OUT)), exist_ok=True)
with wave.open(OUT, "wb") as wf:
    wf.setnchannels(2)
    wf.setsampwidth(2)
    wf.setframerate(SR)
    wf.writeframes(arr.tobytes())
print("已生成", OUT, "时长", DUR, "秒")
