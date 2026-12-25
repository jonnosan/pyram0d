# /// script
# requires-python = ">=3.10"
# dependencies = []
# ///
"""Builds the PYRAM0D firmware from its source and from Squarp's own PyraOS 4.03 file. Touches no device.

    python3 firmware/build.py PyraOs.bin OUT.bin

PyraOs.bin is Squarp's file as they give it: get it from them, it is not here. Needs clang with its ARM target (Apple's has it).
The result is, byte for byte, what the page makes; the last line says so. pyram0d-m4.s is our code, put behind Squarp's; the
tables below are the places in theirs that are sent to it, or changed.
"""
import hashlib
import pathlib
import struct
import subprocess
import sys
import tempfile

SOURCE = pathlib.Path(__file__).resolve().parent / "pyram0d-m4.s"
STOCK = "d81eb2e7be582c41dd7ede38075c4cb47e3dcc6e9ad085bba9c0273255266472"
OURS = "52458be6078fcd326b2dfd7492d04e48533506cff160bc5d2e58ca5235924d2b"
BASE = 0x08010000                               # where the file's first byte is in the processor's memory
CODE = 0x0809B000                               # where our code goes, behind the end of Squarp's

# a jump to our code in place of four bytes; our code does what they did, and goes back
JUMPS = {
    0x0801AAD0: "scanner_veneer",               # the panel scan, every 2 ms
    0x0802C7E8: "keydup_veneer",                # a key, or a knob
    0x0806B5C0: "sddup_veneer",                 # a write to a file
    0x0806EFB0: "usb_veneer",                   # MIDI from USB
    0x0807037C: "veneer",                       # MIDI from the MIDI IN socket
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


def assemble():
    """Our code's bytes, and where each name is in them."""
    with tempfile.TemporaryDirectory() as d:
        obj = pathlib.Path(d) / "code.o"
        subprocess.run(["clang", "-target", "armv7em-none-eabi", "-mthumb", "-c", "-o", obj, SOURCE], check=True)
        elf = obj.read_bytes()
    table, = struct.unpack_from("<I", elf, 32)
    size, count, names = struct.unpack_from("<HHH", elf, 46)
    parts = [struct.unpack_from("<10I", elf, table + i * size) for i in range(count)]

    def text(part, at):
        start = parts[part][4] + at
        return elf[start:elf.index(b"\0", start)].decode()

    named = {text(names, p[0]): (i, p) for i, p in enumerate(parts)}
    if ".rel.text" in named:
        raise SystemExit("the code has addresses left open: this script can't link")
    index, code = named[".text"]
    symbols = next(p for p in parts if p[1] == 2)
    where = {}
    for at in range(symbols[4], symbols[4] + symbols[5], 16):
        name, value, _, _, _, part = struct.unpack_from("<IIIBBH", elf, at)
        if name and part == index:
            where[text(symbols[6], name)] = value & ~1
    return elf[code[4]:code[4] + code[5]], where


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
    code, where = assemble()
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
