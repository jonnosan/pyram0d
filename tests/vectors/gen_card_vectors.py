"""Writes card.json: every POKE and CALL that jtx-studio's Python card code (pyramidfs.py, and `replace` of defs_install.py) sends for some jobs,
which src/card/ must send too, in the same order. PEEKs are left out: the Python keeps several in flight, the page one. Simulator only, no MIDI
port; the files are made up here.

    JTX_STUDIO=../jtx-studio; $JTX_STUDIO/tools/.venv/bin/python tests/vectors/gen_card_vectors.py      (path in the environment, default as here)
"""
import contextlib
import io
import json
import os
import pathlib
import subprocess
import sys
import tempfile
import zlib

HERE = pathlib.Path(__file__).resolve().parent
STUDIO = pathlib.Path(os.environ.get("JTX_STUDIO") or HERE.parents[2] / "jtx-studio").resolve()
USED = ["tools/studiotools/devices/pyramidfs.py", "lab/pyramid/defs_install.py"]


def git(*a):
    return subprocess.run(["git", "-C", str(STUDIO), *a], check=True, capture_output=True, text=True).stdout.strip()


if git("status", "--porcelain", "--", *USED):
    sys.exit("the Python has uncommitted changes: the vectors must name what made them")
sys.path[:0] = [str(STUDIO / "tools"), str(STUDIO / "lab/pyramid")]
import defs_install  # noqa: E402
from jtxremote.devices import pyramid as driver  # noqa: E402
from studiotools.devices import pyramidfs as pf  # noqa: E402
from studiotools.devices.pyramidsim import SimPyramid, Wire  # noqa: E402

pf.CORE = b"PYRAMID "           # only the start of the line is kept in this repo; what is sent doesn't depend on it


def made(n, seed):
    """n bytes, the same in card.test.ts."""
    return bytes((i * 31 + (i >> 8) * 7 + seed) & 255 for i in range(n))


SONG = {"core.pyr": b"PYRAMID TEST\n" + made(5000, 1), "track01.mid": made(600, 2), "CC_track01.mid": made(4096, 3), "empty.mid": b""}
OTHER = {"core.pyr": b"PYRAMID TEST\n" + made(40, 4), "a_track_name_longer_than_32_letters.mid": made(5, 5)}
OLD, NEW = made(700, 6), made(4500, 7)


class Sim(SimPyramid):
    room = 1 << 30

    def _do(self, fn, a=0, b=0, c=0, d=0):
        if fn == pf.F_WRITE:
            c = min(c, self.room)
            self.room -= c
        return super()._do(fn, a, b, c, d)


class Tape(Wire):
    def __init__(self, sim, version):
        super().__init__(sim, version=version.encode())
        self.tape = []

    def send(self, msg):
        op, pl = driver.parse(msg) or (None, [])
        a = driver.from_septets(pl[:5])
        if op == driver.POKE:
            n = driver.from_septets(pl[5:7])
            data = bytes(pl[7 + 2 * i] << 4 | pl[8 + 2 * i] for i in range(n))
            self.tape.append(["poke", a, n, zlib.crc32(data)])
        elif op == driver.CALL:
            self.tape.append(["call", a, driver.from_septets(pl[5:10]), driver.from_septets(pl[10:15])])
        super().send(msg)


def taped(act, files=(), room=None, version="4.03-M4"):
    sim = Sim({"SONG": SONG, "OTHER": OTHER}, version=version)
    sim.files.update(files)
    if room is not None:
        sim.room = room
    tape = Tape(sim, version)
    ended = "done"
    with contextlib.redirect_stdout(io.StringIO()):
        try:
            with pf.Fs(pf.Unit(tape)) as fs:
                act(fs)
        except pf.FsError as e:
            ended = type(e).__name__
    return {"ended": ended, "sent": tape.tape}


def remove(fs):
    """The page compares every file before it takes a project away; the Python only the names and lengths."""
    there = fs.sizes("OTHER")
    for f in OTHER:
        fs.verify(f"0:/PYRA_OTHER/{f}", OTHER[f])
    fs.sizes = lambda name: there
    fs.delete_project("OTHER", OTHER)


def replace(fs):
    with tempfile.TemporaryDirectory() as t:
        f = pathlib.Path(t) / "synth.txt"
        f.write_bytes(NEW)
        defs_install.replace(fs, {n.lower(): s for n, s, _ in fs.ls("0:/")}, f, OLD)


out = {
    "from": {"repo": "jtx-studio", "commit": git("log", "-1", "--format=%H", "--", *USED), "files": USED},
    "projects": taped(lambda fs: [fs.sizes(n) for n in fs.projects()]),
    "getProject": taped(lambda fs: fs.project("SONG")),
    "putProject": taped(lambda fs: fs.put_project("NEW ONE", SONG)),
    "putProject, name taken": taped(lambda fs: fs.put_project("SONG", SONG)),
    "putProject, card full": taped(lambda fs: fs.put_project("NEW ONE", SONG), room=5000),
    "removeProject": taped(remove),
    "get": taped(lambda fs: (fs.ls("0:/"), fs.get("0:/synth.txt", len(OLD))), {"0:/synth.txt": OLD}),
    "put": taped(lambda fs: fs.put("0:/synth.txt", NEW)),
    "replace": taped(replace, {"0:/synth.txt": OLD}),
    "replace, done before": taped(replace, {"0:/synth.txt": NEW}),
    "replace, stopped before the rename": taped(replace, {"0:/synth.new": NEW}),
    # with the helper for 4.03-M5 and later
    "M6: put": taped(lambda fs: fs.put("0:/synth.txt", NEW), version="4.03-M6"),
    "M6: removeProject": taped(remove, version="4.03-M6"),
}
# one message a line would be long; the same blocks come again and again
(HERE / "card.json").write_text("{\n" + ",\n".join(f" {json.dumps(k)}: {json.dumps(v, separators=(',', ':'))}" for k, v in out.items()) + "\n}\n")
print("card.json:", {k: (v["ended"], len(v["sent"])) for k, v in out.items() if k != "from"})
