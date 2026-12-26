# /// script
# requires-python = ">=3.10"
# dependencies = []
# ///
"""Writes src/firmware/patch-4.03-M6.json: how to make our firmware from the maker's own file. Opens no MIDI port.

    python3 tools/make_patch.py STOCK.bin OURS.bin [--check]

STOCK is PyraOS 4.03 as Squarp gives it, OURS the image our build script made from it. The data holds only our bytes. Of the maker's it holds
places, lengths and SHA-256, and the hashes are over 64 bytes, since a few bytes can be guessed from theirs:
 - each change is cut to the bytes that differ, so nothing of the maker's is carried along in it;
 - where our own code has COMMON bytes or more in a row that are in the maker's file too, the data says where to copy them from.
Before it writes, it rebuilds OURS from STOCK and the data, and looks for the maker's bytes in the data.
"""
import argparse
import hashlib
import json
import pathlib
import sys

OUT = pathlib.Path(__file__).resolve().parent.parent / "src/firmware/patch-4.03-M6.json"
STOCK = (567504, "d81eb2e7be582c41dd7ede38075c4cb47e3dcc6e9ad085bba9c0273255266472")
OURS = (590780, "bb0392226f6bcd553d68c50cd4dcd1f9cb373cfe516fd308a904f320244659cc")
PAD_TO = 0x8B000
COMMON = 6
NEAR = 64

# (offset in the file, length, what it does). A difference outside these places stops the script.
SITES = [
    (0x0AAD0, 4, "panel scan: our messages are sent and calls are run from here"),
    (0x0C538, 4, "drawing the screen: our two SysEx pages"),
    (0x12FF0, 4, "USB out: a file from the card goes out undisturbed"),
    (0x13088, 4, "USB out: a file from the card goes out undisturbed"),
    (0x18698, 4, "LOAD from the list: looks whether the card failed"),
    (0x186B0, 4, "LOAD from the list: looks whether the card failed"),
    (0x1B618, 4, "power-on: our memory is cleared"),
    (0x1B870, 2, "start screen: a wider box behind the name"),
    (0x1B890, 4, "start screen: our name"),
    (0x1C7E8, 4, "keys: ours on our SysEx pages, and a copy of what is pressed when asked for"),
    (0x41AA4, 4, "INFO screen: our name before the version"),
    (0x4CAAC, 8, "card, reading: addresses past 4 GB"),
    (0x4CACE, 4, "card, reading: the wait ends"),
    (0x4CB0E, 8, "card, writing: addresses past 4 GB"),
    (0x4CB30, 4, "card, writing: the wait ends"),
    (0x5A144, 4, "card: a folder is read again after a read that failed"),
    (0x5B5C0, 4, "card files: a copy of what is written, when asked for"),
    (0x5EFB0, 4, "USB in: our messages"),
    (0x5F272, 4, "song position from outside: held back while we send or receive"),
    (0x5FDA8, 4, "start and stop from outside: held back while we send or receive"),
    (0x60378, 4, "MIDI in: looks whether a byte was lost"),
    (0x6037C, 4, "MIDI in: our messages"),
    (0x603DA, 4, "MIDI B out: a file from the card goes out undisturbed"),
    (0x60498, 4, "MIDI A out: a file from the card goes out undisturbed"),
    (0x70E90, 4, "SAVE: looks whether the card failed"),
    (0x70EDE, 4, "SAVE: looks whether the card failed"),
    (0x70F62, 4, "SAVE: looks whether the card failed"),
    (0x70FA8, 4, "SAVE: looks whether the card failed"),
    (0x7A910, 8, "small letters: a zero with a line through it"),
    (0x7AA09, 1, "small letters: its width"),
]


def sha(b):
    return hashlib.sha256(b).hexdigest()


def near(stock, at, length):
    a = max(0, min(at - (NEAR - length) // 2, len(stock) - NEAR))
    n = max(NEAR, length)
    return {"at": a, "length": n, "sha256": sha(stock[a:a + n])}


def edits(stock, ours):
    out, i = [], 0
    while i < len(stock):
        if stock[i] == ours[i]:
            i += 1
            continue
        a, n, what = next((s for s in SITES if s[0] <= i < s[0] + s[1]), (None, 0, ""))
        if a is None:
            sys.exit(f"0x{i:x} differs and is none of the known places")
        j = i
        while j < a + n and stock[j] != ours[j]:
            j += 1
        out.append({"what": what, "at": i, "length": j - i, "was": near(stock, a, n), "now": ours[i:j].hex()})
        i = j
    return out


def pieces(stock, code):
    """Our code: hex, and copies from the maker's file."""
    out, mine, i = [], bytearray(), 0
    while i < len(code):
        n = COMMON
        if i + n > len(code) or code[i:i + n] not in stock:
            mine.append(code[i])
            i += 1
            continue
        while i + n < len(code) and code[i:i + n + 1] in stock:
            n += 1
        if mine:
            out.append(mine.hex())
            mine = bytearray()
        at = stock.index(code[i:i + n])
        out.append({"from": at, "length": n, "was": near(stock, at, n)})
        i += n
    if mine:
        out.append(mine.hex())
    return out


def build(stock, p):
    out = bytearray(stock)
    for e in p["edits"]:
        out[e["at"]:e["at"] + e["length"]] = bytes.fromhex(e["now"])
    out += b"\xff" * (p["padTo"] - len(out))
    for a in p["append"]:
        out += bytes.fromhex(a) if isinstance(a, str) else stock[a["from"]:a["from"] + a["length"]]
    return bytes(out)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("stock", type=pathlib.Path)
    ap.add_argument("ours", type=pathlib.Path)
    ap.add_argument("--check", action="store_true", help="only say whether the file is up to date")
    a = ap.parse_args()
    stock, ours = a.stock.read_bytes(), a.ours.read_bytes()
    for name, b, want in (("stock", stock, STOCK), ("ours", ours, OURS)):
        if (len(b), sha(b)) != want:
            sys.exit(f"{name}: not the file this is for")
    if ours[len(stock):PAD_TO].strip(b"\xff"):
        sys.exit("something between the maker's file and our code")
    p = {
        "version": "4.03-M6",
        "stock": {"name": "PyraOs.bin", "length": STOCK[0], "sha256": STOCK[1]},
        "edits": edits(stock, ours),
        "padTo": PAD_TO,
        "append": pieces(stock, ours[PAD_TO:]),
        "result": {"length": OURS[0], "sha256": OURS[1]},
    }
    if build(stock, p) != ours:
        sys.exit("the data doesn't give our file")
    for h in [e["now"] for e in p["edits"]] + [x for x in p["append"] if isinstance(x, str)]:
        b = bytes.fromhex(h)
        if any(b[i:i + COMMON] in stock for i in range(len(b) - COMMON + 1)):
            sys.exit("the maker's bytes are in the data")
    text = json.dumps(p, indent=1) + "\n"
    if a.check:
        if not OUT.exists() or OUT.read_text() != text:
            sys.exit(f"{OUT.name} is not up to date")
        print(f"{OUT.name} is up to date")
        return
    OUT.write_text(text)
    copies = [x for x in p["append"] if not isinstance(x, str)]
    print(f"{OUT.name}: {len(p['edits'])} changes, {sum(e['length'] for e in p['edits'])} bytes; our code {len(ours) - PAD_TO} bytes, "
          f"of which {sum(c['length'] for c in copies)} are copied from the owner's file in {len(copies)} pieces")


if __name__ == "__main__":
    main()
