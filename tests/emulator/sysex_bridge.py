"""The real 4.03-M6 behind the page's messages, all of it: the add-on's own reading of messages, its two SysEx pages, its task, the card's file system,
under the firmware's own scheduler. Off line, in the emulator of jtx-studio (local files there, none here); run by tests/traffic-emulator.test.ts.

    PYRAMID_SYSEX=.../jtx-studio/lab/pyramid/build  PYRAOS_M6=.../PyraOs-4.03-M6.bin  .../lab/pyramid/.venv/bin/python sysex_bridge.py

A line in is a SysEx to the unit in hex; what it answers comes back as such a line. Emulated time goes on only with the lines that come in: until the
answer is there, and `STEP` ms after it. Other lines, each answered by one of JSON:
    in HEX        another unit sends these bytes into MIDI IN, at MIDI speed
    usb HEX       another program on the computer sends them over USB
    key NAME      a hand on the unit (the emulator's names: STOP, CLICK, P2, 2ND+TIME)
    open          2ND and TIME go down and up, and no time goes by yet
    init MS       the card's start takes so long from now on (0 at first; the real one's isn't measured)
    run MS        time goes by
    sent A|B      what has left that output since the last such question, clocks left out, in hex
    card          the SYX folder, read by a reader that isn't the firmware's: {name: hex}
    clash         how often idle has mounted or unmounted the card for SAVE/LOAD since the last such question, and what others called of the card's
                  routines in the middle of that: [times, [address, ...]]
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
import rtos  # noqa: E402

STEP = 4
u = emu_m6.Unit(project=False)
some = lambda count, size: b"".join(bytes([0xF0, 0x7E, 0x7F, 8, 1, n]) + bytes((n * 31 + i * i) & 127 for i in range(size)) + b"\xf7" for n in range(count))
r = u.fresh([("SHORT.SYX", some(5, 290)), ("LONG.SYX", some(9, 660))])
u.clock(0)
r.usb_poll = 700 * emu_m6.US
u.mark()
read = 0
theirs, met, clash = False, 0, []


def idle(on):
    global theirs, met
    theirs = on
    met += on


def routine(at):
    if theirs and bytes(r.u.mem_read(r.task() + 0x34, 4)) != b"IDLE":
        clash.append(hex(at))


for at, on in ((0x0802B7C8, True), (0x0802B7CC, False), (0x0802B7BC, True), (0x0802B7C0, False)):   # idle's hook, from the request cleared to its return
    r.watch(at, lambda on=on: idle(on))
for at in (0x0802BD34, 0x0802BCD8, 0x0805CA00, 0x0802BCFC, 0x0806B31C, 0x0806B450, 0x0806B5C0, 0x0806B7F4, 0x0806B924, 0x0806B990, 0x0806BACC):
    r.watch(at, lambda at=at: routine(at))
init = 0


def starts():
    r.u.reg_write(rtos.R[3], max(1, init * rtos.HZ // 3000))
    r.u.reg_write(rtos.PC, rtos.LOOP | 1)
    return "go"


r.stubs[0x0805CA00] = starts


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
    elif what == "open":
        r.keys.extend([(0xB0, 0), (0x74, 0), (0x64, 0), (0xA0, 0)])
    elif what == "init":
        init = int(rest)
    elif what == "run":
        r.run(int(rest))
    elif what == "sent":
        got = u.sent("AB".index(rest) + 1).hex()
        (r.a if rest == "A" else r.b).wire.clear()
    elif what == "card":
        got = {n: d.hex() for n, d in u.disk().folder().items()}
    elif what == "clash":
        got = [met, clash[:]]
        met = 0
        clash.clear()
    elif what == "state":
        got = {"page": u.state, "project": r.r8(r.state + 0x133) == 4, "free": u.heap()}
    out.write(json.dumps(got) + "\n")
