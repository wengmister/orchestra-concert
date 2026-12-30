"""Check a rehearsal: is every note played, in tune and on time?

    uv run tools/listen.py rehearsal [part ...]

The cello, horn and oboe must be in tune and must not jump an octave.
The reed starts from random noise, so one slip in a performance is allowed. Every piano note must
strike. Piano notes mostly overlap, so its timing is for information.
"""
import json
import sys

import numpy as np

FS = 48000


def db(x):
    return 20*np.log10(np.asarray(x)+1e-12)


def pitch(y, hz, ringing, weak):
    """Strongest harmonic comb within a tritone of the written note, in cents.

    Also tell whether the note cracked. Notes still ringing do not count,
    and low strings may have a weak fundamental.
    """
    n = len(y); size = 1 << (4*n).bit_length()
    spectrum = abs(np.fft.rfft((y-y.mean())*np.hanning(n), size)); f = np.fft.rfftfreq(size, 1/FS)
    grid = hz*2**(np.arange(-700, 701, 2)/1200)
    score = sum(np.interp(k*grid, f, spectrum)/k**.4 for k in range(1, 7))
    # A cracked note sounds between its harmonics, or misses the odd ones.
    peak = {k: spectrum[abs(f-k*hz) < .06*hz].max() for k in (.5, 1, 1.5, 2, 3, 4, 5)}
    top = max(peak.values())
    odd = [k for k in (.5, 1.5) if not any(abs(k*hz/f0-1) < .07 for f0 in ringing)]
    cracked = max((peak[k] for k in odd), default=0) > .25*top or (max(peak[1], peak[3], peak[5]) < .06*top if weak else peak[1] < .12*top)
    return 1200*np.log2(grid[score.argmax()]/hz), cracked


def melodic(name, y, notes):
    cents, cracked, loud = [], [], []
    for note in notes:
        start, end, number = note["start"], note["end"], note["note"]
        a, b = int((start+.4*(end-start))*FS), int((end-.12*(end-start))*FS)
        hz = 440*2**((number-69)/12)
        ringing = [440*2**((n["note"]-69)/12) for n in notes if start-2.5 < n["start"] < start]
        off, crack = pitch(y[a:b], hz, ringing if name == "cello" else [], name == "cello")
        cents.append((round(float(off)), number, round(start, 2)))
        if crack:
            cracked.append((number, round(start, 2)))
        loud.append(db(np.sqrt(np.mean(y[a:b]**2))))
    c = np.array([x[0] for x in cents]); low, high = np.percentile(loud, (5, 95))
    print(f"{name}: {len(notes)} notes, median {np.median(c):+.0f} cents, {np.sum(abs(c) > 25)} off by more than 25, "
          f"{len(cracked)} cracked, peak {abs(y).max():.3g}")
    print(f"   loudness covers {high-low:.1f} dB")
    print("   worst", sorted(cents, key=lambda x: -abs(x[0]))[:6], "cracked", cracked[:8])
    return np.sum(abs(c) > 25) > 1 or len(cracked) > 1


def struck(name, y, notes, speeds):
    low, high = np.percentile(speeds, (5, 95))
    print(f"{name}: {len(speeds)} strikes for {len(notes)} notes, hammers {low:.1f} to {high:.1f} m/s, "
          f"which covers {db(high/low):.1f} dB, peak {abs(y).max():.3g}")
    # Onsets: energy above 1.5 kHz jumps when a hammer strikes.
    Y = np.fft.rfft(y); Y[:int(1500*len(y)/FS)] = 0
    env = np.convolve(abs(np.fft.irfft(Y, len(y))), np.ones(96)/96, "same"); late = []
    for start in sorted({round(n["start"], 3) for n in notes}):
        a = max(0, int((start-.04)*FS))
        late.append(1000*(np.diff(env[a:a+int(.08*FS)][::24]).argmax()*24/FS-.04))
    print(f"   hammer timing: median {np.median(late):+.0f} ms, middle 90% {np.percentile(late, 5):+.0f} to {np.percentile(late, 95):+.0f} ms")
    return len(speeds) != len(notes)


failed = False
for part in sys.argv[2:] or ("cello", "horn", "oboe", "piano"):
    sound = np.fromfile(f"{sys.argv[1]}/{part}.f32", "<f4").astype(float)
    played = json.load(open(f"{sys.argv[1]}/{part}.json"))
    failed |= struck(part, sound, played["notes"], played["strikes"]) if part == "piano" else melodic(part, sound, played["notes"])
sys.exit(failed)
