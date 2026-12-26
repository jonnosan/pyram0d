"""The real firmware's panel behind the page's messages: a line of hex in is a SysEx to the unit, a line of hex out its answer. Off line, in the
whole-OS emulator of jtx-studio (local files there, none here); run by tests/unit-emulator.test.ts.

    PYRAMID_EMU=.../jtx-studio/lab/pyramid  PYRAOS_IMAGE=.../PyraOs-4.03-M6.bin  $PYRAMID_EMU/.venv/bin/python panel_bridge.py

What runs is the image's own key, screen, core and light tasks. What doesn't: the add-on's own reading of messages, interrupts, the
player's clock, the touchpad's chip. Time goes on by a tick a read and some after a call."""
import os
import sys

out = os.fdopen(os.dup(1), "w", buffering=1)
os.dup2(2, 1)                               # whatever the emulator prints isn't an answer
sys.path.insert(0, os.path.join(os.environ["PYRAMID_EMU"], "menumap"))
import h  # noqa: E402
from unicorn import UC_HOOK_MEM_WRITE  # noqa: E402
from unicorn import arm_const as A  # noqa: E402

p = h.newp()
u = p.e.u
p.e.stubs.pop(0x0805AC7C, None)             # the shift register's routine, left out by the emulator: it fills the latch


def pins(uc, access, addr, size, value, _):
    """A write to a port's set and reset halves moves its output register, as the chip does."""
    port, off = addr & ~0x3FF, addr & 0x3FF
    if 0x18 <= off < 0x1C:
        v = value << 8 * (off - 0x18)
        was = int.from_bytes(uc.mem_read(port + 0x14, 2), "little")
        uc.mem_write(port + 0x14, ((was & ~(v >> 16)) | (v & 0xFFFF)).to_bytes(2, "little"))


u.hook_add(UC_HOOK_MEM_WRITE, pins, begin=0x40020000, end=0x400213FF)
p.step(60)


def call(fn, a, b):
    for r in h.REGS[:13]:
        u.reg_write(r, 0)
    u.reg_write(A.UC_ARM_REG_XPSR, 0x01000000)
    u.reg_write(A.UC_ARM_REG_SP, 0x20036000)
    r = p.e.call(fn, a, b)
    for _ in range(3):                      # the clock's interrupt would wake the core task
        p.e.q[p.e.w(0x1000C794)].append(0)
        p.run("core")
        p.step(3)
    return r


def num(b):
    n = 0
    for x in b:
        n = n << 7 | x
    return n


def nib(d):
    return [y for x in d for y in (x >> 4, x & 15)]


out.write("ready\n")
for line in sys.stdin:
    m = bytes.fromhex(line.strip())
    op, b = m[2], m[3:-1]
    if op == 0x50:
        d = bytes(u.mem_read(num(b[:5]), num(b[5:7])))
        out.write(bytes([0xF0, 0x7D, 0x51, *nib(d), 0xF7]).hex() + "\n")
        p.step(1)
    elif op == 0x54:
        r = call(num(b[:5]), num(b[5:10]), num(b[10:15])) & 0xFFFFFFFF
        out.write(bytes([0xF0, 0x7D, 0x55, *nib(r.to_bytes(4, "big")), 0xF7]).hex() + "\n")
