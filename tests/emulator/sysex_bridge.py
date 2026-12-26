"""The real 4.03-M6 behind the page's messages, all of it: the add-on's own reading of messages, its two SysEx pages, its task, the card's file system,
under the firmware's own scheduler. Off line, in the emulator of jtx-studio (local files there, none here); run by tests/traffic-emulator.test.ts.

    PYRAMID_SYSEX=.../jtx-studio/lab/pyramid/build  PYRAOS_M6=.../PyraOs-4.03-M6.bin  .../lab/pyramid/.venv/bin/python sysex_bridge.py

A line in is a SysEx to the unit in hex; what it answers comes back as such a line. Emulated time goes on only with the lines that come in: until the
answer is there, and `STEP` ms after it. Other lines, each answered by one of JSON:
    in HEX        another unit sends these bytes into MIDI IN, at MIDI speed
    usb HEX       another program on the computer sends them over USB
    key NAME      a hand on the unit (the emulator's names: STOP, CLICK, P2, 2ND+TIME)
    run MS        time goes by
    sent A|B      what has left that output since the last such question, clocks left out, in hex
    card          the SYX folder, read by a reader that isn't the firmware's: {name: hex}
    state         {"page": what its SysEx pages show, "project": SAVE/LOAD is up, "free": free memory}
"""
import json
import os
import sys

out = os.fdopen(os.dup(1), "w", buffering=1)
os.dup2(2, 1)                               # whatever the emulator prints isn't an answer
sys.path.insert(0, os.environ["PYRAMID_SYSEX"])
os.environ["M6_IMAGE"] = os.environ["PYRAOS_M6"]
import emu_m6  # noqa: E402

STEP = 4
u = emu_m6.Unit(project=False)
some = lambda count, size: b"".join(bytes([0xF0, 0x7E, 0x7F, 8, 1, n]) + bytes((n * 31 + i * i) & 127 for i in range(size)) + b"\xf7" for n in range(count))
r = u.fresh([("SHORT.SYX", some(5, 290)), ("LONG.SYX", some(9, 660))])
u.clock(0)
r.usb_poll = 700 * emu_m6.US
u.mark()
read = 0


def answers():
    """Those that have come since the last look"""
    global read
    f = emu_m6.frames(r)
    whole = [x for x in f if x.endswith(b"\xf7")]
    new, read = whole[read:], len(whole)
    for x in new:
        out.write(x.hex() + "\n")
    return len(new)


out.write("ready\n")
for line in sys.stdin:
    what, _, rest = line.strip().partition(" ")
    if what.startswith("f0"):
        r.usb_in(list(bytes.fromhex(what)))
        if what[4:6] == "52":               # a write: nothing comes back
            r.run(STEP)
            continue
        for _ in range(400):
            r.run(1)
            if answers():
                break
        r.run(STEP)
        answers()
        continue
    got = True
    if what == "in":
        r.midi_stream(bytes.fromhex(rest))
    elif what == "usb":
        r.usb_events(emu_m6.events(bytes.fromhex(rest)))
    elif what == "key":
        r.press(rest)
        r.run(30)
    elif what == "run":
        r.run(int(rest))
    elif what == "sent":
        got = u.sent("AB".index(rest) + 1).hex()
        (r.a if rest == "A" else r.b).wire.clear()
    elif what == "card":
        got = {n: d.hex() for n, d in u.disk().folder().items()}
    elif what == "state":
        got = {"page": u.state, "project": r.r8(r.state + 0x133) == 4, "free": u.heap()}
    out.write(json.dumps(got) + "\n")
