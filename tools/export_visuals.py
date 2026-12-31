"""Export display surfaces only. Run with the path to the detailed brass and strings folders."""
import argparse
import gzip
import hashlib
import json
from pathlib import Path
import xml.etree.ElementTree as ET

import mujoco
import numpy as np

OUT = Path(__file__).resolve().parents[1] / "runtime" / "visuals"
FAMILIES = {"brass": ("trumpet", "tuba"), "strings": ("violin", "viola", "cello", "double_bass")}


def export(folder, name):
    source = folder / "models" / name / f"{name}.xml"
    raw = source.read_bytes().replace(b"\r\n", b"\n")
    manifest = json.loads((folder / "manifest.json").read_bytes())[name]
    digest = hashlib.sha256(raw).hexdigest()
    if digest != (manifest.get("result_sha256_lf") or manifest["output_sha256"]):
        raise ValueError(f"Unverified drawing for {name}")
    root = ET.fromstring(raw)
    model = mujoco.MjModel.from_xml_string(raw.decode())
    assets = {m.attrib["name"]: m for m in root.findall("asset/mesh")}
    meshes, bodies = {}, {}
    for body in root.iter("body"):
        label = body.get("name")
        parts = []
        start = model.body(label).geomadr[0]
        for offset, geom in enumerate(body.findall("geom")):
            g = model.geom(start + offset)
            assert g.name == geom.get("name", "")
            rgba = model.mat_rgba[g.matid[0]] if g.matid[0] >= 0 else g.rgba
            # Keep the fixed inner tubes exposed as the third slide extends.
            # The detailed drawing supplies only the larger moving sleeves.
            if name == "trumpet" and g.name in ("loop2_0", "loop2_1"):
                rgba = (.82, .82, .80, 1.)
            if g.group[0] > 2 or rgba[3] < .05:
                continue
            part = {"rgb": [round(float(x), 4) for x in rgba[:3]]}
            key = geom.get("mesh")
            if key:
                # These drawings use body-local vertices. Preserve authored normals and
                # avoid MuJoCo's principal-axis recentering of the collision meshes.
                src = assets[key]
                assert not ({"scale", "refpos", "refquat"} & set(src.keys()))
                assert not ({"pos", "quat", "euler", "axisangle"} & set(geom.keys()))
                if key not in meshes:
                    asset = model.mesh(key)
                    first, count = asset.faceadr[0], asset.facenum[0]
                    mesh = {"position": np.fromstring(src.attrib["vertex"], sep=" ").round(7).tolist(),
                            "index": model.mesh_face[first:first + count].ravel().tolist()}
                    if "normal" in src.attrib:
                        mesh["normal"] = np.fromstring(src.attrib["normal"], sep=" ").round(5).tolist()
                    meshes[key] = mesh
                part["mesh"] = key
            else:
                part.update(type=int(g.type[0]), size=g.size.tolist(),
                            pos=g.pos.tolist(), quat=g.quat.tolist())
                if g.name:
                    part["name"] = g.name
            if folder.name == "brass":
                part["finish"] = "satin" if geom.get("material") in ("detail_felt", "detail_pearl") else "metal"
            elif key in ("belly", "back", "ribs", "lining", "front_rolled_edge", "rear_rolled_edge"):
                part["finish"] = "wood"
            elif key in ("detail_bridge", "detail_bridge_feet"):
                part["finish"] = "satin"
            parts.append(part)
        if parts:
            bodies[label] = parts
    data = json.dumps(dict(source=digest, bodies=bodies, meshes=meshes), separators=(",", ":"), allow_nan=False)
    packed = gzip.compress(data.encode(), compresslevel=6, mtime=0)
    (OUT / f"{name}.json.gz").write_bytes(packed)
    print(name, len(meshes), "meshes,", len(packed), "bytes")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("geometry", type=Path)
    args = parser.parse_args()
    OUT.mkdir(exist_ok=True)
    for family, names in FAMILIES.items():
        for name in names:
            export(args.geometry / family, name)
