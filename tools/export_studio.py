"""Regenerate the Studio snapshot from a Menagerie checkout with training strings.

    uv run --locked tools/export_studio.py

Ordinary builds use the committed snapshot. Only this maintenance command
needs the matching generator and a compiled native audio library.
"""
import argparse
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
import xml.etree.ElementTree as ET

import mujoco
import numpy as np

from build import ROOT, compile_sound, pinned_runtime, prepare_menagerie


def load_source():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", nargs="?", type=Path, help="Optional local checkout of the pinned Menagerie release")
    folder = parser.parse_args().source
    if folder is not None:
        folder = folder.resolve()
        if not (folder / "orchestra_menagerie" / "catalog.json").is_file():
            parser.error(f"No Menagerie checkout in {folder}")
        sys.path.insert(0, str(folder))
    import orchestra_menagerie as om
    if pinned_runtime().name != f"v{om.__version__}":
        parser.error(f"Expected {pinned_runtime().name}, got v{om.__version__}")
    prepare_menagerie(folder)


if __name__ == "__main__":
    load_source()

from orchestra_menagerie._data import MODELS, MODELS_DIR
from orchestra_menagerie.audio import AcousticInstrument, FS, instruments
from orchestra_menagerie.audio import bow_radiation, bowed, brass, gestures, keys, percussion
from orchestra_menagerie.audio.frames import ModalBank, Soundboard
from orchestra_menagerie.generator import keyboards, xml


def bank(sections):
    if sections is None:
        return None
    return dict(rows=sections._bank.tolist(), direct=float(sections._direct), parallel=int(sections._parallel))


def voice(name, p):
    v = AcousticInstrument(**gestures.voice(name))
    if name in gestures.BOWS:
        modes, _, _ = bowed._body(name)
        hill, impedance = bow_radiation.geometry(name)
        fir = np.sinc(.45 * np.arange(-15, 16)) * np.kaiser(31, 7.)
        # A gentler listening response for exposed solo playing. These
        # changes affect the radiated sound, leaving string friction intact.
        return dict(strings=v._strings.tolist(), modes=modes.tolist(), noise=.75 * bowed.NOISE,
                    corner=220 * MODELS["violin"]["body_mm"] / p["body_mm"], cutoff=max(1800, 2900 * hill),
                    fir=(fir / fir.sum()).tolist(), body=bow_radiation.pressure_modes(2 * FS, name).tolist(),
                    hill=hill, impedance=float(impedance), scale=bowed.BODY[name][1] / bowed.BODY["cello"][1],
                    presence=dict(viola=.58, cello=1., double_bass=.28).get(name))
    common = dict(listening=bank(getattr(v, "_filter", None)))
    if name in brass.BRASS:
        intervals = dict(slide=[5, 4], rotary=[2, 1, 3, -5], piston=[2, 1, 3, 5])
        return dict(**common, base=.994 * v._base, cutoff=v._cutoff, peak=v._peak, width=brass.LIP_WIDTH,
                    limit=v._lip_limit, impedance=v._z, length=v._open, share=v._b, airSpeed=brass.C,
                    steepening=brass.BETA * FS / (brass.RHO * brass.C**3 * brass.STAGES),
                    kernel=v._kernel.ravel().tolist(), turn=v._limit, slide=v._slide,
                    intervals=intervals[p["family"]][:v._count], lip=gestures.LIPS[name])
    if p["family"] == "woodwind":
        return dict(**common, kind=v._kind, cutoff=v._cutoff, gain=v._gain, scale=v._scale,
                    offset=v._offset, full=v._full, holes=v._x.tolist(), opening=v._opening.tolist(),
                    shunt=v._shunt.tolist(), order=list(v._order), limits=v.key_limits.tolist(),
                    bell=bank(getattr(v, "_bell", None)), edge=bank(getattr(v, "_edge", None)))
    if name == "harp":
        return dict(**common, board=bank(Soundboard(*keys.HARP_BOARD)),
                    notes=[s.midi for s in v._courses],
                    modes=[ModalBank(keys.harp_modes(s, 1., keyboards.PLUCK_FRACTION))._state.tolist()
                           for s in v._courses])
    if p["family"] == "keyboard":
        notes = list(range(p["first_midi"], p["first_midi"] + p["keys"]))
        common.update(notes=notes, stroke=v._stroke, board=bank(v._board))
        if name == "piano":
            # Frequency and loss are fixed. Hardness varies with hammer speed.
            common.update(hammer=.001 * p["hammer_g"], length=[keyboards.piano_length(p, n) for n in notes],
                          strike=[keyboards.strike_fraction(n) for n in notes],
                          unisons=[keyboards.unisons(n) for n in notes])
        else:
            common.update(modes=[ModalBank(keys.key_modes(name, n, 1.))._state.tolist() for n in notes])
        return common
    notes = list(range(p["midi_min"], p["midi_max"] + 1)) if name == "glockenspiel" else []
    return dict(**common, notes=notes, modes=[
        ModalBank(percussion.strike_modes(name, i, v._rng))._state.tolist() for i in range(v._count)])


def align_strings(root):
    """Join the two spring segments of each Studio string at rest.

    The training model puts the finger segment parallel to the fingerboard.
    A bow sliding back from there can hit the underside of the bridge segment.
    Align both on the nut-to-bridge line and continue the bridge segment's
    thicker, hidden contact surface across the joint. Keep the visible gauge.
    """
    for i in range(4):
        name = f"string{i}"
        nut = root.find(f".//site[@name='{name}_nut']")
        board = root.find(f".//body[@name='{name}_stopped']")
        bridge = root.find(f".//body[@name='{name}_bowed']")
        board.set("pos", nut.get("pos"))
        span = np.fromstring(bridge.get("pos"), sep=" ") - np.fromstring(nut.get("pos"), sep=" ")
        for suffix in ("", "_look"):
            left = board.find(f"geom[@name='{name}_stopped{suffix}']")
            right = bridge.find(f"geom[@name='{name}_bowed{suffix}']")
            # The contact capsule is offset so its crest coincides with the wire.
            offset = np.fromstring(right.get("fromto"), sep=" ")[:3]
            left.set("fromto", " ".join(f"{x:.10g}" for x in [*offset, *(offset + span)]))
            left.set("size", right.get("size"))


def add_bow(root, name, p):
    """Guide the matching bow over the training strings on a force-driven carriage."""
    # Resolve the moving hair contact eight times per audio control frame.
    # The standard training contact is very stiff and can chatter at 1 ms.
    root.find("option").set("timestep", ".00025")
    bow = ET.fromstring(xml(name + "_bow", fixed=True))
    stick = bow.find("worldbody/body")
    stick.remove(stick.find("site[@name='origin']"))
    if bow.find("asset") is not None:
        root.find("asset").extend(bow.find("asset"))
    align_strings(root)
    for geom in [*root.iter("geom"), *bow.iter("geom")]:
        label = geom.get("name", "")
        geom.set("contype", "1" if label == "hair" else "0")
        geom.set("conaffinity", "1" if label.endswith(("_bowed", "_stopped")) else "0")
        if label.endswith(("_bowed", "_stopped")):
            geom.set("solref", ".006 1")
            geom.set("solimp", ".5 .9 .001")
    radius = .001 * p["crown_radii_mm"][1]
    station = .000905 * p["scale_mm"]
    arm = ET.SubElement(root.find("worldbody/body"), "body", name="arm", pos=f"{station} 0 {-radius}")
    ET.SubElement(arm, "inertial", pos="0 0 0", mass=".25", diaginertia=".004 .004 .004")
    ET.SubElement(arm, "joint", name="station", type="slide", axis="1 0 0", damping="10")
    ET.SubElement(arm, "joint", name="cross", type="hinge", axis="1 0 0", damping=".4")
    _, middle, height = map(float, stick.find("geom[@name='hair']").get("pos").split())
    stick.set("pos", f"0 {-middle} {radius-height+.001}")
    ET.SubElement(stick, "joint", name="press", type="slide", axis="0 0 -1", damping="5", armature=".08")
    ET.SubElement(stick, "joint", name="draw", type="slide", axis="0 1 0", damping="2")
    arm.append(stick)


def export(name, folder):
    p = MODELS[name]
    family = p["family"]
    root = ET.fromstring(xml(name, fixed=True, training_strings=family == "bowed"))
    if family == "bowed":
        add_bow(root, name, p)
    if family != "keyboard":
        root.find("option").set("gravity", "0 0 0")
    # Keep the fine time steps on the high-frequency oscillators. Show these
    # mechanisms in slow motion while the acoustic modes ring at concert pitch.
    speed = dict(percussion=.05, harp=.1).get(family, 1.)
    mass = float(mujoco.MjModel.from_xml_string(ET.tostring(root, encoding="unicode")).body_subtreemass[1])
    omega = 14 if speed == 1 else 65
    for axis, direction in zip("xyz", ("1 0 0", "0 1 0", "0 0 1")):
        ET.SubElement(root.find("worldbody/body"), "joint", name="mount_" + axis, type="slide",
                      axis=direction, stiffness=str(mass * omega**2), damping=str(.48 * mass * omega))
    scene = ET.parse(MODELS_DIR / name / "scene.xml").find("visual/global")
    settings = dict(name=name, family=family, speed=speed, mass=mass, omega=omega,
                    view=[float(scene.get(k)) for k in ("azimuth", "elevation")], **voice(name, p))
    if family == "bowed":
        settings.update(notes=p["open_midi"], radius=.001 * p["crown_radii_mm"][1], scaleM=.001 * p["scale_mm"])
    (folder / f"{name}.json").write_text(json.dumps(settings, separators=(",", ":")), encoding="utf8")
    (folder / f"{name}.xml").write_bytes(ET.tostring(root, encoding="utf-8"))


def main():
    target = ROOT / "runtime" / "studio"
    # Both pages load public/audio.wasm. Refuse to silently export tables
    # for an incompatible solver. Generate everything before updating files.
    with TemporaryDirectory() as tmp:
        folder = Path(tmp)
        compile_sound(folder / "audio.wasm")
        if (folder / "audio.wasm").read_bytes() != (pinned_runtime() / "audio.wasm").read_bytes():
            sys.exit("The Studio solver differs from the Concert bundle. Review and test both before updating.")
        for name in instruments():
            export(name, folder)
        target.mkdir(parents=True, exist_ok=True)
        for path in folder.iterdir():
            if path.suffix in (".xml", ".json"):
                (target / path.name).write_bytes(path.read_bytes())
    print(f"Exported {len(instruments())} instruments to {target}")


if __name__ == "__main__":
    main()
