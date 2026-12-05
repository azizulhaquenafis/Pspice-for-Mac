#!/usr/bin/env python3
"""
Whisper-calm, minimal, 100% strictly Halal (ZERO music, ZERO melodies, ZERO chimes,
ZERO instruments, ZERO rhythmic beats) 48kHz stereo tactile UI foley track for the
OpenSpice promo video.

Tuned for an understated engineering walkthrough:
  - Controlled, gentle levels (no loudnorm pumping of sparse clicks!).
  - Ultra-subtle warm air breaths at chapter transitions (zero harsh whoosh).
  - Soft, natural trackpad/keycap tactile foley synced 1:1 to real captured actions.
"""

import array
import json
import math
import random
import subprocess
import wave
from pathlib import Path

SR = 48000
TWO_PI = 2.0 * math.pi


class Mixer:
    def __init__(self, duration_sec: float):
        self.n = int(math.ceil(duration_sec * SR))
        self.L = [0.0] * self.n
        self.R = [0.0] * self.n

    def add_mono(self, start_sec: float, samples, gain: float = 1.0, pan: float = 0.0):
        idx0 = int(round(start_sec * SR))
        angle = (max(-1.0, min(1.0, pan)) + 1.0) * 0.25 * math.pi
        gl = gain * math.cos(angle)
        gr = gain * math.sin(angle)
        n = self.n
        L = self.L
        R = self.R
        for i, v in enumerate(samples):
            k = idx0 + i
            if 0 <= k < n:
                L[k] += v * gl
                R[k] += v * gr

    def add_stereo(self, start_sec: float, left, right, gain: float = 1.0):
        idx0 = int(round(start_sec * SR))
        n = self.n
        L = self.L
        R = self.R
        for i in range(len(left)):
            k = idx0 + i
            if 0 <= k < n:
                L[k] += left[i] * gain
                R[k] += right[i] * gain

    def save_wav(self, out_path: Path, target_peak: float = 0.36):
        # Keep dynamic range natural and calm (target peak ~ -9 dBFS, never loud/pumped!)
        peak = max(max(abs(x) for x in self.L), max(abs(x) for x in self.R), 1e-6)
        scale = target_peak / peak
        pcm = array.array("h")
        L = self.L
        R = self.R
        for i in range(self.n):
            lv = max(-0.92, min(0.92, L[i] * scale))
            rv = max(-0.92, min(0.92, R[i] * scale))
            pcm.append(int(lv * 32767))
            pcm.append(int(rv * 32767))
        with wave.open(str(out_path), "wb") as wf:
            wf.setnchannels(2)
            wf.setsampwidth(2)
            wf.setframerate(SR)
            wf.writeframes(pcm.tobytes())


def _pink_noise(n: int, rng: random.Random):
    b0 = b1 = b2 = b3 = b4 = b5 = b6 = 0.0
    out = [0.0] * n
    for i in range(n):
        w = rng.uniform(-1.0, 1.0)
        b0 = 0.99886 * b0 + w * 0.0555179
        b1 = 0.99332 * b1 + w * 0.0750759
        b2 = 0.96900 * b2 + w * 0.1538520
        b3 = 0.86650 * b3 + w * 0.3104856
        b4 = 0.55000 * b4 + w * 0.5329522
        b5 = -0.7616 * b5 - w * 0.0168980
        out[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.14
        b6 = w * 0.115926
    return out


def _biquad_bp_sweep(src, f_start: float, f_end: float, q: float = 0.9, peak_pos: float = 0.45):
    n = len(src)
    out = [0.0] * n
    x1 = x2 = y1 = y2 = 0.0
    for i in range(n):
        u = i / max(1, n - 1)
        if u < peak_pos:
            s = u / max(1e-4, peak_pos)
            fc = f_start + (f_end - f_start) * (s * s * (3.0 - 2.0 * s))
        else:
            s = (u - peak_pos) / max(1e-4, 1.0 - peak_pos)
            fc = f_end + (f_start * 0.88 - f_end) * (s * s)
        fc = max(60.0, min(SR * 0.42, fc))
        w0 = TWO_PI * fc / SR
        alpha = math.sin(w0) / (2.0 * q)
        c = math.cos(w0)
        a0 = 1.0 + alpha
        b0 = alpha / a0
        b2 = -alpha / a0
        a1 = (-2.0 * c) / a0
        a2 = (1.0 - alpha) / a0
        x0 = src[i]
        y0 = b0 * x0 + b2 * x2 - a1 * y1 - a2 * y2
        out[i] = y0
        x2, x1 = x1, x0
        y2, y1 = y1, y0
    return out


def _soft_lowpass(src, cutoff_hz: float):
    rc = 1.0 / (TWO_PI * cutoff_hz)
    dt = 1.0 / SR
    a = dt / (rc + dt)
    out = [0.0] * len(src)
    y = 0.0
    for i, x in enumerate(src):
        y += a * (x - y)
        out[i] = y
    return out


def gen_silk_breath(dur=0.42, pan_dir=1, seed=1):
    """Very quiet, warm, ultra-smooth page-turn air breath (zero wind blast, zero hiss)."""
    rng = random.Random(seed)
    n = int(dur * SR)
    noise = _pink_noise(n, rng)
    filt = _biquad_bp_sweep(noise, 110.0, 340.0, q=0.8, peak_pos=0.46)
    filt = _soft_lowpass(filt, 520.0)
    L = [0.0] * n
    R = [0.0] * n
    p0 = -0.18 * pan_dir
    p1 = 0.18 * pan_dir
    for i in range(n):
        u = i / max(1, n - 1)
        env = math.sin(math.pi * u) ** 2.8
        v = filt[i] * env * 1.4
        pan = p0 + (p1 - p0) * u
        ang = (pan + 1.0) * 0.25 * math.pi
        L[i] = v * math.cos(ang)
        R[i] = v * math.sin(ang)
    return L, R


def gen_trackpad_click(soft=False, seed=10):
    """Delicate, realistic damped trackpad micro-click (short 11ms physical transient, non-musical)."""
    rng = random.Random(seed)
    n = int(0.012 * SR)
    noise = _pink_noise(n, rng)
    band = _biquad_bp_sweep(noise, 1800.0 if not soft else 1350.0, 850.0, q=1.0, peak_pos=0.14)
    out = [0.0] * n
    for i in range(n):
        t = i / SR
        env_snap = math.exp(-t * 520.0) * min(1.0, t / 0.0004)
        env_body = math.exp(-t * 320.0) * min(1.0, t / 0.0006)
        thump = math.sin(TWO_PI * 190.0 * math.exp(-t * 140.0) * t) * 0.16 * env_body
        out[i] = (band[i] * 3.0 * env_snap + thump) * (0.50 if soft else 0.82)
    return _soft_lowpass(out, 2800.0)


def gen_key_tap(soft=False, seed=20):
    """Whisper-soft matte laptop keycap tap (pure physical foley)."""
    rng = random.Random(seed)
    n = int(0.014 * SR)
    noise = _pink_noise(n, rng)
    band = _biquad_bp_sweep(noise, 1150.0, 560.0, q=0.95, peak_pos=0.18)
    out = [0.0] * n
    for i in range(n):
        t = i / SR
        env1 = math.exp(-t * 420.0) * min(1.0, t / 0.0005)
        env2 = math.exp(-t * 240.0) * min(1.0, t / 0.0008)
        body = math.sin(TWO_PI * 165.0 * math.exp(-t * 110.0) * t) * 0.20 * env2
        out[i] = (band[i] * 2.5 * env1 + body) * (0.45 if soft else 0.68)
    return _soft_lowpass(out, 2300.0)


def gen_grid_snap(seed=30):
    """Clean, subtle mechanical detent when placing a part or snapping a wire."""
    rng = random.Random(seed)
    n = int(0.018 * SR)
    noise = _pink_noise(n, rng)
    band = _biquad_bp_sweep(noise, 1600.0, 740.0, q=1.1, peak_pos=0.15)
    out = [0.0] * n
    for i in range(n):
        t = i / SR
        env = math.exp(-t * 360.0) * min(1.0, t / 0.0005)
        thock = math.sin(TWO_PI * 220.0 * math.exp(-t * 110.0) * t) * 0.22 * math.exp(-t * 220.0)
        out[i] = (band[i] * 2.9 * env + thock) * 0.85
    return _soft_lowpass(out, 2600.0)


def gen_relay_settle(seed=40):
    """Subtle precision bench-relay double micro-tap when ngspice completes a run."""
    c1 = gen_trackpad_click(soft=True, seed=seed)
    c2 = gen_grid_snap(seed=seed + 1)
    gap = int(0.048 * SR)
    n = gap + len(c2)
    out = [0.0] * n
    for i, v in enumerate(c1):
        out[i] += v * 0.45
    for i, v in enumerate(c2):
        out[gap + i] += v * 0.72
    return out


def build_soundtrack(timeline_path: Path, out_wav: Path):
    tl = json.loads(timeline_path.read_text())
    dur = float(tl["durationSec"])
    mix = Mixer(dur)
    seed = 700

    # 1. Whisper-soft chapter transitions (balanced cleanly BELOW clicks — never a loud gust!)
    for cue in tl.get("cues", []):
        t = float(cue["t"])
        kind = cue["kind"]
        seed += 1
        if kind in ("silk_open", "silk_transition"):
            L, R = gen_silk_breath(0.44, pan_dir=int(cue.get("panDir", 1)), seed=seed)
            mix.add_stereo(t, L, R, 0.34 if kind == "silk_open" else 0.28)

    # 2. Calm, spaced tactile UI clicks & key taps synced 1:1 to real captured events
    last_t = -9.0
    for ev in tl.get("uiEvents", []):
        t = float(ev["t"])
        kind = ev["kind"]
        min_gap = 0.16 if kind in ("key", "key_soft") else 0.30
        if t - last_t < min_gap:
            continue
        last_t = t
        seed += 1

        pan = ((seed % 5) - 2) * 0.05
        if kind == "click":
            mix.add_mono(t, gen_trackpad_click(soft=False, seed=seed), 0.72, pan)
        elif kind == "click_soft":
            mix.add_mono(t, gen_trackpad_click(soft=True, seed=seed), 0.52, pan)
        elif kind == "key":
            mix.add_mono(t, gen_key_tap(soft=False, seed=seed), 0.65, pan)
        elif kind == "key_soft":
            mix.add_mono(t, gen_key_tap(soft=True, seed=seed), 0.48, pan)
        elif kind in ("place", "wire"):
            mix.add_mono(t, gen_grid_snap(seed=seed), 0.85, pan)
        elif kind == "sim_done":
            mix.add_mono(t, gen_relay_settle(seed=seed), 0.80, 0.0)

    raw_wav = out_wav.with_suffix(".raw.wav")
    mix.save_wav(raw_wav, target_peak=0.40)

    # Clean gentle shelving without loudnorm pumping
    subprocess.run(
        [
            "ffmpeg",
            "-y",
            "-loglevel",
            "error",
            "-i",
            str(raw_wav),
            "-af",
            "highpass=f=55,lowpass=f=8200",
            "-ar",
            str(SR),
            "-ac",
            "2",
            str(out_wav),
        ],
        check=True,
    )
    raw_wav.unlink(missing_ok=True)
    print(f"[audio] Mastered whisper-calm 100% halal UI foley -> {out_wav} ({dur:.2f}s)")


if __name__ == "__main__":
    base = Path(__file__).parent
    work = base / "_work"
    build_soundtrack(work / "timeline.json", work / "halal-sfx.wav")
