"""Record control frames and the Python sound, for check_sound.mjs. Run by tools/check.py."""
import json
import sys

import numpy as np

from orchestra_menagerie.audio import AcousticInstrument, BowContact, FingerContact, KeyContact
from orchestra_menagerie.audio.gestures import voice

DT, N = .002, 1000
wave = lambda t: np.sin(2*np.pi*5*t)
out = {}
v = AcousticInstrument(**voice("cello")); frames = []; y = []
for i in range(N):
    t = (i+1)*DT; string = 1 if t < 1 else 2
    b = [[string, float(.2*np.clip(8*np.sin(2*np.pi*t), -1, 1)), .9, .066]]
    f = [[1, .11+.0015*wave(t), 2.]] if .3 < t < 1.2 else []
    frames.append(dict(bows=b, fingers=f))
    y.append(v.step(dt=DT, bow_contacts=[BowContact(*x) for x in b], finger_contacts=[FingerContact(*x) for x in f]))
out["cello"] = frames, y
v = AcousticInstrument(**voice("oboe")); v._noise = type("Quiet", (), dict(standard_normal=lambda self, n: np.zeros(n)))(); frames = []; y = []
for i in range(N):
    t = (i+1)*DT; keys = v.key_limits*[1, 1, min(1, 3*t), t > .8, 0, 0, t > 1.4]; p = 5600.*min(1, t/.05)*(t < 1.8)
    frames.append(dict(pressure=p, keys=keys.tolist())); y.append(v.step(dt=DT, pressure=p, keys=keys))
out["oboe"] = frames, y
v = AcousticInstrument(**voice("piano")); frames = []; y = []
for i in range(N):
    t = (i+1)*DT; k = []
    for key, start in ((22, .1), (29, .1), (46, .35), (60, .5), (60, 1.1)):
        x = np.clip((t-start)/.04, 0, 1)*np.clip((start+.5-t)/.03, 0, 1)*.048
        if x > 0: k.append([key, float(x), 1.2])
    frames.append(dict(keys=k, sustain=.18 if t > 1.2 else 0.))
    y.append(v.step(dt=DT, key_contacts=[KeyContact(*c) for c in k], sustain=frames[-1]["sustain"]))
out["piano"] = frames, y
v = AcousticInstrument(**voice("french_horn")); frames = []; y = []
for i in range(N):
    t = (i+1)*DT; q = np.pi/2*np.array([t > .6, min(1, 3*t), 0, t > 1.2]); p = 3000.*min(1, t/.02)*(t < 1.8); lip = 192. if t < 1 else 250.
    frames.append(dict(pressure=p, lip=lip, rotors=q.tolist())); y.append(v.step(dt=DT, pressure=p, lip_hz=lip, rotors=q))
out["horn"] = frames, y
for name, (frames, y) in out.items():
    json.dump(frames, open(f"{sys.argv[1]}/{name}_frames.json", "w")); np.concatenate(y).astype("<f8").tofile(f"{sys.argv[1]}/{name}_sound.f64")
