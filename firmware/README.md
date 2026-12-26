# The PYRAM0D firmware: source

What our firmware adds to Squarp's PyraOS 4.03, and how it is built. Squarp's own code isn't here: the build starts from their file, which you
[get from them](https://squarp.net/legacy/pyramid/firmware/). To put the firmware on a Pyramid you need none of this: use
[the page](https://pyram0d.jamtronix.com) ([INSTALL.md](../INSTALL.md)).

This is **4.03-M6**, the version the page puts on. Next to Squarp's own firmware it has:

| ID | What | Where |
|---|---|---|
| D1 | the messages the page speaks over USB: read memory, write memory, run a routine | S1 |
| D2 | the mended card driver: SAVE FAILED and LOAD FAILED instead of a hang, cards past 4 GB, no folder lost after a failed read | S1 |
| D3 | SEND SYSEX: SAVE/LOAD, pad 1. A .syx file from the card's `SYX` folder to MIDI A, B or USB | S2, its hooks in S1 |
| D4 | RECEIVE SYSEX: SAVE/LOAD, pad 2. A dump from MIDI IN or USB, saved in the `SYX` folder as `DUMP001.SYX` and so on (`.BAD` if it came in damaged) | S2, its hooks in S1 |

| ID | File | What it is |
|---|---|---|
| S1 | [`pyram0d-m6.s`](pyram0d-m6.s) | the first half of our code, ARM Thumb-2 assembly. Its head says what it does, where it lives in memory and which messages it answers |
| S2 | [`pyram0d-m6.c`](pyram0d-m6.c) | the other half, in C: the two SysEx pages |
| S3 | [`build.py`](build.py) | compiles and links S1 and S2 (21 KB together) and puts them into Squarp's file; lists every place of theirs that is changed, with what for |
| S4 | [`card-helper-m5.s`](card-helper-m5.s), [`card-helper.s`](card-helper.s) | the small piece the page puts in the Pyramid's memory while it works on the card: the first with 4.03-M5 and later, where it also keeps clear of the Pyramid's own card work for SAVE/LOAD, the other with M3 and M4. With both the Pyramid does nothing else during a card routine, not even its MIDI clock. Neither is part of the firmware |

    python3 firmware/build.py PyraOs.bin OUT.bin

It needs Python 3.10 and clang with its ARM target (the one from Apple's command line tools has it), and touches no device. With the source as it
stands and Apple clang 21, OUT.bin is byte for byte the file the page makes, SHA-256 `bb0392226f6bcd553d68c50cd4dcd1f9cb373cfe516fd308a904f320244659cc`,
and the script says so. Another version of clang may choose other instructions for the C half; the script says that too.
A build of your own that differs has never been on a Pyramid: read "It doesn't start any more" in the install guide before you try one.

A program on a computer can use D3 and D4 as the page does. The addresses stand at `0x0809B010` in the firmware, after the letters `JTX5`; what is where is
in S1 at `veneer`, in S2 at `struct S`, `struct RS` and the functions `remote_...`, and in the page's own code in
[`src/librarian.ts`](../src/librarian.ts).

Earlier versions, 4.03-M3 to M5, aren't offered any more; the source of M4 is in this repo's history.

How we found our way round PyraOS, with its messages, memory and update routine:
[technical notes on the Pyramid](https://github.com/jonnosan/jtx-undocumented-midi-details/tree/main/pyramid).

Licence: MIT, for what is in this folder. The firmware file you build holds Squarp's work: keep it to yourself.
