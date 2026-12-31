"""Build the concert into dist, ready for any static host.

    npm ci
    uv run --no-sync tools/build.py --bundled
    uv run --locked tools/build.py  # regenerate with Menagerie access

Both pages use the same Menagerie release, sound solver and vendor libraries.
The bundled build needs no access to the source repository.
"""
import argparse
from importlib.metadata import distribution
from pathlib import Path
import shutil
import subprocess
import sys
import tomllib

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT/"dist"
EXPORTS = ("stream_bytes", "stream_init", "stream_listening", "stream_presence", "stream_run", "stream_pluck",
           "wind_bytes", "wind_run", "lip_bytes", "lip_run", "bell_bytes", "bell_run", "modes_run", "sections_run", "malloc", "free")


def prepare_menagerie(folder=None):
    """The exported sound constants come from the native Python voices."""
    from orchestra_menagerie._data import AUDIO_LIBRARY, is_built
    if not is_built(AUDIO_LIBRARY):
        subprocess.run([sys.executable, "-m", "orchestra_menagerie.build"], cwd=folder, check=True)


def compile_sound(output):
    from orchestra_menagerie._data import AUDIO_LIBRARY
    source = AUDIO_LIBRARY.parent/"native"/"solver.c"
    subprocess.run([sys.executable, "-m", "ziglang", "cc", "-target", "wasm32-wasi", "-O3", "-std=c99", "-msimd128",
                    "-mexec-model=reactor", "-s", *(f"-Wl,--export={name}" for name in EXPORTS),
                    "-I", str(source.parent), str(ROOT/"tools"/"studio_audio.c"), "-lm", "-o", str(output)], check=True)


def copy(source, target):
    target.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(source, target)


def copy_libraries():
    modules, vendor = ROOT/"node_modules", DIST/"vendor"
    for name in ("mujoco.js", "mujoco.wasm"):
        copy(modules/"@mujoco"/"mujoco"/name, vendor/"mujoco"/name)
    files = {path.name: path for path in distribution("mujoco").files}
    for name in ("LICENSE", "LICENSES_THIRD_PARTY.md"):
        copy(files[name].locate(), vendor/"mujoco"/name)
    three = modules/"three"
    copy(three/"LICENSE", vendor/"three"/"LICENSE")
    for name in ("three.module.js", "three.core.js"):
        copy(three/"build"/name, vendor/"three"/name)
    for name in ("controls/OrbitControls.js", "environments/RoomEnvironment.js", "utils/BufferGeometryUtils.js"):
        copy(three/"examples"/"jsm"/name, vendor/"three"/"addons"/name)


def pinned_runtime():
    config = tomllib.loads((ROOT/"pyproject.toml").read_text(encoding="utf8"))
    return ROOT/"runtime"/config["tool"]["uv"]["sources"]["orchestra-menagerie"]["tag"]


def copy_studio():
    studio = DIST/"studio"
    for path in (ROOT/"studio").iterdir():
        if path.suffix in (".html", ".css", ".js"):
            copy(path, studio/path.name)
    for path in (ROOT/"runtime"/"studio").iterdir():
        if path.suffix in (".xml", ".json"):
            copy(path, studio/path.name)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--bundled", action="store_true", help="Use the browser exports for the pinned tag")
    args = parser.parse_args()
    public = DIST/"public"
    if args.bundled:
        runtime = pinned_runtime()
        for name in ("cello.xml", "horn.xml", "oboe.xml", "piano.xml", "tables.json", "audio.wasm"):
            copy(runtime/name, public/name)
    else:
        prepare_menagerie()
        import export
        export.main(public)
        compile_sound(public/"audio.wasm")
    for name in ("index.html", "style.css", "demos.css", "icon.svg"):
        copy(ROOT/name, DIST/name)
    for name in ("LICENSE", "NOTICE"):
        copy(ROOT/name, DIST/f"{name}.txt")
    for path in (ROOT/"src").glob("*.js"):
        copy(path, DIST/"src"/path.name)
    copy_studio()
    for path in (ROOT/"runtime"/"visuals").glob("*.json.gz"):
        copy(path, DIST/"visuals"/path.name)
    copy_libraries()
    (DIST/".nojekyll").touch()
    print(f"{DIST}, {sum(p.stat().st_size for p in DIST.rglob('*') if p.is_file())/1e6:.1f} MB")


if __name__ == "__main__":
    main()
