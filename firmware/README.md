# The PYRAM0D firmware: source

What our firmware adds to Squarp's PyraOS 4.03, and how it is built. Squarp's own code isn't here: the build starts from their file, which you
[get from them](https://squarp.net/legacy/pyramid/firmware/). To put the firmware on a Pyramid you need none of this: use
[the page](https://pyram0d.jamtronix.com) ([INSTALL.md](../INSTALL.md)).

| ID | File | What it is |
|---|---|---|
| S1 | [`pyram0d-m4.s`](pyram0d-m4.s) | 4.03-M4, all of our code (ARM Thumb-2 assembly, 1.6 KB built). Its head says what it does, where it lives in memory and which messages it answers |
| S2 | [`build.py`](build.py) | builds the firmware file from S1 and Squarp's; lists every place of theirs that is changed, with what for |
| S3 | [`card-helper.s`](card-helper.s) | the small piece the page puts in the Pyramid's memory while it works on the card. It is not part of the firmware |

    python3 firmware/build.py PyraOs.bin OUT.bin

It needs Python 3.10 and clang with its ARM target (the one from Apple's command line tools has it), and touches no device. With the source as it
stands, OUT.bin is byte for byte the file the page makes, SHA-256 `52458be6078fcd326b2dfd7492d04e48533506cff160bc5d2e58ca5235924d2b`, and the script says so.
A build of your own that differs has never been on a Pyramid: read "It doesn't start any more" in the install guide before you try one.

How we found our way round PyraOS, with its messages, memory and update routine:
[technical notes on the Pyramid](https://github.com/jonnosan/jtx-undocumented-midi-details/tree/main/pyramid).

Licence: MIT, for what is in this folder. The firmware file you build holds Squarp's work: keep it to yourself.
