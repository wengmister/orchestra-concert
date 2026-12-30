"""Check the built concert: same sound as Python, every note played in tune.

    uv run tools/check.py [plain]

With plain it checks the bare notes instead of the expressive performance.
"""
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


def rehearse(part):
    code, text = run("node", "tools/rehearse.mjs", "dist/public", FOLDER, part, *sys.argv[1:])
    if code:
        return code, text
    code, report = run(sys.executable, "tools/listen.py", FOLDER, part)
    return code, f"{text}\n{report}"


def main():
    FOLDER.mkdir(exist_ok=True)
    with ThreadPoolExecutor() as pool:
        jobs = [pool.submit(sound), *(pool.submit(rehearse, part) for part in ("cello", "horn", "oboe", "piano"))]
        results = [job.result() for job in jobs]
    print(*(text for _, text in results), sep="\n")
    if any(code for code, _ in results):
        sys.exit("The concert is not ready")


if __name__ == "__main__":
    main()
