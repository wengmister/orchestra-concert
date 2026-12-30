"""Check a rehearsal: is every note in tune and on time?

    uv run tools/listen.py rehearsal [part ...]

The cello and oboe must be in tune. Piano notes mostly overlap, so its report is
for information.
"""
import json
import sys

import numpy as np

FS = 48000


def pitch(y, hz):
    """Strongest harmonic comb within a tritone of the written note."""
    n = len(y); size = 1 << (4*n).bit_length()
    spectrum = abs(np.fft.rfft((y-y.mean())*np.hanning(n), size)); f = np.fft.rfftfreq(size, 1/FS)
    grid = hz*2**(np.arange(-700, 701, 2)/1200)
    score = sum(np.interp(k*grid, f, spectrum)/k**.4 for k in range(1, 7))
    return 1200*np.log2(grid[score.argmax()]/hz)


failed = False
for name in sys.argv[2:] or ("cello", "oboe", "piano"):
    y = np.fromfile(f"{sys.argv[1]}/{name}.f32", "<f4").astype(float)
    notes = json.load(open(f"{sys.argv[1]}/{name}.json"))["notes"]
    level = np.sqrt(np.convolve(y**2, np.ones(480)/480, "same"))
    cents, late, quiet = [], [], []
    for i, (start, end, note, loud) in enumerate(notes):
        if name == "piano" and sum(abs(o[0]-start) < .3 for o in notes) > 1:
            continue
        a, b = int((start+.45*(end-start))*FS), int((end-.12*(end-start))*FS)
        hz = 440*2**((note-69)/12)
        cents.append((round(float(pitch(y[a:b], hz))), note, round(start, 2)))
        quiet.append(level[a:b].mean())
    c = np.array([x[0] for x in cents]) if cents else np.zeros(1)
    print(f"{name}: {len(cents)} notes, peak {abs(y).max():.3g}, median {np.median(c):+.0f} cents, "
          f"{np.sum(abs(c) > 25)} off by more than 25, loudness spread {np.std(20*np.log10(np.array(quiet)+1e-12)):.1f} dB")
    failed |= name != "piano" and bool(np.any(abs(c) > 25))
    print("   worst", sorted(cents, key=lambda x: -abs(x[0]))[:8])
    if name == "piano":
        # Onsets: energy above 1.5 kHz jumps when a hammer strikes.
        from numpy.fft import irfft, rfft
        Y = rfft(y); Y[:int(1500*len(y)/FS)] = 0; h = abs(irfft(Y, len(y)))
        env = np.convolve(h, np.ones(96)/96, "same")
        for start in sorted({round(n[0], 3) for n in notes}):
            a = int((start-.04)*FS)
            if a < 0: continue
            w = env[a:a+int(.08*FS)]; late.append(1000*(np.diff(w[::24]).argmax()*24/FS-.04))
        print(f"   hammer timing: median {np.median(late):+.0f} ms, middle 90% {np.percentile(late,5):+.0f} to {np.percentile(late,95):+.0f} ms")
sys.exit(failed)
