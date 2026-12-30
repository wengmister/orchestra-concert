"""Check the built concert: same sound as Python, every note played in tune.

    uv run tools/check.py [plain] [--bundled]

With plain it checks the bare notes instead of the expressive performance.
"""
import argparse
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
FOLDER = ROOT/"rehearsal"


def run(*command):
    result = subprocess.run([*map(str, command)], cwd=ROOT, capture_output=True, text=True)
    return result.returncode, (result.stdout+result.stderr).strip()


def sound():
    code, text = run(sys.executable, "tools/check_sound.py", FOLDER)
    return (code, text) if code else run("node", "tools/check_sound.mjs", "dist/public", FOLDER)


def rehearse(part, style):
    code, text = run("node", "tools/rehearse.mjs", "dist/public", FOLDER, part, style)
    if code:
        return code, text
    code, report = run(sys.executable, "tools/listen.py", FOLDER, part)
    return code, f"{text}\n{report}"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("style", nargs="?", choices=("expressive", "plain"), default="expressive")
    parser.add_argument("--bundled", action="store_true", help="Rehearse without the Python reference solver")
    args = parser.parse_args()
    FOLDER.mkdir(exist_ok=True)
    with ThreadPoolExecutor() as pool:
        jobs = [] if args.bundled else [pool.submit(sound)]
        jobs.extend(pool.submit(rehearse, part, args.style) for part in ("cello", "horn", "oboe", "piano"))
        results = [job.result() for job in jobs]
    print(*(text for _, text in results), sep="\n")
    if any(code for code, _ in results):
        sys.exit("The concert is not ready")


if __name__ == "__main__":
    main()
