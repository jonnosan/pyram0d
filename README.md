# pyram0d

Work a Squarp Pyramid from the browser: its screen, lights, buttons, encoders and SD card, over one USB lead. It needs our free add-on to
PyraOS 4.03 on the unit, and the page puts that on, updates it, and takes it off again. Everything can be tried first on a demo unit, with no Pyramid.

**Tried on our own Pyramid, an MK1:** the panel, the card, putting the firmware on and going back, all with this page. Not yet: updating over USB, one that doesn't start any more, an MK2 or MK3. The firmware file it makes is, byte for byte, the one that runs on our own Pyramid.

Not made, checked or endorsed by Squarp Instruments; Squarp, Pyramid and PyraOS are theirs. None of their firmware, pictures or texts is here: where our
changes meet their file, the repo holds a place, a length and a SHA-256, and the owner brings the file. At your own risk.

- **Putting the firmware on, and going back:** [INSTALL.md](INSTALL.md), the steps of the page's Firmware tab
- **Source code of the firmware:** [firmware/](firmware/), with the script that builds the same file as the page
- **Something wrong?** [Report a bug](https://github.com/jonnosan/pyram0d/issues/new)
- **How to use it:** the page's Help tab, which opens without a unit
- **What each part of the page must do, and what is missing:** [docs/checklist.md](docs/checklist.md)
- **Whose work is in it:** [THIRD-PARTY.md](THIRD-PARTY.md)

## The page

| ID | Tab | What it does |
|---|---|---|
| P1 | Start | three ways in: your Pyramid, the demo unit, a Pyramid with its original firmware |
| P2 | Panel | the front panel, live: by mouse, touch and the computer's keys |
| P3 | Card | projects to the computer and back, the whole card as a zip |
| P4 | SysEx | the card's SYX folder: look inside a file, put files on, save them. Sending and catching wait for later firmware |
| P5 | Instruments | the definition files: names of controls and notes |
| P6 | Firmware | on, update over USB, back, and when it doesn't start |
| P7 | MIDI log | every message both ways, in words |
| P8 | Help | start, controls, limits, nothing happens?, what was tried, privacy, credits |

## What was tried

The labels on the page come from the same list, `src/tried.ts`. The demo unit doesn't count as a unit.

| ID | Part | On a Pyramid, through this page | How it was tried so far |
|---|---|---|---|
| T1 | Connecting over USB, losing the unit and finding it again | yes | On our Pyramid with a lead straight to a Windows computer, in the browser; losing it and finding it again through a MIDI interface and a studio network |
| T2 | Screen, lights, buttons, pads and encoders | yes | On our Pyramid, through a MIDI interface and a studio network: every pad and encoder, most keys |
| T3 | Touchpad | yes | On our Pyramid, through a MIDI interface and a studio network: a slide sent the two controllers assigned to X and Y |
| T4 | Reading files and projects off the card, and the backup | yes | On our Pyramid, through a MIDI interface and a studio network: projects, the same byte for byte as our own tool reads them; the backup of a whole card was not run to its end |
| T5 | Putting files and projects on the card, replacing and removing them | yes | On our Pyramid, through a MIDI interface and a studio network: also stopped, and cut off in the middle |
| T6 | Instrument names | yes | On our Pyramid, through a MIDI interface and a studio network: a file read, changed, put back and read again; the changed name was not looked at on its display |
| T7 | The SYX folder | yes | On our Pyramid, through a MIDI interface and a studio network: a file put on and read; more than 200 real .syx files looked into |
| T8 | Making the firmware file from Squarp's | yes | Made in the browser, put on our Pyramid and running; byte for byte the file we built ourselves |
| T9 | Putting the firmware on with a card reader | yes | On our MK1, from a Windows computer: Squarp's 4.03 on it, a freshly formatted card, both files put on by the page |
| T10 | Updating over USB | no | Every step, with failures, on the demo unit; where the file comes to lie on the card, against our firmware running in an emulator |
| T11 | Going back to Squarp's firmware | yes | On our MK1: Squarp's file put on over USB by the page, then switched over. With a card reader: every step on the demo unit |
| T12 | When it doesn't start any more | no | Every step, with failures, on the demo unit |
| T13 | MK2 and MK3 | no | Not at all. Squarp says that their electronics are those of the MK1 |

## Working on it

    npm ci
    npm run dev                 # http://localhost:5173
    npm test                    # unit tests
    npm run build               # dist/, and dist/pyram0d-demo.html: the demo unit alone in one file that opens from a disk
    npm run browser             # goes through the built page in Chrome (needs uv); pictures in shots/

| ID | Where | What |
|---|---|---|
| F1 | `src/contracts.ts` | where the parts meet: read this first |
| F2 | `src/map.ts`, `src/fence.ts`, `src/memory.ts` | the fixed list of addresses, the fence round it, and the only code that makes messages for a unit |
| F3 | `src/protocol.ts`, `src/keys.ts` | the messages and the panel's codes, tested against `tests/vectors/` (from jtx-remote's Python) |
| F4 | `src/panel.json`, `src/panel.ts` | every key, pad, encoder and light, in a wide and a narrow layout |
| F5 | `src/model.ts`, `src/app.tsx`, `src/views/` | which unit there is, the frame, the tabs |
| F6 | `src/unit/` | the unit: connecting, reading, keys, the log's words |
| F7 | `src/demo/` | the demo unit |
| F8 | `src/card/`, `src/files/` | the card, definition and SysEx files; `src/card/place.ts`: where on the card a file will lie, or lies |
| F9 | `src/firmware/` | making the firmware file, installing, going back; `tools/make_patch.py` writes the patch data |
| F12 | `firmware/` | the firmware's own source, and its build |
| F10 | `src/tried.ts` | the one table of labels |
| F11 | `kit/` | a copy of jtx-panel-kit from one commit; changed only there, then `tools/take-kit.sh` |

Tests that need the maker's firmware read its path from `PYRAOS_STOCK` (and our image's from `PYRAOS_M4`), those with the emulator from
`PYRAMID_EMU` and `PYRAOS_IMAGE` (a 4.03-M4 file); `PYRAOS_M3`, a 4.03-M3 file, adds the half of `tests/place-emulator.test.ts` that shows what M3 does
past 4 GB. Without them they are skipped.

Licence: [MIT](LICENSE).
