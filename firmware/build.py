# /// script
# requires-python = ">=3.10"
# dependencies = []
# ///
"""Builds the PYRAM0D firmware from its source and from Squarp's own PyraOS 4.03 file. Touches no device.

    python3 firmware/build.py PyraOs.bin OUT.bin

PyraOs.bin is Squarp's file as they give it: get it from them, it is not here. Needs clang with its ARM target (Apple's has it).
The result is, byte for byte, what the page makes; the last line says so. Another version of clang can turn the C half into other
instructions: then the last line says that instead. pyram0d-m6.s and pyram0d-m6.c are our code, put behind Squarp's; the
tables below are the places in theirs that are sent to it, or changed.
"""
import hashlib
import pathlib
import struct
import subprocess
import sys
import tempfile

HERE = pathlib.Path(__file__).resolve().parent
SOURCES = ["pyram0d-m6.s", "pyram0d-m6.c"]      # in this order: the first bytes are what the page looks for
FLAGS = ["-target", "armv7em-none-eabi", "-mcpu=cortex-m4", "-mfloat-abi=soft", "-mthumb"]
C_FLAGS = ["-Os", "-ffreestanding", "-fno-builtin", "-fno-jump-tables", "-fno-unwind-tables", "-fomit-frame-pointer", "-Wall", "-Wno-unused-function"]
STOCK = "d81eb2e7be582c41dd7ede38075c4cb47e3dcc6e9ad085bba9c0273255266472"
OURS = "bb0392226f6bcd553d68c50cd4dcd1f9cb373cfe516fd308a904f320244659cc"
BASE = 0x08010000                               # where the file's first byte is in the processor's memory
CODE = 0x0809B000                               # where our code goes, behind the end of Squarp's
SETTINGS = 0x080E0000                           # the Pyramid keeps its settings from here on: our code must end before it

# a jump to our code in place of four bytes; our code does what they did, and goes back
JUMPS = {
    0x0801AAD0: "scanner_veneer",               # the panel scan, every 2 ms
    0x0802C7E8: "keydup_veneer",                # a key, or a knob
    0x0806B5C0: "sddup_veneer",                 # a write to a file
    0x0806EFB0: "usb_veneer",                   # MIDI from USB
    0x0807037C: "veneer",                       # MIDI from the MIDI IN socket
    0x08070498: "txa",                          # what MIDI A sends next
    0x080703DA: "txb",                          # what MIDI B sends next
    0x08022FF0: "usbput",                       # a message to USB
    0x08023088: "usbflush",                     # a packet to USB
    0x0806FDA8: "realtime_in",                  # Start, Continue and Stop from outside
    0x08028698: "load_checked",                 # LOAD from the list
    0x080286B0: "load_checked",
}
# calls that go to our code instead
CALLS = {
    0x0805CACE: "card_wait",                    # after reading a sector
    0x0805CB30: "card_wait",                    # after writing one
    0x08080E90: "save_checked",                 # SAVE and SAVE AS
    0x08080EDE: "save_checked",
    0x08080F62: "save_checked",
    0x08080FA8: "save_checked",
    0x0806F272: "song_position_in",             # song position from outside
    0x0801C538: "draw",                         # drawing the screen
    0x0802B618: "boot_init",                    # power-on
    0x08070378: "rx_read",                      # reading the byte from MIDI IN
    0x0806A144: "window_read",                  # reading a sector of a folder or of the card's table
}
# places that hold the address of a text of ours
TEXTS = {
    0x08051AA4: "info_text",                    # SETTINGS > INFO
    0x0802B890: "splash_text",                  # the screen at power-on
}
# other changes
BYTES = {
    0x0802B870: "2c22",                         # movs r2, #0x2C: a wider box behind the name at power-on
    0x0808A910: "3c465a623c000000",             # the small letters' zero with a line through it, where the font had an empty place
    0x0808AA09: "05",                           # and its width
    0x0805CAAC: "5a02db0d00bf00bf",             # lsls r2, r3, #9; lsrs r3, r3, #23; nop; nop: a sector's place on the card in 64 bits,
    0x0805CB0E: "5a02db0d00bf00bf",             # so that it doesn't wrap at 4 GB (reading, writing)
}


def objects():
    """Each source compiled: its parts that go into memory, its symbols, and the places in it that need an address."""
    with tempfile.TemporaryDirectory() as d:
        for name in SOURCES:
            obj = pathlib.Path(d) / f"{name}.o"
            subprocess.run(["clang", *FLAGS, *([] if name.endswith(".s") else C_FLAGS), "-c", "-o", obj, HERE / name], check=True)
            yield name, obj.read_bytes()


def link():
    """Our code's bytes for its fixed place, and where each name is. All that clang makes here: code, strings, and five kinds of open address."""
    code, places, known, every, files = bytearray(), [], {}, {}, []
    for source, elf in objects():
        table, = struct.unpack_from("<I", elf, 32)
        size, count, names = struct.unpack_from("<HHH", elf, 46)
        parts = [struct.unpack_from("<10I", elf, table + i * size) for i in range(count)]     # name, type, flags, address, offset, size, link, info, ...

        def text(part, at):
            start = parts[part][4] + at
            return elf[start:elf.index(b"\0", start)].decode()

        at = {}                                 # part -> where it went, and whether it is code
        for i, p in enumerate(parts):
            title = text(names, p[0])
            if title.startswith((".data", ".bss")) and p[5]:
                raise SystemExit(f"{source}: variables with no fixed place")
            if p[1] == 1 and title.startswith((".text", ".rodata")):
                at[i] = (len(code), title.startswith(".text"))
                code += elf[p[4]:p[4] + p[5]] + b"\0" * (-p[5] % 4)
        symbols, table = [], next(p for p in parts if p[1] == 2)
        for o in range(table[4], table[4] + table[5], 16):
            name, value, _, info, _, part = struct.unpack_from("<IIIBBH", elf, o)
            label = text(table[6], name)
            where = None
            if part in at:
                start, is_code = at[part]
                function = is_code and info & 15 != 3               # an address of code has its lowest bit set; that of a whole part has not
                where = (start + (value & ~1 if is_code else value), function)
                every.setdefault(label, start + (value & ~1))
                if info >> 4 == 1:
                    if label in known:
                        raise SystemExit(f"{label} is there twice")
                    known[label] = where
            symbols.append((label, where))
        files.append((source, elf, parts, at, symbols))
    for source, elf, parts, at, symbols in files:
        for p in parts:
            if p[1] == 9 and p[7] in at:
                for o in range(p[4], p[4] + p[5], 8):
                    places.append((source, at[p[7]][0], *struct.unpack_from("<II", elf, o), symbols))
    for source, start, offset, info, symbols in places:
        label, where = symbols[info >> 8]
        to, function = where or known[label]
        here, to, kind = start + offset, CODE + to, info & 255
        if kind in (47, 48):                                        # movw, movt
            a, b = struct.unpack_from("<HH", code, here)
            value = (to + ((a & 15) << 12 | (a >> 10 & 1) << 11 | (b >> 12 & 7) << 8 | b & 255)) | function
            value = value >> 16 if kind == 48 else value & 0xFFFF
            struct.pack_into("<HH", code, here, a & ~0x40F | value >> 12 | (value >> 11 & 1) << 10, b & ~0x70FF | (value >> 8 & 7) << 12 | value & 255)
        elif kind in (10, 30):                                      # bl, b.w
            code[here:here + 4] = branch(CODE + here, to, call=kind == 10)
        elif kind == 2:                                             # .word
            struct.pack_into("<I", code, here, struct.unpack_from("<I", code, here)[0] + to | function)
        else:
            raise SystemExit(f"{source}: an open address of kind {kind}: this script can't link it")
    return bytes(code), every


def branch(at, to, call):
    """The four bytes of a Thumb B.W, or BL, at one address to another."""
    off = to - at - 4
    assert off % 2 == 0 and -(1 << 24) <= off < 1 << 24
    sign = off >> 24 & 1
    j1, j2 = (off >> 23 & 1 ^ 1) ^ sign, (off >> 22 & 1 ^ 1) ^ sign
    return struct.pack("<HH", 0xF000 | sign << 10 | off >> 12 & 0x3FF, (0xD000 if call else 0x9000) | j1 << 13 | j2 << 11 | off >> 1 & 0x7FF)


def build(stock):
    if hashlib.sha256(stock).hexdigest() != STOCK:
        raise SystemExit("this is not Squarp's PyraOS 4.03")
    code, where = link()
    if where["veneer"] or CODE + len(code) > SETTINGS:
        raise SystemExit("our code doesn't fit its place")
    out = bytearray(stock.ljust(CODE - BASE, b"\xff") + code)

    def put(at, new):
        out[at - BASE:at - BASE + len(new)] = new

    for at, name in JUMPS.items():
        put(at, branch(at, CODE + where[name], call=False))
    for at, name in CALLS.items():
        put(at, branch(at, CODE + where[name], call=True))
    for at, name in TEXTS.items():
        put(at, struct.pack("<I", CODE + where[name]))
    for at, new in BYTES.items():
        put(at, bytes.fromhex(new))
    return bytes(out)


def main():
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    source, target = map(pathlib.Path, sys.argv[1:])
    if target.exists():
        raise SystemExit(f"{target} is there already")
    image = build(source.read_bytes())
    target.write_bytes(image)
    same = hashlib.sha256(image).hexdigest() == OURS
    print(f"{target}: {len(image)} bytes, SHA-256 {hashlib.sha256(image).hexdigest()}")
    print("the same, byte for byte, as the page makes" if same else "NOT what the page makes: your own build, never tried on a Pyramid")


if __name__ == "__main__":
    main()
