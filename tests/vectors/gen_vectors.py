# /// script
# requires-python = ">=3.10"
# dependencies = []
# ///
"""Writes protocol.json: messages, keys and screens made by jtx-remote's own Python driver, which src/protocol.ts and src/keys.ts must
equal. Opens no MIDI port; holds none of the maker's bytes.

    uv run --no-project tests/vectors/gen_vectors.py          (JTX_REMOTE=path, default ../jtx-remote beside this repo)
"""
import json
import os
import pathlib
import random
import subprocess
import sys
import zlib

HERE = pathlib.Path(__file__).resolve().parent
JTX = pathlib.Path(os.environ.get("JTX_REMOTE") or HERE.parents[2] / "jtx-remote").resolve()


def git(*a):
    return subprocess.run(["git", "-C", str(JTX), *a], check=True, capture_output=True, text=True).stdout.strip()


if git("status", "--porcelain", "--untracked-files=no"):
    sys.exit(f"{JTX} has uncommitted changes: the vectors must name what made them")
sys.path.insert(0, str(JTX))
from jtxremote.devices import pyramid as P  # noqa: E402


class Tape:
    """A port that keeps what the driver sends, and lets the simulated unit answer."""

    def __init__(self):
        self.unit, self.sent, self.got = P.FakePyramid(), [], []

    def send(self, m):
        self.sent.append(bytes(m).hex())
        self.unit.send(m)

    def recv(self, timeout=0):
        m = self.unit.recv(timeout)
        if m is not None:
            self.got.append(bytes(m).hex())
        return m


def taped(act):
    t = Tape()
    r = act(P.Pyramid(t, reply_timeout=0.2, settle=0, tap=0))
    return {"sent": t.sent, "got": t.got, "result": r}


rnd = random.Random(403)
blob = bytes(range(256))
long = rnd.randbytes(600)
pairs = [(0, 0), (1, 2), (0xFFFFFFFF, 0x80000000), (0xF1, 0), (0x90, 15), (0x64F51828, 0)]
fb = rnd.randbytes(P.FB_LEN)
out = {
    "from": {"repo": "jonnosan/jtx-remote", "commit": git("rev-parse", "HEAD"), "file": "jtxremote/devices/pyramid.py"},
    "septets": [[n, k, P.septets(n, k)] for n, k in [(0, 5), (127, 2), (128, 2), (256, 2), (0x0802C7E8, 5), (0x1000CBDC, 5), (0xFFFFFFFF, 5)]],
    "peek": [{"address": a, "length": n, **taped(lambda d, a=a, n=n: d.peek(a, n).hex())} for a, n in [(P.BLOB_BASE, 4), (0x1000CBDC, 16), (0x40021014, 2), (0x20001000, 40)]],
    "poke": [{"address": a, "data": b.hex(), **taped(lambda d, a=a, b=b: d.poke(a, b))} for a, b in [(0x20001000, blob[:1]), (0x20001000, blob), (0x20012344, long)]],
    "call": [{"target": t, "a0": a, "a1": b, **taped(lambda d, t=t, a=a, b=b: d.call(t, a, b))} for t in (P.DISPATCH, P.HW_VERSION_FN) for a, b in pairs],
    "results": [[v, bytes(P.frame(P.CALL_RESULT, P.nibbles(v.to_bytes(4, "big")))).hex()] for v in (0, 1, 0x84, 0x20012340, 0x80000000, 0xFFFFFFFF)],
    "flags": [[k, taped(lambda d, k=k: d.set_flags(key_dup=k))["sent"][0]] for k in (False, True)],
    "keyEvents": [[t, c, bytes(P.frame(P.KEY_EVENT, P.nibbles(bytes([t, c])))).hex()] for t, c in [(0xF0, 0), (0x90, 15), (0x20, 0), (0xD6, 0)]],
    "keys": {n: list(P.key_code(n)) for n in P.key_names()},
    "press": {n: taped(lambda d, n=n: d.press(n))["sent"] for n in ("live", "pad16", "enc5")},
    "turn": {str(e): taped(lambda d, e=e: (d.turn(1, e), d.turn(-1, e))[1])["sent"] for e in range(6)},
    "screen": {"bytes": fb.hex(), "rows": ["".join(map(str, r)) for r in P.decode_screen(fb)]},
    "crc32": [[b.hex(), zlib.crc32(b)] for b in (b"", b"123456789", blob)],
}
(HERE / "protocol.json").write_text(json.dumps(out, indent=1) + "\n")
print(f"protocol.json from jtx-remote {out['from']['commit'][:7]}")
