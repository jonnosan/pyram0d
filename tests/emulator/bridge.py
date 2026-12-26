"""The real firmware's card code behind the page's messages: a line of hex in is a SysEx to the unit, a line of hex out its answer. Off line, in the
whole-OS emulator of jtx-studio (local files there, none here); run by tests/card-emulator.test.ts.

    PYRAMID_EMU=.../jtx-studio/lab/pyramid  PYRAOS_IMAGE=.../PyraOs-4.03-M6.bin  $PYRAMID_EMU/.venv/bin/python bridge.py

What runs is the image's own FatFs, allocator and critical sections, and our helper; under them the card is an image file with changes kept in memory.
What doesn't: the add-on's own reading of messages (a CALL here is a call), interrupts, and the card driver's sector transfer.
`card` as a line: every file on it as JSON, by the FAT reader below, which knows nothing of the firmware.

PYRAMID_CARD, JSON, puts a made-up FAT32 card in: {"gb": 16, "per": 64, "next": 90000, "taken": [[from, clusters], ...], "files": {"PYRAOS.BIN": 700},
"wrap": true}. `next` is what its FSInfo sector says; `wrap`: the firmware's driver takes a sector's address in 32 bits, as Squarp's 4.03 and M3 do
(0x0805CAAC, 0x0805CB0E), so sector 0x800000 and up are found at the start of the card. `past` as a line: how many sectors were read and written at
0x800000 and beyond, as the firmware asked for them. `made {...}` puts a new one in, with these things different. `next N`: the FSInfo sector says N from
now on. {"fat16": 5, "per": 64, "files": {...}}: a FAT16 card of nearly 2 GB instead, with 5 of its first folder's 512 entries free."""
import json
import os
import struct
import sys

out = os.fdopen(os.dup(1), "w", buffering=1)
os.dup2(2, 1)                               # whatever the emulator prints isn't an answer
sys.path.insert(0, os.path.join(os.environ["PYRAMID_EMU"], "menumap"))
import h  # noqa: E402
from unicorn import arm_const as A  # noqa: E402

p = h.newp()
u = p.e.u
NESTING = p.e.w(0x080670A4)
for stub in (0x0806706C, 0x080670AC):       # the emulator leaves the critical sections out; here they are run
    p.e.stubs.pop(stub)
p.e.ww(NESTING, 0)
u.reg_write(A.UC_ARM_REG_BASEPRI, 0)
# There is no scheduler here. As far as the helper can see, the task that plays sleeps at its clock, and idle, alone in the ready list of priority 0, is
# stopped in its own loop.
p.e.ww(p.e.w(0x1000C794) + 0x24, 1)
ITEM, TCB, IDLE = 0x20035000, 0x20035020, 0x20035100
assert not any(u.mem_read(ITEM, 0x400)), "not free"
for a, v in ((0x2002FD08, 1), (0x2002FD0C, ITEM), (0x2002FD10, 0xFFFFFFFF), (0x2002FD14, ITEM), (0x2002FD18, ITEM), (ITEM + 4, 0x2002FD10),
             (ITEM + 8, 0x2002FD10), (ITEM + 12, TCB), (TCB, IDLE + 0x1D8), (TCB + 0x30, IDLE), (TCB + 0x34, 0x454C4449),
             (IDLE + 0x1D8 + 52, 0x0802B7E5), (IDLE + 0x1D8 + 56, 0x0804480C), (IDLE + 0x1D8 + 60, 0x01000000)):
    p.e.ww(a, v)
PAST = 0x800000
past = [0, 0]
MADE = json.loads(os.environ.get("PYRAMID_CARD") or "null")


class Made16:
    """A FAT16 card; its first folder is filled up with empty files, but for `fat16` entries."""
    def __init__(self, per, files, fat16, **_):
        base, sectors, size = 8192, 65000 * per, 256
        root, data = base + 1 + 2 * size, base + 1 + 2 * size + 32
        table, c, rows, self.s = {0: 0xFFF8, 1: 0xFFFF}, 2, [], {}

        def row(name, c, n):
            stem, _, ext = name.partition(".")
            rows.append(stem.ljust(8).encode() + ext.ljust(3).encode() + bytes([0x20] + [0] * 8) + struct.pack("<HHHHI", 0, 0, 0x5A21, c, n))
        for name, n in files.items():
            assert 0 < n <= per * 512
            row(name, c, n)
            body = bytes(i * 7 & 255 for i in range(n)).ljust(per * 512, b"\0")
            for i in range(per):
                self.s[data + (c - 2) * per + i] = body[i * 512:i * 512 + 512]
            table[c] = 0xFFFF
            c += 1
        for i in range(512 - fat16 - len(rows)):
            row(f"F{i}.TXT", 0, 0)
        raw = b"".join(rows).ljust(32 * 512, b"\0")
        self.s.update({root + i: raw[i * 512:i * 512 + 512] for i in range(32)})
        first = b"".join(struct.pack("<H", table.get(i, 0)) for i in range(256))
        self.s[base + 1] = self.s[base + 1 + size] = first
        mbr = bytearray(512)
        struct.pack_into("<BBBBBBBBII", mbr, 446, 0, 0, 0, 0, 6, 0, 0, 0, base, sectors)
        mbr[510:] = b"\x55\xaa"
        self.s[0] = bytes(mbr)
        b = bytearray(512)
        struct.pack_into("<3s8sHBHBHHBHHHII", b, 0, b"\xeb\x3c\x90", b"MADE UP ", 512, per, 1, 2, 512, 0, 0xF8, size, 63, 255, base, sectors)
        b[54:62] = b"FAT16   "
        b[510:] = b"\x55\xaa"
        self.s[base] = bytes(b)

    def __getitem__(self, s):
        return self.s.get(s.start // 512, bytes(512))


def make(o):
    return (Made16 if "fat16" in o else Made)(**o)


class Made:
    """A FAT32 card as `h.RAW` is one: bytes by a slice, sector by sector; what isn't written is zero."""
    def __init__(self, gb, per, next, taken, files, **_):
        base, reserved, sectors = 8192, 32, gb * 2**30 // 512
        size = (sectors // per + 2) * 4 // 512 + 1
        self.s = {}
        table = {0: 0x0FFFFFF8, 1: 0x0FFFFFFF, 2: 0x0FFFFFFF}
        table.update({c: 0x0FFFFFFF for a, n in taken for c in range(a, a + n)})
        data = base + reserved + 2 * size
        root, c = b"", 3
        for name, n in files.items():
            stem, _, ext = name.partition(".")
            k = max(1, -(-n // (per * 512)))
            root += stem.ljust(8).encode() + ext.ljust(3).encode() + bytes([0x20] + [0] * 8) + struct.pack("<HHHHI", c >> 16, 0, 0x5A21, c & 0xFFFF, n)
            body = bytes(i * 7 & 255 for i in range(n)).ljust(k * per * 512, b"\0")
            for i in range(k * per):
                self.s[data + (c - 2) * per + i] = body[i * 512:i * 512 + 512]
            table.update({c + i: 0x0FFFFFFF if i == k - 1 else c + i + 1 for i in range(k)})
            c += k
        self.s[data] = root.ljust(512, b"\0")
        for at in {x >> 7 for x in table}:
            row = b"".join(struct.pack("<I", table.get(at * 128 + i, 0)) for i in range(128))
            self.s[base + reserved + at] = self.s[base + reserved + size + at] = row
        mbr = bytearray(512)
        struct.pack_into("<BBBBBBBBII", mbr, 446, 0, 0, 0, 0, 12, 0, 0, 0, base, sectors)
        mbr[510:] = b"\x55\xaa"
        self.s[0] = bytes(mbr)
        b = bytearray(512)
        struct.pack_into("<3s8sHBHBHHBHHHIIIHHIHH", b, 0, b"\xeb\x58\x90", b"MADE UP ", 512, per, reserved, 2, 0, 0, 0xF8, 0, 63, 255, base, sectors, size, 0, 0, 2, 1, 6)
        b[82:90] = b"FAT32   "
        b[510:] = b"\x55\xaa"
        self.s[base] = bytes(b)
        info = bytearray(512)
        struct.pack_into("<I", info, 0, 0x41615252)
        struct.pack_into("<III", info, 484, 0x61417272, (sectors - (data - base)) // per - len(table), next)
        info[510:] = b"\x55\xaa"
        self.s[base + 1] = bytes(info)

    def __getitem__(self, s):
        return self.s.get(s.start // 512, bytes(512))


def driver(does):
    def one(e):
        n = e.r(1)
        past[does == "write"] += n >= PAST
        at = n % PAST if MADE.get("wrap") else n
        if does == "read":
            e.u.mem_write(e.r(0), h.SD.get(at) or h.RAW[at * 512:at * 512 + 512])
        else:
            h.SD[at] = bytes(e.u.mem_read(e.r(0), 512))
        return 0
    return one


if MADE:
    h.RAW = make(MADE)
    h.SD.clear()
    p.e.stubs[0x0805CA92], p.e.stubs[0x0805CAF4] = driver("read"), driver("write")
TOP = 0x20036000                            # the panel task's stack is 400 bytes: half of it is watched


def call(fn, a, b):
    for r in h.REGS[:13]:
        u.reg_write(r, 0)
    u.reg_write(A.UC_ARM_REG_XPSR, 0x01000000)
    u.reg_write(A.UC_ARM_REG_SP, TOP)
    u.mem_write(TOP - 400, b"\xA5" * 200)
    r = p.e.call(fn, a, b, max=1_500_000_000)
    assert u.reg_read(A.UC_ARM_REG_SP) == TOP and bytes(u.mem_read(TOP - 400, 200)) == b"\xA5" * 200, "stack"
    assert p.e.w(NESTING) == 0 and u.reg_read(A.UC_ARM_REG_BASEPRI) == 0, "critical section left open"
    return r


def num(b):
    n = 0
    for x in b:
        n = n << 7 | x
    return n


def nib(d):
    return [y for x in d for y in (x >> 4, x & 15)]


def files():
    def sec(n, k=1):
        return b"".join(h.SD.get(i) or h.RAW[i * 512:i * 512 + 512].ljust(512, b"\0") for i in range(n, n + k))
    base = 0
    b = sec(0)
    if b[0] not in (0xEB, 0xE9) or b[11:13] != b"\0\2":
        base = struct.unpack_from("<I", b, 0x1BE + 8)[0]
        b = sec(base)
    per, res, fats, roots, small, _, fat16 = struct.unpack_from("<BHBHHBH", b, 13)
    fat32 = fat16 == 0
    size = fat16 or struct.unpack_from("<I", b, 36)[0]
    table = sec(base + res, size)
    rootsec = base + res + fats * size
    data = rootsec + (roots * 32 + 511) // 512
    unit, end = ("<I", 0x0FFFFFF8) if fat32 else ("<H", 0xFFF8)
    used = {}

    def chain(c, name):
        got = []
        while 2 <= c < end:
            assert used.setdefault(c, name) == name, f"{name} and {used[c]} share a cluster"
            got.append(sec(data + (c - 2) * per, per))
            c = struct.unpack_from(unit, table, c * struct.calcsize(unit))[0] & 0x0FFFFFFF
        return b"".join(got)

    found = {}

    def walk(raw, folder):
        long = {}
        for i in range(0, len(raw), 32):
            e = raw[i:i + 32]
            if e[0] == 0:
                break
            if e[0] == 0xE5:
                long = {}
            elif e[11] == 0x0F:
                long[e[0] & 0x1F] = (e[1:11] + e[14:26] + e[28:32]).decode("utf-16-le")
            elif not e[11] & 8:
                name = "".join(long[k] for k in sorted(long)).split("\0")[0]
                if not name:
                    stem, ext = e[:8].decode("latin1").strip(), e[8:11].decode("latin1").strip()
                    name = (stem.lower() if e[12] & 8 else stem) + ("." + (ext.lower() if e[12] & 16 else ext) if ext else "")
                long = {}
                if name in (".", ".."):
                    continue
                first = struct.unpack_from("<H", e, 26)[0] | (struct.unpack_from("<H", e, 20)[0] << 16 if fat32 else 0)
                n = struct.unpack_from("<I", e, 28)[0]
                path = f"{folder}/{name}"
                d = chain(first, path)
                if e[11] & 0x10:
                    found[path] = None
                    walk(d, path)
                else:
                    assert len(d) >= n, f"{path}: its chain is short"
                    found[path] = d[:n].hex()
    walk(chain(struct.unpack_from("<I", b, 44)[0], "/") if fat32 else sec(rootsec, data - rootsec), "")
    return found


out.write("ready\n")
for line in sys.stdin:
    line = line.strip()
    if line == "card":
        out.write(json.dumps(files()) + "\n")
        continue
    if line == "past":
        out.write(json.dumps(past) + "\n")
        continue
    if line.startswith("next "):
        info = bytearray(h.SD.get(8193) or h.RAW[8193 * 512:8194 * 512])
        struct.pack_into("<I", info, 492, int(line[5:]))
        h.SD[8193] = bytes(info)
        out.write("true\n")
        continue
    if line.startswith("made "):
        h.RAW = make({**MADE, **json.loads(line[5:])})
        h.SD.clear()
        past[:] = 0, 0
        out.write("true\n")
        continue
    m = bytes.fromhex(line)
    op, b = m[2], m[3:-1]
    if op == 0x50:
        d = bytes(u.mem_read(num(b[:5]), num(b[5:7])))
        out.write(bytes([0xF0, 0x7D, 0x51, *nib(d), 0xF7]).hex() + "\n")
    elif op == 0x52:
        d = bytes(b[7 + 2 * i] << 4 | b[8 + 2 * i] for i in range(num(b[5:7])))
        at = num(b[:5])
        u.mem_write(at, d)
        u.ctl_remove_cache(at, at + len(d))         # the emulator would go on with what it translated there: one helper lies where another was
    elif op == 0x54:
        r = call(num(b[:5]), num(b[5:10]), num(b[10:15])) & 0xFFFFFFFF
        out.write(bytes([0xF0, 0x7D, 0x55, *nib(r.to_bytes(4, "big")), 0xF7]).hex() + "\n")
