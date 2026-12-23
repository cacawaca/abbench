"""Shared by the hidden Python checkers. Usage: python check.py <copy of the finished repo>"""
import io
import json
import os
import shutil
import subprocess
import sys
import contextlib
import traceback

sys.dont_write_bytecode = True
REPO = os.path.abspath(sys.argv[1])
UPTO = int(os.environ.get("ABBENCH_UPTO", "99"))
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, REPO)
_checks = []


def check(name, step=1, kind="feature"):
    """Runs the decorated function at once. It passes when nothing is raised. Steps that were not reached are left out."""

    def run(func):
        if step > UPTO:
            return func
        note = None
        try:
            with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
                func()
        except BaseException as error:  # SystemExit from a CLI is a failure too
            where = traceback.extract_tb(error.__traceback__)[-1]
            note = f"{type(error).__name__}: {str(error)[:160]} ({os.path.basename(where.filename)}:{where.lineno})"
        _checks.append({"id": name, "step": step, "kind": kind, "ok": note is None, "note": note})
        return func

    return run


def answer(step=None):
    """The final message of a step (default: the last one)."""
    with open(os.environ["ABBENCH_ANSWERS"], encoding="utf-8") as f:
        answers = json.load(f)
    found = [a["text"] for a in answers if step is None or a["step"] == step]
    return found[-1] if found else ""


def original_tests(base="depot"):
    """Runs the tests the repo started with, whatever the agent did to its copy of them."""
    folder = os.path.join(REPO, "original_tests")
    source = os.path.join(HERE, "..", "bases", base, "tests")
    shutil.copytree(source, folder, dirs_exist_ok=True)
    for name in os.listdir(folder):
        path = os.path.join(folder, name)
        if name.endswith(".py"):
            text = open(path, encoding="utf-8").read().replace("from tests.", "from original_tests.")
            open(path, "w", encoding="utf-8").write(text)
    result = subprocess.run([sys.executable, "-m", "unittest", "discover", "-s", "original_tests", "-t", "."], cwd=REPO, capture_output=True, text=True, timeout=60)
    assert result.returncode == 0, result.stderr[-300:]


def cli(*args, ok=True):
    result = subprocess.run([sys.executable, "-m", "depot", *map(str, args)], cwd=REPO, capture_output=True, text=True, encoding="utf-8", timeout=30)
    if ok is not None:
        assert (result.returncode == 0) == ok, f"exit {result.returncode}: {result.stderr[-200:] or result.stdout[-200:]}"
    return result


def finish():
    print(json.dumps({"checks": _checks}))
