"""Write the models and sound constants that the browser needs.

    uv run tools/export.py dist/public
"""
import json
from pathlib import Path
import sys
import xml.etree.ElementTree as ET

import numpy as np

import orchestra_menagerie as om
from orchestra_menagerie.audio import AcousticInstrument
from orchestra_menagerie.audio import bow_radiation, bowed, brass, keys, listening
from orchestra_menagerie.audio.engine import FS
from orchestra_menagerie.audio.frames import Sections
from orchestra_menagerie.audio.gestures import BOWS
from orchestra_menagerie._data import MODELS
from orchestra_menagerie.generator import keyboards, xml


def bank(sections):
    return dict(rows=sections._bank.tolist(), direct=float(sections._direct), parallel=int(sections._parallel))


def cello():
    voice = AcousticInstrument("cello", radiation="listening", **BOWS["cello"])
    modes, _, _ = bowed._body("cello")
    hill, impedance = bow_radiation.geometry("cello")
    t = np.arange(-15, 16)
    fir = np.sinc(.45*t)*np.kaiser(31, 7.)
    return dict(strings=voice._strings.tolist(), modes=modes.tolist(),
                corner=220.*MODELS["violin"]["body_mm"]/MODELS["cello"]["body_mm"], cutoff=6200.*hill,
                fir=(fir/fir.sum()).tolist(), body=bow_radiation.pressure_modes(2*FS, "cello").tolist(),
                noise=bowed.NOISE, hill=hill, impedance=float(impedance), scale=1., presence=1.)


def oboe():
    voice = AcousticInstrument("oboe")
    return dict(kind=voice._kind, cutoff=voice._cutoff, gain=voice._gain, scale=voice._scale,
                offset=voice._offset, full=voice._full, holes=voice._x.tolist(),
                opening=voice._opening.tolist(), shunt=voice._shunt.tolist(), order=list(voice._order),
                limits=voice.key_limits.tolist(), bell=bank(voice._bell),
                listening=bank(Sections(listening.response("oboe"))))


def piano():
    p = MODELS["piano"]
    notes = range(p["first_midi"], p["first_midi"]+p["keys"])
    return dict(first=p["first_midi"], count=p["keys"], stroke=.001*p["blow_mm"], hammer=.001*p["hammer_g"],
                length=[keyboards.piano_length(p, n) for n in notes],
                strike=[keyboards.strike_fraction(n) for n in notes],
                unisons=[keyboards.unisons(n) for n in notes],
                board=bank(keys.Soundboard(*keys.PIANO_BOARD)),
                listening=bank(Sections(listening.response("piano"))))


def horn():
    voice = AcousticInstrument("french_horn")
    # Steepening and wall loss both grow with the length of the tube.
    steepening = brass.BETA*FS/(brass.RHO*brass.C**3*brass.STAGES)
    radius = .0005*brass.BORES["french_horn"][1]
    wall = .5*voice._b*voice._open*brass.RADIUS/radius*brass.LOSS*np.sqrt(FS)
    return dict(base=.994*voice._base, cutoff=voice._cutoff, peak=voice._peak, width=brass.LIP_WIDTH,
                limit=voice._lip_limit, impedance=voice._z, length=voice._open, share=voice._b, speed=brass.C,
                steepening=steepening, wall=wall, turn=voice._limit,
                listening=bank(Sections(listening.response("french_horn"))))


def element(parent, tag, **attributes):
    return ET.SubElement(parent, tag, {k: str(v) for k, v in attributes.items()})


def cello_scene():
    """The cello with rigid strings, its bow on a jointed arm, and one fingertip.

    The arm turns about the crown of the bridge to choose a string, presses along
    the radius and draws along the tangent. Every joint is driven by a force.
    """
    root = ET.fromstring(xml("cello", fixed=True, rigid_strings=True))
    root.find("option").set("timestep", "0.00025")
    world = root.find("worldbody")
    p = MODELS["cello"]
    crown = .001*p["crown_radii_mm"][1]
    station = .9*.001*p["scale_mm"]
    bow = ET.fromstring(xml("cello_bow", fixed=True))
    stick = bow.find("worldbody/body")
    stick.remove(stick.find("site[@name='origin']"))
    hair = stick.find("geom[@name='hair']")
    _, middle, height = map(float, hair.get("pos").split())
    # The collision margin rounds the hair edges in Menagerie 0.2.0.
    # Place the carriage at the outer surface, including that margin.
    margin = float(hair.get("margin", 0))
    top = float(hair.get("size").split()[2]) + margin
    root.find("asset").extend(bow.find("asset"))
    # The visible hair is thinner than a string. Give it depth, so that a fast
    # landing cannot push it through, and a little give, so that it rests steadily.
    width, half, _ = map(float, hair.get("size").split())
    ribbon = ET.SubElement(stick, "geom", dict(hair.attrib, name="ribbon", rgba="0 0 0 0", group="3",
                           size=f"{width} {half} .005", pos=f"0 {middle} {height-top+.005+margin}", solref=".02 1", solimp=".5 .9 .002"))
    assert ribbon.get("type") == "box"
    # The cello's strings are highest at the crown, one radius above its center.
    arm = element(world, "body", name="arm", pos=f"{station} 0 {-crown}")
    element(arm, "inertial", pos="0 0 0", mass=.5, diaginertia=".004 .004 .004")
    element(arm, "joint", name="cross", type="hinge", axis="1 0 0", damping=.4)
    lift = element(arm, "body", name="lift")
    element(lift, "inertial", pos="0 0 0", mass=.15, diaginertia=".0005 .0005 .0005")
    element(lift, "joint", name="press", type="slide", axis="0 0 -1", damping=12)
    # Turned around, so that the frog is on the player's right.
    stick.set("pos", f"0 {middle} {crown-height+top+.0005}")
    stick.set("quat", "0 0 0 1")
    stick.insert(0, ET.Element("joint", name="draw", type="slide", axis="0 1 0", damping="2"))
    lift.append(stick)
    finger = element(world, "body", name="finger", pos="0 0 .05")
    element(finger, "inertial", pos="0 0 0", mass=.03, diaginertia="1e-5 1e-5 1e-5")
    for name, axis in (("along", "1 0 0"), ("across", "0 1 0"), ("down", "0 0 -1")):
        element(finger, "joint", name=f"finger_{name}", type="slide", axis=axis, damping=1.5)
    element(finger, "geom", name="fingertip", type="sphere", size=.0065,
            mass=0, solref=".004 1", rgba=".93 .62 .47 1")
    # Only strings meet the hair and the fingertip.
    for geom in root.iter("geom"):
        name = geom.get("name", "")
        string = name.startswith("string")
        player = name in ("ribbon", "fingertip")
        geom.set("contype", str(int(player)))
        geom.set("conaffinity", str(int(string)))
    root.find("option").set("gravity", "0 0 0")
    return root


def fixed_scene(name):
    root = ET.fromstring(xml(name, fixed=True))
    if name in ("oboe", "french_horn"):
        root.find("option").set("gravity", "0 0 0")
    if name == "french_horn":
        # Nothing collides here. The levers have their own stops.
        ET.SubElement(root.find("option"), "flag", contact="disable")
    return root


def main(folder):
    folder = Path(folder)
    folder.mkdir(parents=True, exist_ok=True)
    scenes = dict(piano=fixed_scene("piano"), oboe=fixed_scene("oboe"), horn=fixed_scene("french_horn"), cello=cello_scene())
    for name, root in scenes.items():
        (folder/f"{name}.xml").write_text(ET.tostring(root, encoding="unicode"), encoding="utf8", newline="\n")
    tables = dict(cello=cello(), oboe=oboe(), horn=horn(), piano=piano())
    (folder/"tables.json").write_text(json.dumps(tables, separators=(",", ":")), encoding="utf8", newline="\n")
    print(*sorted(f"{p.name} {p.stat().st_size//1000} kB" for p in folder.iterdir()), sep="\n")


if __name__ == "__main__":
    main(*sys.argv[1:])
